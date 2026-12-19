import type pg from 'pg';

export const HORIZON_DAYS = 30;

// Eligibility follows the class day in the tuition's timezone, not today's roster.
// A withdrawal/transfer ends membership that day; keep marks already taken that day.
export const enrolledForSession = `
  e.batch_id = s.batch_id AND e.joined_on <= (s.starts_at AT TIME ZONE i.timezone)::date
  AND (e.left_on IS NULL OR e.left_on > (s.starts_at AT TIME ZONE i.timezone)::date
       OR (e.left_on = (s.starts_at AT TIME ZONE i.timezone)::date AND EXISTS (
         SELECT 1 FROM attendance mark WHERE mark.session_id = s.id AND mark.enrollment_id = e.id)))`;

interface Scope {
  instituteId?: string;
  batchId?: string;
}

/**
 * Creates sessions for the next HORIZON_DAYS from each active batch's weekly schedule, in the
 * institute's timezone, skipping holidays. Safe to run repeatedly: (batch_id, starts_at) is unique.
 * Weekdays follow Postgres: 0 = Sunday … 6 = Saturday.
 */
export async function generateSessions(
  client: pg.PoolClient | pg.Pool,
  scope: Scope = {},
  horizonDays = HORIZON_DAYS,
): Promise<number> {
  const res = await client.query(
    `INSERT INTO session (institute_id, batch_id, starts_at, ends_at)
     SELECT b.institute_id, b.id, x.ts, x.ts + make_interval(mins => r.duration_min)
       FROM batch b
       JOIN institute i ON i.id = b.institute_id
       JOIN schedule_rule r ON r.batch_id = b.id
       CROSS JOIN LATERAL generate_series(
              greatest(b.start_date, (now() AT TIME ZONE i.timezone)::date),
              least(coalesce(b.end_date, DATE '9999-12-31'),
                    (now() AT TIME ZONE i.timezone)::date + $3::int),
              interval '1 day') AS g(d)
       CROSS JOIN LATERAL (SELECT ((g.d::date + r.start_time) AT TIME ZONE i.timezone) AS ts) x
      WHERE b.status = 'active'
        AND i.approval_status = 'approved' AND i.status = 'active' AND i.closed_at IS NULL
        AND extract(dow FROM g.d)::int = r.weekday
        AND ($1::uuid IS NULL OR b.institute_id = $1)
        AND ($2::uuid IS NULL OR b.id = $2)
        AND NOT EXISTS (
              SELECT 1 FROM holiday h
               WHERE h.institute_id = b.institute_id AND h.date = g.d::date
                 AND (h.batch_id IS NULL OR h.batch_id = b.id))
     ON CONFLICT (batch_id, starts_at) DO NOTHING`,
    [scope.instituteId ?? null, scope.batchId ?? null, horizonDays],
  );
  return res.rowCount ?? 0;
}

/**
 * After a schedule or date change: drops future, untouched, regular sessions and regenerates.
 * Sessions that were cancelled, are extra, have a check-in code, or have attendance are kept.
 */
export async function resyncBatchSessions(
  client: pg.PoolClient,
  instituteId: string,
  batchId: string,
): Promise<void> {
  await client.query(
    `DELETE FROM session s
      WHERE s.batch_id = $1 AND s.status = 'scheduled' AND s.is_extra = false
        AND s.checkin_code IS NULL AND s.starts_at > now()
        AND NOT EXISTS (SELECT 1 FROM attendance a WHERE a.session_id = s.id)`,
    [batchId],
  );
  await generateSessions(client, { instituteId, batchId });
}

/** Batches in the same workspace whose weekly schedule overlaps this batch's (warning only). */
export async function batchClashes(
  client: pg.PoolClient,
  batchId: string,
): Promise<{ batchId: string; name: string }[]> {
  const { rows } = await client.query<{ id: string; name: string }>(
    `SELECT DISTINCT o.id, o.name
       FROM schedule_rule a
       JOIN batch me ON me.id = a.batch_id
       JOIN batch o ON o.id <> me.id AND o.status = 'active' AND o.institute_id = me.institute_id
       JOIN schedule_rule b ON b.batch_id = o.id AND b.weekday = a.weekday
      WHERE a.batch_id = $1
        AND a.start_time < b.start_time + make_interval(mins => b.duration_min)
        AND b.start_time < a.start_time + make_interval(mins => a.duration_min)`,
    [batchId],
  );
  return rows.map((r) => ({ batchId: r.id, name: r.name }));
}

/** Batches the student is already in whose schedule overlaps the target batch's (warning only). */
export async function studentClashes(
  client: pg.PoolClient,
  studentId: string,
  batchId: string,
): Promise<{ batchId: string; name: string }[]> {
  const { rows } = await client.query<{ id: string; name: string }>(
    `SELECT DISTINCT o.id, o.name
       FROM schedule_rule a
       JOIN enrollment e ON e.student_id = $1 AND e.status = 'active' AND e.batch_id <> $2
       JOIN batch o ON o.id = e.batch_id
       JOIN schedule_rule b ON b.batch_id = o.id AND b.weekday = a.weekday
      WHERE a.batch_id = $2
        AND a.start_time < b.start_time + make_interval(mins => b.duration_min)
        AND b.start_time < a.start_time + make_interval(mins => a.duration_min)`,
    [studentId, batchId],
  );
  return rows.map((r) => ({ batchId: r.id, name: r.name }));
}
