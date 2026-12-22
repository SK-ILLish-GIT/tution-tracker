import { randomInt } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { audit, isUniqueViolation, withTenant } from '../db/pool.js';
import { AppError, badRequest, conflict, forbidden, notFound } from '../errors.js';
import { approvedOnly, ownerScope, staffOnly, tenantGuard } from '../guards.js';
import { assertBatch, assertSession } from '../scope.js';
import { enrolledForSession } from '../sessions.js';
import { notifySessionsCancelled } from '../notify.js';
import { AttemptThrottle } from '../throttle.js';
import { isoDate } from '../validation.js';

const idParams = z.object({ id: z.string().uuid() });

interface SessionRow {
  id: string;
  batch_id: string;
  batch_name: string;
  batch_status: string;
  starts_at: Date;
  ends_at: Date;
  status: 'scheduled' | 'held' | 'cancelled';
  cancel_reason: string | null;
  is_extra: boolean;
  checkin_code: string | null;
  checkin_open: boolean;
  list_approved_at: Date | null;
  can_mark: boolean;
  editable: boolean;
}

// One query defines every time rule, so the endpoints can't disagree about them:
//  - can_mark:      from 1 hour before the class starts
//  - editable:      until `edit_window_days` after the class ends
//  - checkin_open:  code issued, not closed by the teacher or approved, and not 2 hours past the end
const SESSION_SELECT = `
  SELECT s.id, s.batch_id, b.name AS batch_name, b.status AS batch_status, s.starts_at, s.ends_at,
         s.status, s.cancel_reason, s.is_extra, s.checkin_code, s.list_approved_at,
         (s.checkin_code IS NOT NULL AND s.checkin_closes_at IS NULL AND s.list_approved_at IS NULL
            AND s.status <> 'cancelled' AND now() < s.ends_at + interval '2 hours') AS checkin_open,
         (now() >= s.starts_at - interval '1 hour') AS can_mark,
         (now() <= s.ends_at + make_interval(days => i.edit_window_days)) AS editable
    FROM session s
    JOIN batch b ON b.id = s.batch_id
    JOIN institute i ON i.id = s.institute_id`;

async function loadSession(c: pg.PoolClient, id: string, lock = false): Promise<SessionRow> {
  const { rows } = await c.query<SessionRow>(
    `${SESSION_SELECT} WHERE s.id = $1 ${lock ? 'FOR UPDATE OF s' : ''}`,
    [id],
  );
  if (!rows[0]) throw notFound('Session not found');
  return rows[0];
}

/** Marking is only for classes that have started, that were not cancelled, and are still editable. */
function assertMarkable(s: SessionRow): void {
  if (s.status === 'cancelled') throw conflict('SESSION_CANCELLED', 'This class was cancelled');
  if (s.batch_status !== 'active') throw badRequest('BATCH_ARCHIVED', 'This batch is archived');
  if (!s.can_mark) throw conflict('SESSION_NOT_STARTED', 'This class has not started yet');
  if (!s.editable) {
    throw forbidden('EDIT_WINDOW_CLOSED', 'Attendance for this class can no longer be changed');
  }
}

// Check-in code guesses are counted before the code is compared (see AttemptThrottle), per student
// and class, and again for the class as a whole so many students cannot share the guessing.
const guessesPerStudent = new AttemptThrottle(5, 10 * 60 * 1000);
const guessesPerClass = new AttemptThrottle(150, 10 * 60 * 1000);

interface RosterRow {
  enrollment_id: string;
  student_id: string;
  full_name: string;
  attendance_id: string | null;
  status: 'present' | 'absent' | null;
  source: 'teacher' | 'self_checkin' | null;
  confirmed: boolean | null;
}

async function loadRoster(c: pg.PoolClient, s: SessionRow): Promise<RosterRow[]> {
  const { rows } = await c.query<RosterRow>(
    `SELECT e.id AS enrollment_id, u.id AS student_id, u.full_name,
            a.id AS attendance_id, a.status, a.source, a.confirmed
       FROM enrollment e
       JOIN app_user u ON u.id = e.student_id
       JOIN session s ON s.id = $1
       JOIN institute i ON i.id = s.institute_id
       LEFT JOIN attendance a ON a.enrollment_id = e.id AND a.session_id = $1
      WHERE ${enrolledForSession}
      ORDER BY u.full_name`,
    [s.id],
  );
  return rows;
}

const presentSession = (s: SessionRow, includeCode: boolean) => ({
  id: s.id,
  batchId: s.batch_id,
  batchName: s.batch_name,
  startsAt: s.starts_at,
  endsAt: s.ends_at,
  status: s.status,
  cancelReason: s.cancel_reason,
  isExtra: s.is_extra,
  checkinOpen: s.checkin_open,
  checkinCode: includeCode && s.checkin_open ? s.checkin_code : null,
  listApproved: s.list_approved_at !== null,
  canMark: s.can_mark,
  editable: s.editable,
});

const presentRoster = (rows: RosterRow[]) =>
  rows.map((r) => ({
    enrollmentId: r.enrollment_id,
    studentId: r.student_id,
    fullName: r.full_name,
    status: r.status,
    source: r.source,
    // A self check-in the teacher has not yet approved or changed.
    awaitingApproval: r.source === 'self_checkin' && r.confirmed === false,
  }));

const markBody = z.object({
  marks: z
    .array(z.object({ enrollmentId: z.string().uuid(), status: z.enum(['present', 'absent']) }))
    .min(1)
    .max(500),
});

export async function sessionRoutes(app: FastifyInstance): Promise<void> {
  // Admin and teachers; a teacher only reaches classes of their own batches.
  const read = [tenantGuard, staffOnly];
  const write = [tenantGuard, staffOnly, approvedOnly];

  // Teacher: every class in a date range (workspace timezone), for the timetable. At most 14 days.
  app.get('/sessions/range', { preHandler: read }, async (request) => {
    const q = z
      .object({
        from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        batchId: z.string().uuid().optional(),
      })
      .parse(request.query);
    // A week or two for the timetable; up to three months when looking at a single batch.
    const maxDays = q.batchId ? 92 : 14;
    if (q.to < q.from || (Date.parse(q.to) - Date.parse(q.from)) / 86400000 > maxDays - 1)
      throw badRequest('INVALID_RANGE', `Choose a range of at most ${maxDays} days`);
    return withTenant(app.db.app, request.tenant!.id, async (c) => {
      const { rows } = await c.query(
        `SELECT s.id, s.batch_id, b.name AS batch_name, s.starts_at, s.ends_at, s.status, s.cancel_reason,
                to_char(s.starts_at AT TIME ZONE i.timezone, 'YYYY-MM-DD') AS day,
                (SELECT count(*) FROM attendance a WHERE a.session_id = s.id AND a.status = 'present')::int AS present,
                (SELECT count(*) FROM enrollment e WHERE ${enrolledForSession})::int AS enrolled,
                (s.checkin_code IS NOT NULL AND s.checkin_closes_at IS NULL AND s.list_approved_at IS NULL
                   AND s.status <> 'cancelled' AND now() < s.ends_at + interval '2 hours') AS checkin_open,
                (SELECT count(*) FROM attendance a WHERE a.session_id = s.id
                    AND a.source = 'self_checkin' AND a.confirmed = false)::int AS awaiting
           FROM session s
           JOIN batch b ON b.id = s.batch_id AND b.status = 'active'
           JOIN institute i ON i.id = s.institute_id
          WHERE (s.starts_at AT TIME ZONE i.timezone)::date BETWEEN $1::date AND $2::date
            AND ($3::uuid IS NULL OR s.batch_id = $3)
            AND ($4::uuid IS NULL OR b.owner_teacher_id = $4)
          ORDER BY s.starts_at`,
        [q.from, q.to, q.batchId ?? null, ownerScope(request)],
      );
      return {
        sessions: rows.map((r) => ({
          id: r.id,
          batchId: r.batch_id,
          batchName: r.batch_name,
          startsAt: r.starts_at,
          endsAt: r.ends_at,
          status: r.status,
          cancelReason: r.cancel_reason,
          day: r.day,
          present: r.present,
          enrolled: r.enrolled,
          checkinOpen: r.checkin_open,
          awaiting: r.awaiting,
        })),
      };
    });
  });

  // Teacher: a class and its roster with each student's current mark.
  app.get('/sessions/:id', { preHandler: read }, async (request) => {
    const { id } = idParams.parse(request.params);
    return withTenant(app.db.app, request.tenant!.id, async (c) => {
      await assertSession(c, request, id);
      const s = await loadSession(c, id);
      return { session: presentSession(s, true), roster: presentRoster(await loadRoster(c, s)) };
    });
  });

  // Bulk mark. Also how the teacher flips one student from the check-in list.
  app.put('/sessions/:id/attendance', { preHandler: write }, async (request) => {
    const { id } = idParams.parse(request.params);
    const { marks } = markBody.parse(request.body);
    const tenantId = request.tenant!.id;
    return withTenant(app.db.app, tenantId, async (c) => {
      await assertSession(c, request, id);
      const s = await loadSession(c, id, true);
      assertMarkable(s);
      const roster = await loadRoster(c, s);
      const byEnrollment = new Map(roster.map((r) => [r.enrollment_id, r]));
      for (const m of marks) {
        if (!byEnrollment.has(m.enrollmentId)) {
          throw badRequest('NOT_IN_BATCH', 'A student in this request is not in this batch');
        }
      }
      for (const m of marks) {
        const before = byEnrollment.get(m.enrollmentId)!;
        const { rows } = await c.query<{ id: string }>(
          `INSERT INTO attendance (institute_id, session_id, enrollment_id, status, source, confirmed, marked_by)
           VALUES ($1, $2, $3, $4, 'teacher', true, $5)
           ON CONFLICT (session_id, enrollment_id) DO UPDATE
             SET status = EXCLUDED.status, source = 'teacher', confirmed = true,
                 marked_by = EXCLUDED.marked_by, updated_at = now()
           RETURNING id`,
          [tenantId, id, m.enrollmentId, m.status, request.user.sub],
        );
        if (before.status !== m.status || before.confirmed === false) {
          await audit(c, {
            instituteId: tenantId,
            actorId: request.user.sub,
            entity: 'attendance',
            entityId: rows[0]!.id,
            action: before.status ? 'attendance.change' : 'attendance.mark',
            before: before.status ? { status: before.status, source: before.source } : undefined,
            after: { status: m.status, sessionId: id, enrollmentId: m.enrollmentId },
          });
        }
      }
      await c.query(
        `UPDATE session SET status = 'held', marked_by = $2, marked_at = now()
          WHERE id = $1 AND status = 'scheduled'`,
        [id, request.user.sub],
      );
      const fresh = await loadSession(c, id);
      return {
        session: presentSession(fresh, true),
        roster: presentRoster(await loadRoster(c, fresh)),
      };
    });
  });

  // Teacher shows a fresh 6-digit code; students enter it to build the check-in list.
  app.post('/sessions/:id/checkin/open', { preHandler: write }, async (request) => {
    const { id } = idParams.parse(request.params);
    const tenantId = request.tenant!.id;
    return withTenant(app.db.app, tenantId, async (c) => {
      await assertSession(c, request, id);
      const s = await loadSession(c, id, true);
      assertMarkable(s);
      if (s.list_approved_at) {
        throw conflict('LIST_APPROVED', 'The check-in list for this class is already approved');
      }
      const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
      await c.query(
        'UPDATE session SET checkin_code = $2, checkin_opens_at = now(), checkin_closes_at = NULL WHERE id = $1',
        [id, code],
      );
      await audit(c, {
        instituteId: tenantId,
        actorId: request.user.sub,
        entity: 'session',
        entityId: id,
        action: 'checkin.open',
      });
      const fresh = await loadSession(c, id);
      return {
        session: presentSession(fresh, true),
        roster: presentRoster(await loadRoster(c, fresh)),
      };
    });
  });

  app.post('/sessions/:id/checkin/close', { preHandler: write }, async (request) => {
    const { id } = idParams.parse(request.params);
    const tenantId = request.tenant!.id;
    return withTenant(app.db.app, tenantId, async (c) => {
      await assertSession(c, request, id);
      await loadSession(c, id, true);
      await c.query(
        'UPDATE session SET checkin_closes_at = now() WHERE id = $1 AND checkin_closes_at IS NULL',
        [id],
      );
      await audit(c, {
        instituteId: tenantId,
        actorId: request.user.sub,
        entity: 'session',
        entityId: id,
        action: 'checkin.close',
      });
      const fresh = await loadSession(c, id);
      return {
        session: presentSession(fresh, true),
        roster: presentRoster(await loadRoster(c, fresh)),
      };
    });
  });

  // Approves everyone who checked in and marks every other enrolled student Absent.
  app.post('/sessions/:id/checkin/approve-all', { preHandler: write }, async (request) => {
    const { id } = idParams.parse(request.params);
    const tenantId = request.tenant!.id;
    return withTenant(app.db.app, tenantId, async (c) => {
      await assertSession(c, request, id);
      const s = await loadSession(c, id, true);
      assertMarkable(s);
      const confirmed = await c.query(
        `UPDATE attendance SET confirmed = true, marked_by = $2, updated_at = now()
          WHERE session_id = $1 AND source = 'self_checkin' AND confirmed = false`,
        [id, request.user.sub],
      );
      const absent = await c.query(
        `INSERT INTO attendance (institute_id, session_id, enrollment_id, status, source, confirmed, marked_by)
         SELECT $1, $2, e.id, 'absent', 'teacher', true, $3
           FROM enrollment e
           JOIN session s ON s.id = $2
           JOIN institute i ON i.id = s.institute_id
          WHERE ${enrolledForSession}
            AND NOT EXISTS (SELECT 1 FROM attendance a WHERE a.session_id = $2 AND a.enrollment_id = e.id)`,
        [tenantId, id, request.user.sub],
      );
      await c.query(
        `UPDATE session SET status = 'held', list_approved_at = now(), marked_by = $2, marked_at = now(),
                            checkin_closes_at = coalesce(checkin_closes_at, now())
          WHERE id = $1`,
        [id, request.user.sub],
      );
      await audit(c, {
        instituteId: tenantId,
        actorId: request.user.sub,
        entity: 'session',
        entityId: id,
        action: 'checkin.approve_all',
        after: { approved: confirmed.rowCount, markedAbsent: absent.rowCount },
      });
      const fresh = await loadSession(c, id);
      return {
        session: presentSession(fresh, true),
        roster: presentRoster(await loadRoster(c, fresh)),
      };
    });
  });

  app.post('/sessions/:id/cancel', { preHandler: write }, async (request) => {
    const { id } = idParams.parse(request.params);
    const { reason } = z
      .object({ reason: z.string().trim().max(200).optional() })
      .parse(request.body ?? {});
    const tenantId = request.tenant!.id;
    return withTenant(app.db.app, tenantId, async (c) => {
      await assertSession(c, request, id);
      const s = await loadSession(c, id, true);
      if (s.status === 'cancelled')
        throw conflict('ALREADY_CANCELLED', 'This class is already cancelled');
      const marked = await c.query('SELECT 1 FROM attendance WHERE session_id = $1 LIMIT 1', [id]);
      if (marked.rowCount) {
        throw conflict('HAS_ATTENDANCE', 'Attendance was already recorded for this class');
      }
      await c.query(
        `UPDATE session SET status = 'cancelled', cancel_reason = $2,
                            checkin_closes_at = coalesce(checkin_closes_at, now())
          WHERE id = $1`,
        [id, reason ?? null],
      );
      await audit(c, {
        instituteId: tenantId,
        actorId: request.user.sub,
        entity: 'session',
        entityId: id,
        action: 'session.cancel',
        after: { reason },
      });
      await notifySessionsCancelled(c, [id], reason);
      return { session: presentSession(await loadSession(c, id), true) };
    });
  });

  // An extra (makeup) class outside the weekly schedule.
  app.post('/batches/:id/sessions', { preHandler: write }, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    // Forms enter a tuition-local wall time. Keep accepting explicit instants from API clients.
    const durationMin = z.number().int().min(15).max(600);
    const body = z
      .union([
        z.object({
          date: isoDate,
          startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
          durationMin,
        }),
        z.object({ startsAt: z.string().datetime({ offset: true }), durationMin }),
      ])
      .parse(request.body);
    const tenantId = request.tenant!.id;
    try {
      const session = await withTenant(app.db.app, tenantId, async (c) => {
        await assertBatch(c, request, id);
        const b = await c.query<{ status: string }>('SELECT status FROM batch WHERE id = $1', [id]);
        if (!b.rows[0]) throw notFound('Batch not found');
        if (b.rows[0].status !== 'active')
          throw badRequest('BATCH_ARCHIVED', 'This batch is archived');
        const { rows } = await c.query<{ id: string }>(
          `INSERT INTO session (institute_id, batch_id, starts_at, ends_at, is_extra)
           SELECT i.id, $2, t.start_at, t.start_at + make_interval(mins => $4), true
             FROM institute i
             CROSS JOIN LATERAL (
               SELECT coalesce($3::timestamptz, $5::timestamp AT TIME ZONE i.timezone) AS start_at
             ) t
            WHERE i.id = $1 AND ($5::timestamp IS NULL OR (t.start_at AT TIME ZONE i.timezone) = $5::timestamp)
           RETURNING id`,
          [
            tenantId,
            id,
            'startsAt' in body ? body.startsAt : null,
            body.durationMin,
            'date' in body ? `${body.date}T${body.startTime}` : null,
          ],
        );
        if (!rows[0])
          throw badRequest('INVALID_TIME', 'That time does not exist in the tuition timezone');
        await audit(c, {
          instituteId: tenantId,
          actorId: request.user.sub,
          entity: 'session',
          entityId: rows[0]!.id,
          action: 'session.extra',
          after: body,
        });
        return presentSession(await loadSession(c, rows[0]!.id), true);
      });
      return reply.code(201).send({ session });
    } catch (err) {
      if (isUniqueViolation(err))
        throw conflict('SESSION_EXISTS', 'A class already starts at that time');
      throw err;
    }
  });

  // Student: enter the teacher's code to join the check-in list.
  app.post('/sessions/:id/checkin', { preHandler: [tenantGuard] }, async (request) => {
    if (request.user.role !== 'student') throw forbidden();
    const { id } = idParams.parse(request.params);
    const { code } = z
      .object({ code: z.string().regex(/^\d{6}$/, 'The code is 6 digits') })
      .parse(request.body);
    const tenantId = request.tenant!.id;
    const key = `${id}:${request.user.sub}`;
    // Reserve the attempt now. It is given back below only if the code turns out to be right.
    if (!guessesPerStudent.attempt(key) || !guessesPerClass.attempt(id)) {
      throw new AppError(429, 'RATE_LIMITED', 'Too many wrong codes. Ask your teacher for help.');
    }
    return withTenant(app.db.app, tenantId, async (c) => {
      const { rows } = await c.query<{ enrollment_id: string }>(
        `SELECT e.id AS enrollment_id
           FROM session s JOIN institute i ON i.id = s.institute_id
           JOIN enrollment e ON ${enrolledForSession}
          WHERE s.id = $1 AND e.student_id = $2 AND e.status = 'active'`,
        [id, request.user.sub],
      );
      // Same answer whether the class does not exist or the student is not in it.
      if (!rows[0]) throw notFound('Class not found');
      const s = await loadSession(c, id, true);
      if (!s.checkin_open) throw conflict('CHECKIN_CLOSED', 'Check-in is not open for this class');
      if (s.checkin_code !== code) {
        throw badRequest('INVALID_CODE', 'That code is not right. Check with your teacher.');
      }
      const res = await c.query(
        `INSERT INTO attendance (institute_id, session_id, enrollment_id, status, source, confirmed)
         VALUES ($1, $2, $3, 'present', 'self_checkin', false)
         ON CONFLICT (session_id, enrollment_id) DO NOTHING`,
        [tenantId, id, rows[0].enrollment_id],
      );
      guessesPerStudent.clear(key);
      guessesPerClass.release(id);
      return { checkedIn: true, alreadyCheckedIn: res.rowCount === 0 };
    });
  });
}
