import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentSlabs, effectiveSlab, planName } from '../billing.js';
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

  // One row per workspace with what the console needs: size, owner, price and what it owes.
  async function listInstitutes(status?: string) {
    const { rows } = await app.db.platform.query<{
      id: string;
      name: string;
      slug: string;
      subject: string | null;
      approvalStatus: 'pending' | 'approved' | 'rejected';
      status: 'active' | 'suspended';
      suspendedReason: 'manual' | 'overdue' | null;
      createdAt: Date;
      feesHandledBy: 'admin' | 'teacher';
      students: number;
      teachers: number;
      batches: number;
      activeStudents: number;
      customPrice: number | null;
      planName: string | null;
      ownerName: string | null;
      ownerEmail: string | null;
      owes: string;
      overdueDays: number | null;
    }>(
      `SELECT i.id, i.name, i.slug, i.subject, i.approval_status AS "approvalStatus",
              i.status, i.suspended_reason AS "suspendedReason", i.created_at AS "createdAt",
              i.fees_handled_by AS "feesHandledBy",
              (SELECT count(*)::int FROM app_user u WHERE u.institute_id = i.id AND u.role = 'student') AS students,
              (SELECT count(*)::int FROM app_user u WHERE u.institute_id = i.id AND u.status = 'active'
                  AND (u.role = 'teacher' OR (u.role = 'admin' AND u.also_teaches))) AS teachers,
              (SELECT count(*)::int FROM batch b WHERE b.institute_id = i.id) AS batches,
              (SELECT count(DISTINCT e.student_id)::int FROM enrollment e JOIN batch b ON b.id = e.batch_id
                WHERE e.institute_id = i.id AND e.status = 'active' AND b.status = 'active') AS "activeStudents",
              sub.custom_price_override AS "customPrice", sub.plan_name AS "planName",
              (SELECT u.full_name FROM app_user u WHERE u.institute_id = i.id AND u.role = 'admin'
                ORDER BY u.created_at LIMIT 1) AS "ownerName",
              (SELECT u.email FROM app_user u WHERE u.institute_id = i.id AND u.role = 'admin'
                ORDER BY u.created_at LIMIT 1) AS "ownerEmail",
              (SELECT coalesce(sum(p.amount - (SELECT coalesce(sum(x.amount), 0) FROM platform_payment x
                                                WHERE x.platform_invoice_id = p.id)), 0)::bigint
                 FROM platform_invoice p WHERE p.institute_id = i.id AND p.status = 'due') AS owes,
              (SELECT max((now() AT TIME ZONE i.timezone)::date - p.due_date)::int FROM platform_invoice p
                WHERE p.institute_id = i.id AND p.status = 'due'
                  AND p.due_date < (now() AT TIME ZONE i.timezone)::date) AS "overdueDays"
         FROM institute i
         LEFT JOIN institute_subscription sub ON sub.institute_id = i.id
        WHERE ($1::text IS NULL OR i.approval_status = $1)
        ORDER BY i.created_at DESC`,
      [status ?? null],
    );
    // A workspace "needs a price" when its slab is a custom quote and no custom price is set.
    const slabs = await currentSlabs(app.db.platform);
    return rows.map((r) => {
      const slab = effectiveSlab(slabs, r.planName, r.activeStudents, Math.max(1, r.teachers));
      const monthly = r.customPrice ?? slab?.monthlyPrice ?? null;
      return {
        ...r,
        owes: Number(r.owes),
        slab: slab
          ? {
              name: slab.name,
              label: slab.label,
              plan: planName(slab),
              maxTeachers: slab.maxTeachers,
              minStudents: slab.minStudents,
              maxStudents: slab.maxStudents,
            }
          : null,
        // Chose a plan that is now too small for them.
        overLimit:
          !!r.planName &&
          !!slab &&
          planName(slab) === r.planName &&
          ((slab.maxStudents !== null && r.activeStudents > slab.maxStudents) ||
            (slab.maxTeachers !== null && r.teachers > slab.maxTeachers)),
        monthlyPrice: monthly,
        // Bigger than every plan, or on a plan with no price: it needs a price set by hand.
        needsPrice: r.activeStudents > 0 && monthly === null,
      };
    });
  }

  app.get('/platform/institutes', { preHandler: requireRole('platform') }, async (request) => {
    const { status } = z
      .object({ status: z.enum(['pending', 'approved', 'rejected']).optional() })
      .parse(request.query);
    return { institutes: await listInstitutes(status) };
  });

  // Home of the console: totals, approvals waiting, and what needs a look.
  app.get('/platform/dashboard', { preHandler: requireRole('platform') }, async () => {
    const all = await listInstitutes();
    const approved = all.filter((r) => r.approvalStatus === 'approved');
    const money = await app.db.platform.query<{
      collected: string;
      overdue: string;
      overdue_count: number;
    }>(
      `SELECT (SELECT coalesce(sum(amount), 0) FROM platform_payment
                WHERE date_trunc('month', received_on) = date_trunc('month', current_date))::bigint AS collected,
              (SELECT coalesce(sum(p.amount - (SELECT coalesce(sum(x.amount), 0) FROM platform_payment x
                                                WHERE x.platform_invoice_id = p.id)), 0)
                 FROM platform_invoice p JOIN institute i ON i.id = p.institute_id
                WHERE p.status = 'due' AND p.due_date < (now() AT TIME ZONE i.timezone)::date)::bigint AS overdue,
              (SELECT count(*)::int FROM platform_invoice p JOIN institute i ON i.id = p.institute_id
                WHERE p.status = 'due' AND p.due_date < (now() AT TIME ZONE i.timezone)::date) AS overdue_count`,
    );
    const m = money.rows[0]!;
    const attention = approved
      .flatMap((r) => {
        const base = { id: r.id, name: r.name, slug: r.slug };
        const out: { id: string; name: string; slug: string; kind: string; days?: number }[] = [];
        if (r.overdueDays) out.push({ ...base, kind: 'overdue', days: r.overdueDays });
        if (r.needsPrice) out.push({ ...base, kind: 'needs_price' });
        if (r.overLimit) out.push({ ...base, kind: 'over_limit' });
        if (r.status === 'suspended') {
          out.push({
            ...base,
            kind: r.suspendedReason === 'overdue' ? 'read_only_unpaid' : 'suspended',
          });
        }
        return out;
      })
      .sort((a, b) => (b.days ?? 0) - (a.days ?? 0));
    return {
      totals: {
        tuitions: approved.length,
        students: approved.reduce((n, r) => n + r.activeStudents, 0),
        collectedThisMonth: Number(m.collected),
        overdueAmount: Number(m.overdue),
        overdueInvoices: m.overdue_count,
      },
      pending: all
        .filter((r) => r.approvalStatus === 'pending')
        .map((r) => ({
          id: r.id,
          name: r.name,
          slug: r.slug,
          createdAt: r.createdAt,
          ownerName: r.ownerName,
          ownerEmail: r.ownerEmail,
        })),
      attention,
    };
  });

  // One workspace: who owns it, how big it is, what it pays, its bills and recent activity.
  app.get('/platform/institutes/:id', { preHandler: requireRole('platform') }, async (request) => {
    const { id } = idParams.parse(request.params);
    const row = (await listInstitutes()).find((r) => r.id === id);
    if (!row) throw notFound('Workspace not found');
    const extra = await app.db.platform.query<{
      contactPhone: string | null;
      ownerPhone: string | null;
    }>(
      `SELECT i.contact_phone AS "contactPhone",
              (SELECT u.phone FROM app_user u WHERE u.institute_id = i.id AND u.role = 'admin'
                ORDER BY u.created_at LIMIT 1) AS "ownerPhone"
         FROM institute i WHERE i.id = $1`,
      [id],
    );
    const invoices = await app.db.platform.query(
      `SELECT p.id, p.period::text, p.active_student_count AS students, p.amount, p.status, p.due_date::text AS "dueDate",
              coalesce((SELECT sum(x.amount) FROM platform_payment x WHERE x.platform_invoice_id = p.id), 0)::bigint AS paid,
              (p.status = 'due' AND p.due_date < (now() AT TIME ZONE i.timezone)::date) AS overdue
         FROM platform_invoice p JOIN institute i ON i.id = p.institute_id
        WHERE p.institute_id = $1 ORDER BY p.period DESC LIMIT 12`,
      [id],
    );
    const activity = await app.db.platform.query(
      `SELECT a.id, a.created_at AS "createdAt", a.action, a.after, pa.name AS "by"
         FROM audit_log a LEFT JOIN platform_admin pa ON pa.id::text = a.after->>'by'
        WHERE a.institute_id = $1 AND a.action LIKE 'platform.%' ORDER BY a.created_at DESC LIMIT 10`,
      [id],
    );
    return {
      institute: { ...row, ...extra.rows[0] },
      invoices: invoices.rows.map((r) => ({
        ...r,
        amount: Number(r.amount),
        paid: Number(r.paid),
      })),
      activity: activity.rows,
    };
  });

  // What the platform's people did: approvals, suspensions, prices, payments, cancelled bills.
  app.get('/platform/activity', { preHandler: requireRole('platform') }, async (request) => {
    const q = z
      .object({
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(100).default(30),
      })
      .parse(request.query);
    const total = await app.db.platform.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM audit_log WHERE action LIKE 'platform.%'",
    );
    const { rows } = await app.db.platform.query(
      `SELECT a.id, a.created_at AS "createdAt", a.action, a.after, pa.name AS "by",
              i.id AS "instituteId", i.name AS "instituteName", i.slug AS "instituteSlug"
         FROM audit_log a
         JOIN institute i ON i.id = a.institute_id
         LEFT JOIN platform_admin pa ON pa.id::text = a.after->>'by'
        WHERE a.action LIKE 'platform.%'
        ORDER BY a.created_at DESC LIMIT $1 OFFSET $2`,
      [q.pageSize, (q.page - 1) * q.pageSize],
    );
    return { activity: rows, page: q.page, pageSize: q.pageSize, total: total.rows[0]!.n };
  });

  // Who handles fees in this workspace: its admin or its teachers. Chosen when the workspace is set up.
  app.post(
    '/platform/institutes/:id/fees-handler',
    { preHandler: requireRole('platform') },
    async (request) => {
      const { id } = idParams.parse(request.params);
      const { handledBy } = z
        .object({ handledBy: z.enum(['admin', 'teacher']) })
        .parse(request.body);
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
          await app.db.platform.query('UPDATE institute SET fees_handled_by = $2 WHERE id = $1', [
            id,
            feesHandledBy,
          ]);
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
