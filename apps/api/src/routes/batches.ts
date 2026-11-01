import { isoDate as date } from '../validation.js';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { audit, withTenant } from '../db/pool.js';
import { badRequest, forbidden, notFound } from '../errors.js';
import { approvedOnly, ownerScope, staffOnly, tenantGuard } from '../guards.js';
import { assertBatch } from '../scope.js';
import { batchClashes, generateSessions, resyncBatchSessions } from '../sessions.js';

// Money is in minor units (paise), e.g. ₹1,500 = 150000.
const money = z.number().int().min(0).max(100_000_000);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24-hour)');

const scheduleRule = z.object({
  weekday: z.number().int().min(0).max(6), // 0 = Sunday
  startTime: time,
  durationMin: z.number().int().min(15).max(600),
});

const scheduleSchema = z
  .array(scheduleRule)
  .max(14)
  .refine(
    (rules) => new Set(rules.map((r) => `${r.weekday}-${r.startTime}`)).size === rules.length,
    'Duplicate schedule entries',
  );

const createBody = z
  .object({
    name: z.string().trim().min(1).max(120),
    subject: z.string().trim().max(120).optional(),
    location: z.string().trim().max(200).optional(),
    startDate: date,
    endDate: date.optional(),
    monthlyFee: money,
    admissionFee: money.optional(),
    schedule: scheduleSchema.default([]),
    // Admin only: who teaches this batch. A teacher always creates for themself.
    teacherId: z.string().uuid().optional(),
  })
  .refine((b) => !b.endDate || b.endDate >= b.startDate, {
    message: 'End date must not be before the start date',
    path: ['endDate'],
  });

const updateBody = z
  .object({
    name: z.string().trim().min(1).max(120),
    subject: z.string().trim().max(120).nullable(),
    location: z.string().trim().max(200).nullable(),
    startDate: date,
    endDate: date.nullable(),
    monthlyFee: money,
    admissionFee: money.nullable(),
    // Admin only: hand the batch to another teacher.
    teacherId: z.string().uuid(),
  })
  .partial()
  .refine((b) => Object.keys(b).length > 0, 'Nothing to update');

const idParams = z.object({ id: z.string().uuid() });

interface BatchRow {
  id: string;
  name: string;
  subject: string | null;
  location: string | null;
  start_date: string;
  end_date: string | null;
  monthly_fee: number;
  admission_fee: number | null;
  status: string;
  active_students: number;
  owner_teacher_id: string;
  teacher_name: string | null;
}

interface RuleRow {
  batch_id: string;
  weekday: number;
  start_time: string;
  duration_min: number;
}

const BATCH_SELECT = `
  SELECT b.id, b.name, b.subject, b.location, b.start_date, b.end_date, b.monthly_fee,
         b.admission_fee, b.status, b.owner_teacher_id,
         (SELECT t.full_name FROM app_user t WHERE t.id = b.owner_teacher_id) AS teacher_name,
         (SELECT count(*) FROM enrollment e WHERE e.batch_id = b.id AND e.status = 'active')
           AS active_students
    FROM batch b`;

async function loadBatches(
  client: pg.PoolClient,
  where: string,
  params: unknown[],
): Promise<ReturnType<typeof presentBatch>[]> {
  const { rows } = await client.query<BatchRow>(
    `${BATCH_SELECT} ${where} ORDER BY b.status, b.name`,
    params,
  );
  if (rows.length === 0) return [];
  const rules = await client.query<RuleRow>(
    `SELECT batch_id, weekday, start_time, duration_min FROM schedule_rule
      WHERE batch_id = ANY($1) ORDER BY weekday, start_time`,
    [rows.map((r) => r.id)],
  );
  return rows.map((r) =>
    presentBatch(
      r,
      rules.rows.filter((x) => x.batch_id === r.id),
    ),
  );
}

function presentBatch(b: BatchRow, rules: RuleRow[]) {
  return {
    id: b.id,
    name: b.name,
    subject: b.subject,
    location: b.location,
    startDate: b.start_date,
    endDate: b.end_date,
    monthlyFee: b.monthly_fee,
    admissionFee: b.admission_fee,
    status: b.status,
    teacher: { id: b.owner_teacher_id, name: b.teacher_name },
    activeStudents: b.active_students,
    schedule: rules.map((r) => ({
      weekday: r.weekday,
      startTime: r.start_time.slice(0, 5),
      durationMin: r.duration_min,
    })),
  };
}

/** Someone who can teach here: a teacher, or an admin who also teaches. */
async function assertTeacher(client: pg.PoolClient, userId: string): Promise<void> {
  const { rowCount } = await client.query(
    `SELECT 1 FROM app_user
      WHERE id = $1 AND status = 'active' AND (role = 'teacher' OR (role = 'admin' AND also_teaches))`,
    [userId],
  );
  if (!rowCount) throw badRequest('NOT_A_TEACHER', 'Pick a teacher who works in this tuition');
}

async function replaceSchedule(
  client: pg.PoolClient,
  instituteId: string,
  batchId: string,
  rules: z.infer<typeof scheduleSchema>,
) {
  await client.query('DELETE FROM schedule_rule WHERE batch_id = $1', [batchId]);
  for (const r of rules) {
    await client.query(
      `INSERT INTO schedule_rule (institute_id, batch_id, weekday, start_time, duration_min)
       VALUES ($1, $2, $3, $4, $5)`,
      [instituteId, batchId, r.weekday, r.startTime, r.durationMin],
    );
  }
}

export async function batchRoutes(app: FastifyInstance): Promise<void> {
  const write = [tenantGuard, staffOnly, approvedOnly];

  app.post('/batches', { preHandler: write }, async (request, reply) => {
    const body = createBody.parse(request.body);
    const tenantId = request.tenant!.id;
    // A teacher creates for themself. An admin names the teacher (or themself, if they teach).
    const isAdmin = request.user.role === 'admin';
    if (!isAdmin && body.teacherId && body.teacherId !== request.user.sub) throw forbidden();
    const owner = isAdmin ? (body.teacherId ?? request.user.sub) : request.user.sub;
    const result = await withTenant(app.db.app, tenantId, async (c) => {
      await assertTeacher(c, owner);
      const { rows } = await c.query<{ id: string }>(
        `INSERT INTO batch (institute_id, owner_teacher_id, name, subject, location, start_date,
                            end_date, monthly_fee, admission_fee)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [
          tenantId,
          owner,
          body.name,
          body.subject ?? null,
          body.location ?? null,
          body.startDate,
          body.endDate ?? null,
          body.monthlyFee,
          body.admissionFee ?? null,
        ],
      );
      const id = rows[0]!.id;
      await replaceSchedule(c, tenantId, id, body.schedule);
      await generateSessions(c, { instituteId: tenantId, batchId: id });
      await audit(c, {
        instituteId: tenantId,
        actorId: request.user.sub,
        entity: 'batch',
        entityId: id,
        action: 'batch.create',
        after: body,
      });
      const [batch] = await loadBatches(c, 'WHERE b.id = $1', [id]);
      return { batch, warnings: await scheduleWarnings(c, id) };
    });
    return reply.code(201).send(result);
  });

  app.get('/batches', { preHandler: [tenantGuard] }, async (request) => {
    const { status } = z
      .object({ status: z.enum(['active', 'archived']).optional() })
      .parse(request.query);
    const tenantId = request.tenant!.id;
    const isStaff = request.user.role === 'teacher' || request.user.role === 'admin';
    const batches = await withTenant(app.db.app, tenantId, (c) =>
      loadBatches(
        c,
        `WHERE ($1::text IS NULL OR b.status = $1)
           AND ($4::uuid IS NULL OR b.owner_teacher_id = $4)
           AND ($2::boolean OR EXISTS (
                 SELECT 1 FROM enrollment e
                  WHERE e.batch_id = b.id AND e.student_id = $3 AND e.status = 'active'))`,
        [status ?? null, isStaff, request.user.sub, ownerScope(request)],
      ),
    );
    return { batches };
  });

  // Teacher: what each batch card needs besides its own columns: next class, money still owed, and
  // how many students are below the low-attendance level.
  app.get('/batches/overview', { preHandler: [tenantGuard, staffOnly] }, async (request) => {
    return withTenant(app.db.app, request.tenant!.id, async (c) => {
      const { rows } = await c.query(
        `SELECT b.id,
                (SELECT min(s.starts_at) FROM session s
                  WHERE s.batch_id = b.id AND s.status = 'scheduled' AND s.ends_at > now()) AS next_class_at,
                coalesce((SELECT sum(i.amount_due - coalesce(p.paid, 0))
                            FROM invoice i
                            JOIN enrollment e ON e.id = i.enrollment_id
                            LEFT JOIN LATERAL (SELECT sum(amount) AS paid FROM payment WHERE invoice_id = i.id) p ON true
                           WHERE e.batch_id = b.id AND i.status IN ('due', 'partially_paid', 'pending_approval')), 0)::bigint AS due,
                (SELECT count(*) FROM (
                   SELECT e.id
                     FROM enrollment e
                     JOIN attendance a ON a.enrollment_id = e.id AND (a.source <> 'self_checkin' OR a.confirmed)
                     JOIN session s ON s.id = a.session_id AND s.status = 'held'
                    WHERE e.batch_id = b.id AND e.status = 'active'
                    GROUP BY e.id
                   HAVING count(*) FILTER (WHERE a.status = 'present') * 100.0 / count(*) < i.low_attendance_pct) x)::int AS low_count
           FROM batch b JOIN institute i ON i.id = b.institute_id
          WHERE ($1::uuid IS NULL OR b.owner_teacher_id = $1)`,
        [ownerScope(request)],
      );
      return {
        batches: rows.map((r) => ({
          id: r.id as string,
          nextClassAt: r.next_class_at as Date | null,
          dueAmount: Number(r.due),
          lowAttendanceCount: r.low_count as number,
        })),
      };
    });
  });

  app.get('/batches/:id', { preHandler: [tenantGuard] }, async (request) => {
    const { id } = idParams.parse(request.params);
    const isStaff = request.user.role === 'teacher' || request.user.role === 'admin';
    const batch = await withTenant(app.db.app, request.tenant!.id, async (c) => {
      const [b] = await loadBatches(
        c,
        `WHERE b.id = $1 AND ($4::uuid IS NULL OR b.owner_teacher_id = $4)
           AND ($2::boolean OR EXISTS (
           SELECT 1 FROM enrollment e
            WHERE e.batch_id = b.id AND e.student_id = $3 AND e.status = 'active'))`,
        [id, isStaff, request.user.sub, ownerScope(request)],
      );
      return b;
    });
    if (!batch) throw notFound('Batch not found');
    return { batch };
  });

  app.patch('/batches/:id', { preHandler: write }, async (request) => {
    const { id } = idParams.parse(request.params);
    const body = updateBody.parse(request.body);
    const tenantId = request.tenant!.id;
    if (body.teacherId && request.user.role !== 'admin') throw forbidden();
    return withTenant(app.db.app, tenantId, async (c) => {
      await assertBatch(c, request, id);
      const before = (await c.query('SELECT * FROM batch WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!before) throw notFound('Batch not found');
      if (body.teacherId) {
        await assertTeacher(c, body.teacherId);
        await c.query('UPDATE batch SET owner_teacher_id = $2 WHERE id = $1', [id, body.teacherId]);
      }
      const has = (k: keyof typeof body) => k in body;
      await c.query(
        `UPDATE batch SET
           name          = CASE WHEN $2  THEN $3  ELSE name END,
           subject       = CASE WHEN $4  THEN $5  ELSE subject END,
           location      = CASE WHEN $6  THEN $7  ELSE location END,
           start_date    = CASE WHEN $8  THEN $9  ELSE start_date END,
           end_date      = CASE WHEN $10 THEN $11 ELSE end_date END,
           monthly_fee   = CASE WHEN $12 THEN $13 ELSE monthly_fee END,
           admission_fee = CASE WHEN $14 THEN $15 ELSE admission_fee END
         WHERE id = $1`,
        [
          id,
          has('name'),
          body.name ?? null,
          has('subject'),
          body.subject ?? null,
          has('location'),
          body.location ?? null,
          has('startDate'),
          body.startDate ?? null,
          has('endDate'),
          body.endDate ?? null,
          has('monthlyFee'),
          body.monthlyFee ?? null,
          has('admissionFee'),
          body.admissionFee ?? null,
        ],
      );
      const [after] = await loadBatches(c, 'WHERE b.id = $1', [id]);
      if (after && after.endDate && after.endDate < after.startDate) {
        throw badRequest('INVALID_DATES', 'End date must not be before the start date');
      }
      if (has('startDate') || has('endDate')) await resyncBatchSessions(c, tenantId, id);
      await audit(c, {
        instituteId: tenantId,
        actorId: request.user.sub,
        entity: 'batch',
        entityId: id,
        action: 'batch.update',
        before,
        after: body,
      });
      return { batch: after };
    });
  });

  app.put('/batches/:id/schedule', { preHandler: write }, async (request) => {
    const { id } = idParams.parse(request.params);
    const rules = scheduleSchema.parse((request.body as { schedule?: unknown } | null)?.schedule);
    const tenantId = request.tenant!.id;
    return withTenant(app.db.app, tenantId, async (c) => {
      await assertBatch(c, request, id);
      const found = await c.query('SELECT 1 FROM batch WHERE id = $1 FOR UPDATE', [id]);
      if (!found.rowCount) throw notFound('Batch not found');
      await replaceSchedule(c, tenantId, id, rules);
      await resyncBatchSessions(c, tenantId, id);
      await audit(c, {
        instituteId: tenantId,
        actorId: request.user.sub,
        entity: 'batch',
        entityId: id,
        action: 'batch.schedule',
        after: rules,
      });
      const [batch] = await loadBatches(c, 'WHERE b.id = $1', [id]);
      return { batch, warnings: await scheduleWarnings(c, id) };
    });
  });

  app.post('/batches/:id/archive', { preHandler: write }, async (request) => {
    const { id } = idParams.parse(request.params);
    const tenantId = request.tenant!.id;
    return withTenant(app.db.app, tenantId, async (c) => {
      await assertBatch(c, request, id);
      // The archive day is kept so billing still counts the batch's students up to that day.
      const res = await c.query(
        `UPDATE batch b SET status = 'archived', archived_on = (now() AT TIME ZONE i.timezone)::date
           FROM institute i
          WHERE b.id = $1 AND i.id = b.institute_id AND b.status = 'active'`,
        [id],
      );
      if (!res.rowCount) throw notFound('Batch not found');
      // Archived batches are read-only: drop their future untouched sessions.
      await c.query(
        `DELETE FROM session s
          WHERE s.batch_id = $1 AND s.status = 'scheduled' AND s.is_extra = false
            AND s.checkin_code IS NULL AND s.starts_at > now()
            AND NOT EXISTS (SELECT 1 FROM attendance a WHERE a.session_id = s.id)`,
        [id],
      );
      await audit(c, {
        instituteId: tenantId,
        actorId: request.user.sub,
        entity: 'batch',
        entityId: id,
        action: 'batch.archive',
      });
      const [batch] = await loadBatches(c, 'WHERE b.id = $1', [id]);
      return { batch };
    });
  });

  app.get('/batches/:id/sessions', { preHandler: [tenantGuard] }, async (request) => {
    const { id } = idParams.parse(request.params);
    const q = z.object({ from: date.optional(), to: date.optional() }).parse(request.query);
    const isStaff = request.user.role === 'teacher' || request.user.role === 'admin';
    const rows = await withTenant(app.db.app, request.tenant!.id, async (c) => {
      const visible = await c.query(
        `SELECT 1 FROM batch b WHERE b.id = $1 AND ($4::uuid IS NULL OR b.owner_teacher_id = $4)
            AND ($2::boolean OR EXISTS (
           SELECT 1 FROM enrollment e
            WHERE e.batch_id = b.id AND e.student_id = $3 AND e.status = 'active'))`,
        [id, isStaff, request.user.sub, ownerScope(request)],
      );
      if (!visible.rowCount) throw notFound('Batch not found');
      return (
        await c.query<{
          id: string;
          starts_at: Date;
          ends_at: Date;
          status: string;
          cancel_reason: string | null;
          is_extra: boolean;
        }>(
          `SELECT s.id, s.starts_at, s.ends_at, s.status, s.cancel_reason, s.is_extra
             FROM session s JOIN institute i ON i.id = s.institute_id
            WHERE s.batch_id = $1
              AND (s.starts_at AT TIME ZONE i.timezone)::date >= coalesce($2::date, (now() AT TIME ZONE i.timezone)::date)
              AND ($3::date IS NULL OR (s.starts_at AT TIME ZONE i.timezone)::date <= $3)
            ORDER BY s.starts_at`,
          [id, q.from ?? null, q.to ?? null],
        )
      ).rows;
    });
    return {
      sessions: rows.map((s) => ({
        id: s.id,
        startsAt: s.starts_at,
        endsAt: s.ends_at,
        status: s.status,
        cancelReason: s.cancel_reason,
        isExtra: s.is_extra,
      })),
    };
  });
}

async function scheduleWarnings(client: pg.PoolClient, batchId: string) {
  const clashes = await batchClashes(client, batchId);
  return clashes.map((c) => ({ code: 'SCHEDULE_CLASH', batchId: c.batchId, name: c.name }));
}
