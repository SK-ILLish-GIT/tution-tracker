import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { audit, isUniqueViolation, withTenant } from './db/pool.js';
import { badRequest, conflict, forbidden } from './errors.js';
import { adminIds, notify } from './notify.js';
import type { PersonRecord } from './people.js';

export interface JoinTarget {
  id: string;
  slug: string;
  name: string;
  timezone: string;
  approval_status: string;
  status: string;
  closed_at: Date | null;
  join_requires_approval: boolean;
}

export const JOIN_TARGET_SQL = `SELECT id, slug, name, timezone, approval_status, status, closed_at, join_requires_approval
                                  FROM institute`;

/** Whether a tuition can take on new students at all. */
export function assertJoinable(t: JoinTarget): void {
  if (t.approval_status !== 'approved' || t.closed_at) {
    throw badRequest('INSTITUTE_UNAVAILABLE', 'This tuition is not accepting new students');
  }
  if (t.status === 'suspended') throw forbidden('INSTITUTE_READ_ONLY', 'This tuition is read-only');
}

/**
 * Makes the person a student of the tuition (their membership), inside the caller's tenant transaction.
 * Their sign-in and personal details are copied from the profile.
 */
export async function createMembership(
  c: pg.PoolClient,
  instituteId: string,
  person: PersonRecord,
  how: 'join' | 'approved',
): Promise<{ id: string; role: 'student'; email: string; full_name: string }> {
  const { rows } = await c.query<{ id: string; role: 'student'; email: string; full_name: string }>(
    `INSERT INTO app_user
       (institute_id, role, email, password_hash, full_name, phone, guardian_name, guardian_phone, person_id)
     VALUES ($1, 'student', $2, $3, $4, $5, $6, $7, $8)
     RETURNING id, role, email, full_name`,
    [
      instituteId,
      person.email.toLowerCase(),
      person.password_hash,
      person.full_name,
      person.phone,
      person.guardian_name,
      person.guardian_phone,
      person.id,
    ],
  );
  const created = rows[0]!;
  await audit(c, {
    instituteId,
    actorId: created.id,
    entity: 'app_user',
    entityId: created.id,
    action: how === 'approved' ? 'student.approved' : 'student.signup',
  });
  if (how === 'join') {
    await notify(c, {
      instituteId,
      userIds: await adminIds(c),
      type: 'student.signup',
      title: 'New student signed up',
      body: `${person.full_name} joined. Add them to a batch from the batch page.`,
      link: '/students',
    });
  }
  return created;
}

export type JoinResult =
  | { status: 'member'; user: { id: string; role: 'student'; email: string; full_name: string } }
  | { status: 'pending'; requestId: string };

/**
 * A person asks to join a tuition. With approval switched off they become a student at once;
 * otherwise a request goes to the teacher. Asking twice is harmless.
 */
export async function requestToJoin(
  app: FastifyInstance,
  tuition: JoinTarget,
  person: PersonRecord,
): Promise<JoinResult> {
  assertJoinable(tuition);
  const platform = app.db.platform;
  const existing = await platform.query<{ id: string; status: string }>(
    'SELECT id, status FROM app_user WHERE institute_id = $1 AND person_id = $2',
    [tuition.id, person.id],
  );
  if (existing.rows[0]) {
    if (existing.rows[0].status !== 'active') {
      throw forbidden('ACCOUNT_OFF', 'Your teacher has turned off your account in this tuition');
    }
    throw conflict('ALREADY_MEMBER', 'You are already in this tuition');
  }

  if (!tuition.join_requires_approval) {
    try {
      const user = await withTenant(app.db.app, tuition.id, (c) =>
        createMembership(c, tuition.id, person, 'join'),
      );
      return { status: 'member', user };
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw conflict(
          'EMAIL_TAKEN',
          'A different account with this email is already in that tuition',
        );
      }
      throw err;
    }
  }

  const pending = await platform.query<{ id: string }>(
    "SELECT id FROM join_request WHERE institute_id = $1 AND person_id = $2 AND status = 'pending'",
    [tuition.id, person.id],
  );
  if (pending.rows[0]) return { status: 'pending', requestId: pending.rows[0].id };

  const made = await platform.query<{ id: string }>(
    'INSERT INTO join_request (institute_id, person_id) VALUES ($1, $2) RETURNING id',
    [tuition.id, person.id],
  );
  await withTenant(app.db.app, tuition.id, async (c) => {
    await notify(c, {
      instituteId: tuition.id,
      userIds: await adminIds(c),
      type: 'join.request',
      title: 'A student wants to join',
      body: `${person.full_name} asked to join. Approve or decline from Not in a batch yet.`,
      link: '/batches/unassigned',
    });
  });
  return { status: 'pending', requestId: made.rows[0]!.id };
}
