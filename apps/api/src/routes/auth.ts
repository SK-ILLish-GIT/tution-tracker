import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit, withTenant } from '../db/pool.js';
import {
  createPerson,
  createPersonRefresh,
  personById,
  personsByEmail,
  revokeAllPersonRefresh,
  revokePersonRefresh,
  rotatePersonRefresh,
  rowsByEmail,
  whichMatch,
  type PersonRecord,
} from '../people.js';
import { JOIN_TARGET_SQL, requestToJoin, type JoinTarget } from '../joining.js';
import { signInThrottle } from '../throttle.js';
import { AppError, badRequest, conflict, unauthorized } from '../errors.js';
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
  personSessionBody,
  signPersonToken,
  type SessionInstitute,
  type SessionUser,
} from '../session.js';

const loginBody = z.object({
  // Optional: a student in several tuitions signs in with just email and password.
  slug: z.string().min(1).max(60).optional(),
  // Which door the person chose on the sign-in page: students and institute staff are kept apart.
  as: z.enum(['student', 'institute']).optional(),
  email: z.string().email(),
  password: z.string().min(1).max(128),
});

const wrongDoor = (as: 'student' | 'institute') =>
  unauthorized(
    as === 'institute'
      ? 'This is a student account. Choose Student to sign in.'
      : 'This is an institute account. Choose Institute to sign in.',
  );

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
    'SELECT id, slug, name, timezone, approval_status, status, fees_handled_by, closed_at FROM institute WHERE slug = $1',
    [slug],
  );
  return rows[0];
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  /** Signs a profile in on its own (no tuition) and returns the session body. */
  const personSession = async (reply: import('fastify').FastifyReply, person: PersonRecord) => {
    setRefreshCookie(app, reply, await createPersonRefresh(app.db.platform, person.id));
    return personSessionBody(signPersonToken(app, person.id), person);
  };

  const limit = {
    config: { rateLimit: { max: app.config.AUTH_RATE_LIMIT_MAX, timeWindow: '1 minute' } },
  };

  app.post('/auth/login', limit, async (request, reply) => {
    const body = loginBody.parse(request.body);
    const generic = unauthorized('Invalid email or password');

    // No tuition named: look at every account with this email and keep the ones this password opens.
    if (!body.slug) {
      const throttleKey = `any:${body.email.toLowerCase()}`;
      if (!signInThrottle.attempt(throttleKey)) {
        throw new AppError(
          429,
          'RATE_LIMITED',
          'Too many sign-in attempts for this account. Wait a few minutes, or reset your password.',
        );
      }
      const rows = await rowsByEmail(app.db.platform, body.email);
      const all = rows.length ? await whichMatch(rows, body.password) : [];
      if (rows.length === 0) await verifyAgainstDummy(body.password);
      // The chosen door decides which accounts count. A right password at the wrong door says so.
      const matches = all.filter(
        (m) => !body.as || (body.as === 'institute') === (m.role !== 'student'),
      );
      // A staff account wins; otherwise the student's tuitions are linked and the first one opens.
      const pick = matches.find((m) => m.role !== 'student') ?? matches[0];
      if (!pick && body.as === 'institute' && all.length > 0) throw wrongDoor('institute');
      if (!pick) {
        // No tuition account: maybe a profile that has not joined one yet (students only).
        for (const person of body.as === 'institute' ? [] : await personsByEmail(app.db.platform, body.email)) {
          if (await verifyPassword(person.password_hash, body.password)) {
            signInThrottle.clear(throttleKey);
            return personSession(reply, person);
          }
        }
        if (body.as === 'student' && all.length > 0) throw wrongDoor('student');
        throw generic;
      }
      const students = matches.filter((m) => m.role === 'student');
      signInThrottle.clear(throttleKey);
      const cookie = await withTenant(app.db.app, pick.institute_id, (c) =>
        createRefreshToken(c, pick.institute_id, pick.id),
      );
      setRefreshCookie(app, reply, cookie);
      const user = {
        id: pick.id,
        role: pick.role,
        email: pick.email,
        full_name: pick.full_name,
        also_teaches: pick.also_teaches,
        view_as: pick.view_as,
      };
      const institute = {
        id: pick.institute_id,
        slug: pick.slug,
        name: pick.institute_name,
        timezone: pick.timezone,
        approval_status: pick.approval_status,
        status: pick.institute_status,
        fees_handled_by: pick.fees_handled_by,
      };
      return {
        ...sessionBody(signAccessToken(app, user, pick.institute_id), user, institute),
        tuitions:
          pick.role === 'student'
            ? students.map((m) => ({ slug: m.slug, name: m.institute_name }))
            : undefined,
      };
    }

    const institute = await findInstitute(app, body.slug);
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
        `SELECT id, role, email, full_name, password_hash, status, also_teaches, view_as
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
    if (!result) {
      // Not a member there: a profile that has not joined that tuition still signs in.
      for (const person of await personsByEmail(app.db.platform, body.email)) {
        if (await verifyPassword(person.password_hash, body.password)) {
          signInThrottle.clear(throttleKey);
          return personSession(reply, person);
        }
      }
      throw generic;
    }
    // The workspace link path follows the same door rule.
    if (body.as && (body.as === 'institute') === (result.user.role === 'student')) {
      throw wrongDoor(body.as);
    }
    signInThrottle.clear(throttleKey);

    setRefreshCookie(app, reply, result.cookie);
    return sessionBody(signAccessToken(app, result.user, institute.id), result.user, institute);
  });

  // Makes a profile (or signs in the existing one when the password is the same), without any tuition.
  const profileFor = async (body: z.infer<typeof studentSignupBody>): Promise<PersonRecord> => {
    await assertNotBreached(app, body.password);
    const existing = await personsByEmail(app.db.platform, body.email);
    for (const person of existing) {
      if (await verifyPassword(person.password_hash, body.password)) return person;
    }
    if (existing.length > 0) {
      throw conflict(
        'EMAIL_TAKEN',
        'A profile with this email already exists. Sign in with it, then add this tuition.',
      );
    }
    return createPerson(app.db.platform, {
      email: body.email,
      passwordHash: await hashPassword(body.password),
      fullName: body.fullName,
      phone: body.phone,
      guardianName: body.guardianName ?? null,
      guardianPhone: body.guardianPhone ?? null,
    });
  };

  // A student signs up from a teacher's link: a profile is made (or reused) and a request to join goes
  // to the teacher, who approves it. With approval switched off the student is in at once.
  app.post('/auth/student-signup', limit, async (request, reply) => {
    const body = studentSignupBody.parse(request.body);
    const tuition = (
      await app.db.app.query<JoinTarget>(`${JOIN_TARGET_SQL} WHERE slug = $1`, [body.slug])
    ).rows[0];
    if (!tuition) throw badRequest('INSTITUTE_UNAVAILABLE', 'This workspace is not accepting signups');
    const person = await profileFor(body);
    const result = await requestToJoin(app, tuition, person);
    if (result.status === 'member') {
      const institute: SessionInstitute = {
        id: tuition.id,
        slug: tuition.slug,
        name: tuition.name,
        timezone: tuition.timezone,
        approval_status: tuition.approval_status,
        status: tuition.status,
      };
      const cookie = await withTenant(app.db.app, tuition.id, (c) =>
        createRefreshToken(c, tuition.id, result.user.id),
      );
      setRefreshCookie(app, reply, cookie);
      return reply
        .code(201)
        .send(sessionBody(signAccessToken(app, result.user, tuition.id), result.user, institute));
    }
    return reply.code(202).send({
      ...(await personSession(reply, person)),
      pending: { slug: tuition.slug, name: tuition.name },
    });
  });

  // A profile with no tuition yet: name, phone, email and password only.
  app.post('/auth/signup-profile', limit, async (request, reply) => {
    const body = studentSignupBody.omit({ slug: true }).parse(request.body);
    const person = await profileFor({ ...body, slug: '' });
    return reply.code(201).send(await personSession(reply, person));
  });

  const refreshLimit = {
    config: { rateLimit: { max: app.config.REFRESH_RATE_LIMIT_MAX, timeWindow: '1 minute' } },
  };
  app.post('/auth/refresh', refreshLimit, async (request, reply) => {
    const cookie = request.cookies[REFRESH_COOKIE_NAME];
    if (cookie?.startsWith('p.')) {
      const personId = await rotatePersonRefresh(app.db.platform, cookie.slice(2));
      const person = personId ? await personById(app.db.platform, personId) : undefined;
      if (!person) {
        clearRefreshCookie(reply);
        throw unauthorized('Session expired');
      }
      return personSession(reply, person);
    }
    const [instituteId, raw] = cookie?.split('.') ?? [];
    const uuid = z.string().uuid();
    if (!instituteId || !raw || !uuid.safeParse(instituteId).success) throw unauthorized();

    const result = await withTenant(app.db.app, instituteId, async (client) => {
      // Rotation: the presented token is revoked and a new one issued.
      const { rows } = await client.query<{ user_id: string }>(
        `UPDATE refresh_token SET revoked_at = now(), rotated_at = now()
          WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now()
          RETURNING user_id`,
        [sha256(raw)],
      );
      // Just rotated a moment ago (a page change cancelled the reply that carried the new cookie):
      // allow one more use in a short window. Logout and password reset never set rotated_at.
      const grace = rows[0]
        ? null
        : (
            await client.query<{ user_id: string }>(
              `SELECT user_id FROM refresh_token
                WHERE token_hash = $1 AND rotated_at > now() - interval '20 seconds'
                  AND expires_at > now()`,
              [sha256(raw)],
            )
          ).rows[0];
      const row = rows[0] ?? grace;
      if (!row) return null;
      const users = await client.query<SessionUser & { status: string }>(
        'SELECT id, role, email, full_name, status, also_teaches, view_as FROM app_user WHERE id = $1',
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
      'SELECT id, slug, name, timezone, approval_status, status, fees_handled_by, closed_at FROM institute WHERE id = $1',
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
      .object({ slug: z.string().min(1).max(60).optional(), email: z.string().email() })
      .parse(request.body);
    const generic = { message: 'If that account exists, we have emailed a link to reset the password.' };
    // Sends the reset link for one tuition's account, under that tuition's row-level security.
    const sendTenantReset = async (institute: { id: string; name: string }, email: string) => {
      const issued = await withTenant(app.db.app, institute.id, async (c) => {
        const { rows } = await c.query<{ id: string; email: string }>(
          "SELECT id, email FROM app_user WHERE lower(email) = lower($1) AND status = 'active'",
          [email],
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
    };
    if (!body.slug) {
      // A profile (a student not tied to one tuition): same answer whether or not it exists.
      const person = (await personsByEmail(app.db.platform, body.email))[0];
      if (person) {
        const recent = await app.db.platform.query(
          "SELECT 1 FROM person_reset WHERE person_id = $1 AND created_at > now() - interval '1 minute'",
          [person.id],
        );
        if (!recent.rowCount) {
          await app.db.platform.query(
            'UPDATE person_reset SET used_at = now() WHERE person_id = $1 AND used_at IS NULL',
            [person.id],
          );
          const raw = randomToken();
          await app.db.platform.query(
            `INSERT INTO person_reset (person_id, token_hash, expires_at)
             VALUES ($1, $2, now() + interval '1 hour')`,
            [person.id, sha256(raw)],
          );
          const link = `${app.config.WEB_ORIGIN}/reset-password?token=p.${raw}`;
          app.mailer
            .send({
              to: person.email,
              subject: 'Reset your Tuitioni password',
              text: `Someone asked to reset the password for your Tuitioni profile.\n\nChoose a new password here (the link works once, for one hour):\n${link}\n\nIf this was not you, ignore this email. Your password has not changed.`,
            })
            .catch((err) => request.log.error(err, 'reset email failed'));
        }
      }
      // Staff (admin or teacher) have no profile: send a link for each such account with this email.
      for (const row of await rowsByEmail(app.db.platform, body.email)) {
        if (row.role !== 'student') {
          await sendTenantReset({ id: row.institute_id, name: row.institute_name }, body.email);
        }
      }
      return reply.code(202).send(generic);
    }
    const institute = await findInstitute(app, body.slug);
    if (institute && !institute.closed_at) await sendTenantReset(institute, body.email);
    return reply
      .code(202)
      .send({ message: 'If that account exists, we have emailed a link to reset the password.' });
  });

  app.post('/auth/reset-password', limit, async (request, reply) => {
    const body = z
      .object({ token: z.string().min(40).max(200), password: passwordSchema })
      .parse(request.body);
    const invalid = () => badRequest('INVALID_TOKEN', 'This link is not valid or has expired.');
    if (body.token.startsWith('p.')) {
      await assertNotBreached(app, body.password);
      const passwordHash = await hashPassword(body.password);
      const used = await app.db.platform.query<{ person_id: string }>(
        `UPDATE person_reset SET used_at = now()
          WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() RETURNING person_id`,
        [sha256(body.token.slice(2))],
      );
      const personId = used.rows[0]?.person_id;
      if (!personId) throw invalid();
      await app.db.platform.query('UPDATE person SET password_hash = $2 WHERE id = $1', [personId, passwordHash]);
      await app.db.platform.query('UPDATE app_user SET password_hash = $2 WHERE person_id = $1', [personId, passwordHash]);
      await revokeAllPersonRefresh(app.db.platform, personId);
      await app.db.platform.query(
        `UPDATE refresh_token SET revoked_at = now()
          WHERE revoked_at IS NULL AND user_id IN (SELECT id FROM app_user WHERE person_id = $1)`,
        [personId],
      );
      clearRefreshCookie(reply);
      return reply.code(204).send();
    }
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
      return { email: updated.rows[0].email, userId: link.user_id };
    });
    if (!done) throw invalid();
    // A student's other tuitions share the password, so they change with it. This runs after the
    // transaction above has committed, so the two connections never wait on each other.
    await app.db.platform.query(
      `UPDATE person SET password_hash = $2 WHERE id = (SELECT person_id FROM app_user WHERE id = $1)`,
      [done.userId, passwordHash],
    );
    await app.db.platform.query(
      `UPDATE app_user SET password_hash = $2
        WHERE person_id IS NOT NULL AND person_id = (SELECT person_id FROM app_user WHERE id = $1)`,
      [done.userId, passwordHash],
    );
    await app.db.platform.query(
      `UPDATE refresh_token SET revoked_at = now()
        WHERE revoked_at IS NULL AND user_id IN
              (SELECT id FROM app_user WHERE person_id IS NOT NULL
                  AND person_id = (SELECT person_id FROM app_user WHERE id = $1))`,
      [done.userId],
    );
    signInThrottle.clear(`${instituteId}:${done.email.toLowerCase()}`);
    clearRefreshCookie(reply);
    return reply.code(204).send();
  });

  app.post('/auth/logout', async (request, reply) => {
    const cookie = request.cookies[REFRESH_COOKIE_NAME];
    if (cookie?.startsWith('p.')) {
      await revokePersonRefresh(app.db.platform, cookie.slice(2));
      clearRefreshCookie(reply);
      return reply.code(204).send();
    }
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
