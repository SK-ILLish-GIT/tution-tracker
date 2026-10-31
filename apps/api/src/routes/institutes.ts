import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit, isUniqueViolation } from '../db/pool.js';
import { conflict, notFound } from '../errors.js';
import { assertNotBreached, hashPassword, passwordSchema, slugSchema } from '../security.js';

const registerBody = z.object({
  name: z.string().trim().min(2).max(120),
  slug: slugSchema,
  subject: z.string().trim().max(120).optional(),
  contactPhone: z.string().trim().max(20).optional(),
  fullName: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(254),
  password: passwordSchema,
  acceptTerms: z.literal(true, { errorMap: () => ({ message: 'You must accept the terms' }) }),
});

export async function instituteRoutes(app: FastifyInstance): Promise<void> {
  const limit = {
    config: { rateLimit: { max: app.config.AUTH_RATE_LIMIT_MAX, timeWindow: '1 minute' } },
  };

  // A teacher registers; this creates their workspace in `pending` state until the super-admin approves.
  app.post('/institutes', limit, async (request, reply) => {
    const body = registerBody.parse(request.body);
    await assertNotBreached(app, body.password);
    const passwordHash = await hashPassword(body.password);
    const client = await app.db.app.connect();
    try {
      await client.query('BEGIN');
      const inst = await client.query<{ id: string }>(
        `INSERT INTO institute (name, slug, subject, contact_phone, terms_accepted_at)
         VALUES ($1, $2, $3, $4, now()) RETURNING id`,
        [body.name, body.slug, body.subject ?? null, body.contactPhone ?? null],
      );
      const instituteId = inst.rows[0]!.id;
      await client.query("SELECT set_config('app.institute_id', $1, true)", [instituteId]);
      const user = await client.query<{ id: string }>(
        `INSERT INTO app_user (institute_id, role, email, password_hash, full_name, phone)
         VALUES ($1, 'teacher', $2, $3, $4, $5) RETURNING id`,
        [
          instituteId,
          body.email.toLowerCase(),
          passwordHash,
          body.fullName,
          body.contactPhone ?? null,
        ],
      );
      await client.query('INSERT INTO institute_subscription (institute_id) VALUES ($1)', [
        instituteId,
      ]);
      await audit(client, {
        instituteId,
        actorId: user.rows[0]!.id,
        entity: 'institute',
        entityId: instituteId,
        action: 'institute.register',
      });
      await client.query('COMMIT');
      return reply.code(201).send({
        institute: { id: instituteId, slug: body.slug, approvalStatus: 'pending' },
        message: 'Registered. You can sign in once the platform team approves your workspace.',
      });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      if (isUniqueViolation(err))
        throw conflict('SLUG_TAKEN', 'That workspace name is already taken');
      throw err;
    } finally {
      client.release();
    }
  });

  // Public profile used on the student signup page. Only approved workspaces are visible.
  app.get('/public/institutes/:slug', async (request) => {
    const { slug } = z.object({ slug: z.string().min(1).max(60) }).parse(request.params);
    const { rows } = await app.db.app.query<{
      name: string;
      slug: string;
      subject: string | null;
      contact_phone: string | null;
    }>(
      `SELECT name, slug, subject, contact_phone FROM institute
        WHERE slug = $1 AND approval_status = 'approved' AND closed_at IS NULL`,
      [slug],
    );
    const row = rows[0];
    if (!row) throw notFound('Workspace not found');
    return {
      name: row.name,
      slug: row.slug,
      subject: row.subject,
      contactPhone: row.contact_phone,
    };
  });
}
