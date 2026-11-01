import type { FastifyRequest } from 'fastify';
import type pg from 'pg';
import { notFound } from './errors.js';
import { ownerScope } from './guards.js';

/**
 * A teacher may only touch their own batches. Anything else answers "not found", the same as a batch
 * that does not exist, so a teacher cannot tell which other batches there are. The admin passes.
 */
export async function assertBatch(
  c: pg.PoolClient,
  request: FastifyRequest,
  batchId: string,
): Promise<void> {
  const owner = ownerScope(request);
  const { rowCount } = await c.query(
    'SELECT 1 FROM batch WHERE id = $1 AND ($2::uuid IS NULL OR owner_teacher_id = $2)',
    [batchId, owner],
  );
  if (!rowCount) throw notFound('Batch not found');
}

/** Same check starting from a class (session). */
export async function assertSession(
  c: pg.PoolClient,
  request: FastifyRequest,
  sessionId: string,
): Promise<void> {
  const owner = ownerScope(request);
  const { rowCount } = await c.query(
    `SELECT 1 FROM session s JOIN batch b ON b.id = s.batch_id
      WHERE s.id = $1 AND ($2::uuid IS NULL OR b.owner_teacher_id = $2)`,
    [sessionId, owner],
  );
  if (!rowCount) throw notFound('Class not found');
}

/** Same check starting from an enrollment. */
export async function assertEnrollment(
  c: pg.PoolClient,
  request: FastifyRequest,
  enrollmentId: string,
): Promise<void> {
  const owner = ownerScope(request);
  const { rowCount } = await c.query(
    `SELECT 1 FROM enrollment e JOIN batch b ON b.id = e.batch_id
      WHERE e.id = $1 AND ($2::uuid IS NULL OR b.owner_teacher_id = $2)`,
    [enrollmentId, owner],
  );
  if (!rowCount) throw notFound('Enrollment not found');
}

/** Same check starting from an invoice. */
export async function assertInvoice(
  c: pg.PoolClient,
  request: FastifyRequest,
  invoiceId: string,
): Promise<void> {
  const owner = ownerScope(request);
  const { rowCount } = await c.query(
    `SELECT 1 FROM invoice v JOIN enrollment e ON e.id = v.enrollment_id JOIN batch b ON b.id = e.batch_id
      WHERE v.id = $1 AND ($2::uuid IS NULL OR b.owner_teacher_id = $2)`,
    [invoiceId, owner],
  );
  if (!rowCount) throw notFound('Invoice not found');
}
