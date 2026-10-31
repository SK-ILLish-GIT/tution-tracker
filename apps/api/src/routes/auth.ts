import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit, isUniqueViolation, withTenant } from '../db/pool.js';
import { notify, teacherIds } from '../notify.js';
import { signInThrottle } from '../throttle.js';
import { AppError, badRequest, conflict, forbidden, unauthorized } from '../errors.js';
import {
  assertNotBreached,
  hashPassword,
  passwordSchema,
  randomToken,
  sha256,
  verifyAgainstDummy,
  verifyPassword,
} from '../security.js';
import {
  clearRefreshCookie,
  createRefreshToken,
  REFRESH_COOKIE_NAME,
  sessionBody,
  setRefreshCookie,
  signAccessToken,
  type SessionInstitute,
  type SessionUser,
} from '../session.js';

const loginBody = z.object({
  slug: z.string().min(1).max(60),
  email: z.string().email(),
  password: z.string().min(1).max(128),
});

const studentSignupBody = z.object({
  slug: z.string().min(1),
  fullName: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(254),
  password: passwordSchema,
  phone: z.string().trim().min(5).max(20),
  guardianName: z.string().trim().max(120).optional(),
  guardianPhone: z.string().trim().max(20).optional(),
});

async function findInstitute(app: FastifyInstance, slug: string) {
  const { rows } = await app.db.app.query<SessionInstitute & { closed_at: Date | null }>(
    'SELECT id, slug, name, approval_status, status, closed_at FROM institute WHERE slug = $1',
    [slug],
  );
  return rows[0];
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  const limit = {
    config: { rateLimit: { max: app.config.AUTH_RATE_LIMIT_MAX, timeWindow: '1 minute' } },
  };

  app.post('/auth/login', limit, async (request, reply) => {
    const body = loginBody.parse(request.body);
    const institute = await findInstitute(app, body.slug);
    const generic = unauthorized('Invalid workspace, email or password');
    if (!institute || institute.closed_at) {
      await verifyAgainstDummy(body.password);
      throw generic;
    }
    // Per account, on top of the per-IP limit: a password cannot be guessed from many addresses.
    // Counted before the password is checked, and cleared by a successful sign-in.
    const throttleKey = `${institute.id}:${body.email.toLowerCase()}`;
    if (!signInThrottle.attempt(throttleKey)) {
      throw new AppError(
        429,
        'RATE_LIMITED',
        'Too many sign-in attempts for this account. Wait a few minutes, or reset your password.',
      );
    }

    const result = await withTenant(app.db.app, institute.id, async (client) => {
      const { rows } = await client.query<SessionUser & { password_hash: string; status: string }>(
        `SELECT id, role, email, full_name, password_hash, status
           FROM app_user WHERE lower(email) = lower($1)`,
        [body.email],
      );
      const user = rows[0];
      if (!user) {
        await verifyAgainstDummy(body.password);
        return null;
      }
      const ok = await verifyPassword(user.password_hash, body.password);
      if (!ok || user.status !== 'active') return null;
      const cookie = await createRefreshToken(client, institute.id, user.id);
      return { user, cookie };
    });
    if (!result) throw generic;
    signInThrottle.clear(throttleKey);

    setRefreshCookie(app, reply, result.cookie);
    return sessionBody(signAccessToken(app, result.user, institute.id), result.user, institute);
  });

  app.post('/auth/student-signup', limit, async (request, reply) => {
    const body = studentSignupBody.parse(request.body);
    const institute = await findInstitute(app, body.slug);
    if (!institute || institute.approval_status !== 'approved' || institute.closed_at) {
      throw badRequest('INSTITUTE_UNAVAILABLE', 'This workspace is not accepting signups');
    }
    if (institute.status === 'suspended') {
      throw forbidden('INSTITUTE_READ_ONLY', 'This workspace is read-only');
    }

    await assertNotBreached(app, body.password);
    const passwordHash = await hashPassword(body.password);
    try {
      const { user, cookie } = await withTenant(app.db.app, institute.id, async (client) => {
        const { rows } = await client.query<SessionUser>(
          `INSERT INTO app_user
             (institute_id, role, email, password_hash, full_name, phone, guardian_name, guardian_phone)
           VALUES ($1, 'student', $2, $3, $4, $5, $6, $7)
           RETURNING id, role, email, full_name`,
          [
            institute.id,
            body.email.toLowerCase(),
            passwordHash,
            body.fullName,
            body.phone,
            body.guardianName ?? null,
            body.guardianPhone ?? null,
          ],
        );
        const created = rows[0]!;
        await audit(client, {
          instituteId: institute.id,
          actorId: created.id,
          entity: 'app_user',
          entityId: created.id,
          action: 'student.signup',
        });
        await notify(client, {
          instituteId: institute.id,
          userIds: await teacherIds(client),
          type: 'student.signup',
          title: 'New student signed up',
          body: `${body.fullName} created an account. Add them to a batch from the batch page.`,
          link: '/students',
        });
        return {
          user: created,
          cookie: await createRefreshToken(client, institute.id, created.id),
        };
      });
      setRefreshCookie(app, reply, cookie);
      return reply
        .code(201)
        .send(sessionBody(signAccessToken(app, user, institute.id), user, institute));
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw conflict(
          'EMAIL_TAKEN',
          'An account with this email already exists in this workspace',
        );
      }
      throw err;
    }
  });

  app.post('/auth/refresh', limit, async (request, reply) => {
    const cookie = request.cookies[REFRESH_COOKIE_NAME];
    const [instituteId, raw] = cookie?.split('.') ?? [];
    const uuid = z.string().uuid();
    if (!instituteId || !raw || !uuid.safeParse(instituteId).success) throw unauthorized();

    const result = await withTenant(app.db.app, instituteId, async (client) => {
      // Rotation: the presented token is revoked and a new one issued.
      const { rows } = await client.query<{ user_id: string }>(
        `UPDATE refresh_token SET revoked_at = now()
          WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now()
          RETURNING user_id`,
        [sha256(raw)],
      );
      const row = rows[0];
      if (!row) return null;
      const users = await client.query<SessionUser & { status: string }>(
        'SELECT id, role, email, full_name, status FROM app_user WHERE id = $1',
        [row.user_id],
      );
      const user = users.rows[0];
      if (!user || user.status !== 'active') return null;
      return { user, cookie: await createRefreshToken(client, instituteId, user.id) };
    });
    if (!result) {
      clearRefreshCookie(reply);
      throw unauthorized('Session expired');
    }
    const institute = await app.db.app.query<SessionInstitute & { closed_at: Date | null }>(
      'SELECT id, slug, name, approval_status, status, closed_at FROM institute WHERE id = $1',
      [instituteId],
    );
    // A closed workspace can no longer start or extend a session (login already refuses it).
    if (!institute.rows[0] || institute.rows[0].closed_at) {
      clearRefreshCookie(reply);
      throw unauthorized('Session expired');
    }
    setRefreshCookie(app, reply, result.cookie);
    return sessionBody(
      signAccessToken(app, result.user, instituteId),
      result.user,
      institute.rows[0],
    );
  });

  // Always answers the same way, so it cannot be used to find out who has an account. When the
  // account exists, a one-hour, single-use link is emailed (at most one a minute per person).
  app.post('/auth/forgot-password', limit, async (request, reply) => {
    const body = z
      .object({ slug: z.string().min(1).max(60), email: z.string().email() })
      .parse(request.body);
    const institute = await findInstitute(app, body.slug);
    if (institute && !institute.closed_at) {
      const issued = await withTenant(app.db.app, institute.id, async (c) => {
        const { rows } = await c.query<{ id: string; email: string }>(
          "SELECT id, email FROM app_user WHERE lower(email) = lower($1) AND status = 'active'",
          [body.email],
        );
        const user = rows[0];
        if (!user) return null;
        const recent = await c.query(
          "SELECT 1 FROM password_reset WHERE user_id = $1 AND created_at > now() - interval '1 minute'",
          [user.id],
        );
        if (recent.rowCount) return null;
        // A newer link replaces any older one.
        await c.query(
          'UPDATE password_reset SET used_at = now() WHERE user_id = $1 AND used_at IS NULL',
          [user.id],
        );
        const raw = randomToken();
        await c.query(
          `INSERT INTO password_reset (institute_id, user_id, token_hash, expires_at)
           VALUES ($1, $2, $3, now() + interval '1 hour')`,
          [institute.id, user.id, sha256(raw)],
        );
        await audit(c, {
          instituteId: institute.id,
          actorId: user.id,
          entity: 'app_user',
          entityId: user.id,
          action: 'password.reset_requested',
        });
        // Like the refresh cookie, the link carries the workspace id so the lookup can run under RLS.
        return { email: user.email, token: `${institute.id}.${raw}` };
      });
      if (issued) {
        const link = `${app.config.WEB_ORIGIN}/reset-password?token=${issued.token}`;
        // Not awaited: the answer must not reveal, by taking longer, that an email was sent.
        app.mailer
          .send({
            to: issued.email,
            subject: `Reset your ${institute.name} password`,
            text: `Someone asked to reset the password for your ${institute.name} account.\n\nChoose a new password here (the link works once, for one hour):\n${link}\n\nIf this was not you, ignore this email. Your password has not changed.`,
          })
          .catch((err) => request.log.error(err, 'reset email failed'));
      }
    }
    return reply
      .code(202)
      .send({ message: 'If that account exists, we have emailed a link to reset the password.' });
  });

  app.post('/auth/reset-password', limit, async (request, reply) => {
    const body = z
      .object({ token: z.string().min(40).max(200), password: passwordSchema })
      .parse(request.body);
    const invalid = () => badRequest('INVALID_TOKEN', 'This link is not valid or has expired.');
    const [instituteId, raw] = body.token.split('.');
    if (!instituteId || !raw || !z.string().uuid().safeParse(instituteId).success) throw invalid();
    await assertNotBreached(app, body.password);
    const passwordHash = await hashPassword(body.password);

    const done = await withTenant(app.db.app, instituteId, async (c) => {
      const { rows } = await c.query<{ user_id: string }>(
        `UPDATE password_reset SET used_at = now()
          WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
          RETURNING user_id`,
        [sha256(raw)],
      );
      const link = rows[0];
      if (!link) return null;
      const updated = await c.query<{ email: string }>(
        "UPDATE app_user SET password_hash = $2 WHERE id = $1 AND status = 'active' RETURNING email",
        [link.user_id, passwordHash],
      );
      if (!updated.rows[0]) return null;
      // The new password ends every existing session and any other pending link.
      await c.query(
        'UPDATE refresh_token SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
        [link.user_id],
      );
      await c.query(
        'UPDATE password_reset SET used_at = now() WHERE user_id = $1 AND used_at IS NULL',
        [link.user_id],
      );
      await audit(c, {
        instituteId,
        actorId: link.user_id,
        entity: 'app_user',
        entityId: link.user_id,
        action: 'password.reset',
      });
      return { email: updated.rows[0].email };
    });
    if (!done) throw invalid();
    signInThrottle.clear(`${instituteId}:${done.email.toLowerCase()}`);
    clearRefreshCookie(reply);
    return reply.code(204).send();
  });

  app.post('/auth/logout', async (request, reply) => {
    const cookie = request.cookies[REFRESH_COOKIE_NAME];
    const [instituteId, raw] = cookie?.split('.') ?? [];
    if (instituteId && raw && z.string().uuid().safeParse(instituteId).success) {
      await withTenant(app.db.app, instituteId, (client) =>
        client.query('UPDATE refresh_token SET revoked_at = now() WHERE token_hash = $1', [
          sha256(raw),
        ]),
      );
    }
    clearRefreshCookie(reply);
    return reply.code(204).send();
  });
}
