import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { rupees, sendCsv } from '../csv.js';
import { withTenant } from '../db/pool.js';
import { ownerScope, staffOnly, tenantGuard } from '../guards.js';

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM');

// Unpaid amount on one invoice; the shared building block of every dues report.
const REMAINING = `(inv.amount_due - coalesce((SELECT sum(p.amount) FROM payment p WHERE p.invoice_id = inv.id), 0)::bigint)`;
const OPEN = `inv.status IN ('due', 'partially_paid', 'pending_approval')`;

export async function feeReportRoutes(app: FastifyInstance): Promise<void> {
  // Admin and teachers can read; a teacher's numbers cover their own batches only.
  const read = [tenantGuard, staffOnly];

  // Headline numbers for the teacher's home screen.
  app.get('/reports/fees/summary', { preHandler: read }, async (request) => {
    return withTenant(app.db.app, request.tenant!.id, async (c) => {
      const { rows } = await c.query<{
        outstanding: number;
        overdue: number;
        students_owing: number;
        pending_claims: number;
        collected: number;
      }>(
        `SELECT
           coalesce(sum(${REMAINING}) FILTER (WHERE ${OPEN}), 0)::bigint AS outstanding,
           coalesce(sum(${REMAINING}) FILTER (WHERE ${OPEN}
              AND inv.due_date < (now() AT TIME ZONE i.timezone)::date), 0)::bigint AS overdue,
           count(DISTINCT e.student_id) FILTER (WHERE ${OPEN}) AS students_owing,
           (SELECT count(*) FROM payment_claim pc
              JOIN invoice iv ON iv.id = pc.invoice_id
              JOIN enrollment ee ON ee.id = iv.enrollment_id
              JOIN batch bb ON bb.id = ee.batch_id
             WHERE pc.status = 'pending' AND ($2::uuid IS NULL OR bb.owner_teacher_id = $2)) AS pending_claims,
           (SELECT coalesce(sum(p.amount), 0)::bigint FROM payment p
              JOIN invoice iv ON iv.id = p.invoice_id
              JOIN enrollment ee ON ee.id = iv.enrollment_id
              JOIN batch bb ON bb.id = ee.batch_id
             WHERE p.method <> 'credit' AND ($2::uuid IS NULL OR bb.owner_teacher_id = $2)
               AND date_trunc('month', p.received_on) = date_trunc('month', (now() AT TIME ZONE i.timezone)::date)
           ) AS collected
         FROM institute i
         LEFT JOIN enrollment e ON e.institute_id = i.id
         LEFT JOIN batch eb ON eb.id = e.batch_id AND ($2::uuid IS NULL OR eb.owner_teacher_id = $2)
         LEFT JOIN invoice inv ON inv.enrollment_id = e.id AND eb.id IS NOT NULL
        WHERE i.id = $1
        GROUP BY i.id, i.timezone`,
        [request.tenant!.id, ownerScope(request)],
      );
      const r = rows[0]!;
      return {
        outstanding: r.outstanding,
        overdue: r.overdue,
        studentsOwing: r.students_owing,
        pendingClaims: r.pending_claims,
        collectedThisMonth: r.collected,
      };
    });
  });

  // Students with overdue invoices, with how many months are overdue.
  app.get('/reports/defaulters', { preHandler: read }, async (request, reply) => {
    const q = z
      .object({
        batchId: z.string().uuid().optional(),
        minMonthsOverdue: z.coerce.number().int().min(1).default(1),
        format: z.enum(['json', 'csv']).default('json'),
      })
      .parse(request.query);
    const result = await withTenant(app.db.app, request.tenant!.id, async (c) => {
      const { rows } = await c.query<{
        student_id: string;
        full_name: string;
        phone: string | null;
        guardian_name: string | null;
        guardian_phone: string | null;
        batch_id: string;
        batch_name: string;
        overdue_invoices: number;
        outstanding: number;
        oldest_due: string;
      }>(
        `SELECT u.id AS student_id, u.full_name, u.phone, u.guardian_name, u.guardian_phone,
                b.id AS batch_id, b.name AS batch_name,
                count(*) AS overdue_invoices,
                sum(${REMAINING})::bigint AS outstanding,
                min(inv.due_date) AS oldest_due
           FROM invoice inv
           JOIN enrollment e ON e.id = inv.enrollment_id
           JOIN app_user u ON u.id = e.student_id
           JOIN batch b ON b.id = e.batch_id
           JOIN institute i ON i.id = inv.institute_id
          WHERE ${OPEN} AND inv.due_date < (now() AT TIME ZONE i.timezone)::date
            AND ($1::uuid IS NULL OR b.id = $1)
            AND ($3::uuid IS NULL OR b.owner_teacher_id = $3)
          GROUP BY u.id, b.id
         HAVING count(*) >= $2
          ORDER BY min(inv.due_date), u.full_name`,
        [q.batchId ?? null, q.minMonthsOverdue, ownerScope(request)],
      );
      return {
        defaulters: rows.map((r) => ({
          studentId: r.student_id,
          fullName: r.full_name,
          phone: r.phone,
          guardianName: r.guardian_name,
          guardianPhone: r.guardian_phone,
          batchId: r.batch_id,
          batchName: r.batch_name,
          overdueInvoices: r.overdue_invoices,
          outstanding: r.outstanding,
          oldestDueDate: r.oldest_due,
        })),
      };
    });
    if (q.format === 'csv') {
      return sendCsv(reply, 'overdue-fees.csv', [
        [
          'Student',
          'Batch',
          'Phone',
          'Guardian',
          'Guardian phone',
          'Overdue invoices',
          'Owed',
          'Oldest due date',
        ],
        ...result.defaulters.map((d) => [
          d.fullName,
          d.batchName,
          d.phone,
          d.guardianName,
          d.guardianPhone,
          d.overdueInvoices,
          rupees(d.outstanding),
          d.oldestDueDate,
        ]),
      ]);
    }
    return result;
  });

  // Money actually received in a month. Credit being spent is not new money, so it is excluded.
  app.get('/reports/collection', { preHandler: read }, async (request, reply) => {
    const q = z
      .object({
        month: month.optional(),
        groupBy: z.enum(['batch', 'method']).default('batch'),
        format: z.enum(['json', 'csv']).default('json'),
      })
      .parse(request.query);
    const result = await withTenant(app.db.app, request.tenant!.id, async (c) => {
      const label = q.groupBy === 'batch' ? 'b.name' : 'p.method';
      const { rows } = await c.query<{ label: string; total: number; payments: number }>(
        `SELECT ${label} AS label, sum(p.amount)::bigint AS total, count(*) AS payments
           FROM payment p
           JOIN invoice inv ON inv.id = p.invoice_id
           JOIN enrollment e ON e.id = inv.enrollment_id
           JOIN batch b ON b.id = e.batch_id
           JOIN institute i ON i.id = p.institute_id
          WHERE p.method <> 'credit'
            AND to_char(p.received_on, 'YYYY-MM') =
                coalesce($1::text, to_char((now() AT TIME ZONE i.timezone)::date, 'YYYY-MM'))
            AND ($2::uuid IS NULL OR b.owner_teacher_id = $2)
          GROUP BY ${label} ORDER BY sum(p.amount) DESC`,
        [q.month ?? null, ownerScope(request)],
      );
      return {
        month: q.month ?? null,
        groupBy: q.groupBy,
        total: rows.reduce((s, r) => s + r.total, 0),
        rows: rows.map((r) => ({ label: r.label, total: r.total, payments: r.payments })),
      };
    });
    if (q.format === 'csv') {
      return sendCsv(reply, `collection-${q.month ?? 'this-month'}.csv`, [
        [q.groupBy === 'batch' ? 'Batch' : 'Method', 'Payments', 'Amount'],
        ...result.rows.map((r) => [r.label, r.payments, rupees(r.total)]),
        ['Total', null, rupees(result.total)],
      ]);
    }
    return result;
  });
}
