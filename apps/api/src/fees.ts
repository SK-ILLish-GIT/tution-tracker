import { randomInt } from 'node:crypto';
import type pg from 'pg';
import { isUniqueViolation } from './db/pool.js';

type Client = pg.PoolClient | pg.Pool;

/** Today's date (YYYY-MM-DD) in the workspace's own timezone, not the server's. */
export async function instituteToday(client: Client, instituteId: string): Promise<string> {
  const { rows } = await client.query<{ today: string }>(
    "SELECT (now() AT TIME ZONE timezone)::date::text AS today FROM institute WHERE id = $1",
    [instituteId],
  );
  return rows[0]!.today;
}

interface InvoiceScope {
  instituteId?: string;
  enrollmentId?: string;
}

/**
 * Creates this month's invoice for every active enrollment that does not have one yet, using each
 * workspace's timezone and due day. The amount is a snapshot of the student's fee now, so later fee
 * changes never rewrite an issued invoice. Safe to run repeatedly. The due date is the workspace's
 * due day, or the day of issue if that has already passed (a student who joins on the 20th is not
 * late on day one).
 *
 * Skipped on purpose: zero-fee enrollments, months before the student joined or the batch started,
 * months after the batch ended, a transferred student's first month, and a student who already has
 * a live invoice for this batch and month under an earlier enrollment (so re-enrolling in the same
 * month does not bill twice).
 */
export async function generateInvoices(client: Client, scope: InvoiceScope = {}): Promise<number> {
  const res = await client.query(
    `WITH created AS (
     INSERT INTO invoice (institute_id, enrollment_id, kind, period, amount_due, due_date)
     SELECT e.institute_id, e.id, 'monthly', p.period,
            coalesce(e.fee_override, greatest(b.monthly_fee - coalesce(e.discount_amount, 0), 0)),
            greatest(p.period + (i.invoice_due_day - 1), (now() AT TIME ZONE i.timezone)::date)
       FROM enrollment e
       JOIN batch b ON b.id = e.batch_id
       JOIN institute i ON i.id = e.institute_id
       CROSS JOIN LATERAL (
              SELECT date_trunc('month', now() AT TIME ZONE i.timezone)::date AS period) p
      WHERE e.status = 'active' AND b.status = 'active'
        AND i.approval_status = 'approved' AND i.status = 'active' AND i.closed_at IS NULL
        AND p.period >= date_trunc('month', greatest(e.joined_on, b.start_date))::date
        AND (b.end_date IS NULL OR b.end_date >= p.period)
        AND (e.first_invoice_period IS NULL OR p.period >= e.first_invoice_period)
        AND coalesce(e.fee_override, greatest(b.monthly_fee - coalesce(e.discount_amount, 0), 0)) > 0
        AND ($1::uuid IS NULL OR e.institute_id = $1)
        AND ($2::uuid IS NULL OR e.id = $2)
        AND NOT EXISTS (
              SELECT 1 FROM invoice x JOIN enrollment ex ON ex.id = x.enrollment_id
               WHERE ex.student_id = e.student_id AND ex.batch_id = e.batch_id
                 AND x.kind = 'monthly' AND x.period = p.period AND x.status <> 'void')
     ON CONFLICT DO NOTHING
     RETURNING id, institute_id, enrollment_id, period, due_date)
     INSERT INTO notification (institute_id, user_id, type, payload)
     SELECT c.institute_id, e.student_id, 'fee.invoice',
            jsonb_build_object(
              'title', 'New fee invoice',
              'body', 'Fee for ' || to_char(c.period, 'FMMonth YYYY') || ' is due on '
                      || to_char(c.due_date, 'FMDD Mon YYYY') || '.',
              'link', '/fees', 'invoiceId', c.id)
       FROM created c JOIN enrollment e ON e.id = c.enrollment_id`,
    [scope.instituteId ?? null, scope.enrollmentId ?? null],
  );
  // One notification is written per invoice created, so this is the number of invoices.
  return res.rowCount ?? 0;
}

/**
 * Reminds students about invoices that fall due in 3 days and on the day itself (in the workspace's
 * timezone). Each invoice is reminded at most once per moment, so running this often is harmless.
 */
export async function sendFeeReminders(client: Client, scope: { instituteId?: string } = {}) {
  const res = await client.query(
    `INSERT INTO notification (institute_id, user_id, type, payload)
     SELECT inv.institute_id, e.student_id, 'fee.reminder',
            jsonb_build_object(
              'title', CASE w.moment WHEN 'due' THEN 'Fee due today' ELSE 'Fee due in 3 days' END,
              'body', coalesce('Fee for ' || to_char(inv.period, 'FMMonth YYYY'), 'Admission fee')
                      || ' is due on ' || to_char(inv.due_date, 'FMDD Mon YYYY') || '.',
              'link', '/fees', 'invoiceId', inv.id, 'when', w.moment)
       FROM invoice inv
       JOIN enrollment e ON e.id = inv.enrollment_id
       JOIN institute i ON i.id = inv.institute_id
       CROSS JOIN LATERAL (
              SELECT CASE inv.due_date - (now() AT TIME ZONE i.timezone)::date
                       WHEN 0 THEN 'due' WHEN 3 THEN 'soon' END AS moment) w
      WHERE w.moment IS NOT NULL AND inv.status IN ('due', 'partially_paid')
        AND i.approval_status = 'approved' AND i.status = 'active' AND i.closed_at IS NULL
        AND ($1::uuid IS NULL OR inv.institute_id = $1)
        AND NOT EXISTS (
              SELECT 1 FROM notification n
               WHERE n.type = 'fee.reminder' AND n.payload ->> 'invoiceId' = inv.id::text
                 AND n.payload ->> 'when' = w.moment)`,
    [scope.instituteId ?? null],
  );
  return res.rowCount ?? 0;
}

/** The one-time admission invoice, created when a student first joins a batch that charges one. */
export async function createAdmissionInvoice(
  client: pg.PoolClient,
  enrollmentId: string,
): Promise<boolean> {
  const res = await client.query(
    `INSERT INTO invoice (institute_id, enrollment_id, kind, period, amount_due, due_date)
     SELECT e.institute_id, e.id, 'admission', NULL, b.admission_fee,
            (now() AT TIME ZONE i.timezone)::date
       FROM enrollment e
       JOIN batch b ON b.id = e.batch_id
       JOIN institute i ON i.id = e.institute_id
      WHERE e.id = $1 AND b.admission_fee > 0
        AND NOT EXISTS (
              SELECT 1 FROM invoice x JOIN enrollment ex ON ex.id = x.enrollment_id
               WHERE ex.student_id = e.student_id AND ex.batch_id = e.batch_id
                 AND x.kind = 'admission' AND x.status <> 'void')
     ON CONFLICT DO NOTHING`,
    [enrollmentId],
  );
  return (res.rowCount ?? 0) > 0;
}

/**
 * The only place an invoice's status is decided. Paid beats pending, which beats partially paid,
 * which beats due. Void is final.
 */
export async function recomputeInvoice(client: pg.PoolClient, invoiceId: string): Promise<void> {
  await client.query(
    `UPDATE invoice i SET status = CASE
        WHEN i.status = 'void' THEN 'void'
        WHEN paid.total >= i.amount_due THEN 'paid'
        WHEN EXISTS (SELECT 1 FROM payment_claim c
                      WHERE c.invoice_id = i.id AND c.status = 'pending') THEN 'pending_approval'
        WHEN paid.total > 0 THEN 'partially_paid'
        ELSE 'due' END
       FROM (SELECT coalesce(sum(amount), 0)::bigint AS total FROM payment WHERE invoice_id = $1) paid
      WHERE i.id = $1`,
    [invoiceId],
  );
}

const RECEIPT_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O/1/I/L lookalikes

/** Random, non-sequential receipt id such as RC-7KQ2-M9XD. */
export function newReceiptNo(): string {
  const pick = () => RECEIPT_ALPHABET[randomInt(0, RECEIPT_ALPHABET.length)]!;
  const block = () => Array.from({ length: 4 }, pick).join('');
  return `RC-${block()}-${block()}`;
}

export interface Allocation {
  paymentId: string;
  invoiceId: string;
  amount: number;
  receiptNo: string;
}

interface Payer {
  instituteId: string;
  enrollmentId: string;
  /** Applied first; whatever is left goes to the oldest unpaid invoices, then to credit. */
  firstInvoiceId?: string;
  amount: number;
  method: 'cash' | 'upi' | 'bank' | 'other' | 'credit';
  reference?: string | null;
  receivedOn: string;
  receivedBy: string | null;
  claimId?: string;
}

/**
 * Turns money received into payments: the chosen invoice first, then the student's oldest unpaid
 * invoices, and any remainder becomes credit on the enrollment for future invoices. Payments are
 * append-only; each one gets its own receipt number.
 */
export async function allocatePayment(
  client: pg.PoolClient,
  p: Payer,
): Promise<{ allocations: Allocation[]; creditAdded: number }> {
  // Serialises concurrent payments for the same enrollment.
  await client.query('SELECT 1 FROM enrollment WHERE id = $1 FOR UPDATE', [p.enrollmentId]);
  const { rows: open } = await client.query<{ id: string; remaining: number }>(
    `SELECT i.id,
            i.amount_due - coalesce((SELECT sum(amount) FROM payment WHERE invoice_id = i.id), 0)::bigint
              AS remaining
       FROM invoice i
      WHERE i.enrollment_id = $1 AND i.status <> 'void'
      ORDER BY (i.id = $2::uuid) DESC, i.period NULLS FIRST, i.due_date, i.created_at`,
    [p.enrollmentId, p.firstInvoiceId ?? null],
  );

  const allocations: Allocation[] = [];
  let left = p.amount;
  for (const inv of open) {
    if (left <= 0) break;
    if (inv.remaining <= 0) continue;
    const take = Math.min(left, inv.remaining);
    const payment = await insertPayment(client, p, inv.id, take);
    allocations.push(payment);
    left -= take;
    await recomputeInvoice(client, inv.id);
  }
  if (left > 0) {
    await client.query('UPDATE enrollment SET credit_balance = credit_balance + $2 WHERE id = $1', [
      p.enrollmentId,
      left,
    ]);
  }
  return { allocations, creditAdded: left };
}

async function insertPayment(
  client: pg.PoolClient,
  p: Payer,
  invoiceId: string,
  amount: number,
): Promise<Allocation> {
  for (let attempt = 0; ; attempt++) {
    const receiptNo = newReceiptNo();
    try {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO payment (institute_id, invoice_id, claim_id, receipt_no, amount, method, reference,
                              received_by, received_on)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [
          p.instituteId,
          invoiceId,
          p.claimId ?? null,
          receiptNo,
          amount,
          p.method,
          p.reference ?? null,
          p.receivedBy,
          p.receivedOn,
        ],
      );
      return { paymentId: rows[0]!.id, invoiceId, amount, receiptNo };
    } catch (err) {
      // A receipt-number collision is astronomically unlikely, but retrying is cheap.
      if (!isUniqueViolation(err) || attempt >= 3) throw err;
    }
  }
}

/**
 * Spends an enrollment's credit on its oldest unpaid invoices. Used after new invoices are issued.
 * Runs inside the caller's transaction.
 */
export async function applyCredit(client: pg.PoolClient, enrollmentId: string): Promise<number> {
  const { rows } = await client.query<{ institute_id: string; credit_balance: number }>(
    'SELECT institute_id, credit_balance FROM enrollment WHERE id = $1 FOR UPDATE',
    [enrollmentId],
  );
  const e = rows[0];
  if (!e || e.credit_balance <= 0) return 0;

  const { rows: open } = await client.query<{ id: string; remaining: number }>(
    `SELECT i.id,
            i.amount_due - coalesce((SELECT sum(amount) FROM payment WHERE invoice_id = i.id), 0)::bigint
              AS remaining
       FROM invoice i
      WHERE i.enrollment_id = $1 AND i.status <> 'void'
      ORDER BY i.period NULLS FIRST, i.due_date, i.created_at`,
    [enrollmentId],
  );
  let credit = e.credit_balance;
  let used = 0;
  for (const inv of open) {
    if (credit <= 0) break;
    if (inv.remaining <= 0) continue;
    const take = Math.min(credit, inv.remaining);
    await insertPayment(
      client,
      {
        instituteId: e.institute_id,
        enrollmentId,
        amount: take,
        method: 'credit',
        receivedOn: await instituteToday(client, e.institute_id),
        receivedBy: null,
      },
      inv.id,
      take,
    );
    credit -= take;
    used += take;
    await recomputeInvoice(client, inv.id);
  }
  if (used > 0) {
    await client.query('UPDATE enrollment SET credit_balance = credit_balance - $2 WHERE id = $1', [
      enrollmentId,
      used,
    ]);
  }
  return used;
}

/** Spends credit for every enrollment (in scope) that holds some and has an unpaid invoice. */
export async function applyCredits(
  pool: pg.Pool,
  scope: { instituteId?: string } = {},
): Promise<number> {
  const { rows } = await pool.query<{ id: string }>(
    `SELECT e.id FROM enrollment e
      WHERE e.credit_balance > 0 AND ($1::uuid IS NULL OR e.institute_id = $1)
        AND EXISTS (SELECT 1 FROM invoice i WHERE i.enrollment_id = e.id
                     AND i.status IN ('due', 'partially_paid', 'pending_approval'))`,
    [scope.instituteId ?? null],
  );
  let total = 0;
  for (const r of rows) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      total += await applyCredit(client, r.id);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }
  return total;
}
