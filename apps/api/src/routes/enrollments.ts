import { isoDate as date } from '../validation.js';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { audit, isUniqueViolation, withTenant } from '../db/pool.js';
import { badRequest, conflict, forbidden, notFound } from '../errors.js';
import { approvedOnly, ownerScope, staffOnly, tenantGuard } from '../guards.js';
import { assertPlanRoom } from '../billing.js';
import { assertBatch, assertEnrollment } from '../scope.js';
import { applyCredit, createAdmissionInvoice, generateInvoices } from '../fees.js';
import { notify } from '../notify.js';
import { studentClashes } from '../sessions.js';

// Money is in minor units (paise).
const money = z.number().int().min(0).max(100_000_000);
const idParams = z.object({ id: z.string().uuid() });

// A student pays either a custom fee or the batch fee less a fixed discount, not both.
const feeTerms = z
  .object({
    feeOverride: money.nullable().optional(),
    discountAmount: money.nullable().optional(),
    feeNote: z.string().trim().max(300).nullable().optional(),
  })
  .refine((b) => !(b.feeOverride != null && b.discountAmount != null), {
    message: 'Use either a custom fee or a discount, not both',
    path: ['discountAmount'],
  });

const enrollBody = feeTerms.and(z.object({ studentId: z.string().uuid() }));

interface EnrollmentRow {
  id: string;
  batch_id: string;
  student_id: string;
  status: string;
  joined_on: string;
  left_on: string | null;
  fee_override: number | null;
  discount_amount: number | null;
  credit_balance: number;
  fee_note: string | null;
  monthly_fee: number;
  student_name: string;
  student_email: string;
  student_phone: string | null;
  guardian_name: string | null;
  guardian_phone: string | null;
}

const SELECT = `
  SELECT e.id, e.batch_id, e.student_id, e.status, e.joined_on, e.left_on, e.fee_override,
         e.discount_amount, e.credit_balance, e.fee_note, b.monthly_fee,
         u.full_name AS student_name, u.email AS student_email, u.phone AS student_phone,
         u.guardian_name, u.guardian_phone
    FROM enrollment e
    JOIN batch b ON b.id = e.batch_id
    JOIN app_user u ON u.id = e.student_id`;

/** What this student is charged per month in this batch. */
export const effectiveFee = (
  e: Pick<EnrollmentRow, 'fee_override' | 'discount_amount' | 'monthly_fee'>,
) => e.fee_override ?? Math.max(0, e.monthly_fee - (e.discount_amount ?? 0));

function present(e: EnrollmentRow) {
  return {
    id: e.id,
    batchId: e.batch_id,
    status: e.status,
    joinedOn: e.joined_on,
    leftOn: e.left_on,
    feeOverride: e.fee_override,
    discountAmount: e.discount_amount,
    creditBalance: e.credit_balance,
    feeNote: e.fee_note,
    effectiveMonthlyFee: effectiveFee(e),
    student: {
      id: e.student_id,
      fullName: e.student_name,
      email: e.student_email,
      phone: e.student_phone,
      guardianName: e.guardian_name,
      guardianPhone: e.guardian_phone,
    },
  };
}

async function loadEnrollment(c: pg.PoolClient, id: string, lock = false) {
  const { rows } = await c.query<EnrollmentRow>(
    `${SELECT} WHERE e.id = $1 ${lock ? 'FOR UPDATE OF e' : ''}`,
    [id],
  );
  return rows[0];
}

async function clashWarnings(c: pg.PoolClient, studentId: string, batchId: string) {
  const clashes = await studentClashes(c, studentId, batchId);
  return clashes.map((x) => ({ code: 'SCHEDULE_CLASH', batchId: x.batchId, name: x.name }));
}

export async function enrollmentRoutes(app: FastifyInstance): Promise<void> {
  const read = [tenantGuard, staffOnly];
  const write = [tenantGuard, staffOnly, approvedOnly];

  // A student's fee terms (custom fee, discount, note) are fee matters: only the side that handles fees.
  const feeTermsAllowed = (request: {
    user: { role: string };
    tenant: { feesHandledBy: string } | null;
  }) => request.user.role === request.tenant?.feesHandledBy;

  app.get('/batches/:id/enrollments', { preHandler: read }, async (request) => {
    const { id } = idParams.parse(request.params);
    const { status } = z
      .object({ status: z.enum(['active', 'withdrawn', 'transferred']).optional() })
      .parse(request.query);
    return withTenant(app.db.app, request.tenant!.id, async (c) => {
      await assertBatch(c, request, id);
      const { rows } = await c.query<EnrollmentRow>(
        `${SELECT} WHERE e.batch_id = $1 AND ($2::text IS NULL OR e.status = $2)
          ORDER BY u.full_name`,
        [id, status ?? 'active'],
      );
      // Per student: what they still owe in this batch, whether a payment request is waiting, and
      // their attendance so far. One query for the whole list.
      const extra = await c.query<{
        id: string;
        due: string;
        claim: boolean;
        present: number;
        counted: number;
      }>(
        `SELECT e.id,
                coalesce((SELECT sum(i.amount_due - coalesce(p.paid, 0))
                            FROM invoice i
                            LEFT JOIN LATERAL (SELECT sum(amount) AS paid FROM payment WHERE invoice_id = i.id) p ON true
                           WHERE i.enrollment_id = e.id AND i.status IN ('due', 'partially_paid', 'pending_approval')), 0) AS due,
                EXISTS (SELECT 1 FROM invoice i WHERE i.enrollment_id = e.id AND i.status = 'pending_approval') AS claim,
                (SELECT count(*) FROM attendance a JOIN session s ON s.id = a.session_id AND s.status = 'held'
                  WHERE a.enrollment_id = e.id AND a.status = 'present' AND (a.source <> 'self_checkin' OR a.confirmed))::int AS present,
                (SELECT count(*) FROM attendance a JOIN session s ON s.id = a.session_id AND s.status = 'held'
                  WHERE a.enrollment_id = e.id AND (a.source <> 'self_checkin' OR a.confirmed))::int AS counted
           FROM enrollment e WHERE e.id = ANY($1::uuid[])`,
        [rows.map((r) => r.id)],
      );
      const by = new Map(extra.rows.map((x) => [x.id, x]));
      return {
        enrollments: rows.map((r) => {
          const x = by.get(r.id);
          return {
            ...present(r),
            dueAmount: Number(x?.due ?? 0),
            paymentWaiting: x?.claim ?? false,
            attendancePct: x && x.counted > 0 ? Math.round((x.present / x.counted) * 100) : null,
          };
        }),
      };
    });
  });

  app.post('/batches/:id/enrollments', { preHandler: write }, async (request, reply) => {
    const { id: batchId } = idParams.parse(request.params);
    const body = enrollBody.parse(request.body);
    const tenantId = request.tenant!.id;
    if (
      !feeTermsAllowed(request) &&
      (body.feeOverride != null || body.discountAmount != null || body.feeNote != null)
    ) {
      throw forbidden('FEES_NOT_YOURS', 'Fees are handled by the ' + request.tenant!.feesHandledBy);
    }
    try {
      const result = await withTenant(app.db.app, tenantId, async (c) => {
        await assertBatch(c, request, batchId);
        const batch = await c.query<{ status: string }>('SELECT status FROM batch WHERE id = $1', [
          batchId,
        ]);
        if (!batch.rows[0]) throw notFound('Batch not found');
        if (batch.rows[0].status !== 'active') {
          throw badRequest('BATCH_ARCHIVED', 'This batch is archived');
        }
        const student = await c.query<{ status: string }>(
          "SELECT status FROM app_user WHERE id = $1 AND role = 'student'",
          [body.studentId],
        );
        if (!student.rows[0]) throw notFound('Student not found');
        if (student.rows[0].status !== 'active') {
          throw badRequest('STUDENT_INACTIVE', 'This student is inactive');
        }
        await assertPlanRoom(c, tenantId, { student: body.studentId });
        // A teacher adds students nobody has put in a batch yet, or their own students to another batch.
        const owner = ownerScope(request);
        if (owner) {
          const ok = await c.query(
            `SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM enrollment WHERE student_id = $1 AND status = 'active')
                OR EXISTS (SELECT 1 FROM enrollment e JOIN batch b ON b.id = e.batch_id
                            WHERE e.student_id = $1 AND b.owner_teacher_id = $2)`,
            [body.studentId, owner],
          );
          if (!ok.rowCount) throw notFound('Student not found');
        }
        const { rows } = await c.query<{ id: string }>(
          `INSERT INTO enrollment (institute_id, batch_id, student_id, fee_override,
                                   discount_amount, fee_note, enrolled_by, joined_on)
           SELECT $1, $2, $3, $4, $5, $6, $7, (now() AT TIME ZONE i.timezone)::date
             FROM institute i WHERE i.id = $1 RETURNING id`,
          [
            tenantId,
            batchId,
            body.studentId,
            body.feeOverride ?? null,
            body.discountAmount ?? null,
            body.feeNote ?? null,
            request.user.sub,
          ],
        );
        const enrollmentId = rows[0]!.id;
        await audit(c, {
          instituteId: tenantId,
          actorId: request.user.sub,
          entity: 'enrollment',
          entityId: enrollmentId,
          action: 'enrollment.create',
          after: { batchId, ...body },
        });
        // Joining mid-month pays the full month, so this month's invoice is issued right away.
        await createAdmissionInvoice(c, enrollmentId);
        await generateInvoices(c, { instituteId: tenantId, enrollmentId });
        await applyCredit(c, enrollmentId);
        const batchName = (
          await c.query<{ name: string }>('SELECT name FROM batch WHERE id = $1', [batchId])
        ).rows[0]!.name;
        await notify(c, {
          instituteId: tenantId,
          userIds: [body.studentId],
          type: 'enrollment.created',
          title: 'You were added to a batch',
          body: `You are now enrolled in ${batchName}.`,
          link: '/',
        });
        return {
          enrollment: present((await loadEnrollment(c, enrollmentId))!),
          warnings: await clashWarnings(c, body.studentId, batchId),
        };
      });
      return reply.code(201).send(result);
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw conflict('ALREADY_ENROLLED', 'This student is already in this batch');
      }
      throw err;
    }
  });

  app.patch('/enrollments/:id', { preHandler: write }, async (request) => {
    const { id } = idParams.parse(request.params);
    const body = feeTerms.parse(request.body);
    const tenantId = request.tenant!.id;
    if (!feeTermsAllowed(request)) {
      throw forbidden('FEES_NOT_YOURS', 'Fees are handled by the ' + request.tenant!.feesHandledBy);
    }
    return withTenant(app.db.app, tenantId, async (c) => {
      await assertEnrollment(c, request, id);
      const before = await loadEnrollment(c, id, true);
      if (!before) throw notFound('Enrollment not found');
      if (before.status !== 'active') throw badRequest('NOT_ACTIVE', 'This enrollment has ended');
      // Fields sent as null are cleared; fields left out stay. Setting one fee mode clears the other.
      const override =
        body.feeOverride !== undefined
          ? body.feeOverride
          : body.discountAmount != null
            ? null
            : before.fee_override;
      const discount =
        body.discountAmount !== undefined
          ? body.discountAmount
          : body.feeOverride != null
            ? null
            : before.discount_amount;
      const note = body.feeNote !== undefined ? body.feeNote : before.fee_note;
      await c.query(
        'UPDATE enrollment SET fee_override = $2, discount_amount = $3, fee_note = $4 WHERE id = $1',
        [id, override, discount, note],
      );
      await audit(c, {
        instituteId: tenantId,
        actorId: request.user.sub,
        entity: 'enrollment',
        entityId: id,
        action: 'enrollment.fee',
        before: {
          feeOverride: before.fee_override,
          discountAmount: before.discount_amount,
          feeNote: before.fee_note,
        },
        after: { feeOverride: override, discountAmount: discount, feeNote: note },
      });
      return { enrollment: present((await loadEnrollment(c, id))!) };
    });
  });

  // "Undo" for an enrollment made by mistake just now: only while nothing has happened under it
  // (no attendance, no money). Its invoices are cancelled and the student goes back to waiting.
  app.post('/enrollments/:id/undo', { preHandler: write }, async (request) => {
    const { id } = idParams.parse(request.params);
    const tenantId = request.tenant!.id;
    return withTenant(app.db.app, tenantId, async (c) => {
      await assertEnrollment(c, request, id);
      const before = await loadEnrollment(c, id, true);
      if (!before) throw notFound('Enrollment not found');
      if (before.status !== 'active') throw badRequest('NOT_ACTIVE', 'This enrollment has ended');
      const today = (
        await c.query<{ today: string }>(
          `SELECT (now() AT TIME ZONE i.timezone)::date::text AS today FROM institute i WHERE i.id = $1`,
          [tenantId],
        )
      ).rows[0]!.today;
      if (before.joined_on !== today)
        throw conflict(
          'TOO_LATE',
          'Only an enrollment made today can be undone. Withdraw the student instead',
        );
      await c.query('SELECT 1 FROM invoice WHERE enrollment_id = $1 FOR UPDATE', [id]);
      const used = await c.query(
        `SELECT 1 FROM attendance WHERE enrollment_id = $1
         UNION ALL SELECT 1 FROM payment p JOIN invoice i ON i.id = p.invoice_id WHERE i.enrollment_id = $1
         UNION ALL SELECT 1 FROM payment_claim pc JOIN invoice i ON i.id = pc.invoice_id
                    WHERE i.enrollment_id = $1 AND pc.status = 'pending'
         LIMIT 1`,
        [id],
      );
      if (used.rowCount)
        throw conflict('IN_USE', 'Attendance or payments already exist, so this cannot be undone');
      await c.query(
        "UPDATE invoice SET status = 'void' WHERE enrollment_id = $1 AND status <> 'void'",
        [id],
      );
      await c.query(
        "UPDATE enrollment SET status = 'withdrawn', left_on = joined_on WHERE id = $1",
        [id],
      );
      await audit(c, {
        instituteId: tenantId,
        actorId: request.user.sub,
        entity: 'enrollment',
        entityId: id,
        action: 'enrollment.undo',
      });
      return { ok: true };
    });
  });

  app.post('/enrollments/:id/withdraw', { preHandler: write }, async (request) => {
    const { id } = idParams.parse(request.params);
    const body = z.object({ leftOn: date.optional() }).parse(request.body ?? {});
    const tenantId = request.tenant!.id;
    return withTenant(app.db.app, tenantId, async (c) => {
      await assertEnrollment(c, request, id);
      const before = await loadEnrollment(c, id, true);
      if (!before) throw notFound('Enrollment not found');
      if (before.status !== 'active') throw badRequest('NOT_ACTIVE', 'This enrollment has ended');
      // The leaving date is a record of when it really happened, and platform billing is based on
      // it, so it cannot be before they joined or in the future.
      const today = (
        await c.query<{ today: string }>(
          `SELECT (now() AT TIME ZONE i.timezone)::date::text AS today
             FROM institute i WHERE i.id = $1`,
          [tenantId],
        )
      ).rows[0]!.today;
      if (body.leftOn && (body.leftOn < before.joined_on || body.leftOn > today)) {
        throw badRequest(
          'INVALID_DATE',
          `The leaving date must be between ${before.joined_on} (when they joined) and today`,
        );
      }
      await c.query(
        "UPDATE enrollment SET status = 'withdrawn', left_on = coalesce($2::date, $3::date) WHERE id = $1",
        [id, body.leftOn ?? null, today],
      );
      await audit(c, {
        instituteId: tenantId,
        actorId: request.user.sub,
        entity: 'enrollment',
        entityId: id,
        action: 'enrollment.withdraw',
        after: body,
      });
      return { enrollment: present((await loadEnrollment(c, id))!) };
    });
  });

  // Ends the enrollment as `transferred` and starts a fresh one in the target batch. The student's
  // credit moves with them; fee terms do not (the new batch may charge differently), so the response
  // includes the old terms for the teacher to re-apply if wanted.
  app.post('/enrollments/:id/transfer', { preHandler: write }, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    const { toBatchId } = z.object({ toBatchId: z.string().uuid() }).parse(request.body);
    const tenantId = request.tenant!.id;
    try {
      const result = await withTenant(app.db.app, tenantId, async (c) => {
        await assertEnrollment(c, request, id);
        await assertBatch(c, request, toBatchId);
        const old = await loadEnrollment(c, id, true);
        if (!old) throw notFound('Enrollment not found');
        if (old.status !== 'active') throw badRequest('NOT_ACTIVE', 'This enrollment has ended');
        if (old.batch_id === toBatchId) {
          throw badRequest('SAME_BATCH', 'The student is already in this batch');
        }
        const target = await c.query<{ status: string }>('SELECT status FROM batch WHERE id = $1', [
          toBatchId,
        ]);
        if (!target.rows[0]) throw notFound('Target batch not found');
        if (target.rows[0].status !== 'active') {
          throw badRequest('BATCH_ARCHIVED', 'The target batch is archived');
        }
        // A transfer out of an archived batch can take up a new seat.
        await assertPlanRoom(c, tenantId, { student: old.student_id });
        await c.query(
          "UPDATE enrollment SET status = 'transferred', left_on = (now() AT TIME ZONE (SELECT timezone FROM institute WHERE id = app_current_institute()))::date, credit_balance = 0 WHERE id = $1",
          [id],
        );
        const { rows } = await c.query<{ id: string }>(
          // The student keeps paying the old batch for this month, so billing in the new batch
          // starts next month, and no second admission fee is charged.
          `INSERT INTO enrollment (institute_id, batch_id, student_id, credit_balance, enrolled_by,
                                   joined_on, first_invoice_period)
           SELECT $1, $2, $3, $4, $5, (now() AT TIME ZONE i.timezone)::date,
                  (date_trunc('month', now() AT TIME ZONE i.timezone) + interval '1 month')::date
             FROM institute i WHERE i.id = $1
           RETURNING id`,
          [tenantId, toBatchId, old.student_id, old.credit_balance, request.user.sub],
        );
        await audit(c, {
          instituteId: tenantId,
          actorId: request.user.sub,
          entity: 'enrollment',
          entityId: id,
          action: 'enrollment.transfer',
          after: { toBatchId, newEnrollmentId: rows[0]!.id },
        });
        return {
          enrollment: present((await loadEnrollment(c, rows[0]!.id))!),
          previousTerms: {
            feeOverride: old.fee_override,
            discountAmount: old.discount_amount,
            feeNote: old.fee_note,
          },
          warnings: await clashWarnings(c, old.student_id, toBatchId),
        };
      });
      return reply.code(201).send(result);
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw conflict('ALREADY_ENROLLED', 'This student is already in the target batch');
      }
      throw err;
    }
  });
}
