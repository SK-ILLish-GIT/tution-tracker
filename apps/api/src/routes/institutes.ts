import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit, isUniqueViolation, withTenant } from '../db/pool.js';
import { conflict, notFound } from '../errors.js';
import { newJoinCode } from '../people.js';
import { assertNotBreached, hashPassword, passwordSchema, slugSchema } from '../security.js';

const registerBody = z.object({
  name: z.string().trim().min(2).max(120),
  slug: slugSchema,
  subject: z.string().trim().max(120).optional(),
  contactPhone: z.string().trim().max(20).optional(),
  fullName: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(254),
  password: passwordSchema,
  // The person who registers is the tuition's admin. Most also teach.
  alsoTeaches: z.boolean().default(true),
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
        `INSERT INTO institute (name, slug, subject, contact_phone, terms_accepted_at, join_code)
         VALUES ($1, $2, $3, $4, now(), $5) RETURNING id`,
        [body.name, body.slug, body.subject ?? null, body.contactPhone ?? null, newJoinCode()],
      );
      const instituteId = inst.rows[0]!.id;
      await client.query("SELECT set_config('app.institute_id', $1, true)", [instituteId]);
      const user = await client.query<{ id: string }>(
        `INSERT INTO app_user (institute_id, role, also_teaches, view_as, email, password_hash, full_name, phone)
         VALUES ($1, 'admin', $6, 'admin', $2, $3, $4, $5) RETURNING id`,
        [
          instituteId,
          body.email.toLowerCase(),
          passwordHash,
          body.fullName,
          body.contactPhone ?? null,
          body.alsoTeaches,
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
        message:
          'You can sign in now. You can look around, but you can’t create batches until we approve your tuition.',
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
  // What anyone may see about a tuition before they are in it: who teaches, what, and which batches.
  // No fees, no student numbers, nothing from inside.
  const publicInfo = async (
    instituteId: string,
    base: { name: string; slug: string; subject: string | null; contact_phone: string | null },
  ) => {
    const batches = await withTenant(app.db.app, instituteId, async (c) => {
      const { rows } = await c.query<{ id: string; name: string; subject: string | null }>(
        "SELECT id, name, subject FROM batch WHERE status = 'active' ORDER BY name",
      );
      const rules = await c.query<{ batch_id: string; weekday: number; start_time: string }>(
        'SELECT batch_id, weekday, start_time FROM schedule_rule ORDER BY weekday, start_time',
      );
      return rows.map((b) => ({
        name: b.name,
        subject: b.subject,
        schedule: rules.rows
          .filter((r) => r.batch_id === b.id)
          .map((r) => ({ weekday: r.weekday, startTime: r.start_time.slice(0, 5) })),
      }));
    });
    return {
      name: base.name,
      slug: base.slug,
      subject: base.subject,
      contactPhone: base.contact_phone,
      batches,
    };
  };

  app.get('/public/institutes/:slug', async (request) => {
    const { slug } = z.object({ slug: z.string().min(1).max(60) }).parse(request.params);
    const { rows } = await app.db.app.query<{
      id: string;
      name: string;
      slug: string;
      subject: string | null;
      contact_phone: string | null;
    }>(
      `SELECT id, name, slug, subject, contact_phone FROM institute
        WHERE slug = $1 AND approval_status = 'approved' AND closed_at IS NULL`,
      [slug],
    );
    const row = rows[0];
    if (!row) throw notFound('Workspace not found');
    return publicInfo(row.id, row);
  });

  // Look a tuition up by its code, to show who it is before asking to join. Limited per address so a
  // code cannot be guessed.
  app.get(
    '/public/join/:code',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request) => {
      const { code } = z.object({ code: z.string().min(4).max(20) }).parse(request.params);
      const { rows } = await app.db.app.query<{
        id: string;
        name: string;
        slug: string;
        subject: string | null;
        contact_phone: string | null;
      }>(
        `SELECT id, name, slug, subject, contact_phone FROM institute
          WHERE join_code = $1 AND approval_status = 'approved' AND closed_at IS NULL`,
        [code.toUpperCase().replace(/[^A-Z0-9]/g, '')],
      );
      const row = rows[0];
      if (!row) throw notFound('No tuition found. Check the code');
      return publicInfo(row.id, row);
    },
  );
}
