import { isoDate as date } from '../validation.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  currentSlabs,
  currentStudentCount,
  effectiveSlab,
  generatePlatformInvoices,
  peakActiveStudents,
  planName,
  restoreClearedWorkspaces,
  suspendOverdueWorkspaces,
  teachersAt,
  validateSlabs,
} from '../billing.js';
import { withTenant } from '../db/pool.js';
import { instituteToday } from '../fees.js';
import { badRequest, conflict, notFound } from '../errors.js';
import { adminOnly, approvedOnly, requireRole, tenantGuard } from '../guards.js';

// Money is in minor units (paise).
const money = z.number().int().min(0).max(1_000_000_000);
const idParams = z.object({ id: z.string().uuid() });

const slabsBody = z.object({
  slabs: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(40).default('Standard'),
        label: z.string().trim().max(30).default(''),
        maxTeachers: z.number().int().min(1).nullable().default(null),
        minStudents: z.number().int().min(1),
        maxStudents: z.number().int().min(1).nullable(),
        // null = a custom quote; each such workspace then needs its own price
        monthlyPrice: money.nullable(),
      }),
    )
    .min(1)
    .max(20),
});

interface InvoiceRow {
  id: string;
  institute_id: string;
  institute_name: string;
  institute_slug: string;
  period: string;
  active_student_count: number;
  slab_name: string | null;
  slab_label: string | null;
  slab_teachers: number | null;
  slab_min: number | null;
  slab_max: number | null;
  amount: number;
  status: 'due' | 'paid' | 'void';
  due_date: string;
  paid: number;
  overdue: boolean;
}

const INVOICE_SELECT = `
  SELECT p.id, p.institute_id, i.name AS institute_name, i.slug AS institute_slug, p.period::text,
         p.active_student_count, s.name AS slab_name, s.label AS slab_label, s.max_teachers AS slab_teachers, s.min_students AS slab_min, s.max_students AS slab_max,
         p.amount, p.status, p.due_date::text,
         coalesce((SELECT sum(pp.amount) FROM platform_payment pp WHERE pp.platform_invoice_id = p.id), 0)::bigint AS paid,
         (p.status = 'due' AND p.due_date < (now() AT TIME ZONE i.timezone)::date) AS overdue
    FROM platform_invoice p
    JOIN institute i ON i.id = p.institute_id
    LEFT JOIN billing_slab s ON s.id = p.slab_id`;

const presentInvoice = (r: InvoiceRow) => ({
  id: r.id,
  institute: { id: r.institute_id, name: r.institute_name, slug: r.institute_slug },
  period: r.period,
  activeStudents: r.active_student_count,
  slab:
    r.slab_min === null
      ? null
      : {
          name: r.slab_name!,
          label: r.slab_label ?? '',
          plan: planName({ name: r.slab_name!, label: r.slab_label ?? '' }),
          maxTeachers: r.slab_teachers,
          minStudents: r.slab_min,
          maxStudents: r.slab_max,
        },
  amount: r.amount,
  paid: r.paid,
  remaining: r.status === 'void' ? 0 : Math.max(0, r.amount - r.paid),
  status: r.status,
  dueDate: r.due_date,
  overdue: r.overdue,
});

/**
 * Billing the institutes: slabs, platform invoices and payments (super-admin), and the teacher's own
 * read-only billing page. Super-admin routes use the BYPASSRLS pool, so each is role-guarded.
 */
export async function platformBillingRoutes(app: FastifyInstance): Promise<void> {
  const admin = { preHandler: requireRole('platform') };
  const pool = app.db.platform;
  // The platform's own doings show on the Activity page, under the workspace they touched.
  const audit = (instituteId: string, action: string, after: Record<string, unknown>) =>
    pool.query(
      `INSERT INTO audit_log (institute_id, actor_id, entity, entity_id, action, after)
       VALUES ($1, NULL, 'institute', $1, $2, $3)`,
      [instituteId, action, JSON.stringify(after)],
    );

  // The plans and their prices, for the public landing page. No sign-in; nothing private in it.
  app.get('/public/plans', async () => ({
    plans: (await currentSlabs(pool)).map((p) => ({
      plan: planName(p),
      family: p.name,
      label: p.label,
      maxTeachers: p.maxTeachers,
      maxStudents: p.maxStudents,
      monthlyPrice: p.monthlyPrice,
    })),
  }));

  // ───────────── slabs ─────────────

  app.get('/platform/slabs', admin, async () => ({ slabs: await currentSlabs(pool) }));

  // Replaces the whole set. The old slabs are kept (closed) so past invoices still point at theirs.
  app.put('/platform/slabs', admin, async (request) => {
    const { slabs } = slabsBody.parse(request.body);
    const problem = validateSlabs(slabs);
    if (problem) throw badRequest('INVALID_SLABS', problem);

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        'UPDATE billing_slab SET active_to = current_date WHERE active_to IS NULL',
      );
      for (const s of slabs) {
        await client.query(
          `INSERT INTO billing_slab (name, label, max_teachers, min_students, max_students, monthly_price)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [s.name, s.label, s.maxTeachers, s.minStudents, s.maxStudents, s.monthlyPrice],
        );
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
    return { slabs: await currentSlabs(pool) };
  });

  // ───────────── per-workspace price ─────────────

  // A negotiated price and/or the plan chosen for one workspace. Null goes back to the plan price,
  // or to "pick the cheapest that fits".
  app.patch('/platform/institutes/:id/subscription', admin, async (request) => {
    const { id } = idParams.parse(request.params);
    const body = z
      .object({
        customPriceOverride: money.nullable().optional(),
        planName: z.string().trim().min(1).max(80).nullable().optional(),
      })
      .refine(
        (b) => b.customPriceOverride !== undefined || b.planName !== undefined,
        'Nothing to change',
      )
      .parse(request.body);
    if (body.planName && !(await currentSlabs(pool)).some((s) => planName(s) === body.planName)) {
      throw notFound('That plan does not exist');
    }
    const found = await pool.query(
      `INSERT INTO institute_subscription (institute_id) SELECT i.id FROM institute i WHERE i.id = $1
       ON CONFLICT (institute_id) DO NOTHING RETURNING institute_id`,
      [id],
    );
    const exists =
      found.rowCount ||
      (await pool.query('SELECT 1 FROM institute_subscription WHERE institute_id = $1', [id]))
        .rowCount;
    if (!exists) throw notFound('Workspace not found');
    if (body.customPriceOverride !== undefined) {
      await pool.query(
        'UPDATE institute_subscription SET custom_price_override = $2 WHERE institute_id = $1',
        [id, body.customPriceOverride],
      );
      await audit(id, 'platform.price', {
        by: request.user.sub,
        customPriceOverride: body.customPriceOverride,
      });
    }
    if (body.planName !== undefined) {
      await pool.query('UPDATE institute_subscription SET plan_name = $2 WHERE institute_id = $1', [
        id,
        body.planName,
      ]);
      await audit(id, 'platform.plan', { by: request.user.sub, planName: body.planName });
    }
    return { customPriceOverride: body.customPriceOverride, planName: body.planName };
  });

  // ───────────── invoices ─────────────

  app.get('/platform/invoices', admin, async (request) => {
    const q = z
      .object({
        status: z.enum(['due', 'paid', 'void', 'overdue']).optional(),
        instituteId: z.string().uuid().optional(),
        period: z
          .string()
          .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
          .optional(),
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(100).default(25),
      })
      .parse(request.query);
    const where = `WHERE ($1::text IS NULL OR p.status = $1
                           OR ($1 = 'overdue' AND p.status = 'due' AND p.due_date < (now() AT TIME ZONE i.timezone)::date))
                     AND ($2::uuid IS NULL OR p.institute_id = $2)
                     AND ($3::text IS NULL OR to_char(p.period, 'YYYY-MM') = $3)`;
    const filterStatus = q.status === 'overdue' ? 'overdue' : (q.status ?? null);
    const params = [filterStatus, q.instituteId ?? null, q.period ?? null];
    const total = await pool.query<{ n: number }>(
      `SELECT count(*) AS n FROM platform_invoice p JOIN institute i ON i.id = p.institute_id ${where}`,
      params,
    );
    const { rows } = await pool.query<InvoiceRow>(
      `${INVOICE_SELECT} ${where} ORDER BY p.period DESC, i.name LIMIT $4 OFFSET $5`,
      [...params, q.pageSize, (q.page - 1) * q.pageSize],
    );
    return {
      invoices: rows.map(presentInvoice),
      page: q.page,
      pageSize: q.pageSize,
      total: total.rows[0]!.n,
    };
  });

  app.get('/platform/billing/summary', admin, async () => {
    const { rows } = await pool.query<{
      outstanding: number;
      overdue_count: number;
      collected: number;
    }>(
      `SELECT
         coalesce((SELECT sum(p.amount) FROM platform_invoice p WHERE p.status = 'due'), 0)::bigint
           - coalesce((SELECT sum(pp.amount) FROM platform_payment pp
                        JOIN platform_invoice p ON p.id = pp.platform_invoice_id WHERE p.status = 'due'), 0)::bigint
           AS outstanding,
         (SELECT count(*) FROM platform_invoice p JOIN institute i ON i.id = p.institute_id
           WHERE p.status = 'due' AND p.due_date < (now() AT TIME ZONE i.timezone)::date) AS overdue_count,
         (SELECT coalesce(sum(amount), 0)::bigint FROM platform_payment
           WHERE date_trunc('month', received_on) = date_trunc('month', current_date)) AS collected`,
    );
    const r = rows[0]!;
    return {
      outstanding: r.outstanding,
      overdueInvoices: r.overdue_count,
      collectedThisMonth: r.collected,
    };
  });

  app.post('/platform/invoices/:id/payments', admin, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    const body = z
      .object({
        amount: money.min(1),
        method: z.enum(['bank', 'upi', 'cash', 'other']),
        reference: z.string().trim().max(100).optional(),
        receivedOn: date.optional(),
      })
      .parse(request.body);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // Lock first, read second (see loadInvoice in routes/fees.ts for why).
      await client.query('SELECT 1 FROM platform_invoice WHERE id = $1 FOR UPDATE', [id]);
      const found = await client.query<InvoiceRow>(`${INVOICE_SELECT} WHERE p.id = $1`, [id]);
      const inv = found.rows[0];
      if (!inv) throw notFound('Invoice not found');
      if (inv.status !== 'due')
        throw conflict('INVOICE_CLOSED', 'This invoice does not need a payment');
      if (body.amount > inv.amount - inv.paid) {
        throw conflict('AMOUNT_TOO_HIGH', 'That is more than is still owed on this invoice');
      }
      await client.query(
        `INSERT INTO platform_payment (platform_invoice_id, amount, method, reference, received_on)
         VALUES ($1, $2, $3, $4, coalesce($5::date, current_date))`,
        [id, body.amount, body.method, body.reference ?? null, body.receivedOn ?? null],
      );
      if (inv.paid + body.amount >= inv.amount) {
        await client.query("UPDATE platform_invoice SET status = 'paid' WHERE id = $1", [id]);
      }
      await client.query('COMMIT');
      await audit(inv.institute_id, 'platform.payment', {
        by: request.user.sub,
        amount: body.amount,
        method: body.method,
        period: inv.period,
      });
      // Paying the last overdue invoice makes an auto-suspended workspace writable again.
      const restored = await restoreClearedWorkspaces(pool, { instituteId: inv.institute_id });
      const fresh = await pool.query<InvoiceRow>(`${INVOICE_SELECT} WHERE p.id = $1`, [id]);
      return reply.code(201).send({
        invoice: presentInvoice(fresh.rows[0]!),
        workspaceRestored: restored.length > 0,
      });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  });

  app.post('/platform/invoices/:id/void', admin, async (request) => {
    const { id } = idParams.parse(request.params);
    const { reason } = z
      .object({ reason: z.string().trim().min(1, 'Give a reason').max(300) })
      .parse(request.body);
    // Locked like a payment is, so a payment arriving at the same moment cannot land on an invoice
    // that is being cancelled.
    const client = await pool.connect();
    let inv: InvoiceRow;
    try {
      await client.query('BEGIN');
      // Lock first, read second (see loadInvoice in routes/fees.ts for why).
      await client.query('SELECT 1 FROM platform_invoice WHERE id = $1 FOR UPDATE', [id]);
      const found = await client.query<InvoiceRow>(`${INVOICE_SELECT} WHERE p.id = $1`, [id]);
      const row = found.rows[0];
      if (!row) throw notFound('Invoice not found');
      if (row.status === 'void') throw conflict('ALREADY_VOID', 'This invoice is already void');
      if (row.paid > 0)
        throw conflict('HAS_PAYMENTS', 'Payments were already recorded on this invoice');
      await client.query("UPDATE platform_invoice SET status = 'void' WHERE id = $1", [id]);
      await client.query('COMMIT');
      inv = row;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
    await audit(inv.institute_id, 'platform.void', {
      by: request.user.sub,
      reason,
      period: inv.period,
    });
    await restoreClearedWorkspaces(pool, { instituteId: inv.institute_id });
    const fresh = await pool.query<InvoiceRow>(`${INVOICE_SELECT} WHERE p.id = $1`, [id]);
    return { invoice: presentInvoice(fresh.rows[0]!) };
  });

  // Runs the monthly billing now, instead of waiting for the hourly job.
  app.post('/platform/billing/run', admin, async (request) => {
    const { asOf } = z.object({ asOf: date.optional() }).parse(request.body ?? {});
    const generated = await generatePlatformInvoices(pool, { asOf });
    const suspended = await suspendOverdueWorkspaces(pool, asOf);
    const restored = await restoreClearedWorkspaces(pool, { asOf });
    return {
      invoicesCreated: generated.created,
      needPrice: generated.needsPrice,
      workspacesSuspended: suspended.length,
      workspacesRestored: restored.length,
    };
  });

  // ───────────── the teacher's own billing page ─────────────

  app.get('/institute/billing', { preHandler: [tenantGuard, adminOnly] }, async (request) => {
    const tenantId = request.tenant!.id;
    return withTenant(app.db.app, tenantId, async (c) => {
      const inst = await c.query<{
        status: string;
        suspended_reason: string | null;
        today: string;
        month_start: string;
        first_billable: string;
      }>(
        `SELECT i.status, i.suspended_reason, t.today::text, date_trunc('month', t.today)::date::text AS month_start,
                (date_trunc('month', i.created_at AT TIME ZONE i.timezone) + interval '1 month')::date::text AS first_billable
           FROM institute i
           CROSS JOIN LATERAL (SELECT (now() AT TIME ZONE i.timezone)::date AS today) t
          WHERE i.id = $1`,
        [tenantId],
      );
      const i = inst.rows[0]!;
      const sub = await c.query<{ custom_price_override: number | null; plan_name: string | null }>(
        'SELECT custom_price_override, plan_name FROM institute_subscription WHERE institute_id = $1',
        [tenantId],
      );
      const custom = sub.rows[0]?.custom_price_override ?? null;
      const chosenPlan = sub.rows[0]?.plan_name ?? null;
      const slabs = await currentSlabs(c);
      const currentStudents = await currentStudentCount(c, tenantId);
      const students = await peakActiveStudents(c, tenantId, i.month_start, i.today);
      const teachers = await teachersAt(c, tenantId, i.today);
      const slab = students > 0 ? effectiveSlab(slabs, chosenPlan, students, teachers) : undefined;
      const invoices = await c.query<{
        period: string;
        active_student_count: number;
        amount: number;
        status: string;
        due_date: string;
        overdue: boolean;
      }>(
        `SELECT period::text, active_student_count, amount, status, due_date::text,
                (status = 'due' AND due_date < $1::date) AS overdue
           FROM platform_invoice ORDER BY period DESC LIMIT 24`,
        [i.today],
      );
      return {
        billingStartsOn: i.first_billable,
        chosenPlan,
        usage: { students: currentStudents, teachers },
        plans: slabs.map((p) => ({
          plan: planName(p),
          family: p.name,
          label: p.label,
          maxTeachers: p.maxTeachers,
          maxStudents: p.maxStudents,
          monthlyPrice: p.monthlyPrice,
          fits:
            (p.maxStudents === null || currentStudents <= p.maxStudents) &&
            (p.maxTeachers === null || teachers <= p.maxTeachers),
        })),
        thisMonth: {
          activeStudents: students,
          teachers,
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
          // What this month will cost if it ended now; null for a custom quote with no price yet.
          estimatedAmount: students === 0 ? 0 : (custom ?? slab?.monthlyPrice ?? null),
          customPrice: custom,
          billed: i.today >= i.first_billable,
        },
        invoices: invoices.rows.map((r) => ({
          period: r.period,
          activeStudents: r.active_student_count,
          amount: r.amount,
          status: r.status,
          dueDate: r.due_date,
          overdue: r.overdue,
        })),
        readOnly:
          i.status === 'suspended' ? { reason: i.suspended_reason as 'manual' | 'overdue' } : null,
      };
    });
  });

  // The tuition's admin picks the plan to be billed on. It must fit who they have today.
  app.post(
    '/institute/billing/plan',
    { preHandler: [tenantGuard, adminOnly, approvedOnly] },
    async (request) => {
      const { planName: wanted } = z
        .object({ planName: z.string().trim().min(1).max(80) })
        .parse(request.body);
      const tenantId = request.tenant!.id;
      const slab = (await currentSlabs(pool)).find((p) => planName(p) === wanted);
      if (!slab) throw notFound('That plan does not exist');
      const usage = await withTenant(app.db.app, tenantId, async (c) => ({
        students: await currentStudentCount(c, tenantId),
        teachers: await teachersAt(c, tenantId, await instituteToday(c, tenantId)),
      }));
      if (
        (slab.maxStudents !== null && usage.students > slab.maxStudents) ||
        (slab.maxTeachers !== null && usage.teachers > slab.maxTeachers)
      ) {
        throw conflict(
          'PLAN_TOO_SMALL',
          `You have ${usage.students} students and ${usage.teachers} teacher${usage.teachers === 1 ? '' : 's'}, which is more than ${wanted} allows.`,
        );
      }
      await pool.query(
        `INSERT INTO institute_subscription (institute_id, plan_name) VALUES ($1, $2)
         ON CONFLICT (institute_id) DO UPDATE SET plan_name = EXCLUDED.plan_name`,
        [tenantId, wanted],
      );
      await audit(tenantId, 'platform.plan', { chosenBy: request.user.sub, planName: wanted });
      return { chosenPlan: wanted };
    },
  );
}
