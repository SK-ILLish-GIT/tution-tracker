import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { sendCsv } from '../csv.js';
import { withTenant } from '../db/pool.js';
import { notFound } from '../errors.js';
import { ownerScope, staffOnly, tenantGuard } from '../guards.js';
import { assertBatch } from '../scope.js';

// Only marks that count: the class was held, and a self check-in the teacher has approved or changed.
const COUNTED = `s.status = 'held' AND (a.source <> 'self_checkin' OR a.confirmed)`;

export async function attendanceReportRoutes(app: FastifyInstance): Promise<void> {
  const read = [tenantGuard, staffOnly];

  // Students below the workspace's attendance threshold, across all active batches.
  app.get('/reports/low-attendance', { preHandler: read }, async (request) => {
    return withTenant(app.db.app, request.tenant!.id, async (c) => {
      const { rows } = await c.query<{
        student_id: string;
        full_name: string;
        batch_id: string;
        batch_name: string;
        present: number;
        absent: number;
        threshold: number;
        serious: number;
      }>(
        `SELECT u.id AS student_id, u.full_name, b.id AS batch_id, b.name AS batch_name,
                count(*) FILTER (WHERE a.status = 'present') AS present,
                count(*) FILTER (WHERE a.status = 'absent') AS absent,
                i.low_attendance_pct AS threshold, i.serious_attendance_pct AS serious
           FROM enrollment e
           JOIN app_user u ON u.id = e.student_id
           JOIN batch b ON b.id = e.batch_id AND b.status = 'active'
           JOIN institute i ON i.id = e.institute_id
           JOIN attendance a ON a.enrollment_id = e.id
           JOIN session s ON s.id = a.session_id
          WHERE e.status = 'active' AND ${COUNTED} AND ($1::uuid IS NULL OR b.owner_teacher_id = $1)
          GROUP BY u.id, u.full_name, b.id, b.name, i.low_attendance_pct, i.serious_attendance_pct
         HAVING count(*) > 0
            AND count(*) FILTER (WHERE a.status = 'present') * 100.0 / count(*) < i.low_attendance_pct
          ORDER BY count(*) FILTER (WHERE a.status = 'present') * 1.0 / count(*), u.full_name`,
        [ownerScope(request)],
      );
      return {
        threshold: rows[0]?.threshold ?? null,
        seriousThreshold: rows[0]?.serious ?? null,
        students: rows.map((r) => ({
          studentId: r.student_id,
          fullName: r.full_name,
          batchId: r.batch_id,
          batchName: r.batch_name,
          present: r.present,
          absent: r.absent,
          percentage: Math.round((r.present / (r.present + r.absent)) * 1000) / 10,
        })),
      };
    });
  });

  // The monthly register: a grid of students by class date, as JSON or a CSV download.
  app.get('/reports/attendance-sheet', { preHandler: read }, async (request, reply) => {
    const q = z
      .object({
        batchId: z.string().uuid(),
        month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM'),
        format: z.enum(['json', 'csv']).default('json'),
      })
      .parse(request.query);

    const sheet = await withTenant(app.db.app, request.tenant!.id, async (c) => {
      await assertBatch(c, request, q.batchId);
      const batch = await c.query<{ name: string }>('SELECT name FROM batch WHERE id = $1', [
        q.batchId,
      ]);
      if (!batch.rows[0]) throw notFound('Batch not found');

      const sessions = await c.query<{ id: string; day: string; time: string }>(
        `SELECT s.id, to_char(s.starts_at AT TIME ZONE i.timezone, 'YYYY-MM-DD') AS day,
                to_char(s.starts_at AT TIME ZONE i.timezone, 'HH24:MI') AS time
           FROM session s JOIN institute i ON i.id = s.institute_id
          WHERE s.batch_id = $1 AND s.status = 'held'
            AND to_char(s.starts_at AT TIME ZONE i.timezone, 'YYYY-MM') = $2
          ORDER BY s.starts_at`,
        [q.batchId, q.month],
      );
      const ids = sessions.rows.map((s) => s.id);

      const students = await c.query<{ enrollment_id: string; full_name: string }>(
        `SELECT e.id AS enrollment_id, u.full_name
           FROM enrollment e JOIN app_user u ON u.id = e.student_id
          WHERE e.batch_id = $1
            AND (e.status = 'active' OR EXISTS (
                  SELECT 1 FROM attendance a WHERE a.enrollment_id = e.id AND a.session_id = ANY($2)))
          ORDER BY u.full_name`,
        [q.batchId, ids],
      );
      const marks = await c.query<{ enrollment_id: string; session_id: string; status: string }>(
        `SELECT a.enrollment_id, a.session_id, a.status
           FROM attendance a JOIN session s ON s.id = a.session_id
          WHERE a.session_id = ANY($1) AND (a.source <> 'self_checkin' OR a.confirmed)`,
        [ids],
      );
      const byKey = new Map(
        marks.rows.map((m) => [`${m.enrollment_id}:${m.session_id}`, m.status]),
      );

      return {
        batchName: batch.rows[0].name,
        month: q.month,
        sessions: sessions.rows,
        students: students.rows.map((s) => {
          const cells = ids.map((id) => byKey.get(`${s.enrollment_id}:${id}`) ?? null);
          const present = cells.filter((x) => x === 'present').length;
          const absent = cells.filter((x) => x === 'absent').length;
          return {
            enrollmentId: s.enrollment_id,
            fullName: s.full_name,
            marks: cells,
            present,
            absent,
            percentage:
              present + absent === 0
                ? null
                : Math.round((present / (present + absent)) * 1000) / 10,
          };
        }),
      };
    });

    if (q.format === 'csv') {
      return sendCsv(reply, `attendance-${q.month}.csv`, [
        ['Student', ...sheet.sessions.map((s) => s.day), 'Present', 'Absent', 'Attendance %'],
        ...sheet.students.map((s) => [
          s.fullName,
          ...s.marks.map((m) => (m === 'present' ? 'P' : m === 'absent' ? 'A' : '')),
          s.present,
          s.absent,
          s.percentage,
        ]),
      ]);
    }
    return sheet;
  });
}
