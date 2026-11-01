import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentSlabs, pickSlab } from '../billing.js';
import { notFound, unauthorized } from '../errors.js';
import { requireRole } from '../guards.js';
import { verifyAgainstDummy, verifyPassword } from '../security.js';

const loginBody = z.object({ email: z.string().email(), password: z.string().min(1).max(128) });
const idParams = z.object({ id: z.string().uuid() });

// What each action changes on the institute row. These fragments are fixed here, never built from
// the request. Suspending by hand is remembered as 'manual', so a payment never lifts it.
const ACTIONS = {
  approve: { set: "approval_status = 'approved'", changed: { approvalStatus: 'approved' } },
  reject: { set: "approval_status = 'rejected'", changed: { approvalStatus: 'rejected' } },
  suspend: {
    set: "status = 'suspended', suspended_reason = 'manual'",
    changed: { status: 'suspended', suspendedReason: 'manual' },
  },
  reactivate: {
    set: "status = 'active', suspended_reason = NULL",
    changed: { status: 'active', suspendedReason: null },
  },
} as const;

/** Super-admin realm. Uses the BYPASSRLS pool, so every route here must be role-guarded. */
export async function platformRoutes(app: FastifyInstance): Promise<void> {
  const limit = {
    config: { rateLimit: { max: app.config.AUTH_RATE_LIMIT_MAX, timeWindow: '1 minute' } },
  };

  app.post('/platform/auth/login', limit, async (request) => {
    const body = loginBody.parse(request.body);
    const { rows } = await app.db.platform.query<{
      id: string;
      name: string;
      email: string;
      password_hash: string;
    }>('SELECT id, name, email, password_hash FROM platform_admin WHERE lower(email) = lower($1)', [
      body.email,
    ]);
    const admin = rows[0];
    const ok = admin
      ? await verifyPassword(admin.password_hash, body.password)
      : await verifyAgainstDummy(body.password);
    if (!admin || !ok) throw unauthorized('Invalid email or password');
    const accessToken = app.jwt.sign({ sub: admin.id, role: 'platform' }, { expiresIn: '8h' });
    return { accessToken, admin: { id: admin.id, name: admin.name, email: admin.email } };
  });

  app.get('/platform/institutes', { preHandler: requireRole('platform') }, async (request) => {
    const { status } = z
      .object({ status: z.enum(['pending', 'approved', 'rejected']).optional() })
      .parse(request.query);
    const { rows } = await app.db.platform.query<{
      activeStudents: number;
      customPrice: number | null;
    }>(
      `SELECT i.id, i.name, i.slug, i.subject, i.approval_status AS "approvalStatus",
              i.status, i.suspended_reason AS "suspendedReason", i.created_at AS "createdAt",
              i.fees_handled_by AS "feesHandledBy",
              (SELECT count(*)::int FROM app_user u WHERE u.institute_id = i.id AND u.role = 'student') AS students,
              (SELECT count(*)::int FROM batch b WHERE b.institute_id = i.id) AS batches,
              (SELECT count(DISTINCT e.student_id)::int FROM enrollment e
                WHERE e.institute_id = i.id AND e.status = 'active') AS "activeStudents",
              sub.custom_price_override AS "customPrice"
         FROM institute i
         LEFT JOIN institute_subscription sub ON sub.institute_id = i.id
        WHERE ($1::text IS NULL OR i.approval_status = $1)
        ORDER BY i.created_at DESC`,
      [status ?? null],
    );
    // A workspace "needs a price" when its slab is a custom quote and no custom price is set.
    const slabs = await currentSlabs(app.db.platform);
    return {
      institutes: rows.map((r) => {
        const slab = pickSlab(slabs, r.activeStudents);
        return {
          ...r,
          slab: slab ? { minStudents: slab.minStudents, maxStudents: slab.maxStudents } : null,
          needsPrice: r.activeStudents > 0 && slab?.monthlyPrice === null && r.customPrice === null,
        };
      }),
    };
  });

  // Who handles fees in this workspace: its admin or its teachers. Chosen when the workspace is set up.
  app.post(
    '/platform/institutes/:id/fees-handler',
    { preHandler: requireRole('platform') },
    async (request) => {
      const { id } = idParams.parse(request.params);
      const { handledBy } = z.object({ handledBy: z.enum(['admin', 'teacher']) }).parse(request.body);
      const { rows } = await app.db.platform.query(
        'UPDATE institute SET fees_handled_by = $2 WHERE id = $1 RETURNING id, fees_handled_by AS "feesHandledBy"',
        [id, handledBy],
      );
      if (!rows[0]) throw notFound('Workspace not found');
      await app.db.platform.query(
        `INSERT INTO audit_log (institute_id, actor_id, entity, entity_id, action, after)
         VALUES ($1, NULL, 'institute', $1, 'platform.fees_handler', $2)`,
        [id, JSON.stringify({ by: request.user.sub, handledBy })],
      );
      return { institute: rows[0] };
    },
  );

  for (const [action, { set, changed }] of Object.entries(ACTIONS)) {
    app.post(
      `/platform/institutes/:id/${action}`,
      { preHandler: requireRole('platform') },
      async (request) => {
        const { id } = idParams.parse(request.params);
        // Approving can also say who handles fees (admin by default).
        const { feesHandledBy } = z
          .object({ feesHandledBy: z.enum(['admin', 'teacher']).optional() })
          .parse(request.body ?? {});
        if (action === 'approve' && feesHandledBy) {
          await app.db.platform.query('UPDATE institute SET fees_handled_by = $2 WHERE id = $1', [id, feesHandledBy]);
        }
        const { rows } = await app.db.platform.query(
          `UPDATE institute SET ${set} WHERE id = $1
           RETURNING id, slug, approval_status AS "approvalStatus", status,
                     suspended_reason AS "suspendedReason"`,
          [id],
        );
        if (!rows[0]) throw notFound('Workspace not found');
        await app.db.platform.query(
          `INSERT INTO audit_log (institute_id, actor_id, entity, entity_id, action, after)
           VALUES ($1, NULL, 'institute', $1, $2, $3)`,
          [id, `platform.${action}`, JSON.stringify({ by: request.user.sub, ...changed })],
        );
        return { institute: rows[0] };
      },
    );
  }
}
