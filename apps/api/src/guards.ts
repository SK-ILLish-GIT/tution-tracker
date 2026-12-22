import type { FastifyReply, FastifyRequest } from 'fastify';
import { withTenant } from './db/pool.js';
import { forbidden, unauthorized } from './errors.js';
import { canActAs } from './session.js';
import type { Role, TenantContext } from './types.js';

/** Verifies the access token. Sets request.user = { sub, role, inst }. */
export async function authenticate(request: FastifyRequest): Promise<void> {
  try {
    await request.jwtVerify();
  } catch {
    throw unauthorized();
  }
}

export function requireRole(...roles: Role[]) {
  return async (request: FastifyRequest): Promise<void> => {
    await authenticate(request);
    if (!roles.includes(request.user.role)) throw forbidden();
  };
}

/**
 * For tenant routes: loads the caller's institute using the tenant id from the verified token
 * (never from the request), makes a suspended or closed workspace read-only, and rejects a token
 * whose user has since been deactivated (an access token otherwise lives for up to 15 minutes).
 */
export async function tenantGuard(request: FastifyRequest, _reply: FastifyReply): Promise<void> {
  await authenticate(request);
  const { inst, role, sub } = request.user;
  if (role === 'platform' || !inst) throw forbidden();

  const row = await withTenant(request.server.db.app, inst, async (c) => {
    const { rows } = await c.query<{
      id: string;
      slug: string;
      approval_status: TenantContext['approvalStatus'];
      status: TenantContext['status'];
      closed_at: Date | null;
      user_status: string;
      user_role: string;
      also_teaches: boolean;
      fees_handled_by: TenantContext['feesHandledBy'];
    }>(
      `SELECT i.id, i.slug, i.approval_status, i.status, i.closed_at,
              u.status AS user_status, u.role AS user_role, u.also_teaches,
              i.fees_handled_by
         FROM institute i
         JOIN app_user u ON u.institute_id = i.id AND u.id = $2
        WHERE i.id = $1`,
      [inst, sub],
    );
    return rows[0];
  });
  // The role in the token must still be one this user can act as, and the user must still be active.
  if (
    !row ||
    row.user_status !== 'active' ||
    !canActAs({ role: row.user_role, also_teaches: row.also_teaches }, role)
  )
    throw unauthorized();

  request.tenant = {
    id: row.id,
    slug: row.slug,
    approvalStatus: row.approval_status,
    status: row.status,
    closed: row.closed_at !== null,
    feesHandledBy: row.fees_handled_by,
  };

  const isWrite = !['GET', 'HEAD', 'OPTIONS'].includes(request.method);
  if (isWrite && (row.status === 'suspended' || row.closed_at !== null)) {
    throw forbidden('INSTITUTE_READ_ONLY', 'This workspace is read-only');
  }
}

/** The Teacher view only: acts on the caller's own batches. */
export async function teacherOnly(request: FastifyRequest): Promise<void> {
  if (request.user.role !== 'teacher') throw forbidden();
}

/** Admin or teacher. What each may see is narrowed by ownerScope(). */
export async function staffOnly(request: FastifyRequest): Promise<void> {
  if (request.user.role !== 'teacher' && request.user.role !== 'admin') throw forbidden();
}

/** The Admin view only: tuition settings, teachers, join requests. */
export async function adminOnly(request: FastifyRequest): Promise<void> {
  if (request.user.role !== 'admin') throw forbidden();
}

/** Changes to fees: only the side the institute gave fee control to (admin or teacher). */
export async function feeWriterOnly(request: FastifyRequest): Promise<void> {
  const role = request.user.role;
  if ((role !== 'teacher' && role !== 'admin') || role !== request.tenant?.feesHandledBy) {
    throw forbidden(
      'FEES_NOT_YOURS',
      'Fees are handled by the ' + (request.tenant?.feesHandledBy ?? 'admin'),
    );
  }
}

/** The teacher id to filter batches by: a teacher sees their own; the admin sees all (null). */
export function ownerScope(request: FastifyRequest): string | null {
  return request.user.role === 'teacher' ? request.user.sub : null;
}

/** Mutating teacher routes also need an approved workspace. */
export async function approvedOnly(request: FastifyRequest): Promise<void> {
  requireApproved(request);
}

/** Features that need an approved workspace (e.g. enrolling students) call this. */
export function requireApproved(request: FastifyRequest): void {
  if (request.tenant?.approvalStatus !== 'approved') {
    throw forbidden('INSTITUTE_NOT_APPROVED', 'This workspace is awaiting approval');
  }
}

/**
 * For routes about the student themself, across tuitions: accepts a profile token (signed in with no
 * tuition) or a student token (signed in inside a tuition), and sets request.personId from the token.
 */
export async function personGuard(request: FastifyRequest): Promise<void> {
  await authenticate(request);
  const { role, sub } = request.user;
  const db = request.server.db.platform;
  if (role === 'person') {
    const { rows } = await db.query("SELECT 1 FROM person WHERE id = $1 AND status = 'active'", [
      sub,
    ]);
    if (!rows[0]) throw unauthorized();
    request.personId = sub;
    return;
  }
  if (role === 'student') {
    const { rows } = await db.query<{ person_id: string | null }>(
      `SELECT person_id FROM app_user WHERE id = $1 AND role = 'student' AND status = 'active'`,
      [sub],
    );
    if (!rows[0]?.person_id) throw unauthorized();
    request.personId = rows[0].person_id;
    return;
  }
  throw forbidden();
}
