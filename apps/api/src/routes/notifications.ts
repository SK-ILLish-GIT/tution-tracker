import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { withTenant } from '../db/pool.js';
import { notFound } from '../errors.js';
import { tenantGuard } from '../guards.js';

interface Row {
  id: string;
  type: string;
  payload: { title?: string; body?: string; link?: string };
  read_at: Date | null;
  created_at: Date;
}

const present = (r: Row) => ({
  id: r.id,
  type: r.type,
  title: r.payload.title ?? '',
  body: r.payload.body ?? '',
  link: r.payload.link ?? '/',
  read: r.read_at !== null,
  createdAt: r.created_at,
});

// Everyone has their own notifications; row-level security only separates workspaces, so every
// query here also filters by the signed-in user.
export async function notificationRoutes(app: FastifyInstance): Promise<void> {
  const guard = [tenantGuard];

  app.get('/notifications', { preHandler: guard }, async (request) => {
    const q = z
      .object({
        unread: z.enum(['1', 'true']).optional(),
        limit: z.coerce.number().int().min(1).max(100).default(20),
      })
      .parse(request.query);
    return withTenant(app.db.app, request.tenant!.id, async (c) => {
      const { rows } = await c.query<Row>(
        `SELECT id, type, payload, read_at, created_at FROM notification
          WHERE user_id = $1 AND ($2::boolean IS NOT TRUE OR read_at IS NULL)
          ORDER BY created_at DESC LIMIT $3`,
        [request.user.sub, q.unread === undefined ? null : true, q.limit],
      );
      const unread = await c.query<{ n: number }>(
        'SELECT count(*) AS n FROM notification WHERE user_id = $1 AND read_at IS NULL',
        [request.user.sub],
      );
      return { notifications: rows.map(present), unreadCount: unread.rows[0]!.n };
    });
  });

  app.post('/notifications/read-all', { preHandler: guard }, async (request) => {
    return withTenant(app.db.app, request.tenant!.id, async (c) => {
      const res = await c.query(
        'UPDATE notification SET read_at = now() WHERE user_id = $1 AND read_at IS NULL',
        [request.user.sub],
      );
      return { marked: res.rowCount };
    });
  });

  app.post('/notifications/:id/read', { preHandler: guard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    return withTenant(app.db.app, request.tenant!.id, async (c) => {
      const res = await c.query(
        'UPDATE notification SET read_at = coalesce(read_at, now()) WHERE id = $1 AND user_id = $2',
        [id, request.user.sub],
      );
      if (!res.rowCount) throw notFound('Notification not found');
      return { ok: true };
    });
  });
}
