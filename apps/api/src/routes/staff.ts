import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { assertPlanRoom } from '../billing.js';
import { audit, isUniqueViolation, withTenant } from '../db/pool.js';
import { badRequest, conflict, forbidden, notFound } from '../errors.js';
import { adminOnly, approvedOnly, tenantGuard } from '../guards.js';
import {
  assertNotBreached,
  hashPassword,
  passwordSchema,
  randomToken,
  sha256,
} from '../security.js';
import {
  canActAs,
  createRefreshToken,
  sessionBody,
  setRefreshCookie,
  signAccessToken,
  type SessionInstitute,
  type SessionUser,
} from '../session.js';

const INVITE_DAYS = 7;
const idParams = z.object({ id: z.string().uuid() });

// The admin's view of the people who teach, and how a teacher joins. See docs/16-admin-and-teachers.md.
export async function staffRoutes(app: FastifyInstance): Promise<void> {
  const admin = [tenantGuard, adminOnly];
  const adminWrite = [tenantGuard, adminOnly, approvedOnly];
  const limit = {
    config: { rateLimit: { max: app.config.AUTH_RATE_LIMIT_MAX, timeWindow: '1 minute' } },
  };

  // An admin who also teaches switches between the two views. The new token carries the chosen role.
  app.post('/auth/role', { preHandler: [tenantGuard] }, async (request) => {
    const { role } = z.object({ role: z.enum(['admin', 'teacher']) }).parse(request.body);
    const tenant = request.tenant!;
    const { user, institute } = await withTenant(app.db.app, tenant.id, async (c) => {
      const u = await c.query<SessionUser & { also_teaches: boolean }>(
        'SELECT id, role, email, full_name, also_teaches, view_as FROM app_user WHERE id = $1',
        [request.user.sub],
      );
      const row = u.rows[0];
      if (!row || !canActAs(row, role))
        throw forbidden('NOT_YOUR_VIEW', 'You do not have that view');
      await c.query('UPDATE app_user SET view_as = $2 WHERE id = $1', [row.id, role]);
      const i = await c.query<SessionInstitute>(
        'SELECT id, slug, name, timezone, approval_status, status, fees_handled_by FROM institute WHERE id = $1',
        [tenant.id],
      );
      return { user: { ...row, view_as: role }, institute: i.rows[0]! };
    });
    return sessionBody(signAccessToken(app, user, tenant.id), user, institute);
  });

  // Everyone who can teach here, with how much they teach, plus links still waiting to be used.
  app.get('/teachers', { preHandler: admin }, async (request) => {
    return withTenant(app.db.app, request.tenant!.id, async (c) => {
      const people = await c.query(
        `SELECT u.id, u.full_name AS "fullName", u.email, u.phone, u.role, u.also_teaches AS "alsoTeaches",
                u.status, u.created_at AS "createdAt",
                (SELECT count(*)::int FROM batch b WHERE b.owner_teacher_id = u.id AND b.status = 'active') AS "batches",
                (SELECT count(*)::int FROM enrollment e JOIN batch b ON b.id = e.batch_id
                  WHERE b.owner_teacher_id = u.id AND e.status = 'active') AS "students"
           FROM app_user u
          WHERE u.role = 'teacher' OR u.role = 'admin'
          ORDER BY (u.role = 'admin') DESC, lower(u.full_name)`,
      );
      const invites = await c.query(
        `SELECT id, note, created_at AS "createdAt", expires_at AS "expiresAt"
           FROM staff_invite
          WHERE used_at IS NULL AND revoked_at IS NULL AND expires_at > now()
          ORDER BY created_at DESC`,
      );
      return { teachers: people.rows, invites: invites.rows, me: request.user.sub };
    });
  });

  // Makes a one-use link, valid seven days. The link is shown once; only its hash is kept.
  app.post('/teachers/invites', { preHandler: adminWrite }, async (request, reply) => {
    const body = z.object({ note: z.string().trim().max(80).optional() }).parse(request.body ?? {});
    const raw = randomToken();
    const tenantId = request.tenant!.id;
    const row = await withTenant(app.db.app, tenantId, async (c) => {
      await assertPlanRoom(c, tenantId, { teacher: true, pendingInvites: true });
      const res = await c.query<{ id: string; expires_at: Date }>(
        `INSERT INTO staff_invite (institute_id, token_hash, note, created_by, expires_at)
         VALUES ($1, $2, $3, $4, now() + make_interval(days => $5)) RETURNING id, expires_at`,
        [tenantId, sha256(raw), body.note ?? null, request.user.sub, INVITE_DAYS],
      );
      await audit(c, {
        instituteId: tenantId,
        actorId: request.user.sub,
        entity: 'staff_invite',
        entityId: res.rows[0]!.id,
        action: 'staff.invite',
      });
      return res.rows[0]!;
    });
    return reply.code(201).send({ id: row.id, token: raw, expiresAt: row.expires_at });
  });

  app.delete('/teachers/invites/:id', { preHandler: adminWrite }, async (request) => {
    const { id } = idParams.parse(request.params);
    return withTenant(app.db.app, request.tenant!.id, async (c) => {
      const res = await c.query(
        'UPDATE staff_invite SET revoked_at = now() WHERE id = $1 AND used_at IS NULL AND revoked_at IS NULL',
        [id],
      );
      if (!res.rowCount) throw notFound('Invite not found');
      return { ok: true };
    });
  });

  // Takes a teacher out. They cannot sign in again; what they marked and recorded stays.
  app.post('/teachers/:id/remove', { preHandler: adminWrite }, async (request) => {
    const { id } = idParams.parse(request.params);
    const tenantId = request.tenant!.id;
    return withTenant(app.db.app, tenantId, async (c) => {
      const found = await c.query<{ role: string }>(
        "SELECT role FROM app_user WHERE id = $1 AND status = 'active'",
        [id],
      );
      const target = found.rows[0];
      if (!target || target.role === 'student') throw notFound('Teacher not found');
      if (target.role === 'admin') {
        throw badRequest('CANNOT_REMOVE_ADMIN', 'An admin cannot be removed here');
      }
      const owned = await c.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM batch WHERE owner_teacher_id = $1 AND status = 'active'",
        [id],
      );
      if (owned.rows[0]!.n > 0) {
        throw conflict(
          'HAS_BATCHES',
          `This teacher still has ${owned.rows[0]!.n} batch${owned.rows[0]!.n === 1 ? '' : 'es'}. Give them to another teacher first.`,
        );
      }
      await c.query("UPDATE app_user SET status = 'inactive' WHERE id = $1", [id]);
      await c.query(
        'UPDATE refresh_token SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
        [id],
      );
      await audit(c, {
        instituteId: tenantId,
        actorId: request.user.sub,
        entity: 'app_user',
        entityId: id,
        action: 'staff.remove',
      });
      return { ok: true };
    });
  });

  // The admin says whether they teach themselves (this switches the Teacher view on or off).
  app.patch('/me/staff', { preHandler: adminWrite }, async (request) => {
    const { alsoTeaches } = z.object({ alsoTeaches: z.boolean() }).parse(request.body);
    return withTenant(app.db.app, request.tenant!.id, async (c) => {
      if (alsoTeaches) {
        const me = await c.query<{ also_teaches: boolean }>(
          'SELECT also_teaches FROM app_user WHERE id = $1',
          [request.user.sub],
        );
        if (!me.rows[0]?.also_teaches)
          await assertPlanRoom(c, request.tenant!.id, { teacher: true });
      }
      if (!alsoTeaches) {
        const owned = await c.query<{ n: number }>(
          "SELECT count(*)::int AS n FROM batch WHERE owner_teacher_id = $1 AND status = 'active'",
          [request.user.sub],
        );
        if (owned.rows[0]!.n > 0) {
          throw conflict('HAS_BATCHES', 'You still teach batches. Give them to a teacher first.');
        }
      }
      await c.query(
        `UPDATE app_user SET also_teaches = $2, view_as = CASE WHEN $2 THEN coalesce(view_as, 'admin') ELSE 'admin' END
          WHERE id = $1`,
        [request.user.sub, alsoTeaches],
      );
      return { ok: true, alsoTeaches };
    });
  });

  // ── a teacher opens an invite ─────────────────────────────────────────────────────────────────

  const loadInvite = async (raw: string) => {
    const { rows } = await app.db.platform.query<{
      id: string;
      institute_id: string;
      name: string;
      slug: string;
      approval_status: string;
      status: string;
      fees_handled_by: string;
      timezone: string;
      closed_at: Date | null;
      ok: boolean;
    }>(
      `SELECT s.id, s.institute_id, i.name, i.slug, i.timezone, i.approval_status, i.status, i.fees_handled_by, i.closed_at,
              (s.used_at IS NULL AND s.revoked_at IS NULL AND s.expires_at > now()) AS ok
         FROM staff_invite s JOIN institute i ON i.id = s.institute_id
        WHERE s.token_hash = $1`,
      [sha256(raw)],
    );
    const r = rows[0];
    if (!r || !r.ok || r.closed_at) return null;
    return r;
  };

  app.get('/public/invites/:token', limit, async (request) => {
    const { token } = z.object({ token: z.string().min(10).max(200) }).parse(request.params);
    const inv = await loadInvite(token);
    if (!inv) throw notFound('This invite is not valid any more. Ask your admin for a new one.');
    return { institute: { name: inv.name, slug: inv.slug } };
  });

  app.post('/auth/accept-invite', limit, async (request, reply) => {
    const body = z
      .object({
        token: z.string().min(10).max(200),
        fullName: z.string().trim().min(1).max(120),
        email: z.string().trim().email().max(254),
        phone: z.string().trim().min(5).max(20).optional(),
        password: passwordSchema,
      })
      .parse(request.body);
    await assertNotBreached(app, body.password);
    const inv = await loadInvite(body.token);
    if (!inv) throw notFound('This invite is not valid any more. Ask your admin for a new one.');
    const passwordHash = await hashPassword(body.password);
    try {
      const result = await withTenant(app.db.app, inv.institute_id, async (c) => {
        await assertPlanRoom(c, inv.institute_id, { teacher: true });
        const used = await c.query(
          `UPDATE staff_invite SET used_at = now()
            WHERE id = $1 AND used_at IS NULL AND revoked_at IS NULL AND expires_at > now()`,
          [inv.id],
        );
        if (!used.rowCount) throw notFound('This invite is not valid any more.');
        const created = await c.query<SessionUser>(
          `INSERT INTO app_user (institute_id, role, email, password_hash, full_name, phone)
           VALUES ($1, 'teacher', $2, $3, $4, $5) RETURNING id, role, email, full_name`,
          [
            inv.institute_id,
            body.email.toLowerCase(),
            passwordHash,
            body.fullName,
            body.phone ?? null,
          ],
        );
        const user = created.rows[0]!;
        await c.query('UPDATE staff_invite SET used_by = $2 WHERE id = $1', [inv.id, user.id]);
        await audit(c, {
          instituteId: inv.institute_id,
          actorId: user.id,
          entity: 'app_user',
          entityId: user.id,
          action: 'staff.join',
        });
        return { user, cookie: await createRefreshToken(c, inv.institute_id, user.id) };
      });
      setRefreshCookie(app, reply, result.cookie);
      const institute: SessionInstitute = {
        id: inv.institute_id,
        slug: inv.slug,
        name: inv.name,
        timezone: inv.timezone,
        approval_status: inv.approval_status,
        status: inv.status,
        fees_handled_by: inv.fees_handled_by,
      };
      return reply
        .code(201)
        .send(
          sessionBody(signAccessToken(app, result.user, inv.institute_id), result.user, institute),
        );
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw conflict('EMAIL_TAKEN', 'Someone with this email is already in this tuition');
      }
      throw err;
    }
  });
}
