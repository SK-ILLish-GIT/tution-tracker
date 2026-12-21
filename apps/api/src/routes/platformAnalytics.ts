import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentSlabs, effectiveSlab, planName } from '../billing.js';
import { badRequest, notFound } from '../errors.js';
import { requireRole } from '../guards.js';
import { isoDate } from '../validation.js';

const filters = z
  .object({
    from: isoDate.optional(),
    to: isoDate.optional(),
    instituteId: z.string().uuid().optional(),
  })
  .strict();

// Every query uses the same bound parameters. The platform pool uses Asia/Kolkata:
// dates include both endpoints; timestamps stop just before the next midnight.
const scope = `selected AS (
  SELECT * FROM institute WHERE approval_status = 'approved'
    AND ($3::uuid IS NULL OR id = $3)
)`;

const enrolledAt = (day: string) => `
  e.joined_on <= ${day}
  AND (b.archived_on IS NULL OR b.archived_on > ${day})
  AND (e.left_on IS NULL OR e.left_on > ${day})
  AND (e.status = 'active' OR e.left_on IS NOT NULL)`;

/** Numbers across every tuition, for the platform console. Uses the BYPASSRLS pool, so it is role-guarded. */
export async function platformAnalyticsRoutes(app: FastifyInstance): Promise<void> {
  const pool = app.db.platform;

  app.get('/platform/analytics', { preHandler: requireRole('platform') }, async (request) => {
    const query = filters.parse(request.query);
    if (!!query.from !== !!query.to) throw badRequest('INVALID_RANGE', 'Choose both dates');
    const { today, defaultFrom } = (
      await pool.query<{ today: string; defaultFrom: string }>(
        `SELECT current_date AS today,
              (date_trunc('month', current_date) - interval '11 months')::date AS "defaultFrom"`,
      )
    ).rows[0]!;
    const from = query.from ?? defaultFrom;
    const to = query.to ?? today;
    const instituteId = query.instituteId ?? null;
    if (from.startsWith('0000') || from > to || to > today)
      throw badRequest(
        'INVALID_RANGE',
        'Choose a start date on or before the end date, up to today',
      );
    const monthIndex = (day: string) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7));
    if (monthIndex(to) - monthIndex(from) >= 60)
      throw badRequest('INVALID_RANGE', 'Choose up to 60 calendar months');
    const params = [from, to, instituteId];

    const money = (
      await pool.query<{
        matches: number;
        previous_from: string;
        previous_to: string;
        revenue_prev: string;
        added: number;
        added_prev: number;
        students_before: number;
        billed: string;
        collected: string;
      }>(
        `WITH ${scope}, bills AS (
           SELECT p.* FROM platform_invoice p JOIN selected i ON i.id = p.institute_id
            WHERE p.status <> 'void'
         ), previous AS (
           SELECT $1::date - ($2::date - $1::date + 1) AS previous_from, $1::date - 1 AS previous_to
         )
         SELECT previous_from, previous_to,
           (SELECT count(*)::int FROM selected) AS matches,
           (SELECT coalesce(sum(x.amount), 0) FROM platform_payment x JOIN bills p ON p.id = x.platform_invoice_id
             WHERE x.received_on BETWEEN previous_from AND previous_to)::bigint AS revenue_prev,
           (SELECT count(*)::int FROM selected WHERE created_at::date BETWEEN $1 AND $2) AS added,
           (SELECT count(*)::int FROM selected WHERE created_at::date BETWEEN previous_from AND previous_to) AS added_prev,
           (SELECT count(DISTINCT e.student_id)::int FROM enrollment e JOIN selected i ON i.id = e.institute_id
              JOIN batch b ON b.id = e.batch_id WHERE ${enrolledAt('previous_to')}) AS students_before,
           (SELECT coalesce(sum(amount), 0) FROM bills WHERE due_date BETWEEN $1 AND $2)::bigint AS billed,
           (SELECT coalesce(sum(x.amount), 0) FROM platform_payment x JOIN bills p ON p.id = x.platform_invoice_id
             WHERE p.due_date BETWEEN $1 AND $2 AND x.received_on <= $2)::bigint AS collected
         FROM previous`,
        params,
      )
    ).rows[0]!;
    if (instituteId && !money.matches) throw notFound('Approved tuition not found');

    const series = (
      await pool.query<{
        month: string;
        billed: string;
        received: string;
        tuitions: number;
        students: number;
      }>(
        `WITH ${scope}, m AS (
           SELECT g::date AS month, greatest(g::date, $1::date) AS first_day,
                  least((g + interval '1 month')::date - 1, $2::date) AS last_day
             FROM generate_series(date_trunc('month', $1::date), date_trunc('month', $2::date), interval '1 month') g)
         SELECT m.month::text AS month,
                (SELECT coalesce(sum(p.amount), 0) FROM platform_invoice p JOIN selected i ON i.id = p.institute_id
                  WHERE p.status <> 'void' AND p.period BETWEEN m.first_day AND m.last_day)::bigint AS billed,
                (SELECT coalesce(sum(x.amount), 0) FROM platform_payment x
                   JOIN platform_invoice p ON p.id = x.platform_invoice_id JOIN selected i ON i.id = p.institute_id
                  WHERE p.status <> 'void' AND x.received_on BETWEEN m.first_day AND m.last_day)::bigint AS received,
                (SELECT count(*)::int FROM selected i WHERE i.created_at::date <= m.last_day) AS tuitions,
                (SELECT count(DISTINCT e.student_id)::int FROM enrollment e
                   JOIN selected i ON i.id = e.institute_id
                   JOIN batch b ON b.id = e.batch_id
                  WHERE ${enrolledAt('m.last_day')}) AS students
           FROM m ORDER BY m.month`,
        params,
      )
    ).rows.map((r) => ({
      month: r.month,
      billed: Number(r.billed),
      received: Number(r.received),
      tuitions: r.tuitions,
      students: r.students,
    }));

    // Count students as of the end date. Plan/price settings are not versioned.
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
        classesHeld: number;
        marks: number;
        payments: number;
        lastMarked: Date | null;
        established: boolean;
      }>(
        `WITH ${scope}
         SELECT i.id, i.name, i.slug,
                (SELECT count(DISTINCT e.student_id)::int FROM enrollment e JOIN batch b ON b.id = e.batch_id
                  WHERE e.institute_id = i.id AND ${enrolledAt('$2::date')}) AS students,
                (SELECT count(*)::int FROM app_user u WHERE u.institute_id = i.id AND u.status = 'active'
                    AND (u.role = 'teacher' OR (u.role = 'admin' AND u.also_teaches))) AS teachers,
                (SELECT count(*)::int FROM session s WHERE s.institute_id = i.id AND s.status = 'held'
                    AND s.starts_at >= $1::date AND s.starts_at < $2::date + 1) AS "classesHeld",
                (SELECT count(*)::int FROM attendance a WHERE a.institute_id = i.id
                    AND a.marked_at >= $1::date AND a.marked_at < $2::date + 1) AS marks,
                (SELECT count(*)::int FROM payment p WHERE p.institute_id = i.id
                    AND p.created_at >= $1::date AND p.created_at < $2::date + 1) AS payments,
                (SELECT max(a.marked_at) FROM attendance a WHERE a.institute_id = i.id
                    AND a.marked_at < $2::date + 1) AS "lastMarked",
                (i.status = 'active' AND i.closed_at IS NULL AND i.created_at::date <= $2::date - 14) AS established,
                sub.custom_price_override AS "customPrice", sub.plan_name AS "planName"
           FROM selected i LEFT JOIN institute_subscription sub ON sub.institute_id = i.id
          WHERE i.created_at::date <= $2::date ORDER BY i.name`,
        params,
      )
    ).rows;
    const planOf = (t: (typeof sizes)[number]) =>
      effectiveSlab(slabs, t.planName, t.students, Math.max(1, t.teachers));
    const bySize = slabs.map((s) => ({
      label: `${planName(s)} · up to ${s.maxStudents ?? 'any'}`,
      count: sizes.filter((t) => t.students > 0 && planOf(t)?.id === s.id).length,
    }));
    bySize.unshift({ label: 'No students', count: sizes.filter((t) => t.students === 0).length });
    bySize.push({
      label: 'Custom',
      count: sizes.filter((t) => t.students > 0 && !planOf(t)).length,
    });
    const biggest = sizes
      .filter((t) => t.students > 0)
      .sort((a, b) => b.students - a.students || a.name.localeCompare(b.name))
      .slice(0, 5)
      .map((t) => ({
        id: t.id,
        name: t.name,
        slug: t.slug,
        students: t.students,
        monthlyPrice:
          t.customPrice !== null ? Number(t.customPrice) : (planOf(t)?.monthlyPrice ?? null),
      }));

    // What is actually being used, over the chosen range.
    const usageRows = sizes.map(({ id, name, slug, classesHeld, marks, payments }) => ({
      id,
      name,
      slug,
      classesHeld,
      marks,
      payments,
    }));
    const usage = {
      totals: {
        classesHeld: usageRows.reduce((n, r) => n + r.classesHeld, 0),
        attendanceMarks: usageRows.reduce((n, r) => n + r.marks, 0),
        paymentsRecorded: usageRows.reduce((n, r) => n + r.payments, 0),
      },
      perTuition: usageRows
        .sort(
          (a, b) =>
            b.marks - a.marks || b.classesHeld - a.classesHeld || a.name.localeCompare(b.name),
        )
        .slice(0, 8),
    };

    const inactive = sizes
      .filter((t) => t.established && t.marks === 0)
      .map(({ id, name, slug, lastMarked, students }) => ({
        id,
        name,
        slug,
        lastMarked,
        students,
      }));
    const end = series.at(-1)!;
    const billed = Number(money.billed);
    return {
      from,
      to,
      instituteId,
      previous: { from: money.previous_from, to: money.previous_to },
      headline: {
        revenue: {
          value: series.reduce((sum, m) => sum + m.received, 0),
          previous: Number(money.revenue_prev),
        },
        tuitions: { value: end.tuitions, added: money.added, addedPrevious: money.added_prev },
        students: { value: end.students, atStart: money.students_before },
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
    };
  });
}
