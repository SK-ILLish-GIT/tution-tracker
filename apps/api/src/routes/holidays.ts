import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit, withTenant } from '../db/pool.js';
import { notFound } from '../errors.js';
import { approvedOnly, teacherOnly, tenantGuard } from '../guards.js';
import { notifySessionsCancelled } from '../notify.js';
import { generateSessions } from '../sessions.js';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

const createBody = z.object({
  date,
  name: z.string().trim().min(1).max(120),
  batchId: z.string().uuid().optional(),
});

const present = (h: { id: string; date: string; name: string; batch_id: string | null }) => ({
  id: h.id,
  date: h.date,
  name: h.name,
  batchId: h.batch_id,
});

export async function holidayRoutes(app: FastifyInstance): Promise<void> {
  const read = [tenantGuard];
  const write = [tenantGuard, teacherOnly, approvedOnly];

  app.get('/holidays', { preHandler: read }, async (request) => {
    const q = z.object({ from: date.optional(), to: date.optional() }).parse(request.query);
    const rows = await withTenant(
      app.db.app,
      request.tenant!.id,
      async (c) =>
        (
          await c.query(
            `SELECT id, date, name, batch_id FROM holiday
            WHERE ($1::date IS NULL OR date >= $1) AND ($2::date IS NULL OR date <= $2)
            ORDER BY date`,
            [q.from ?? null, q.to ?? null],
          )
        ).rows,
    );
    return { holidays: rows.map(present) };
  });

  // A holiday cancels matching scheduled sessions and stops new ones being generated.
  app.post('/holidays', { preHandler: write }, async (request, reply) => {
    const body = createBody.parse(request.body);
    const tenantId = request.tenant!.id;
    const holiday = await withTenant(app.db.app, tenantId, async (c) => {
      if (body.batchId) {
        const b = await c.query('SELECT 1 FROM batch WHERE id = $1', [body.batchId]);
        if (!b.rowCount) throw notFound('Batch not found');
      }
      const { rows } = await c.query(
        `INSERT INTO holiday (institute_id, date, name, batch_id) VALUES ($1, $2, $3, $4)
         RETURNING id, date, name, batch_id`,
        [tenantId, body.date, body.name, body.batchId ?? null],
      );
      const cancelled = await c.query<{ id: string }>(
        `UPDATE session s SET status = 'cancelled', cancel_reason = 'holiday'
           FROM institute i
          WHERE i.id = s.institute_id AND s.status = 'scheduled'
            AND (s.starts_at AT TIME ZONE i.timezone)::date = $1
            AND ($2::uuid IS NULL OR s.batch_id = $2)
            AND NOT EXISTS (SELECT 1 FROM attendance a WHERE a.session_id = s.id)
          RETURNING s.id`,
        [body.date, body.batchId ?? null],
      );
      await notifySessionsCancelled(
        c,
        cancelled.rows.map((r) => r.id),
        `holiday (${body.name})`,
      );
      await audit(c, {
        instituteId: tenantId,
        actorId: request.user.sub,
        entity: 'holiday',
        entityId: rows[0].id,
        action: 'holiday.create',
        after: body,
      });
      return rows[0];
    });
    return reply.code(201).send({ holiday: present(holiday) });
  });

  app.delete('/holidays/:id', { preHandler: write }, async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const tenantId = request.tenant!.id;
    await withTenant(app.db.app, tenantId, async (c) => {
      const { rows } = await c.query<{ date: string; batch_id: string | null }>(
        'DELETE FROM holiday WHERE id = $1 RETURNING date, batch_id',
        [id],
      );
      const h = rows[0];
      if (!h) throw notFound('Holiday not found');
      // Give back sessions this holiday cancelled, unless another holiday still covers them.
      await c.query(
        `UPDATE session s SET status = 'scheduled', cancel_reason = NULL
           FROM institute i
          WHERE i.id = s.institute_id AND s.cancel_reason = 'holiday'
            AND (s.starts_at AT TIME ZONE i.timezone)::date = $1
            AND ($2::uuid IS NULL OR s.batch_id = $2)
            AND NOT EXISTS (
                  SELECT 1 FROM holiday o
                   WHERE o.institute_id = s.institute_id AND o.date = $1
                     AND (o.batch_id IS NULL OR o.batch_id = s.batch_id))`,
        [h.date, h.batch_id],
      );
      await generateSessions(c, { instituteId: tenantId });
      await audit(c, {
        instituteId: tenantId,
        actorId: request.user.sub,
        entity: 'holiday',
        entityId: id,
        action: 'holiday.delete',
        before: h,
      });
    });
    return reply.code(204).send();
  });
}
