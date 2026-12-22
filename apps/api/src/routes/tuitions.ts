import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { withTenant } from '../db/pool.js';
import { forbidden, notFound } from '../errors.js';
import { personGuard, tenantGuard } from '../guards.js';
import { JOIN_TARGET_SQL, requestToJoin, type JoinTarget } from '../joining.js';
import { membershipsOfPerson, personById, siblingsOf } from '../people.js';
import {
  createRefreshToken,
  sessionBody,
  setRefreshCookie,
  signAccessToken,
  type SessionInstitute,
} from '../session.js';

// A student in several tuitions: switch between them, join another, and see them together.
// Cross-tuition reads use the platform role through people.ts, always starting from the signed-in
// student's own id.
export async function tuitionRoutes(app: FastifyInstance): Promise<void> {
  const studentOnly = async (request: { user: { role: string } }) => {
    if (request.user.role !== 'student') throw forbidden();
  };
  const guard = [tenantGuard, studentOnly];

  const asInstitute = (r: {
    institute_id: string;
    slug: string;
    institute_name: string;
    timezone: string;
    approval_status: string;
    institute_status: string;
  }): SessionInstitute => ({
    id: r.institute_id,
    slug: r.slug,
    name: r.institute_name,
    timezone: r.timezone,
    approval_status: r.approval_status,
    status: r.institute_status,
  });

  // The student's tuitions, each with what they owe there.
  app.get('/me/tuitions', { preHandler: guard }, async (request) => {
    const sibs = await siblingsOf(app.db.platform, request.user.sub);
    const { rows } = await app.db.platform.query<{
      user_id: string;
      due: string;
      overdue: boolean;
    }>(
      `SELECT u.id AS user_id,
              coalesce(sum(i.amount_due - coalesce(p.paid, 0)), 0) AS due,
              coalesce(bool_or(i.due_date < (now() AT TIME ZONE ins.timezone)::date), false) AS overdue
         FROM app_user u
         JOIN institute ins ON ins.id = u.institute_id
         LEFT JOIN enrollment e ON e.student_id = u.id
         LEFT JOIN invoice i ON i.enrollment_id = e.id AND i.status IN ('due', 'partially_paid', 'pending_approval')
         LEFT JOIN LATERAL (SELECT sum(amount) AS paid FROM payment WHERE invoice_id = i.id) p ON true
        WHERE u.id = ANY($1::uuid[])
        GROUP BY u.id, ins.timezone`,
      [sibs.map((s) => s.id)],
    );
    const owed = new Map(rows.map((r) => [r.user_id, r]));
    return {
      tuitions: sibs.map((s) => ({
        slug: s.slug,
        name: s.institute_name,
        current: s.id === request.user.sub,
        status: s.institute_status,
        dueAmount: Number(owed.get(s.id)?.due ?? 0),
        overdue: owed.get(s.id)?.overdue ?? false,
      })),
    };
  });

  // Moves into one of the student's own tuitions with a fresh session for it. Works from inside another
  // tuition and from a profile that has no tuition open.
  app.post('/auth/switch', { preHandler: [personGuard] }, async (request, reply) => {
    const { slug } = z.object({ slug: z.string().min(1).max(60) }).parse(request.body);
    const sibs = await membershipsOfPerson(app.db.platform, request.personId!);
    const target = sibs.find((s) => s.slug === slug);
    if (!target) throw notFound('That is not one of your tuitions');
    const cookie = await withTenant(app.db.app, target.institute_id, (c) =>
      createRefreshToken(c, target.institute_id, target.id),
    );
    setRefreshCookie(app, reply, cookie);
    const user = {
      id: target.id,
      role: target.role,
      email: target.email,
      full_name: target.full_name,
    };
    return sessionBody(signAccessToken(app, user, target.institute_id), user, asInstitute(target));
  });

  // The student's own page: their profile, the tuitions they are in, and requests still waiting.
  app.get('/me/hub', { preHandler: [personGuard] }, async (request) => {
    const person = await personById(app.db.platform, request.personId!);
    if (!person) throw forbidden();
    const tuitions = await membershipsOfPerson(app.db.platform, person.id);
    const requests = await app.db.platform.query(
      `SELECT r.id, r.status, r.created_at AS "createdAt", i.slug, i.name, i.subject, i.contact_phone AS "contactPhone"
         FROM join_request r JOIN institute i ON i.id = r.institute_id
        WHERE r.person_id = $1 AND r.status IN ('pending', 'rejected')
        ORDER BY r.created_at DESC LIMIT 20`,
      [person.id],
    );
    return {
      profile: { fullName: person.full_name, email: person.email },
      tuitions: tuitions.map((t) => ({
        slug: t.slug,
        name: t.institute_name,
        status: t.institute_status,
      })),
      requests: requests.rows,
    };
  });

  // Ask to join a tuition with its code, or with the name from the teacher's link.
  app.post('/me/join', { preHandler: [personGuard] }, async (request, reply) => {
    const body = z
      .object({
        code: z.string().trim().min(4).max(20).optional(),
        slug: z.string().trim().min(1).max(60).optional(),
      })
      .refine((b) => b.code || b.slug, 'Give a tuition code or name')
      .parse(request.body);
    const where = body.code ? 'WHERE join_code = $1' : 'WHERE slug = $1';
    const tuition = (
      await app.db.app.query<JoinTarget>(`${JOIN_TARGET_SQL} ${where}`, [
        body.code ? body.code.toUpperCase().replace(/[^A-Z0-9]/g, '') : body.slug!.toLowerCase(),
      ])
    ).rows[0];
    if (!tuition) throw notFound('No tuition found. Check the code or the link');
    const person = await personById(app.db.platform, request.personId!);
    if (!person) throw forbidden();
    const result = await requestToJoin(app, tuition, person);
    return reply.code(result.status === 'member' ? 201 : 202).send({
      status: result.status,
      tuition: { slug: tuition.slug, name: tuition.name },
    });
  });

  app.post('/me/requests/:id/withdraw', { preHandler: [personGuard] }, async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const res = await app.db.platform.query(
      `UPDATE join_request SET status = 'withdrawn', decided_at = now()
        WHERE id = $1 AND person_id = $2 AND status = 'pending'`,
      [id, request.personId],
    );
    if (!res.rowCount) throw notFound('No waiting request found');
    return reply.code(204).send();
  });

  // Today's classes and what is owed, across every tuition the student is in.
  app.get('/me/overview', { preHandler: guard }, async (request) => {
    const sibs = await siblingsOf(app.db.platform, request.user.sub);
    const ids = sibs.map((s) => s.id);
    const today = await app.db.platform.query(
      `SELECT ins.slug, ins.name AS tuition, ins.timezone, s.id, b.name AS "batchName", s.starts_at AS "startsAt",
              s.ends_at AS "endsAt", s.status,
              (s.checkin_code IS NOT NULL AND s.checkin_closes_at IS NULL AND s.list_approved_at IS NULL
                 AND s.status <> 'cancelled' AND now() < s.ends_at + interval '2 hours') AS "checkinOpen",
              (SELECT a.status FROM attendance a WHERE a.session_id = s.id AND a.enrollment_id = e.id) AS "myStatus"
         FROM enrollment e
         JOIN batch b ON b.id = e.batch_id AND b.status = 'active'
         JOIN session s ON s.batch_id = b.id
         JOIN institute ins ON ins.id = s.institute_id
        WHERE e.student_id = ANY($1::uuid[]) AND e.status = 'active'
          AND (s.starts_at AT TIME ZONE ins.timezone)::date = (now() AT TIME ZONE ins.timezone)::date
        ORDER BY s.starts_at`,
      [ids],
    );
    const fees = await app.db.platform.query(
      `SELECT ins.slug, ins.name AS tuition, i.id, b.name AS "batchName", i.kind, i.period,
              (i.amount_due - coalesce(p.paid, 0))::bigint AS remaining, i.due_date AS "dueDate", i.status,
              (i.due_date < (now() AT TIME ZONE ins.timezone)::date) AS overdue
         FROM enrollment e
         JOIN batch b ON b.id = e.batch_id
         JOIN invoice i ON i.enrollment_id = e.id AND i.status IN ('due', 'partially_paid', 'pending_approval')
         JOIN institute ins ON ins.id = i.institute_id
         LEFT JOIN LATERAL (SELECT sum(amount) AS paid FROM payment WHERE invoice_id = i.id) p ON true
        WHERE e.student_id = ANY($1::uuid[])
        ORDER BY i.due_date`,
      [ids],
    );
    return {
      tuitions: sibs.map((s) => ({
        slug: s.slug,
        name: s.institute_name,
        current: s.id === request.user.sub,
      })),
      today: today.rows,
      fees: fees.rows.map((f) => ({ ...f, remaining: Number(f.remaining) })),
    };
  });

  app.get('/me/profile', { preHandler: [personGuard] }, async (request) => {
    const person = await personById(app.db.platform, request.personId!);
    if (!person) throw forbidden();
    const tuitions = await membershipsOfPerson(app.db.platform, person.id);
    return {
      profile: {
        fullName: person.full_name,
        email: person.email,
        phone: person.phone,
        guardianName: person.guardian_name,
        guardianPhone: person.guardian_phone,
        shared: tuitions.length > 0,
      },
      tuitions: tuitions.map((s) => s.institute_name),
    };
  });

  // Name, phone and guardian are about the person, so they change in every tuition.
  app.patch('/me/profile', { preHandler: [personGuard] }, async (request) => {
    const body = z
      .object({
        fullName: z.string().trim().min(1).max(120),
        phone: z.string().trim().min(5).max(20),
        guardianName: z.string().trim().max(120).nullable(),
        guardianPhone: z.string().trim().max(20).nullable(),
      })
      .partial()
      .strict()
      .parse(request.body);
    const cols: Record<string, string> = {
      fullName: 'full_name',
      phone: 'phone',
      guardianName: 'guardian_name',
      guardianPhone: 'guardian_phone',
    };
    const keys = Object.keys(body) as (keyof typeof body)[];
    if (keys.length > 0) {
      const sets = keys.map((k, i) => `${cols[k]} = $${i + 2}`).join(', ');
      const values = keys.map((k) => body[k]);
      await app.db.platform.query(`UPDATE person SET ${sets} WHERE id = $1`, [
        request.personId,
        ...values,
      ]);
      await app.db.platform.query(`UPDATE app_user SET ${sets} WHERE person_id = $1`, [
        request.personId,
        ...values,
      ]);
    }
    return { ok: true };
  });
}
