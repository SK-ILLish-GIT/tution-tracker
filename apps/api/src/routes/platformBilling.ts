import { isoDate as date } from '../validation.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  currentSlabs,
  generatePlatformInvoices,
  peakActiveStudents,
  pickSlab,
  restoreClearedWorkspaces,
  suspendOverdueWorkspaces,
  validateSlabs,
} from '../billing.js';
import { withTenant } from '../db/pool.js';
import { badRequest, conflict, notFound } from '../errors.js';
import { requireRole, teacherOnly, tenantGuard } from '../guards.js';

// Money is in minor units (paise).
const money = z.number().int().min(0).max(1_000_000_000);
const idParams = z.object({ id: z.string().uuid() });

const slabsBody = z.object({
  slabs: z
    .array(
      z.object({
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
         p.active_student_count, s.min_students AS slab_min, s.max_students AS slab_max,
         p.amount, p.status, p.due_date::text,
         coalesce((SELECT sum(pp.amount) FROM platform_payment pp WHERE pp.platform_invoice_id = p.id), 0)::bigint AS paid,
         (p.status = 'due' AND p.due_date < current_date) AS overdue
    FROM platform_invoice p
    JOIN institute i ON i.id = p.institute_id
    LEFT JOIN billing_slab s ON s.id = p.slab_id`;

const presentInvoice = (r: InvoiceRow) => ({
  id: r.id,
  institute: { id: r.institute_id, name: r.institute_name, slug: r.institute_slug },
  period: r.period,
  activeStudents: r.active_student_count,
  slab: r.slab_min === null ? null : { minStudents: r.slab_min, maxStudents: r.slab_max },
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
          `INSERT INTO billing_slab (min_students, max_students, monthly_price) VALUES ($1, $2, $3)`,
          [s.minStudents, s.maxStudents, s.monthlyPrice],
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

  // A negotiated price for one workspace, or null to go back to the slab price.
  app.patch('/platform/institutes/:id/subscription', admin, async (request) => {
    const { id } = idParams.parse(request.params);
    const { customPriceOverride } = z
      .object({ customPriceOverride: money.nullable() })
      .parse(request.body);
    const res = await pool.query(
      `INSERT INTO institute_subscription (institute_id, custom_price_override)
       SELECT i.id, $2 FROM institute i WHERE i.id = $1
       ON CONFLICT (institute_id) DO UPDATE SET custom_price_override = EXCLUDED.custom_price_override
       RETURNING institute_id`,
      [id, customPriceOverride],
    );
    if (!res.rowCount) throw notFound('Workspace not found');
    return { customPriceOverride };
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
                           OR ($1 = 'overdue' AND p.status = 'due' AND p.due_date < current_date))
                     AND ($2::uuid IS NULL OR p.institute_id = $2)
                     AND ($3::text IS NULL OR to_char(p.period, 'YYYY-MM') = $3)`;
    const filterStatus = q.status === 'overdue' ? 'overdue' : (q.status ?? null);
    const params = [filterStatus, q.instituteId ?? null, q.period ?? null];
    const total = await pool.query<{ n: number }>(
      `SELECT count(*) AS n FROM platform_invoice p ${where}`,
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
         (SELECT count(*) FROM platform_invoice WHERE status = 'due' AND due_date < current_date) AS overdue_count,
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
    z.object({ reason: z.string().trim().min(1, 'Give a reason').max(300) }).parse(request.body);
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

  app.get('/institute/billing', { preHandler: [tenantGuard, teacherOnly] }, async (request) => {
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
      const sub = await c.query<{ custom_price_override: number | null }>(
        'SELECT custom_price_override FROM institute_subscription WHERE institute_id = $1',
        [tenantId],
      );
      const custom = sub.rows[0]?.custom_price_override ?? null;
      const students = await peakActiveStudents(c, tenantId, i.month_start, i.today);
      const slab = students > 0 ? pickSlab(await currentSlabs(c), students) : undefined;
      const invoices = await c.query<{
        period: string;
        active_student_count: number;
        amount: number;
        status: string;
        due_date: string;
        overdue: boolean;
      }>(
        `SELECT period::text, active_student_count, amount, status, due_date::text,
                (status = 'due' AND due_date < current_date) AS overdue
           FROM platform_invoice ORDER BY period DESC LIMIT 24`,
      );
      return {
        billingStartsOn: i.first_billable,
        thisMonth: {
          activeStudents: students,
          slab: slab ? { minStudents: slab.minStudents, maxStudents: slab.maxStudents } : null,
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
}
