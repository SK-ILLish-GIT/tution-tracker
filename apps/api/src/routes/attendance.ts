import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { withTenant } from '../db/pool.js';
import { forbidden } from '../errors.js';
import { ownerScope, staffOnly, tenantGuard } from '../guards.js';
import { assertBatch } from '../scope.js';
import { enrolledForSession } from '../sessions.js';

const percent = (present: number, total: number) =>
  total === 0 ? null : Math.round((present / total) * 1000) / 10;

export async function attendanceRoutes(app: FastifyInstance): Promise<void> {
  // "Today" for the signed-in user: their classes today and, for the teacher, past classes
  // that are still unmarked. For students, checkinOpen says whether they can enter a code now.
  app.get('/sessions/today', { preHandler: [tenantGuard] }, async (request) => {
    const isTeacher = request.user.role === 'teacher' || request.user.role === 'admin';
    const owner = ownerScope(request);
    return withTenant(app.db.app, request.tenant!.id, async (c) => {
      const today = await c.query<{
        id: string;
        batch_id: string;
        batch_name: string;
        starts_at: Date;
        ends_at: Date;
        status: string;
        cancel_reason: string | null;
        checkin_open: boolean;
        can_mark: boolean;
        present: number;
        absent: number;
        awaiting: number;
        enrolled: number;
        my_status: string | null;
        my_confirmed: boolean | null;
      }>(
        `SELECT s.id, s.batch_id, b.name AS batch_name, s.starts_at, s.ends_at, s.status, s.cancel_reason,
                (s.checkin_code IS NOT NULL AND s.checkin_closes_at IS NULL AND s.list_approved_at IS NULL
                   AND s.status <> 'cancelled' AND now() < s.ends_at + interval '2 hours') AS checkin_open,
                (now() >= s.starts_at - interval '1 hour') AS can_mark,
                (SELECT count(*) FROM attendance a WHERE a.session_id = s.id AND a.status = 'present') AS present,
                (SELECT count(*) FROM attendance a WHERE a.session_id = s.id AND a.status = 'absent') AS absent,
                (SELECT count(*) FROM attendance a WHERE a.session_id = s.id
                    AND a.source = 'self_checkin' AND a.confirmed = false) AS awaiting,
                (SELECT count(*) FROM enrollment e WHERE ${enrolledForSession}) AS enrolled,
                (SELECT a.status FROM attendance a JOIN enrollment e ON e.id = a.enrollment_id
                  WHERE a.session_id = s.id AND e.student_id = $2) AS my_status,
                (SELECT a.confirmed FROM attendance a JOIN enrollment e ON e.id = a.enrollment_id
                  WHERE a.session_id = s.id AND e.student_id = $2) AS my_confirmed
           FROM session s
           JOIN batch b ON b.id = s.batch_id
           JOIN institute i ON i.id = s.institute_id
          WHERE b.status = 'active'
            AND (s.starts_at AT TIME ZONE i.timezone)::date = (now() AT TIME ZONE i.timezone)::date
            AND ($3::uuid IS NULL OR b.owner_teacher_id = $3)
            AND ($1::boolean OR EXISTS (
                  SELECT 1 FROM enrollment e
                   WHERE ${enrolledForSession} AND e.student_id = $2 AND e.status = 'active'))
          ORDER BY s.starts_at`,
        [isTeacher, request.user.sub, owner],
      );

      const unmarked = isTeacher
        ? await c.query<{ id: string; batch_name: string; starts_at: Date }>(
            `SELECT s.id, b.name AS batch_name, s.starts_at
               FROM session s JOIN batch b ON b.id = s.batch_id
               JOIN institute i ON i.id = s.institute_id
              WHERE b.status = 'active' AND s.status = 'scheduled' AND s.ends_at < now()
                AND s.ends_at > now() - make_interval(days => i.edit_window_days)
                AND EXISTS (SELECT 1 FROM enrollment e WHERE ${enrolledForSession})
                AND NOT EXISTS (SELECT 1 FROM attendance a WHERE a.session_id = s.id)
                AND ($1::uuid IS NULL OR b.owner_teacher_id = $1)
              ORDER BY s.starts_at DESC LIMIT 20`,
            [owner],
          )
        : null;

      return {
        today: today.rows.map((s) => ({
          id: s.id,
          batchId: s.batch_id,
          batchName: s.batch_name,
          startsAt: s.starts_at,
          endsAt: s.ends_at,
          status: s.status,
          cancelReason: s.cancel_reason,
          checkinOpen: s.checkin_open,
          canMark: s.can_mark,
          ...(isTeacher
            ? {
                present: s.present,
                absent: s.absent,
                awaitingApproval: s.awaiting,
                enrolled: s.enrolled,
              }
            : { myStatus: s.my_status, myConfirmed: s.my_confirmed }),
        })),
        unmarked: unmarked
          ? unmarked.rows.map((s) => ({ id: s.id, batchName: s.batch_name, startsAt: s.starts_at }))
          : undefined,
      };
    });
  });

  // Student: attendance per batch. Only held (marked) classes count; cancelled ones never do.
  app.get('/me/attendance', { preHandler: [tenantGuard] }, async (request) => {
    if (request.user.role !== 'student') throw forbidden();
    const { month } = z
      .object({
        month: z
          .string()
          .regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/)
          .optional(),
      })
      .parse(request.query);
    return withTenant(app.db.app, request.tenant!.id, async (c) => {
      const totals = await c.query<{
        batch_id: string;
        batch_name: string;
        present: number;
        absent: number;
      }>(
        `SELECT b.id AS batch_id, b.name AS batch_name,
                count(*) FILTER (WHERE a.status = 'present' AND s.id IS NOT NULL
                                   AND (a.source <> 'self_checkin' OR a.confirmed)) AS present,
                count(*) FILTER (WHERE a.status = 'absent' AND s.id IS NOT NULL
                                   AND (a.source <> 'self_checkin' OR a.confirmed)) AS absent
           FROM enrollment e
           JOIN batch b ON b.id = e.batch_id
           LEFT JOIN attendance a ON a.enrollment_id = e.id
           LEFT JOIN session s ON s.id = a.session_id AND s.status = 'held'
          WHERE e.student_id = $1 AND e.status = 'active'
          GROUP BY b.id, b.name ORDER BY b.name`,
        [request.user.sub],
      );
      const recent = await c.query<{
        batch_id: string;
        session_id: string;
        starts_at: Date;
        status: string;
      }>(
        `SELECT s.batch_id, s.id AS session_id, s.starts_at, a.status
           FROM attendance a
           JOIN enrollment e ON e.id = a.enrollment_id
           JOIN session s ON s.id = a.session_id
          WHERE e.student_id = $1 AND e.status = 'active' AND s.status = 'held'
            AND (a.source <> 'self_checkin' OR a.confirmed)
          ORDER BY s.starts_at DESC LIMIT 100`,
        [request.user.sub],
      );
      // Classes in a row attended, counted back from the most recent one (any batch).
      let streak = 0;
      for (const r of recent.rows) {
        if (r.status !== 'present') break;
        streak += 1;
      }
      // The teacher's name and the contact number they chose to share with students.
      const teacher = await c.query<{
        full_name: string | null;
        contact_phone: string | null;
        warn: number;
      }>(
        `SELECT u.full_name, i.contact_phone, i.low_attendance_pct AS warn
           FROM institute i
           LEFT JOIN app_user u ON u.institute_id = i.id AND u.role = 'admin' AND u.status = 'active'
          WHERE i.id = $1
          LIMIT 1`,
        [request.tenant!.id],
      );
      // Default to the graph window; the calendar can request any complete month.
      const history = await c.query<{
        batch_id: string;
        session_id: string;
        starts_at: Date;
        day: string;
        status: string;
      }>(
        `SELECT s.batch_id, s.id AS session_id, s.starts_at,
                to_char(s.starts_at AT TIME ZONE i.timezone, 'YYYY-MM-DD') AS day,
                CASE WHEN s.status = 'cancelled' THEN 'cancelled' ELSE a.status END AS status
           FROM session s
           JOIN institute i ON i.id = s.institute_id
           JOIN enrollment e ON e.batch_id = s.batch_id AND e.student_id = $1 AND e.status = 'active'
           LEFT JOIN attendance a ON a.session_id = s.id AND a.enrollment_id = e.id
                                  AND (a.source <> 'self_checkin' OR a.confirmed)
          WHERE s.starts_at < now()
            AND s.starts_at >= coalesce($2::date::timestamp,
                  date_trunc('month', now() AT TIME ZONE i.timezone) - interval '5 months') AT TIME ZONE i.timezone
            AND ($2::date IS NULL OR s.starts_at < ($2::date + interval '1 month') AT TIME ZONE i.timezone)
            AND ((s.status = 'cancelled' AND (s.starts_at AT TIME ZONE i.timezone)::date >= e.joined_on)
                 OR (s.status = 'held' AND a.id IS NOT NULL))
          ORDER BY s.starts_at`,
        [request.user.sub, month ? `${month}-01` : null],
      );
      return {
        history: history.rows.map((h) => ({
          batchId: h.batch_id,
          sessionId: h.session_id,
          startsAt: h.starts_at,
          day: h.day,
          status: h.status as 'present' | 'absent' | 'cancelled',
        })),
        streak,
        warnBelow: teacher.rows[0]?.warn ?? 75,
        teacher: {
          name: teacher.rows[0]?.full_name ?? null,
          phone: teacher.rows[0]?.contact_phone ?? null,
        },
        batches: totals.rows.map((t) => ({
          batchId: t.batch_id,
          batchName: t.batch_name,
          present: t.present,
          absent: t.absent,
          held: t.present + t.absent,
          percentage: percent(t.present, t.present + t.absent),
          recent: recent.rows
            .filter((r) => r.batch_id === t.batch_id)
            .slice(0, 20)
            .map((r) => ({ sessionId: r.session_id, startsAt: r.starts_at, status: r.status })),
        })),
      };
    });
  });

  // Teacher: each active student's attendance in a batch, optionally for one month (YYYY-MM).
  app.get(
    '/batches/:id/attendance-summary',
    { preHandler: [tenantGuard, staffOnly] },
    async (request) => {
      const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
      const { month } = z
        .object({
          month: z
            .string()
            .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
            .optional(),
        })
        .parse(request.query);
      return withTenant(app.db.app, request.tenant!.id, async (c) => {
        await assertBatch(c, request, id);
        const threshold = (
          await c.query<{ low_attendance_pct: number }>(
            'SELECT low_attendance_pct FROM institute WHERE id = $1',
            [request.tenant!.id],
          )
        ).rows[0]!.low_attendance_pct;
        const { rows } = await c.query<{
          enrollment_id: string;
          student_id: string;
          full_name: string;
          present: number;
          absent: number;
        }>(
          `SELECT e.id AS enrollment_id, u.id AS student_id, u.full_name,
                count(*) FILTER (WHERE a.status = 'present' AND s.id IS NOT NULL
                                   AND (a.source <> 'self_checkin' OR a.confirmed)) AS present,
                count(*) FILTER (WHERE a.status = 'absent' AND s.id IS NOT NULL
                                   AND (a.source <> 'self_checkin' OR a.confirmed)) AS absent
           FROM enrollment e
           JOIN app_user u ON u.id = e.student_id
           JOIN institute i ON i.id = e.institute_id
           LEFT JOIN attendance a ON a.enrollment_id = e.id
           LEFT JOIN session s ON s.id = a.session_id AND s.status = 'held'
                AND ($2::text IS NULL OR to_char(s.starts_at AT TIME ZONE i.timezone, 'YYYY-MM') = $2)
          WHERE e.batch_id = $1 AND e.status = 'active'
          GROUP BY e.id, u.id, u.full_name ORDER BY u.full_name`,
          [id, month ?? null],
        );
        return {
          lowThreshold: threshold,
          students: rows.map((r) => {
            const pct = percent(r.present, r.present + r.absent);
            return {
              enrollmentId: r.enrollment_id,
              studentId: r.student_id,
              fullName: r.full_name,
              present: r.present,
              absent: r.absent,
              percentage: pct,
              low: pct !== null && pct < threshold,
            };
          }),
        };
      });
    },
  );
}
