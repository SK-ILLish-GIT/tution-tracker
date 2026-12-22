import { isoDate as date } from '../validation.js';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { audit, isUniqueViolation, withTenant } from '../db/pool.js';
import { badRequest, conflict, forbidden, notFound } from '../errors.js';
import { approvedOnly, feeWriterOnly, ownerScope, staffOnly, tenantGuard } from '../guards.js';
import { assertInvoice } from '../scope.js';
import { allocatePayment, instituteToday, recomputeInvoice } from '../fees.js';
import { rupees, sendCsv } from '../csv.js';
import { adminIds, formatRupees, notify } from '../notify.js';

// Money is in minor units (paise).
const money = z.number().int().min(1).max(100_000_000);
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM');
const idParams = z.object({ id: z.string().uuid() });
const methods = z.enum(['cash', 'upi', 'bank', 'other']);

const claimBody = z.object({
  amount: money,
  method: methods,
  reference: z.string().trim().max(100).optional(),
  note: z.string().trim().max(300).optional(),
  paidOn: date,
});

// What is owed on an invoice and whether it is late, computed the same way everywhere.
const INVOICE_SELECT = `
  SELECT inv.id, inv.kind, inv.period, inv.amount_due, inv.due_date, inv.status, inv.created_at,
         e.id AS enrollment_id, e.status AS enrollment_status,
         u.id AS student_id, u.full_name AS student_name, u.phone AS student_phone,
         b.id AS batch_id, b.name AS batch_name,
         coalesce((SELECT sum(p.amount) FROM payment p WHERE p.invoice_id = inv.id), 0)::bigint AS paid,
         inv.due_date - (now() AT TIME ZONE i.timezone)::date AS days_until_due,
         (inv.due_date < (now() AT TIME ZONE i.timezone)::date
            AND inv.status IN ('due', 'partially_paid', 'pending_approval')) AS overdue
    FROM invoice inv
    JOIN enrollment e ON e.id = inv.enrollment_id
    JOIN app_user u ON u.id = e.student_id
    JOIN batch b ON b.id = e.batch_id
    JOIN institute i ON i.id = inv.institute_id`;

interface InvoiceRow {
  id: string;
  kind: 'monthly' | 'admission';
  period: string | null;
  amount_due: number;
  due_date: string;
  status: string;
  enrollment_id: string;
  enrollment_status: string;
  student_id: string;
  student_name: string;
  student_phone: string | null;
  batch_id: string;
  batch_name: string;
  paid: number;
  days_until_due: number;
  overdue: boolean;
}

const presentInvoice = (r: InvoiceRow) => ({
  id: r.id,
  kind: r.kind,
  period: r.period,
  amountDue: r.amount_due,
  paid: r.paid,
  remaining: r.status === 'void' ? 0 : Math.max(0, r.amount_due - r.paid),
  dueDate: r.due_date,
  daysUntilDue: r.days_until_due,
  status: r.status,
  overdue: r.overdue,
  enrollmentId: r.enrollment_id,
  student: { id: r.student_id, fullName: r.student_name, phone: r.student_phone },
  batch: { id: r.batch_id, name: r.batch_name },
});

interface ClaimRow {
  id: string;
  invoice_id: string;
  student_id: string;
  claimed_amount: number;
  amount: number | null;
  method: string;
  reference: string | null;
  note: string | null;
  paid_on: string;
  status: 'pending' | 'accepted' | 'rejected' | 'withdrawn';
  reject_reason: string | null;
  decided_at: Date | null;
  created_at: Date;
}

const presentClaim = (c: ClaimRow) => ({
  id: c.id,
  invoiceId: c.invoice_id,
  claimedAmount: c.claimed_amount,
  acceptedAmount: c.amount,
  method: c.method,
  reference: c.reference,
  note: c.note,
  paidOn: c.paid_on,
  status: c.status,
  rejectReason: c.reject_reason,
  decidedAt: c.decided_at,
  createdAt: c.created_at,
});

function invoiceTitle(inv: Pick<InvoiceRow, 'kind' | 'period'>): string {
  if (inv.kind === 'admission' || !inv.period) return 'Admission fee';
  const month = new Date(`${inv.period.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  return `Fee for ${month}`;
}

/**
 * Locks a payment request for a decision. The invoice is locked first and the request second, in
 * every code path (voiding does the same), so two staff actions on one invoice wait for each other
 * instead of deadlocking, and a payment can never be recorded on an invoice being cancelled.
 */
async function lockClaim(c: pg.PoolClient, id: string): Promise<ClaimRow | undefined> {
  const peek = await c.query<{ invoice_id: string }>(
    'SELECT invoice_id FROM payment_claim WHERE id = $1',
    [id],
  );
  if (!peek.rows[0]) return undefined;
  await c.query('SELECT 1 FROM invoice WHERE id = $1 FOR UPDATE', [peek.rows[0].invoice_id]);
  const { rows } = await c.query<ClaimRow>('SELECT * FROM payment_claim WHERE id = $1 FOR UPDATE', [
    id,
  ]);
  return rows[0];
}

/**
 * With `lock`, takes the row lock in a statement of its own and only then reads the invoice. The
 * read must come after the lock: the amount paid is worked out inside it, and a read that waited on
 * the lock would still show the amount from before the payment that made it wait.
 */
async function loadInvoice(c: pg.PoolClient, id: string, lock = false): Promise<InvoiceRow> {
  if (lock) await c.query('SELECT 1 FROM invoice WHERE id = $1 FOR UPDATE', [id]);
  const { rows } = await c.query<InvoiceRow>(`${INVOICE_SELECT} WHERE inv.id = $1`, [id]);
  if (!rows[0]) throw notFound('Invoice not found');
  return rows[0];
}

export async function feeRoutes(app: FastifyInstance): Promise<void> {
  // Admin and teachers can look; a teacher sees only their own batches. Only the side the institute
  // gave fee control to (admin or teacher) can change anything.
  const teacherRead = [tenantGuard, staffOnly];
  const teacherWrite = [tenantGuard, staffOnly, approvedOnly, feeWriterOnly];

  // ───────────── student ─────────────

  app.get('/me/invoices', { preHandler: [tenantGuard] }, async (request) => {
    if (request.user.role !== 'student') throw forbidden();
    return withTenant(app.db.app, request.tenant!.id, async (c) => {
      const { rows } = await c.query<InvoiceRow>(
        `${INVOICE_SELECT} WHERE e.student_id = $1
          ORDER BY (inv.status IN ('paid', 'void')), inv.due_date DESC, inv.created_at DESC`,
        [request.user.sub],
      );
      const ids = rows.map((r) => r.id);
      const claims = await c.query<ClaimRow>(
        'SELECT * FROM payment_claim WHERE invoice_id = ANY($1) ORDER BY created_at DESC',
        [ids],
      );
      const payments = await c.query<{
        id: string;
        invoice_id: string;
        amount: number;
        method: string;
        receipt_no: string;
        received_on: string;
      }>(
        `SELECT id, invoice_id, amount, method, receipt_no, received_on
           FROM payment WHERE invoice_id = ANY($1) ORDER BY received_on DESC, created_at DESC`,
        [ids],
      );
      const credit = await c.query<{ credit: number }>(
        `SELECT coalesce(sum(credit_balance), 0)::bigint AS credit
           FROM enrollment WHERE student_id = $1 AND status = 'active'`,
        [request.user.sub],
      );
      const invoices = rows.map((r) => {
        const mine = claims.rows.filter((x) => x.invoice_id === r.id);
        return {
          ...presentInvoice(r),
          pendingClaim: mine.find((x) => x.status === 'pending')
            ? presentClaim(mine.find((x) => x.status === 'pending')!)
            : null,
          lastRejection:
            r.status === 'due' || r.status === 'partially_paid'
              ? (() => {
                  const rej = mine.find((x) => x.status === 'rejected');
                  return rej ? { reason: rej.reject_reason, at: rej.decided_at } : null;
                })()
              : null,
          payments: payments.rows
            .filter((p) => p.invoice_id === r.id)
            .map((p) => ({
              id: p.id,
              amount: p.amount,
              method: p.method,
              receiptNo: p.receipt_no,
              receivedOn: p.received_on,
            })),
        };
      });
      const open = invoices.filter((i) => i.status !== 'paid' && i.status !== 'void');
      return {
        invoices,
        summary: {
          outstanding: open.reduce((s, i) => s + i.remaining, 0),
          overdue: open.filter((i) => i.overdue).reduce((s, i) => s + i.remaining, 0),
          credit: credit.rows[0]!.credit,
        },
      };
    });
  });

  // "I paid": the student reports a payment; it stays pending until the teacher decides.
  app.post('/invoices/:id/claims', { preHandler: [tenantGuard] }, async (request, reply) => {
    if (request.user.role !== 'student') throw forbidden();
    const { id } = idParams.parse(request.params);
    const body = claimBody.parse(request.body);
    const tenantId = request.tenant!.id;
    try {
      const claim = await withTenant(app.db.app, tenantId, async (c) => {
        if (body.paidOn > (await instituteToday(c, tenantId)))
          throw badRequest('FUTURE_DATE', 'The payment date cannot be in the future');
        const inv = await loadInvoice(c, id, true);
        // Same answer for someone else's invoice as for one that does not exist.
        if (inv.student_id !== request.user.sub) throw notFound('Invoice not found');
        if (inv.status === 'paid' || inv.status === 'void') {
          throw conflict('INVOICE_CLOSED', 'This invoice does not need a payment');
        }
        const { rows } = await c.query<ClaimRow>(
          `INSERT INTO payment_claim (institute_id, invoice_id, student_id, claimed_amount, method,
                                      reference, note, paid_on)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
          [
            tenantId,
            id,
            request.user.sub,
            body.amount,
            body.method,
            body.reference ?? null,
            body.note ?? null,
            body.paidOn,
          ],
        );
        await recomputeInvoice(c, id);
        await audit(c, {
          instituteId: tenantId,
          actorId: request.user.sub,
          entity: 'payment_claim',
          entityId: rows[0]!.id,
          action: 'claim.create',
          after: body,
        });
        await notify(c, {
          instituteId: tenantId,
          // Whoever handles fees hears about it: the admin, or the teacher of that batch.
          userIds:
            request.tenant!.feesHandledBy === 'teacher'
              ? (
                  await c.query<{ id: string }>(
                    `SELECT b.owner_teacher_id AS id FROM invoice v
                       JOIN enrollment e ON e.id = v.enrollment_id JOIN batch b ON b.id = e.batch_id
                       JOIN app_user u ON u.id = b.owner_teacher_id AND u.status = 'active'
                      WHERE v.id = $1`,
                    [id],
                  )
                ).rows.map((r) => r.id)
              : await adminIds(c),
          type: 'claim.new',
          title: 'Payment waiting for approval',
          body: `${inv.student_name} says they paid ${formatRupees(body.amount)}.`,
          link: '/fees',
          extra: { claimId: rows[0]!.id },
        });
        return rows[0]!;
      });
      return reply.code(201).send({ claim: presentClaim(claim) });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw conflict(
          'CLAIM_PENDING',
          'You already have a payment waiting for approval on this invoice',
        );
      }
      throw err;
    }
  });

  app.post('/claims/:id/withdraw', { preHandler: [tenantGuard] }, async (request) => {
    if (request.user.role !== 'student') throw forbidden();
    const { id } = idParams.parse(request.params);
    const tenantId = request.tenant!.id;
    return withTenant(app.db.app, tenantId, async (c) => {
      const claim = await lockClaim(c, id);
      if (!claim || claim.student_id !== request.user.sub)
        throw notFound('Payment request not found');
      if (claim.status !== 'pending')
        throw conflict('ALREADY_DECIDED', 'This request was already handled');
      await c.query(
        "UPDATE payment_claim SET status = 'withdrawn', decided_at = now() WHERE id = $1",
        [id],
      );
      await recomputeInvoice(c, claim.invoice_id);
      await audit(c, {
        instituteId: tenantId,
        actorId: request.user.sub,
        entity: 'payment_claim',
        entityId: id,
        action: 'claim.withdraw',
      });
      return { ok: true };
    });
  });

  // A receipt for one payment: the teacher sees any, a student only their own.
  app.get('/payments/:id/receipt', { preHandler: [tenantGuard] }, async (request) => {
    const { id } = idParams.parse(request.params);
    const isTeacher = request.user.role === 'teacher' || request.user.role === 'admin';
    const owner = ownerScope(request);
    return withTenant(app.db.app, request.tenant!.id, async (c) => {
      const { rows } = await c.query<{
        receipt_no: string;
        amount: number;
        method: string;
        reference: string | null;
        received_on: string;
        kind: string;
        period: string | null;
        student_name: string;
        student_email: string;
        batch_name: string;
        institute_name: string;
        logo_url: string | null;
        contact_phone: string | null;
      }>(
        `SELECT p.receipt_no, p.amount, p.method, p.reference, p.received_on, inv.kind, inv.period,
                u.full_name AS student_name, u.email AS student_email, b.name AS batch_name,
                i.name AS institute_name, i.logo_url, i.contact_phone
           FROM payment p
           JOIN invoice inv ON inv.id = p.invoice_id
           JOIN enrollment e ON e.id = inv.enrollment_id
           JOIN app_user u ON u.id = e.student_id
           JOIN batch b ON b.id = e.batch_id
           JOIN institute i ON i.id = p.institute_id
          WHERE p.id = $1 AND ($2::boolean OR e.student_id = $3)
            AND ($4::uuid IS NULL OR b.owner_teacher_id = $4)`,
        [id, isTeacher, request.user.sub, owner],
      );
      const r = rows[0];
      if (!r) throw notFound('Receipt not found');
      return {
        receiptNo: r.receipt_no,
        amount: r.amount,
        method: r.method,
        reference: r.reference,
        receivedOn: r.received_on,
        for:
          r.kind === 'admission' || !r.period
            ? 'Admission fee'
            : `Fee for ${new Date(`${r.period.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString(
                'en-IN',
                {
                  month: 'long',
                  year: 'numeric',
                  timeZone: 'UTC',
                },
              )}`,
        student: { fullName: r.student_name, email: r.student_email },
        batchName: r.batch_name,
        institute: { name: r.institute_name, logoUrl: r.logo_url, phone: r.contact_phone },
      };
    });
  });

  // ───────────── teacher ─────────────

  app.get('/invoices', { preHandler: teacherRead }, async (request, reply) => {
    const q = z
      .object({
        status: z
          .enum(['due', 'pending_approval', 'partially_paid', 'paid', 'void', 'overdue', 'open'])
          .optional(),
        q: z.string().trim().max(120).optional(),
        batchId: z.string().uuid().optional(),
        studentId: z.string().uuid().optional(),
        month: month.optional(),
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(100).default(25),
        format: z.enum(['json', 'csv']).default('json'),
      })
      .parse(request.query);
    const result = await withTenant(app.db.app, request.tenant!.id, async (c) => {
      const where = `WHERE ($1::text IS NULL OR inv.status = $1 OR
                         (inv.status IN ('due','partially_paid','pending_approval') AND
                          ($1 = 'open' OR ($1 = 'overdue' AND inv.due_date < (now() AT TIME ZONE i.timezone)::date))))
                       AND ($2::uuid IS NULL OR b.id = $2)
                       AND ($3::uuid IS NULL OR u.id = $3)
                       AND ($4::text IS NULL OR to_char(inv.period, 'YYYY-MM') = $4)
                       AND ($5::uuid IS NULL OR b.owner_teacher_id = $5)
                       AND ($6::text IS NULL OR strpos(lower(u.full_name), lower($6)) > 0
                            OR strpos(lower(b.name), lower($6)) > 0)`;
      const params = [
        q.status ?? null,
        q.batchId ?? null,
        q.studentId ?? null,
        q.month ?? null,
        ownerScope(request),
        q.q || null,
      ];
      const total = await c.query<{ n: number }>(
        `SELECT count(*) AS n FROM invoice inv JOIN enrollment e ON e.id = inv.enrollment_id
           JOIN app_user u ON u.id = e.student_id JOIN batch b ON b.id = e.batch_id
           JOIN institute i ON i.id = inv.institute_id ${where}`,
        params,
      );
      // A spreadsheet export is the whole filtered list (capped), not one page.
      const csv = q.format === 'csv';
      const { rows } = await c.query<InvoiceRow>(
        `${INVOICE_SELECT} ${where}
          ORDER BY inv.due_date DESC, u.full_name, inv.id LIMIT $7 OFFSET $8`,
        [...params, csv ? 5000 : q.pageSize, csv ? 0 : (q.page - 1) * q.pageSize],
      );
      return {
        invoices: rows.map(presentInvoice),
        page: q.page,
        pageSize: q.pageSize,
        total: total.rows[0]!.n,
      };
    });
    if (q.format === 'csv') {
      return sendCsv(reply, 'invoices.csv', [
        ['Student', 'Batch', 'Invoice', 'Due date', 'Amount', 'Paid', 'Left', 'Status', 'Overdue'],
        ...result.invoices.map((i) => [
          i.student.fullName,
          i.batch.name,
          invoiceTitle({ kind: i.kind, period: i.period }),
          i.dueDate,
          rupees(i.amountDue),
          rupees(i.paid),
          rupees(i.remaining),
          i.status,
          i.overdue ? 'yes' : 'no',
        ]),
      ]);
    }
    return result;
  });

  app.get('/invoices/:id', { preHandler: teacherRead }, async (request) => {
    const { id } = idParams.parse(request.params);
    return withTenant(app.db.app, request.tenant!.id, async (c) => {
      await assertInvoice(c, request, id);
      const inv = await loadInvoice(c, id);
      const claims = await c.query<ClaimRow>(
        'SELECT * FROM payment_claim WHERE invoice_id = $1 ORDER BY created_at DESC',
        [id],
      );
      const payments = await c.query(
        `SELECT id, amount, method, reference, receipt_no AS "receiptNo", received_on AS "receivedOn"
           FROM payment WHERE invoice_id = $1 ORDER BY received_on, created_at`,
        [id],
      );
      return {
        invoice: presentInvoice(inv),
        claims: claims.rows.map(presentClaim),
        payments: payments.rows,
      };
    });
  });

  app.get('/claims', { preHandler: teacherRead }, async (request) => {
    const { status } = z
      .object({
        status: z.enum(['pending', 'accepted', 'rejected', 'withdrawn']).default('pending'),
      })
      .parse(request.query);
    return withTenant(app.db.app, request.tenant!.id, async (c) => {
      const { rows } = await c.query(
        `SELECT pc.*, u.full_name AS student_name, b.name AS batch_name, inv.kind, inv.period,
                inv.amount_due,
                inv.amount_due - coalesce((SELECT sum(amount) FROM payment WHERE invoice_id = inv.id), 0)::bigint
                  AS remaining
           FROM payment_claim pc
           JOIN invoice inv ON inv.id = pc.invoice_id
           JOIN enrollment e ON e.id = inv.enrollment_id
           JOIN app_user u ON u.id = pc.student_id
           JOIN batch b ON b.id = e.batch_id
          WHERE pc.status = $1 AND ($2::uuid IS NULL OR b.owner_teacher_id = $2)
          ORDER BY pc.created_at ${status === 'pending' ? 'ASC' : 'DESC'} LIMIT 200`,
        [status, ownerScope(request)],
      );
      return {
        claims: rows.map((r) => ({
          ...presentClaim(r),
          student: { id: r.student_id, fullName: r.student_name },
          batchName: r.batch_name,
          invoice: {
            kind: r.kind,
            period: r.period,
            amountDue: r.amount_due,
            remaining: r.remaining,
          },
        })),
      };
    });
  });

  // Accepting records the payment. The teacher may correct the amount to what was really received;
  // anything beyond this invoice goes to the student's other unpaid invoices and then to credit.
  app.post('/claims/:id/accept', { preHandler: teacherWrite }, async (request) => {
    const { id } = idParams.parse(request.params);
    const { amount } = z.object({ amount: money.optional() }).parse(request.body ?? {});
    const tenantId = request.tenant!.id;
    return withTenant(app.db.app, tenantId, async (c) => {
      const claim = await lockClaim(c, id);
      if (!claim) throw notFound('Payment request not found');
      await assertInvoice(c, request, claim.invoice_id);
      if (claim.status !== 'pending')
        throw conflict('ALREADY_DECIDED', 'This request was already handled');
      const accepted = amount ?? claim.claimed_amount;
      const inv = await loadInvoice(c, claim.invoice_id);

      await c.query(
        `UPDATE payment_claim SET status = 'accepted', amount = $2, decided_by = $3, decided_at = now()
          WHERE id = $1`,
        [id, accepted, request.user.sub],
      );
      const result = await allocatePayment(c, {
        instituteId: tenantId,
        enrollmentId: inv.enrollment_id,
        firstInvoiceId: claim.invoice_id,
        amount: accepted,
        method: claim.method as 'cash' | 'upi' | 'bank' | 'other',
        reference: claim.reference,
        receivedOn: claim.paid_on,
        receivedBy: request.user.sub,
        claimId: id,
      });
      await recomputeInvoice(c, claim.invoice_id);
      await audit(c, {
        instituteId: tenantId,
        actorId: request.user.sub,
        entity: 'payment_claim',
        entityId: id,
        action: 'claim.accept',
        before: { claimedAmount: claim.claimed_amount },
        after: { acceptedAmount: accepted, receipts: result.allocations.map((a) => a.receiptNo) },
      });
      await notify(c, {
        instituteId: tenantId,
        userIds: [claim.student_id],
        type: 'claim.accepted',
        title: 'Payment confirmed',
        body: `Your teacher confirmed ${formatRupees(accepted)}.`,
        link: '/fees',
        extra: { claimId: id },
      });
      return {
        claimId: id,
        payments: result.allocations,
        creditAdded: result.creditAdded,
        invoice: presentInvoice(await loadInvoice(c, claim.invoice_id)),
      };
    });
  });

  app.post('/claims/:id/reject', { preHandler: teacherWrite }, async (request) => {
    const { id } = idParams.parse(request.params);
    const { reason } = z
      .object({ reason: z.string().trim().min(1, 'Give a reason').max(300) })
      .parse(request.body);
    const tenantId = request.tenant!.id;
    return withTenant(app.db.app, tenantId, async (c) => {
      const claim = await lockClaim(c, id);
      if (!claim) throw notFound('Payment request not found');
      await assertInvoice(c, request, claim.invoice_id);
      if (claim.status !== 'pending')
        throw conflict('ALREADY_DECIDED', 'This request was already handled');
      await c.query(
        `UPDATE payment_claim SET status = 'rejected', reject_reason = $2, decided_by = $3, decided_at = now()
          WHERE id = $1`,
        [id, reason, request.user.sub],
      );
      await recomputeInvoice(c, claim.invoice_id);
      await audit(c, {
        instituteId: tenantId,
        actorId: request.user.sub,
        entity: 'payment_claim',
        entityId: id,
        action: 'claim.reject',
        after: { reason },
      });
      await notify(c, {
        instituteId: tenantId,
        userIds: [claim.student_id],
        type: 'claim.rejected',
        title: 'Payment not accepted',
        body: `Your teacher did not accept your payment request: ${reason}`,
        link: '/fees',
        extra: { claimId: id },
      });
      return { invoice: presentInvoice(await loadInvoice(c, claim.invoice_id)) };
    });
  });

  // The student paid in person: the teacher records it directly.
  app.post('/invoices/:id/payments', { preHandler: teacherWrite }, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    const body = z
      .object({
        amount: money,
        method: methods,
        reference: z.string().trim().max(100).optional(),
        receivedOn: date.optional(),
      })
      .parse(request.body);
    const tenantId = request.tenant!.id;
    const result = await withTenant(app.db.app, tenantId, async (c) => {
      await assertInvoice(c, request, id);
      const inv = await loadInvoice(c, id, true);
      if (inv.status === 'paid' || inv.status === 'void') {
        throw conflict('INVOICE_CLOSED', 'This invoice does not need a payment');
      }
      const today = await instituteToday(c, tenantId);
      if (body.receivedOn && body.receivedOn > today)
        throw badRequest('FUTURE_DATE', 'The payment date cannot be in the future');
      const alloc = await allocatePayment(c, {
        instituteId: tenantId,
        enrollmentId: inv.enrollment_id,
        firstInvoiceId: id,
        amount: body.amount,
        method: body.method,
        reference: body.reference,
        receivedOn: body.receivedOn ?? today,
        receivedBy: request.user.sub,
      });
      await audit(c, {
        instituteId: tenantId,
        actorId: request.user.sub,
        entity: 'invoice',
        entityId: id,
        action: 'payment.record',
        after: { ...body, receipts: alloc.allocations.map((a) => a.receiptNo) },
      });
      return {
        payments: alloc.allocations,
        creditAdded: alloc.creditAdded,
        invoice: presentInvoice(await loadInvoice(c, id)),
      };
    });
    return reply.code(201).send(result);
  });

  // A nudge to the student about an unpaid invoice, at most once a day per invoice.
  app.post('/invoices/:id/remind', { preHandler: teacherWrite }, async (request) => {
    const { id } = idParams.parse(request.params);
    const tenantId = request.tenant!.id;
    return withTenant(app.db.app, tenantId, async (c) => {
      await assertInvoice(c, request, id);
      const inv = await loadInvoice(c, id, true);
      if (inv.status === 'paid' || inv.status === 'void') {
        throw conflict('INVOICE_CLOSED', 'This invoice does not need a payment');
      }
      const recent = await c.query(
        `SELECT 1 FROM notification
          WHERE type = 'fee.reminder' AND payload ->> 'invoiceId' = $1 AND payload ->> 'when' = 'manual'
            AND created_at > now() - interval '1 day'`,
        [id],
      );
      if (recent.rowCount) {
        throw conflict('REMINDED_RECENTLY', 'You already sent a reminder for this invoice today');
      }
      await notify(c, {
        instituteId: tenantId,
        userIds: [inv.student_id],
        type: 'fee.reminder',
        title: 'Fee reminder',
        body: `${invoiceTitle(inv)} (${formatRupees(inv.amount_due - inv.paid)} left) is waiting for payment.`,
        link: '/fees',
        extra: { invoiceId: id, when: 'manual' },
      });
      await audit(c, {
        instituteId: tenantId,
        actorId: request.user.sub,
        entity: 'invoice',
        entityId: id,
        action: 'invoice.remind',
      });
      return { ok: true };
    });
  });

  // One tap for everyone who is late: a reminder per overdue invoice, except those already reminded
  // by hand today (the same one-a-day limit as the single reminder).
  app.post('/invoices/remind-overdue', { preHandler: teacherWrite }, async (request) => {
    const tenantId = request.tenant!.id;
    return withTenant(app.db.app, tenantId, async (c) => {
      const { rows } = await c.query<InvoiceRow>(
        `${INVOICE_SELECT}
          WHERE inv.status IN ('due', 'partially_paid')
            AND inv.due_date < (now() AT TIME ZONE i.timezone)::date
            AND ($1::uuid IS NULL OR b.owner_teacher_id = $1)`,
        [ownerScope(request)],
      );
      let sent = 0;
      let skipped = 0;
      for (const inv of rows) {
        const recent = await c.query(
          `SELECT 1 FROM notification
            WHERE type = 'fee.reminder' AND payload ->> 'invoiceId' = $1 AND payload ->> 'when' = 'manual'
              AND created_at > now() - interval '1 day'`,
          [inv.id],
        );
        if (recent.rowCount) {
          skipped += 1;
          continue;
        }
        await notify(c, {
          instituteId: tenantId,
          userIds: [inv.student_id],
          type: 'fee.reminder',
          title: 'Fee reminder',
          body: `${invoiceTitle(inv)} (${formatRupees(inv.amount_due - inv.paid)} left) is waiting for payment.`,
          link: '/fees',
          extra: { invoiceId: inv.id, when: 'manual' },
        });
        sent += 1;
      }
      await audit(c, {
        instituteId: tenantId,
        actorId: request.user.sub,
        entity: 'invoice',
        entityId: null,
        action: 'invoice.remind_overdue',
        after: { sent, skipped },
      });
      return { sent, skipped };
    });
  });

  // Voiding is only possible before any money was recorded; pending requests on it are closed.
  app.post('/invoices/:id/void', { preHandler: teacherWrite }, async (request) => {
    const { id } = idParams.parse(request.params);
    const { reason } = z
      .object({ reason: z.string().trim().min(1, 'Give a reason').max(300) })
      .parse(request.body);
    const tenantId = request.tenant!.id;
    return withTenant(app.db.app, tenantId, async (c) => {
      await assertInvoice(c, request, id);
      const inv = await loadInvoice(c, id, true);
      if (inv.status === 'void') throw conflict('ALREADY_VOID', 'This invoice is already void');
      if (inv.paid > 0)
        throw conflict('HAS_PAYMENTS', 'Payments were already recorded on this invoice');
      await c.query(
        `UPDATE payment_claim SET status = 'rejected', reject_reason = 'Invoice was cancelled',
                decided_by = $2, decided_at = now()
          WHERE invoice_id = $1 AND status = 'pending'`,
        [id, request.user.sub],
      );
      await c.query("UPDATE invoice SET status = 'void' WHERE id = $1", [id]);
      await audit(c, {
        instituteId: tenantId,
        actorId: request.user.sub,
        entity: 'invoice',
        entityId: id,
        action: 'invoice.void',
        before: { status: inv.status, amountDue: inv.amount_due },
        after: { reason },
      });
      return { invoice: presentInvoice(await loadInvoice(c, id)) };
    });
  });
}
