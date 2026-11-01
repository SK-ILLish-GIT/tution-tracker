import type pg from 'pg';

/** Days after issue that a platform invoice is due, and after which an unpaid one makes the workspace read-only. */
export const INVOICE_DUE_DAYS = 7;
export const OVERDUE_GRACE_DAYS = 30;
/** Missed months are caught up, but not further back than this. */
const CATCH_UP_MONTHS = 3;

export interface Slab {
  id: string;
  minStudents: number;
  maxStudents: number | null;
  /** Paise; null means "custom quote" (a per-institute price is needed). */
  monthlyPrice: number | null;
}

export async function currentSlabs(client: pg.Pool | pg.PoolClient): Promise<Slab[]> {
  const { rows } = await client.query<{
    id: string;
    min_students: number;
    max_students: number | null;
    monthly_price: number | null;
  }>(
    `SELECT id, min_students, max_students, monthly_price FROM billing_slab
      WHERE active_to IS NULL ORDER BY min_students`,
  );
  return rows.map((r) => ({
    id: r.id,
    minStudents: r.min_students,
    maxStudents: r.max_students,
    monthlyPrice: r.monthly_price,
  }));
}

/** The slab a student count falls in. Boundaries are inclusive; the last slab is open-ended. */
export function pickSlab(slabs: Slab[], count: number): Slab | undefined {
  return slabs.find(
    (s) => count >= s.minStudents && (s.maxStudents === null || count <= s.maxStudents),
  );
}

/**
 * Slabs must start at 1, follow one another with no gap or overlap, and end open-ended, so every
 * student count has exactly one price. Returns a message when they don't.
 */
export function validateSlabs(
  slabs: { minStudents: number; maxStudents: number | null }[],
): string | null {
  if (slabs.length === 0) return 'Add at least one slab';
  const sorted = [...slabs].sort((a, b) => a.minStudents - b.minStudents);
  if (sorted[0]!.minStudents !== 1) return 'The first slab must start at 1 student';
  for (let i = 0; i < sorted.length; i++) {
    const s = sorted[i]!;
    const last = i === sorted.length - 1;
    if (s.maxStudents !== null && s.maxStudents < s.minStudents) {
      return `A slab cannot end (${s.maxStudents}) before it starts (${s.minStudents})`;
    }
    if (last) {
      if (s.maxStudents !== null) return 'The last slab must have no upper limit';
    } else {
      if (s.maxStudents === null) return 'Only the last slab can have no upper limit';
      if (sorted[i + 1]!.minStudents !== s.maxStudents + 1) {
        return `Slabs must follow on with no gap or overlap (after ${s.maxStudents} comes ${s.maxStudents + 1})`;
      }
    }
  }
  return null;
}

/**
 * The most students enrolled at once on any day from `from` to `to` (inclusive, YYYY-MM-DD).
 * A student counts on every day they have an active enrollment, once however many batches they
 * are in. A batch's students count up to the day it was archived and not after, so archiving
 * can never lower the bill of a month that has already ended.
 */
export async function peakActiveStudents(
  client: pg.Pool | pg.PoolClient,
  instituteId: string,
  from: string,
  to: string,
): Promise<number> {
  const { rows } = await client.query<{ peak: number }>(
    `SELECT coalesce(max(n), 0)::int AS peak FROM (
       SELECT d.day, count(DISTINCT e.student_id) AS n
         FROM generate_series($2::date, $3::date, interval '1 day') AS d(day)
         JOIN enrollment e ON e.institute_id = $1
                          AND e.joined_on <= d.day::date
                          AND (e.left_on IS NULL OR e.left_on >= d.day::date)
         JOIN batch b ON b.id = e.batch_id
                    AND (b.archived_on IS NULL OR d.day::date <= b.archived_on)
        GROUP BY d.day
     ) per_day`,
    [instituteId, from, to],
  );
  return rows[0]!.peak;
}

interface GenerateOptions {
  /** Treat this date (YYYY-MM-DD) as today. For tests and for catching up by hand. */
  asOf?: string;
  instituteId?: string;
}

export interface GenerateResult {
  created: number;
  /** Workspaces whose slab has no price and no custom price: they need one before they can be billed. */
  needsPrice: { instituteId: string; period: string; students: number }[];
}

/**
 * Bills each approved workspace for the months that have ended (in arrears), from the first full
 * month after it signed up, at the price of the slab its peak student count falls in (or its
 * custom price). Safe to run repeatedly: one invoice per workspace per month.
 */
export async function generatePlatformInvoices(
  pool: pg.Pool,
  opts: GenerateOptions = {},
): Promise<GenerateResult> {
  const { rows: institutes } = await pool.query<{
    id: string;
    teacher_id: string | null;
    today: string;
    this_month: string;
    first_billable: string;
    custom_price: number | null;
  }>(
    `SELECT i.id,
            (SELECT u.id FROM app_user u WHERE u.institute_id = i.id AND u.role = 'admin' AND u.status = 'active' ORDER BY u.created_at LIMIT 1) AS teacher_id,
            t.today::text AS today,
            date_trunc('month', t.today)::date::text AS this_month,
            (date_trunc('month', i.created_at AT TIME ZONE i.timezone) + interval '1 month')::date::text AS first_billable,
            sub.custom_price_override AS custom_price
       FROM institute i
       LEFT JOIN institute_subscription sub ON sub.institute_id = i.id
       CROSS JOIN LATERAL (
              SELECT coalesce($1::date, (now() AT TIME ZONE i.timezone)::date) AS today) t
      WHERE i.approval_status = 'approved' AND i.closed_at IS NULL
        AND ($2::uuid IS NULL OR i.id = $2)`,
    [opts.asOf ?? null, opts.instituteId ?? null],
  );
  const slabs = await currentSlabs(pool);
  const result: GenerateResult = { created: 0, needsPrice: [] };

  for (const inst of institutes) {
    const { rows: periods } = await pool.query<{ period: string; last_day: string }>(
      `SELECT m::date::text AS period, (m + interval '1 month' - interval '1 day')::date::text AS last_day
         FROM generate_series(
                $1::date - make_interval(months => $3::int), $1::date - interval '1 month', interval '1 month') AS m
        WHERE m::date >= $2::date
          AND NOT EXISTS (SELECT 1 FROM platform_invoice p
                           WHERE p.institute_id = $4 AND p.period = m::date)
        ORDER BY m`,
      [inst.this_month, inst.first_billable, CATCH_UP_MONTHS, inst.id],
    );

    for (const p of periods) {
      const students = await peakActiveStudents(pool, inst.id, p.period, p.last_day);
      if (students === 0) continue; // nothing to bill
      const slab = pickSlab(slabs, students);
      const price = inst.custom_price ?? slab?.monthlyPrice ?? null;
      if (!slab || price === null) {
        result.needsPrice.push({ instituteId: inst.id, period: p.period, students });
        continue;
      }
      const res = await pool.query<{ id: string }>(
        `INSERT INTO platform_invoice (institute_id, period, active_student_count, slab_id, amount, due_date)
         VALUES ($1, $2, $3, $4, $5, $6::date + $7::int)
         ON CONFLICT (institute_id, period) DO NOTHING RETURNING id`,
        [inst.id, p.period, students, slab.id, price, inst.today, INVOICE_DUE_DAYS],
      );
      if (!res.rows[0]) continue;
      result.created += 1;
      if (inst.teacher_id) {
        await pool.query(
          `INSERT INTO notification (institute_id, user_id, type, payload)
           VALUES ($1, $2, 'platform.invoice', $3::jsonb)`,
          [
            inst.id,
            inst.teacher_id,
            JSON.stringify({
              title: 'Platform invoice',
              body: `Your invoice for ${new Date(`${p.period}T00:00:00Z`).toLocaleDateString(
                'en-IN',
                {
                  month: 'long',
                  year: 'numeric',
                  timeZone: 'UTC',
                },
              )} is ready (${students} students).`,
              link: '/billing',
              platformInvoiceId: res.rows[0].id,
            }),
          ],
        );
      }
    }
  }
  return result;
}

/**
 * Makes a workspace read-only once a platform invoice has been unpaid for OVERDUE_GRACE_DAYS past
 * its due date. Returns the workspaces newly suspended.
 */
export async function suspendOverdueWorkspaces(pool: pg.Pool, asOf?: string): Promise<string[]> {
  const { rows } = await pool.query<{ id: string }>(
    `UPDATE institute i SET status = 'suspended', suspended_reason = 'overdue'
      WHERE i.status = 'active' AND i.closed_at IS NULL
        AND EXISTS (SELECT 1 FROM platform_invoice p
                     WHERE p.institute_id = i.id AND p.status = 'due'
                       AND p.due_date + $2::int < coalesce($1::date, current_date))
      RETURNING i.id`,
    [asOf ?? null, OVERDUE_GRACE_DAYS],
  );
  for (const r of rows) {
    await pool.query(
      `INSERT INTO notification (institute_id, user_id, type, payload)
       SELECT $1, u.id, 'platform.suspended', $2::jsonb
         FROM app_user u WHERE u.institute_id = $1 AND u.role = 'admin' AND u.status = 'active'`,
      [
        r.id,
        JSON.stringify({
          title: 'Workspace is read-only',
          body: 'A platform invoice is more than 30 days overdue. Pay it to make changes again.',
          link: '/billing',
        }),
      ],
    );
  }
  return rows.map((r) => r.id);
}

/** Lifts an 'overdue' suspension once no invoice is past the grace period any more. */
export async function restoreClearedWorkspaces(
  pool: pg.Pool,
  opts: { asOf?: string; instituteId?: string } = {},
): Promise<string[]> {
  const { rows } = await pool.query<{ id: string }>(
    `UPDATE institute i SET status = 'active', suspended_reason = NULL
      WHERE i.status = 'suspended' AND i.suspended_reason = 'overdue'
        AND ($3::uuid IS NULL OR i.id = $3)
        AND NOT EXISTS (SELECT 1 FROM platform_invoice p
                         WHERE p.institute_id = i.id AND p.status = 'due'
                           AND p.due_date + $2::int < coalesce($1::date, current_date))
      RETURNING i.id`,
    [opts.asOf ?? null, OVERDUE_GRACE_DAYS, opts.instituteId ?? null],
  );
  return rows.map((r) => r.id);
}
