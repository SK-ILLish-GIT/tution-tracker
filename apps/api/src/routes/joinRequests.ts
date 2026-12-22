import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit, isUniqueViolation, withTenant } from '../db/pool.js';
import { conflict, notFound } from '../errors.js';
import { adminOnly, approvedOnly, tenantGuard } from '../guards.js';
import { createMembership } from '../joining.js';
import { personById } from '../people.js';

// Students who asked to join this tuition, waiting for the teacher.
export async function joinRequestRoutes(app: FastifyInstance): Promise<void> {
  const read = [tenantGuard, adminOnly];
  const write = [tenantGuard, adminOnly, approvedOnly];
  const idParams = z.object({ id: z.string().uuid() });

  app.get('/join-requests', { preHandler: read }, async (request) => {
    const tenantId = request.tenant!.id;
    const { rows } = await withTenant(app.db.app, tenantId, (c) =>
      c.query<{ id: string; person_id: string; created_at: Date }>(
        `SELECT id, person_id, created_at FROM join_request WHERE status = 'pending' ORDER BY created_at`,
      ),
    );
    if (rows.length === 0) return { requests: [] };
    // Their names and phone numbers live on the profile, outside any tuition.
    const people = await app.db.platform.query<{
      id: string;
      full_name: string;
      email: string;
      phone: string | null;
    }>('SELECT id, full_name, email, phone FROM person WHERE id = ANY($1::uuid[])', [
      rows.map((r) => r.person_id),
    ]);
    const by = new Map(people.rows.map((p) => [p.id, p]));
    return {
      requests: rows.map((r) => ({
        id: r.id,
        createdAt: r.created_at,
        fullName: by.get(r.person_id)?.full_name ?? 'Student',
        email: by.get(r.person_id)?.email ?? '',
        phone: by.get(r.person_id)?.phone ?? null,
      })),
    };
  });

  app.post('/join-requests/:id/approve', { preHandler: write }, async (request) => {
    const { id } = idParams.parse(request.params);
    const tenantId = request.tenant!.id;
    try {
      return await withTenant(app.db.app, tenantId, async (c) => {
        const found = await c.query<{ person_id: string }>(
          "SELECT person_id FROM join_request WHERE id = $1 AND status = 'pending' FOR UPDATE",
          [id],
        );
        const row = found.rows[0];
        if (!row) throw notFound('No waiting request found');
        const person = await personById(app.db.platform, row.person_id);
        if (!person) throw notFound('This student no longer has a profile');
        const user = await createMembership(c, tenantId, person, 'approved');
        await c.query(
          "UPDATE join_request SET status = 'approved', decided_at = now(), decided_by = $2 WHERE id = $1",
          [id, request.user.sub],
        );
        await audit(c, {
          instituteId: tenantId,
          actorId: request.user.sub,
          entity: 'join_request',
          entityId: id,
          action: 'join_request.approve',
        });
        return { ok: true, studentId: user.id };
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw conflict(
          'EMAIL_TAKEN',
          'A different student with this email is already in your tuition',
        );
      }
      throw err;
    }
  });

  app.post('/join-requests/:id/reject', { preHandler: write }, async (request) => {
    const { id } = idParams.parse(request.params);
    const tenantId = request.tenant!.id;
    return withTenant(app.db.app, tenantId, async (c) => {
      const res = await c.query(
        `UPDATE join_request SET status = 'rejected', decided_at = now(), decided_by = $2
          WHERE id = $1 AND status = 'pending'`,
        [id, request.user.sub],
      );
      if (!res.rowCount) throw notFound('No waiting request found');
      await audit(c, {
        instituteId: tenantId,
        actorId: request.user.sub,
        entity: 'join_request',
        entityId: id,
        action: 'join_request.reject',
      });
      return { ok: true };
    });
  });
}
