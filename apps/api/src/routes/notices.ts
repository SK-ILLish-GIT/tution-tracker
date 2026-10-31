import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit, withTenant } from '../db/pool.js';
import { notFound } from '../errors.js';
import { approvedOnly, teacherOnly, tenantGuard } from '../guards.js';
import { notify, studentIds } from '../notify.js';

const createBody = z.object({
  batchId: z.string().uuid().optional(),
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(2000),
});

interface NoticeRow {
  id: string;
  batch_id: string | null;
  batch_name: string | null;
  title: string;
  body: string;
  author_name: string;
  created_at: Date;
}

const SELECT = `
  SELECT n.id, n.batch_id, b.name AS batch_name, n.title, n.body, u.full_name AS author_name, n.created_at
    FROM notice n
    LEFT JOIN batch b ON b.id = n.batch_id
    JOIN app_user u ON u.id = n.author_id`;

const present = (n: NoticeRow) => ({
  id: n.id,
  batchId: n.batch_id,
  batchName: n.batch_name,
  title: n.title,
  body: n.body,
  author: n.author_name,
  createdAt: n.created_at,
});

// One-way announcements: to a single batch, or to everyone in the workspace.
export async function noticeRoutes(app: FastifyInstance): Promise<void> {
  const write = [tenantGuard, teacherOnly, approvedOnly];

  app.post('/notices', { preHandler: write }, async (request, reply) => {
    const body = createBody.parse(request.body);
    const tenantId = request.tenant!.id;
    const notice = await withTenant(app.db.app, tenantId, async (c) => {
      if (body.batchId) {
        const b = await c.query('SELECT 1 FROM batch WHERE id = $1', [body.batchId]);
        if (!b.rowCount) throw notFound('Batch not found');
      }
      const { rows } = await c.query<{ id: string }>(
        `INSERT INTO notice (institute_id, batch_id, author_id, title, body)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [tenantId, body.batchId ?? null, request.user.sub, body.title, body.body],
      );
      const id = rows[0]!.id;
      await notify(c, {
        instituteId: tenantId,
        userIds: await studentIds(c, body.batchId),
        type: 'notice.new',
        title: body.title,
        body: body.body.length > 140 ? `${body.body.slice(0, 137)}…` : body.body,
        link: '/notices',
        extra: { noticeId: id },
      });
      await audit(c, {
        instituteId: tenantId,
        actorId: request.user.sub,
        entity: 'notice',
        entityId: id,
        action: 'notice.create',
        after: { batchId: body.batchId ?? null, title: body.title },
      });
      return (await c.query<NoticeRow>(`${SELECT} WHERE n.id = $1`, [id])).rows[0]!;
    });
    return reply.code(201).send({ notice: present(notice) });
  });

  // The teacher sees every notice; a student sees workspace-wide ones and those for their batches.
  app.get('/notices', { preHandler: [tenantGuard] }, async (request) => {
    const q = z
      .object({
        batchId: z.string().uuid().optional(),
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(50).default(20),
      })
      .parse(request.query);
    const isTeacher = request.user.role === 'teacher';
    return withTenant(app.db.app, request.tenant!.id, async (c) => {
      const where = `WHERE ($1::uuid IS NULL OR n.batch_id = $1)
        AND ($2::boolean OR n.batch_id IS NULL OR EXISTS (
              SELECT 1 FROM enrollment e
               WHERE e.batch_id = n.batch_id AND e.student_id = $3 AND e.status = 'active'))`;
      const params = [q.batchId ?? null, isTeacher, request.user.sub];
      const total = await c.query<{ n: number }>(
        `SELECT count(*) AS n FROM notice n ${where}`,
        params,
      );
      const { rows } = await c.query<NoticeRow>(
        `${SELECT} ${where} ORDER BY n.created_at DESC LIMIT $4 OFFSET $5`,
        [...params, q.pageSize, (q.page - 1) * q.pageSize],
      );
      return {
        notices: rows.map(present),
        page: q.page,
        pageSize: q.pageSize,
        total: total.rows[0]!.n,
      };
    });
  });

  app.delete('/notices/:id', { preHandler: write }, async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const tenantId = request.tenant!.id;
    await withTenant(app.db.app, tenantId, async (c) => {
      const res = await c.query('DELETE FROM notice WHERE id = $1 RETURNING title', [id]);
      if (!res.rowCount) throw notFound('Notice not found');
      await audit(c, {
        instituteId: tenantId,
        actorId: request.user.sub,
        entity: 'notice',
        entityId: id,
        action: 'notice.delete',
        before: { title: res.rows[0].title },
      });
    });
    return reply.code(204).send();
  });
}
