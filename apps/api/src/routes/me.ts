import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit, withTenant } from '../db/pool.js';
import { notFound } from '../errors.js';
import { tenantGuard } from '../guards.js';

interface UserRow {
  id: string;
  role: string;
  email: string;
  full_name: string;
  phone: string | null;
  guardian_name: string | null;
  guardian_phone: string | null;
}

const updateBody = z
  .object({
    fullName: z.string().trim().min(1).max(120),
    phone: z.string().trim().min(5).max(20),
    guardianName: z.string().trim().max(120).nullable(),
    guardianPhone: z.string().trim().max(20).nullable(),
  })
  .partial()
  .refine((b) => Object.keys(b).length > 0, 'Nothing to update');

const present = (u: UserRow) => ({
  id: u.id,
  role: u.role,
  email: u.email,
  fullName: u.full_name,
  phone: u.phone,
  guardianName: u.guardian_name,
  guardianPhone: u.guardian_phone,
});

export async function meRoutes(app: FastifyInstance): Promise<void> {
  app.get('/me', { preHandler: tenantGuard }, async (request) => {
    const tenant = request.tenant!;
    const user = await withTenant(app.db.app, tenant.id, async (client) => {
      const { rows } = await client.query<UserRow>(
        `SELECT id, role, email, full_name, phone, guardian_name, guardian_phone
           FROM app_user WHERE id = $1`,
        [request.user.sub],
      );
      return rows[0];
    });
    if (!user) throw notFound('User not found');
    return {
      user: present(user),
      institute: {
        id: tenant.id,
        slug: tenant.slug,
        approvalStatus: tenant.approvalStatus,
        status: tenant.status,
      },
    };
  });

  app.patch('/me', { preHandler: tenantGuard }, async (request) => {
    const tenant = request.tenant!;
    const body = updateBody.parse(request.body);
    const user = await withTenant(app.db.app, tenant.id, async (client) => {
      const { rows } = await client.query<UserRow>(
        `UPDATE app_user SET
           full_name      = coalesce($2, full_name),
           phone          = coalesce($3, phone),
           guardian_name  = CASE WHEN $4::boolean THEN $5 ELSE guardian_name END,
           guardian_phone = CASE WHEN $6::boolean THEN $7 ELSE guardian_phone END
         WHERE id = $1
         RETURNING id, role, email, full_name, phone, guardian_name, guardian_phone`,
        [
          request.user.sub,
          body.fullName ?? null,
          body.phone ?? null,
          body.guardianName !== undefined,
          body.guardianName ?? null,
          body.guardianPhone !== undefined,
          body.guardianPhone ?? null,
        ],
      );
      const updated = rows[0];
      if (updated) {
        await audit(client, {
          instituteId: tenant.id,
          actorId: request.user.sub,
          entity: 'app_user',
          entityId: updated.id,
          action: 'profile.update',
          after: body,
        });
      }
      return updated;
    });
    if (!user) throw notFound('User not found');
    return { user: present(user) };
  });
}
