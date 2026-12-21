import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit, withTenant } from '../db/pool.js';
import { notFound } from '../errors.js';
import { adminOnly, approvedOnly, ownerScope, staffOnly, tenantGuard } from '../guards.js';

interface StudentRow {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  guardian_name: string | null;
  guardian_phone: string | null;
  status: string;
  created_at: Date;
  active_batches: number;
  /** False for a student outside the teacher's batches: only the name may be shown. */
  in_scope: boolean;
}

// A teacher sees contact details only for students in their own batches; others show a name only.
const present = (s: StudentRow) => ({
  id: s.id,
  fullName: s.full_name,
  email: s.in_scope ? s.email : null,
  phone: s.in_scope ? s.phone : null,
  guardianName: s.in_scope ? s.guardian_name : null,
  guardianPhone: s.in_scope ? s.guardian_phone : null,
  nameOnly: !s.in_scope,
  status: s.status,
  createdAt: s.created_at,
  activeBatches: s.active_batches,
});

// $n is the placeholder holding the teacher id to narrow by (null for the admin).
const selectFor = (n: string) => `
  SELECT u.id, u.full_name, u.email, u.phone, u.guardian_name, u.guardian_phone, u.status,
         u.created_at,
         (SELECT count(*) FROM enrollment e JOIN batch b ON b.id = e.batch_id
           WHERE e.student_id = u.id AND e.status = 'active'
             AND (${n}::uuid IS NULL OR b.owner_teacher_id = ${n})) AS active_batches,
         (${n}::uuid IS NULL OR EXISTS (
            SELECT 1 FROM enrollment e JOIN batch b ON b.id = e.batch_id
             WHERE e.student_id = u.id AND b.owner_teacher_id = ${n})) AS in_scope
    FROM app_user u`;

// A student the teacher may open: someone in one of their batches.
const mine = (n: string) => `(${n}::uuid IS NULL OR EXISTS (
  SELECT 1 FROM enrollment e JOIN batch b ON b.id = e.batch_id
   WHERE e.student_id = u.id AND b.owner_teacher_id = ${n}))`;

export async function studentRoutes(app: FastifyInstance): Promise<void> {
  const read = [tenantGuard, staffOnly];
  // Taking a student out of the tuition is the admin's call.
  const write = [tenantGuard, adminOnly, approvedOnly];

  // The workspace's student directory. `notInBatch` hides students already enrolled there,
  // which is what the enroll picker uses.
  app.get('/students', { preHandler: read }, async (request) => {
    const q = z
      .object({
        q: z.string().trim().max(100).optional(),
        status: z.enum(['active', 'inactive']).optional(),
        notInBatch: z.string().uuid().optional(),
        unassigned: z.enum(['true']).optional(),
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(100).default(25),
      })
      .parse(request.query);
    const like = q.q ? `%${q.q.replace(/[\\%_]/g, '\\$&')}%` : null;

    return withTenant(app.db.app, request.tenant!.id, async (c) => {
      const where = `WHERE u.role = 'student'
        AND ($1::text IS NULL OR u.full_name ILIKE $1 OR u.email ILIKE $1 OR u.phone ILIKE $1)
        AND ($2::text IS NULL OR u.status = $2)
        AND ($3::uuid IS NULL OR NOT EXISTS (
              SELECT 1 FROM enrollment e
               WHERE e.student_id = u.id AND e.batch_id = $3 AND e.status = 'active'))
        AND ($4::boolean IS NOT TRUE OR (u.status = 'active' AND NOT EXISTS (
              SELECT 1 FROM enrollment e WHERE e.student_id = u.id AND e.status = 'active')))
        AND ($5::uuid IS NULL OR ${mine('$5')} OR (u.status = 'active' AND NOT EXISTS (
              SELECT 1 FROM enrollment e WHERE e.student_id = u.id AND e.status = 'active')))`;
      const params = [
        like,
        q.status ?? null,
        q.notInBatch ?? null,
        q.unassigned === 'true',
        ownerScope(request),
      ];
      const total = await c.query<{ n: number }>(
        `SELECT count(*) AS n FROM app_user u ${where}`,
        params,
      );
      const { rows } = await c.query<StudentRow>(
        `${selectFor('$5')} ${where} ORDER BY u.full_name, u.created_at, u.id LIMIT $6 OFFSET $7`,
        [...params, q.pageSize, (q.page - 1) * q.pageSize],
      );
      return {
        students: rows.map(present),
        page: q.page,
        pageSize: q.pageSize,
        total: total.rows[0]!.n,
      };
    });
  });

  app.get('/students/:id', { preHandler: read }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    return withTenant(app.db.app, request.tenant!.id, async (c) => {
      const { rows } = await c.query<StudentRow>(
        `${selectFor('$2')} WHERE u.id = $1 AND u.role = 'student' AND ${mine('$2')}`,
        [id, ownerScope(request)],
      );
      if (!rows[0]) throw notFound('Student not found');
      const enrollments = await c.query(
        `SELECT e.id, e.batch_id AS "batchId", b.name AS "batchName", e.status,
                e.joined_on AS "joinedOn", e.left_on AS "leftOn"
           FROM enrollment e JOIN batch b ON b.id = e.batch_id
          WHERE e.student_id = $1 AND ($2::uuid IS NULL OR b.owner_teacher_id = $2)
          ORDER BY e.joined_on DESC`,
        [id, ownerScope(request)],
      );
      return { student: present(rows[0]), enrollments: enrollments.rows };
    });
  });

  // Everything the teacher wants on one student: batches with attendance, invoices and payments.
  app.get('/students/:id/profile', { preHandler: read }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    return withTenant(app.db.app, request.tenant!.id, async (c) => {
      const { rows } = await c.query<StudentRow>(
        `${selectFor('$2')} WHERE u.id = $1 AND u.role = 'student' AND ${mine('$2')}`,
        [id, ownerScope(request)],
      );
      if (!rows[0]) throw notFound('Student not found');
      const enrollments = await c.query(
        `SELECT e.id, e.batch_id AS "batchId", b.name AS "batchName", e.status,
                e.joined_on AS "joinedOn", e.left_on AS "leftOn",
                count(a.id) FILTER (WHERE a.status = 'present' AND s.status = 'held')::int AS present,
                count(a.id) FILTER (WHERE a.status = 'absent' AND s.status = 'held')::int AS absent
           FROM enrollment e
           JOIN batch b ON b.id = e.batch_id
           LEFT JOIN attendance a ON a.enrollment_id = e.id AND (a.source <> 'self_checkin' OR a.confirmed)
           LEFT JOIN session s ON s.id = a.session_id
          WHERE e.student_id = $1 AND ($2::uuid IS NULL OR b.owner_teacher_id = $2)
          GROUP BY e.id, b.name ORDER BY e.joined_on DESC`,
        [id, ownerScope(request)],
      );
      const invoices = await c.query(
        `SELECT i.id, b.name AS "batchName", i.kind, i.period, i.amount_due AS "amountDue",
                i.due_date AS "dueDate", i.status,
                coalesce((SELECT sum(p.amount) FROM payment p WHERE p.invoice_id = i.id), 0)::bigint AS paid
           FROM invoice i
           JOIN enrollment e ON e.id = i.enrollment_id
           JOIN batch b ON b.id = e.batch_id
          WHERE e.student_id = $1 AND i.status <> 'void'
            AND ($2::uuid IS NULL OR b.owner_teacher_id = $2)
          ORDER BY i.period DESC NULLS LAST, i.created_at DESC LIMIT 60`,
        [id, ownerScope(request)],
      );
      return { student: present(rows[0]), enrollments: enrollments.rows, invoices: invoices.rows };
    });
  });

  // Deactivating keeps all history, withdraws active enrollments (no new invoices) and ends sessions.
  app.patch('/students/:id/status', { preHandler: write }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const { status } = z.object({ status: z.enum(['active', 'inactive']) }).parse(request.body);
    const tenantId = request.tenant!.id;
    return withTenant(app.db.app, tenantId, async (c) => {
      const res = await c.query(
        "UPDATE app_user SET status = $2 WHERE id = $1 AND role = 'student' RETURNING id",
        [id, status],
      );
      if (!res.rowCount) throw notFound('Student not found');
      if (status === 'inactive') {
        await c.query(
          `UPDATE enrollment SET status = 'withdrawn', left_on = (now() AT TIME ZONE (SELECT timezone FROM institute WHERE id = app_current_institute()))::date
            WHERE student_id = $1 AND status = 'active'`,
          [id],
        );
        await c.query(
          'UPDATE refresh_token SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
          [id],
        );
      }
      await audit(c, {
        instituteId: tenantId,
        actorId: request.user.sub,
        entity: 'app_user',
        entityId: id,
        action: `student.${status === 'inactive' ? 'deactivate' : 'reactivate'}`,
      });
      const { rows } = await c.query<StudentRow>(`${selectFor('$2')} WHERE u.id = $1`, [id, null]);
      return { student: present(rows[0]!) };
    });
  });
}
