import type pg from 'pg';
import { conflict } from './errors.js';

/** Days after issue that a platform invoice is due, and after which an unpaid one makes the workspace read-only. */
export const INVOICE_DUE_DAYS = 7;
export const OVERDUE_GRACE_DAYS = 30;
/** Missed months are caught up, but not further back than this. */
const CATCH_UP_MONTHS = 3;

export interface Slab {
  id: string;
  /** The plan family this option belongs to, such as "Solo" or "Team". */
  name: string;
  /** What the option is called inside it: "Basic", "Pro", "Max". */
  label: string;
  /** Most teachers the plan allows; null means no limit. */
  maxTeachers: number | null;
  minStudents: number;
  maxStudents: number | null;
  /** Paise; null means "custom quote" (a per-institute price is needed). */
  monthlyPrice: number | null;
}

export async function currentSlabs(client: pg.Pool | pg.PoolClient): Promise<Slab[]> {
  const { rows } = await client.query<{
    id: string;
    name: string;
    label: string;
    max_teachers: number | null;
    min_students: number;
    max_students: number | null;
    monthly_price: number | null;
  }>(
    `SELECT id, name, label, max_teachers, min_students, max_students, monthly_price FROM billing_slab
      WHERE active_to IS NULL ORDER BY name, min_students`,
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    label: r.label,
    maxTeachers: r.max_teachers,
    minStudents: r.min_students,
    maxStudents: r.max_students,
    monthlyPrice: r.monthly_price,
  }));
}

/**
 * The option a workspace pays for: among the options whose student range holds its count and whose
 * plan allows its teachers, the cheapest. Boundaries are inclusive. Undefined means it fits no plan,
 * so it is "custom" and needs a price set by hand.
 */
export function pickSlab(slabs: Slab[], students: number, teachers = 1): Slab | undefined {
  return slabs
    .filter(
      (s) =>
        students >= s.minStudents &&
        (s.maxStudents === null || students <= s.maxStudents) &&
        (s.maxTeachers === null || teachers <= s.maxTeachers),
    )
    .sort(
      (a, b) =>
        (a.monthlyPrice ?? Infinity) - (b.monthlyPrice ?? Infinity) ||
        (a.maxTeachers ?? Infinity) - (b.maxTeachers ?? Infinity),
    )[0];
}

/** What people see and choose: "Solo Pro". */
export const planName = (s: Pick<Slab, 'name' | 'label'>) => `${s.name} ${s.label}`.trim();

/**
 * What a workspace is billed on: the option it chose, or (if it has not chosen, or the option has
 * since been removed) the cheapest one that fits.
 */
export function effectiveSlab(
  slabs: Slab[],
  chosen: string | null,
  students: number,
  teachers: number,
): Slab | undefined {
  return (
    (chosen ? slabs.find((s) => planName(s) === chosen) : undefined) ??
    pickSlab(slabs, students, teachers)
  );
}

/**
 * Within each plan the options must start at 1 student and follow one another with no gap or
 * overlap, so every size has at most one option. The last option may stop short: a workspace bigger
 * than that is custom. Returns a message when something is wrong.
 */
export function validateSlabs(
  slabs: {
    name?: string;
    label?: string;
    maxTeachers?: number | null;
    minStudents: number;
    maxStudents: number | null;
  }[],
): string | null {
  if (slabs.length === 0) return 'Add at least one plan';
  const plans = new Map<string, typeof slabs>();
  for (const s of slabs) {
    const key = (s.name ?? 'Standard').trim().toLowerCase();
    plans.set(key, [...(plans.get(key) ?? []), s]);
  }
  for (const options of plans.values()) {
    const name = options[0]!.name ?? 'Standard';
    if (new Set(options.map((o) => o.maxTeachers ?? null)).size > 1) {
      return `${name} must have one teacher limit for all its options`;
    }
    const labels = options.map((o) => (o.label ?? '').trim().toLowerCase()).filter(Boolean);
    if (new Set(labels).size !== labels.length) return `${name}: two options have the same name`;
    const sorted = [...options].sort((a, b) => a.minStudents - b.minStudents);
    if (sorted[0]!.minStudents !== 1) return `${name}: the first option must start at 1 student`;
    for (let i = 0; i < sorted.length; i++) {
      const s = sorted[i]!;
      const last = i === sorted.length - 1;
      if (s.maxStudents !== null && s.maxStudents < s.minStudents) {
        return `${name}: an option cannot end (${s.maxStudents}) before it starts (${s.minStudents})`;
      }
      if (!last) {
        if (s.maxStudents === null) return `${name}: only the last option can have no upper limit`;
        if (sorted[i + 1]!.minStudents !== s.maxStudents + 1) {
          return `${name}: options must follow on with no gap or overlap (after ${s.maxStudents} comes ${s.maxStudents + 1})`;
        }
      }
    }
  }
  return null;
}

/**
 * Teachers who can teach on a day: active teachers, plus an admin who also teaches. People who
 * joined later do not count backwards, and nobody who has left counts, so it is the head count at
 * `to`, never below one.
 */
export async function teachersAt(
  client: pg.Pool | pg.PoolClient,
  instituteId: string,
  to: string,
): Promise<number> {
  const { rows } = await client.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM app_user u JOIN institute i ON i.id = u.institute_id
      WHERE u.institute_id = $1 AND u.status = 'active' AND (u.created_at AT TIME ZONE i.timezone)::date <= $2::date
        AND (role = 'teacher' OR (role = 'admin' AND also_teaches))`,
    [instituteId, to],
  );
  return Math.max(1, rows[0]!.n);
}

/** What the workspace's chosen plan allows, or null when it has not chosen one. */
export async function planLimits(
  client: pg.Pool | pg.PoolClient,
  instituteId: string,
): Promise<{ plan: string; maxStudents: number | null; maxTeachers: number | null } | null> {
  const sub = await client.query<{ plan_name: string | null }>(
    'SELECT plan_name FROM institute_subscription WHERE institute_id = $1',
    [instituteId],
  );
  const chosen = sub.rows[0]?.plan_name;
  if (!chosen) return null;
  const slab = (await currentSlabs(client)).find((s) => planName(s) === chosen);
  return slab
    ? { plan: chosen, maxStudents: slab.maxStudents, maxTeachers: slab.maxTeachers }
    : null;
}

// Archived enrollments remain for historical billing, but no longer occupy seats.
export async function currentStudentCount(
  client: pg.PoolClient,
  instituteId: string,
  except?: string,
) {
  const { rows } = await client.query<{ n: number }>(
    `SELECT count(DISTINCT e.student_id)::int AS n
       FROM enrollment e JOIN batch b ON b.id = e.batch_id
      WHERE e.institute_id = $1 AND e.status = 'active' AND b.status = 'active'
        AND e.student_id IS DISTINCT FROM $2::uuid`,
    [instituteId, except ?? null],
  );
  return rows[0]!.n;
}

/**
 * Throws when adding one more student (or teacher) would go past the plan the workspace chose.
 * A workspace that has not chosen a plan has no limit. Run inside the workspace's own transaction.
 */
export async function assertPlanRoom(
  client: pg.PoolClient,
  instituteId: string,
  add: { student: string } | { teacher: true; pendingInvites?: boolean },
): Promise<void> {
  const limits = await planLimits(client, instituteId);
  if (!limits) return;
  if ('student' in add) {
    if (limits.maxStudents === null) return;
    const others = await currentStudentCount(client, instituteId, add.student);
    if (others + 1 > limits.maxStudents) {
      throw conflict(
        'PLAN_LIMIT',
        `Your ${limits.plan} plan allows ${limits.maxStudents} students. Choose a bigger plan in Settings, Billing, to add more.`,
      );
    }
    return;
  }
  if (limits.maxTeachers === null) return;
  const { rows } = await client.query<{ n: number }>(
    `SELECT (SELECT count(*) FROM app_user
              WHERE status = 'active' AND (role = 'teacher' OR (role = 'admin' AND also_teaches)))::int
          + (CASE WHEN $1 THEN (SELECT count(*) FROM staff_invite
                                 WHERE used_at IS NULL AND revoked_at IS NULL AND expires_at > now()) ELSE 0 END)::int AS n`,
    [add.pendingInvites ?? false],
  );
  if (rows[0]!.n + 1 > limits.maxTeachers) {
    throw conflict(
      'PLAN_LIMIT',
      `Your ${limits.plan} plan allows ${limits.maxTeachers} teacher${limits.maxTeachers === 1 ? '' : 's'}. Choose a bigger plan in Settings, Billing, to add more.`,
    );
  }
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
  /** Workspaces that fit no plan (or whose option has no price) and have no custom price: they need one before they can be billed. */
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
    plan_name: string | null;
  }>(
    `SELECT i.id,
            (SELECT u.id FROM app_user u WHERE u.institute_id = i.id AND u.role = 'admin' AND u.status = 'active' ORDER BY u.created_at LIMIT 1) AS teacher_id,
            t.today::text AS today,
            date_trunc('month', t.today)::date::text AS this_month,
            (date_trunc('month', i.created_at AT TIME ZONE i.timezone) + interval '1 month')::date::text AS first_billable,
            sub.custom_price_override AS custom_price, sub.plan_name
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
      const slab = effectiveSlab(
        slabs,
        inst.plan_name,
        students,
        await teachersAt(pool, inst.id, p.last_day),
      );
      const price = inst.custom_price ?? slab?.monthlyPrice ?? null;
      if (price === null) {
        result.needsPrice.push({ instituteId: inst.id, period: p.period, students });
        continue;
      }
      const res = await pool.query<{ id: string }>(
        `INSERT INTO platform_invoice (institute_id, period, active_student_count, slab_id, amount, due_date)
         VALUES ($1, $2, $3, $4, $5, $6::date + $7::int)
         ON CONFLICT (institute_id, period) DO NOTHING RETURNING id`,
        [inst.id, p.period, students, slab?.id ?? null, price, inst.today, INVOICE_DUE_DAYS],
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
                       AND p.due_date + $2::int < coalesce($1::date, (now() AT TIME ZONE i.timezone)::date))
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
                           AND p.due_date + $2::int < coalesce($1::date, (now() AT TIME ZONE i.timezone)::date))
      RETURNING i.id`,
    [opts.asOf ?? null, OVERDUE_GRACE_DAYS, opts.instituteId ?? null],
  );
  return rows.map((r) => r.id);
}
