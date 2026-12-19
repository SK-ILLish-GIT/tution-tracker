import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentSlabs, effectiveSlab, planName } from '../billing.js';
import { requireRole } from '../guards.js';

// How far back each choice looks, and how many months the charts show for it.
const RANGES = {
  '30d': { days: 30, months: 3 },
  '3m': { days: 90, months: 6 },
  '12m': { days: 365, months: 12 },
} as const;

const INACTIVE_AFTER_DAYS = 30;

/** Numbers across every tuition, for the platform console. Uses the BYPASSRLS pool, so it is role-guarded. */
export async function platformAnalyticsRoutes(app: FastifyInstance): Promise<void> {
  const pool = app.db.platform;

  // Distinct students enrolled on a day, across approved tuitions.
  const studentsAt = async (day: string) =>
    (
      await pool.query<{ n: number }>(
        `SELECT count(DISTINCT e.student_id)::int AS n
           FROM enrollment e JOIN institute i ON i.id = e.institute_id
           JOIN batch b ON b.id = e.batch_id
          WHERE i.approval_status = 'approved' AND e.joined_on <= $1::date
            AND (b.archived_on IS NULL OR b.archived_on > $1::date)
            AND (e.left_on IS NULL OR e.left_on > $1::date)
            AND (e.status = 'active' OR e.left_on IS NOT NULL)`,
        [day],
      )
    ).rows[0]!.n;

  app.get('/platform/analytics', { preHandler: requireRole('platform') }, async (request) => {
    const { range } = z
      .object({ range: z.enum(['30d', '3m', '12m']).default('12m') })
      .parse(request.query);
    const { days, months } = RANGES[range];

    const dates = (
      await pool.query<{ today: string; start: string }>(
        `SELECT current_date::text AS today, (current_date - $1::int)::text AS start`,
        [days],
      )
    ).rows[0]!;

    const money = (
      await pool.query<{
        revenue: string;
        revenue_prev: string;
        added: number;
        added_prev: number;
        tuitions: number;
        billed: string;
        collected: string;
      }>(
        `SELECT
           (SELECT coalesce(sum(amount), 0) FROM platform_payment WHERE received_on > $1::date)::bigint AS revenue,
           (SELECT coalesce(sum(amount), 0) FROM platform_payment
             WHERE received_on > $1::date - $2::int AND received_on <= $1::date)::bigint AS revenue_prev,
           (SELECT count(*)::int FROM institute WHERE approval_status = 'approved') AS tuitions,
           (SELECT count(*)::int FROM institute WHERE approval_status = 'approved' AND created_at::date > $1::date) AS added,
           (SELECT count(*)::int FROM institute WHERE approval_status = 'approved'
              AND created_at::date > $1::date - $2::int AND created_at::date <= $1::date) AS added_prev,
           (SELECT coalesce(sum(p.amount), 0) FROM platform_invoice p
             WHERE p.status <> 'void' AND p.due_date > $1::date)::bigint AS billed,
           (SELECT coalesce(sum(x.amount), 0) FROM platform_payment x
              JOIN platform_invoice p ON p.id = x.platform_invoice_id
             WHERE p.status <> 'void' AND p.due_date > $1::date)::bigint AS collected`,
        [dates.start, days],
      )
    ).rows[0]!;

    const series = (
      await pool.query<{
        month: string;
        billed: string;
        received: string;
        tuitions: number;
        students: number;
      }>(
        `WITH m AS (
           SELECT g::date AS month FROM generate_series(
             date_trunc('month', current_date) - make_interval(months => $1::int - 1),
             date_trunc('month', current_date), interval '1 month') g)
         SELECT m.month::text AS month,
                (SELECT coalesce(sum(p.amount), 0) FROM platform_invoice p
                  WHERE p.status <> 'void' AND p.period = m.month)::bigint AS billed,
                (SELECT coalesce(sum(x.amount), 0) FROM platform_payment x
                  WHERE date_trunc('month', x.received_on)::date = m.month)::bigint AS received,
                (SELECT count(*)::int FROM institute i
                  WHERE i.approval_status = 'approved'
                    AND i.created_at::date <= least((m.month + interval '1 month')::date - 1, current_date)) AS tuitions,
                (SELECT count(DISTINCT e.student_id)::int FROM enrollment e
                   JOIN institute i ON i.id = e.institute_id
                   JOIN batch b ON b.id = e.batch_id
                  WHERE i.approval_status = 'approved'
                    AND (b.archived_on IS NULL OR b.archived_on > least((m.month + interval '1 month')::date - 1, current_date))
                    AND e.joined_on <= least((m.month + interval '1 month')::date - 1, current_date)
                    AND (e.left_on IS NULL OR e.left_on > least((m.month + interval '1 month')::date - 1, current_date))
                    AND (e.status = 'active' OR e.left_on IS NOT NULL)) AS students
           FROM m ORDER BY m.month`,
        [months],
      )
    ).rows.map((r) => ({
      month: r.month,
      billed: Number(r.billed),
      received: Number(r.received),
      tuitions: r.tuitions,
      students: r.students,
    }));

    // Tuitions by size, and the biggest, from each one's students enrolled now.
    const slabs = await currentSlabs(pool);
    const sizes = (
      await pool.query<{
        id: string;
        name: string;
        slug: string;
        students: number;
        teachers: number;
        customPrice: string | null;
        planName: string | null;
      }>(
        `SELECT i.id, i.name, i.slug,
                (SELECT count(DISTINCT e.student_id)::int FROM enrollment e JOIN batch b ON b.id = e.batch_id
                  WHERE e.institute_id = i.id AND e.status = 'active' AND b.status = 'active') AS students,
                (SELECT count(*)::int FROM app_user u WHERE u.institute_id = i.id AND u.status = 'active'
                    AND (u.role = 'teacher' OR (u.role = 'admin' AND u.also_teaches))) AS teachers,
                sub.custom_price_override AS "customPrice", sub.plan_name AS "planName"
           FROM institute i LEFT JOIN institute_subscription sub ON sub.institute_id = i.id
          WHERE i.approval_status = 'approved'`,
      )
    ).rows;
    const planOf = (t: (typeof sizes)[number]) => effectiveSlab(slabs, t.planName, t.students, Math.max(1, t.teachers));
    const bySize = slabs.map((s) => ({
      label: `${planName(s)} · up to ${s.maxStudents ?? 'any'}`,
      count: sizes.filter((t) => t.students > 0 && planOf(t)?.id === s.id).length,
    }));
    bySize.unshift({ label: 'No students', count: sizes.filter((t) => t.students === 0).length });
    bySize.push({ label: 'Custom', count: sizes.filter((t) => t.students > 0 && !planOf(t)).length });
    const biggest = sizes
      .filter((t) => t.students > 0)
      .sort((a, b) => b.students - a.students || a.name.localeCompare(b.name))
      .slice(0, 5)
      .map((t) => ({
        id: t.id,
        name: t.name,
        slug: t.slug,
        students: t.students,
        monthlyPrice: t.customPrice !== null ? Number(t.customPrice) : (planOf(t)?.monthlyPrice ?? null),
      }));

    // What is actually being used, over the chosen range.
    const usageRows = (
      await pool.query<{ id: string; name: string; slug: string; classesHeld: number; marks: number; payments: number }>(
        `SELECT i.id, i.name, i.slug,
                (SELECT count(*)::int FROM session s WHERE s.institute_id = i.id AND s.status = 'held'
                    AND s.starts_at > now() - make_interval(days => $1::int) AND s.starts_at <= now()) AS "classesHeld",
                (SELECT count(*)::int FROM attendance a WHERE a.institute_id = i.id
                    AND a.marked_at > now() - make_interval(days => $1::int)) AS marks,
                (SELECT count(*)::int FROM payment p WHERE p.institute_id = i.id
                    AND p.created_at > now() - make_interval(days => $1::int)) AS payments
           FROM institute i WHERE i.approval_status = 'approved'`,
        [days],
      )
    ).rows;
    const usage = {
      totals: {
        classesHeld: usageRows.reduce((n, r) => n + r.classesHeld, 0),
        attendanceMarks: usageRows.reduce((n, r) => n + r.marks, 0),
        paymentsRecorded: usageRows.reduce((n, r) => n + r.payments, 0),
      },
      perTuition: usageRows
        .sort((a, b) => b.marks - a.marks || b.classesHeld - a.classesHeld || a.name.localeCompare(b.name))
        .slice(0, 8),
    };

    // Live tuitions nobody has marked attendance in for a month (and not brand new), to follow up.
    const inactive = (
      await pool.query<{ id: string; name: string; slug: string; lastMarked: string | null; students: number }>(
        `SELECT i.id, i.name, i.slug,
                (SELECT max(a.marked_at) FROM attendance a WHERE a.institute_id = i.id) AS "lastMarked",
                (SELECT count(DISTINCT e.student_id)::int FROM enrollment e JOIN batch b ON b.id = e.batch_id
                  WHERE e.institute_id = i.id AND e.status = 'active' AND b.status = 'active') AS students
           FROM institute i
          WHERE i.approval_status = 'approved' AND i.status = 'active' AND i.closed_at IS NULL
            AND i.created_at < now() - interval '14 days'
            AND NOT EXISTS (SELECT 1 FROM attendance a WHERE a.institute_id = i.id
                             AND a.marked_at > now() - make_interval(days => $1::int))
          ORDER BY i.name`,
        [INACTIVE_AFTER_DAYS],
      )
    ).rows;

    const studentsNow = await studentsAt(dates.today);
    const studentsThen = await studentsAt(dates.start);
    const billed = Number(money.billed);
    return {
      range,
      headline: {
        revenue: { value: Number(money.revenue), previous: Number(money.revenue_prev) },
        tuitions: { value: money.tuitions, added: money.added, addedPrevious: money.added_prev },
        students: { value: studentsNow, atStart: studentsThen },
        collected: {
          share: billed > 0 ? Math.round((Number(money.collected) / billed) * 100) : null,
          billed,
          collected: Number(money.collected),
        },
      },
      months: series,
      bySize,
      biggest,
      usage,
      inactive,
      inactiveAfterDays: INACTIVE_AFTER_DAYS,
    };
  });
}
