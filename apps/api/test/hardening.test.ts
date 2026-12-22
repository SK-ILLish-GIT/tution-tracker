import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { requireLocalDatabase } from '../scripts/local-database.js';
import { generatePlatformInvoices } from '../src/billing.js';
import { isBreachedPassword } from '../src/breached.js';
import { loadConfig } from '../src/config.js';
import { connectionConfig } from '../src/db/connection.js';
import { verifyRuntimeRoles, withTenant } from '../src/db/pool.js';
import { createMailer } from '../src/mail.js';
import { AttemptThrottle } from '../src/throttle.js';
import {
  addDays,
  approvedTeacher,
  bearer,
  createBatch,
  createPlatformAdmin,
  login,
  newStudent,
  PASSWORD,
  registerTeacher,
  startApp,
  studentSignup,
  todayIst,
  type ApprovedTeacher,
  type TestCtx,
} from './helpers.js';
import { testUrls } from './urls.js';

let ctx: TestCtx;
let adminToken: string;
let teacher: ApprovedTeacher;

beforeAll(async () => {
  ctx = await startApp();
  adminToken = (await createPlatformAdmin(ctx)).token;
  teacher = await approvedTeacher(ctx, adminToken);
});
afterAll(() => ctx.close());

const call = (
  method: 'GET' | 'POST' | 'PUT' | 'PATCH',
  url: string,
  token: string,
  payload?: unknown,
) =>
  ctx.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: bearer(token),
    ...(payload === undefined ? {} : { payload: payload as object }),
  });

const outboxOf = (c: TestCtx = ctx) => c.app.mailer.outbox!;
const forgot = (slug: string, email: string, c: TestCtx = ctx) =>
  c.app.inject({ method: 'POST', url: '/api/v1/auth/forgot-password', payload: { slug, email } });
const tokenFromLatestEmail = (c: TestCtx = ctx) => {
  const text = outboxOf(c).at(-1)!.text;
  return /token=([^\s]+)/.exec(text)![1]!;
};
const resetPassword = (token: string, password: string, c: TestCtx = ctx) =>
  c.app.inject({
    method: 'POST',
    url: '/api/v1/auth/reset-password',
    payload: { token, password },
  });

describe('configuration', () => {
  const base = {
    DATABASE_URL: 'postgres://a',
    PLATFORM_DATABASE_URL: 'postgres://b',
    JWT_SECRET: 'f3a9c1d27b5e4608a1b2c3d4e5f60718293a4b5c6d7e8f90',
    NODE_ENV: 'production',
    WEB_ORIGIN: 'https://app.example.org',
    MAIL_TRANSPORT: 'smtp',
    SMTP_URL: 'smtp://user:pass@mail.example.org',
  };

  it('accepts a proper production setup, and does not trust proxy headers by default', () => {
    const c = loadConfig(base);
    expect(c.trustProxy).toBe(false);
    expect(c.breachedPasswordCheck).toBe(true);
    expect(c.AUTH_RATE_LIMIT_MAX).toBe(10);
    expect(c.REFRESH_RATE_LIMIT_MAX).toBe(600);
  });

  it('verifies hosted database TLS, preserves the CA and rejects conflicting SSL settings', () => {
    const remote = 'postgresql://db.example.org/postgres';
    expect(connectionConfig(remote, 'line1\\nline2').ssl).toEqual({
      ca: 'line1\nline2',
      rejectUnauthorized: true,
    });
    expect(connectionConfig(remote, '').ssl).toEqual({ rejectUnauthorized: true });
    expect(() => connectionConfig(`${remote}?sslmode=disable`, 'ca')).toThrow(/ssl options/);
    expect(connectionConfig('postgresql://localhost/attendance_test', '').ssl).toBeUndefined();
  });

  it('refuses non-test destinations before destructive test setup', () => {
    for (const admin of [
      'postgresql://db.example.org/attendance_test',
      'postgresql://localhost/attendance',
      'postgresql://localhost/attendance_test?host=db.example.org',
    ]) {
      expect(() => requireLocalDatabase({ ...testUrls, admin }, 'attendance_test')).toThrow(
        /local attendance_test/,
      );
    }
  });

  it.each([
    ['a placeholder secret', { JWT_SECRET: 'change-me-change-me-change-me-change-me' }],
    ['a dev secret', { JWT_SECRET: 'dev-only-secret-dev-only-secret-dev-only-secret' }],
    ['a plain-http web address', { WEB_ORIGIN: 'http://app.example.org' }],
    ['an unresolved web domain', { WEB_ORIGIN: 'https://' }],
    ['a missing database URL', { DATABASE_URL: '' }],
    ['a missing platform URL', { PLATFORM_DATABASE_URL: '' }],
    ['no way to send email', { MAIL_TRANSPORT: 'log' }],
    ['no SMTP URL', { SMTP_URL: '' }],
    ['no Resend key', { MAIL_TRANSPORT: 'resend', MAIL_FROM: 'mail@example.org' }],
    ['no Resend sender', { MAIL_TRANSPORT: 'resend', RESEND_API_KEY: 'test-key' }],
    ['a short secret', { JWT_SECRET: 'too-short' }],
    ['an invalid refresh limit', { REFRESH_RATE_LIMIT_MAX: '0' }],
  ])('refuses production with %s', (_name, override) => {
    expect(() => loadConfig({ ...base, ...override })).toThrow(/Invalid environment/);
  });

  it('uses Resend only for password resets, with links to the configured web app', async () => {
    const config = loadConfig({
      ...base,
      MAIL_TRANSPORT: 'resend',
      SMTP_URL: undefined,
      MAIL_FROM: 'Tuitioni <reset@example.org>',
      RESEND_API_KEY: 'test-key',
    });
    const send = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ id: 'test' }))
      .mockResolvedValueOnce(Response.json({ id: 'student' }))
      .mockResolvedValueOnce(new Response('private provider details', { status: 429 }));
    const mailer = createMailer(config, ctx.app.log);
    const c = await startApp({ deps: { mailer } });
    vi.stubGlobal('fetch', send);
    try {
      const t = await approvedTeacher(c, adminToken);
      const student = await newStudent(c, t.slug);
      await forgot(t.slug, 'unknown@example.org', c);
      expect(send).not.toHaveBeenCalled();

      expect((await forgot(t.slug, t.email, c)).statusCode).toBe(202);
      await forgot(t.slug, t.email, c); // Duplicate within one minute.
      expect(send).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenCalledWith(
        'https://api.resend.com/emails',
        expect.objectContaining({
          method: 'POST',
          headers: { Authorization: 'Bearer test-key', 'Content-Type': 'application/json' },
        }),
      );
      expect(JSON.parse(send.mock.calls[0]![1].body)).toEqual({
        from: config.MAIL_FROM,
        to: t.email,
        subject: `Reset your ${t.slug} Classes password`,
        text: expect.stringContaining(
          `${config.WEB_ORIGIN}/reset-password?token=${t.instituteId}.`,
        ),
      });
      await c.app.inject({
        method: 'POST',
        url: '/api/v1/auth/forgot-password',
        payload: { email: student.email },
      });
      expect(send).toHaveBeenCalledTimes(2);
      expect(JSON.parse(send.mock.calls[1]![1].body)).toEqual({
        from: config.MAIL_FROM,
        to: student.email,
        subject: 'Reset your Tuitioni password',
        text: expect.stringContaining(`${config.WEB_ORIGIN}/reset-password?token=p.`),
      });
      await expect(mailer.sendPasswordReset(t.email, 'test')).rejects.toThrow(
        /^Resend rejected email \(HTTP 429\)$/,
      );
    } finally {
      vi.unstubAllGlobals();
      await c.close();
    }
  });

  it('reads the proxy setting as a switch or a hop count, and the breach check as opt-in outside production', () => {
    const dev = { ...base, NODE_ENV: 'development', MAIL_TRANSPORT: 'log' };
    expect(loadConfig({ ...dev, TRUST_PROXY: 'true' }).trustProxy).toBe(true);
    expect(loadConfig({ ...dev, TRUST_PROXY: '2' }).trustProxy).toBe(2);
    expect(() => loadConfig({ ...dev, TRUST_PROXY: 'maybe' })).toThrow();
    expect(loadConfig(dev).breachedPasswordCheck).toBe(false);
    expect(loadConfig({ ...dev, BREACHED_PASSWORD_CHECK: 'true' }).breachedPasswordCheck).toBe(
      true,
    );
  });
});

describe('client addresses and rate limits', () => {
  const limited = (extra: Record<string, string> = {}) =>
    startApp({ env: { AUTH_RATE_LIMIT_MAX: '3', ...extra } });
  const tryLogin = (c: TestCtx, ip: string, email: string) =>
    c.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { 'x-forwarded-for': ip },
      payload: { slug: 'nobody', email, password: 'whatever-it-is-123' },
    });

  it('separates Railway clients only when the private edge setting is enabled', async () => {
    for (const trust of ['false', 'true']) {
      const c = await limited({ TRUST_RAILWAY_EDGE: trust, REFRESH_RATE_LIMIT_MAX: '1' });
      try {
        const refresh = async (ip: string) =>
          (
            await c.app.inject({
              method: 'POST',
              url: '/api/v1/auth/refresh',
              headers: { 'x-real-ip': ip },
            })
          ).statusCode;
        expect(await refresh('192.0.2.10')).toBe(401);
        expect(await refresh('192.0.2.10')).toBe(429);
        expect(await refresh('192.0.2.11')).toBe(trust === 'true' ? 401 : 429);
      } finally {
        await c.close();
      }
    }
  });

  it('restores 100 student sessions on one IP without relaxing the login limit', async () => {
    const c = await limited({ AUTH_RATE_LIMIT_MAX: '10' });
    try {
      const students = [];
      for (let i = 0; i < 100; i++) {
        const { res } = await studentSignup(ctx, teacher.slug);
        students.push({
          id: res.json().user.id,
          refresh: res.cookies.find((cookie) => cookie.name === 'refresh')!.value,
        });
      }
      const results = await Promise.all(
        students.map(({ refresh }) =>
          c.app.inject({ method: 'POST', url: '/api/v1/auth/refresh', cookies: { refresh } }),
        ),
      );
      expect(results.map((r) => r.json().user?.id)).toEqual(students.map((s) => s.id));
      for (let i = 0; i < 10; i++) {
        expect((await tryLogin(c, '10.0.0.1', `test${i}@example.com`)).statusCode).toBe(401);
      }
      expect((await tryLogin(c, '10.0.0.1', 'next@example.com')).statusCode).toBe(429);
    } finally {
      await c.close();
    }
  }, 30_000);

  it('still limits refresh independently and sends the retry delay', async () => {
    const c = await limited({ REFRESH_RATE_LIMIT_MAX: '1' });
    try {
      const refresh = () => c.app.inject({ method: 'POST', url: '/api/v1/auth/refresh' });
      expect((await refresh()).statusCode).toBe(401);
      const limitedResponse = await refresh();
      expect(limitedResponse.statusCode).toBe(429);
      expect(Number(limitedResponse.headers['retry-after'])).toBeGreaterThan(0);
      expect((await tryLogin(c, '10.0.0.1', 'login@example.com')).statusCode).toBe(401);
    } finally {
      await c.close();
    }
  });

  it('ignores X-Forwarded-For unless a proxy is trusted, so the limit cannot be walked around', async () => {
    const c = await limited();
    try {
      const codes: number[] = [];
      for (let i = 0; i < 6; i++)
        codes.push((await tryLogin(c, `10.9.8.${i}`, 'a@example.com')).statusCode);
      expect(codes.slice(0, 3)).toEqual([401, 401, 401]);
      expect(codes.slice(3)).toEqual([429, 429, 429]);
    } finally {
      await c.close();
    }
  });

  it('does use the forwarded address when the proxy is trusted', async () => {
    const c = await limited({ TRUST_PROXY: 'true' });
    try {
      const codes: number[] = [];
      for (let i = 0; i < 6; i++)
        codes.push((await tryLogin(c, `10.9.8.${i}`, 'a@example.com')).statusCode);
      expect(codes).toEqual([401, 401, 401, 401, 401, 401]);
    } finally {
      await c.close();
    }
  });

  it('refuses oversized request bodies', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { slug: 'x', email: 'a@example.com', password: 'p'.repeat(300_000) },
    });
    expect(res.statusCode).toBe(413);
  });
});

describe('guessing passwords', () => {
  it('locks one account after too many wrong passwords, whatever address they come from', async () => {
    const t = await registerTeacher(ctx);
    for (let i = 0; i < 20; i++) {
      expect((await login(ctx, t.slug, t.email, 'wrong-password-123')).statusCode).toBe(401);
    }
    const locked = await login(ctx, t.slug, t.email, PASSWORD);
    expect(locked.statusCode).toBe(429);
    expect(locked.json().error.code).toBe('RATE_LIMITED');

    // Someone else's account is untouched.
    const other = await registerTeacher(ctx);
    expect((await login(ctx, other.slug, other.email)).statusCode).toBe(200);

    // The owner can still get back in by resetting the password, which lifts the lock.
    await forgot(t.slug, t.email);
    expect((await resetPassword(tokenFromLatestEmail(), 'a-brand-new-passphrase')).statusCode).toBe(
      204,
    );
    expect((await login(ctx, t.slug, t.email, 'a-brand-new-passphrase')).statusCode).toBe(200);
  });

  it('does not count successful sign-ins against the limit', async () => {
    const t = await registerTeacher(ctx);
    for (let i = 0; i < 25; i++) expect((await login(ctx, t.slug, t.email)).statusCode).toBe(200);
  });

  it('counts every attempt up front, so a burst of parallel guesses cannot all slip through', () => {
    const throttle = new AttemptThrottle(5, 60_000);
    const allowed = Array.from({ length: 1000 }, () => throttle.attempt('k')).filter(Boolean);
    expect(allowed).toHaveLength(5);
  });

  it('gives an attempt back, forgets a key, and lets a large class check in without hitting the class cap', () => {
    const t = new AttemptThrottle(2, 60_000);
    expect(t.attempt('a')).toBe(true);
    expect(t.attempt('a')).toBe(true);
    expect(t.attempt('a')).toBe(false);
    t.release('a');
    expect(t.attempt('a')).toBe(true);
    t.clear('a');
    expect(t.attempt('a')).toBe(true);

    const classCap = new AttemptThrottle(150, 60_000);
    for (let i = 0; i < 400; i++) {
      expect(classCap.attempt('class')).toBe(true);
      classCap.release('class'); // each correct check-in returns its attempt
    }
  });
});

describe('check-in code guessing', () => {
  it('stops a burst of parallel guesses after five, however many are sent at once', async () => {
    const batchId = (await createBatch(ctx, teacher.token)).json().batch.id as string;
    const student = await newStudent(ctx, teacher.slug);
    await call('POST', `/batches/${batchId}/enrollments`, teacher.token, { studentId: student.id });
    const sessionId = (await call('GET', `/batches/${batchId}/sessions`, teacher.token)).json()
      .sessions[0].id as string;
    await ctx.db.platform.query(
      "UPDATE session SET starts_at = now(), ends_at = now() + interval '1 hour' WHERE id = $1",
      [sessionId],
    );
    const code = (await call('POST', `/sessions/${sessionId}/checkin/open`, teacher.token)).json()
      .session.checkinCode as string;
    const wrong = code === '000000' ? '111111' : '000000';

    const results = await Promise.all(
      Array.from({ length: 60 }, () =>
        call('POST', `/sessions/${sessionId}/checkin`, student.token, { code: wrong }),
      ),
    );
    const counts = (n: number) => results.filter((r) => r.statusCode === n).length;
    expect(counts(400)).toBeLessThanOrEqual(5);
    expect(counts(400) + counts(429)).toBe(60);
  });
});

describe('deactivated and closed accounts', () => {
  it('requires sign-in again when the refresh session has expired', async () => {
    const t = await registerTeacher(ctx);
    const signedIn = await login(ctx, t.slug, t.email);
    const refresh = signedIn.cookies.find((cookie) => cookie.name === 'refresh')!.value;
    await ctx.db.platform.query(
      "UPDATE refresh_token SET expires_at = now() - interval '1 minute' WHERE institute_id = $1",
      [t.instituteId],
    );
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      cookies: { refresh },
    });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe('UNAUTHENTICATED');
  });

  it('stops a deactivated student at once, even while their access token is still valid', async () => {
    const s = await newStudent(ctx, teacher.slug);
    expect((await call('GET', '/me', s.token)).statusCode).toBe(200);
    await call('PATCH', `/students/${s.id}/status`, teacher.adminToken, { status: 'inactive' });
    expect((await call('GET', '/me', s.token)).statusCode).toBe(401);
    expect((await call('GET', '/me/invoices', s.token)).statusCode).toBe(401);
  });

  it('rejects a token whose role no longer matches the account', async () => {
    const s = await newStudent(ctx, teacher.slug);
    const forged = ctx.app.jwt.sign({ sub: s.id, role: 'teacher', inst: teacher.instituteId });
    expect((await call('GET', '/students', forged)).statusCode).toBe(401);
  });

  it('refuses to refresh a session in a closed workspace', async () => {
    const t = await registerTeacher(ctx);
    await ctx.db.platform.query("UPDATE institute SET approval_status = 'approved' WHERE id = $1", [
      t.instituteId,
    ]);
    const signedIn = await login(ctx, t.slug, t.email);
    const cookie = signedIn.cookies.find((c) => c.name === 'refresh')!.value;
    await ctx.db.platform.query('UPDATE institute SET closed_at = now() WHERE id = $1', [
      t.instituteId,
    ]);
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      cookies: { refresh: cookie },
    });
    expect(res.statusCode).toBe(401);
  });
});

describe('password reset', () => {
  it('emails a one-time link, and the new password ends every old session', async () => {
    const t = await registerTeacher(ctx);
    const signedIn = await login(ctx, t.slug, t.email);
    const oldCookie = signedIn.cookies.find((c) => c.name === 'refresh')!.value;

    const res = await forgot(t.slug, t.email);
    expect(res.statusCode).toBe(202);
    const mail = outboxOf().at(-1)!;
    expect(mail.to).toBe(t.email);
    expect(mail.text).toContain('/reset-password?token=');

    const token = tokenFromLatestEmail();
    expect((await resetPassword(token, 'my-new-passphrase-42')).statusCode).toBe(204);

    expect((await login(ctx, t.slug, t.email, PASSWORD)).statusCode).toBe(401);
    expect((await login(ctx, t.slug, t.email, 'my-new-passphrase-42')).statusCode).toBe(200);
    const stale = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      cookies: { refresh: oldCookie },
    });
    expect(stale.statusCode).toBe(401);

    // The link works once.
    const again = await resetPassword(token, 'another-passphrase-77');
    expect(again.statusCode).toBe(400);
    expect(again.json().error.code).toBe('INVALID_TOKEN');
  });

  it('answers the same for unknown accounts and sends nothing', async () => {
    const t = await registerTeacher(ctx);
    const before = outboxOf().length;
    const known = await forgot(t.slug, t.email);
    const unknownEmail = await forgot(t.slug, 'nobody@example.com');
    const unknownWorkspace = await forgot('no-such-workspace', t.email);
    expect([known.statusCode, unknownEmail.statusCode, unknownWorkspace.statusCode]).toEqual([
      202, 202, 202,
    ]);
    expect(unknownEmail.json()).toEqual(known.json());
    expect(unknownWorkspace.json()).toEqual(known.json());
    expect(outboxOf().length).toBe(before + 1);
  });

  it('sends at most one link a minute, and a newer link cancels the older one', async () => {
    const t = await registerTeacher(ctx);
    await forgot(t.slug, t.email);
    const first = tokenFromLatestEmail();
    const count = outboxOf().length;
    await forgot(t.slug, t.email);
    expect(outboxOf().length).toBe(count); // too soon: nothing new

    await ctx.db.platform.query(
      "UPDATE password_reset SET created_at = now() - interval '5 minutes'",
    );
    await forgot(t.slug, t.email);
    const second = tokenFromLatestEmail();
    expect(second).not.toBe(first);
    expect((await resetPassword(first, 'passphrase-from-old-link-1')).statusCode).toBe(400);
    expect((await resetPassword(second, 'passphrase-from-new-link-2')).statusCode).toBe(204);
  });

  it('rejects expired, tampered and weak requests', async () => {
    const t = await registerTeacher(ctx);
    await forgot(t.slug, t.email);
    const token = tokenFromLatestEmail();

    expect((await resetPassword(`${token}x`, 'valid-passphrase-123')).statusCode).toBe(400);
    expect(
      (await resetPassword('not-a-token'.padEnd(45, 'x'), 'valid-passphrase-123')).statusCode,
    ).toBe(400);
    const weak = await resetPassword(token, 'short');
    expect(weak.statusCode).toBe(400);
    expect(weak.json().error.code).toBe('VALIDATION_ERROR');

    await ctx.db.platform.query(
      "UPDATE password_reset SET expires_at = now() - interval '1 second'",
    );
    expect((await resetPassword(token, 'valid-passphrase-123')).json().error.code).toBe(
      'INVALID_TOKEN',
    );
  });

  it("never lets one workspace's link reset another's account", async () => {
    const a = await registerTeacher(ctx);
    const b = await registerTeacher(ctx);
    await forgot(a.slug, a.email);
    const [, raw] = tokenFromLatestEmail().split('.');
    // Right secret, wrong workspace.
    expect(
      (await resetPassword(`${b.instituteId}.${raw}`, 'valid-passphrase-123')).statusCode,
    ).toBe(400);
    expect((await login(ctx, b.slug, b.email)).statusCode).toBe(200);
  });

  it('does not reset a deactivated student, and keeps only a hash of the link', async () => {
    const t = await approvedTeacher(ctx, adminToken);
    const s = await studentSignup(ctx, t.slug);
    await forgot(t.slug, s.email);
    const token = tokenFromLatestEmail();
    const raw = token.split('.')[1]!;
    const stored = await withTenant(ctx.db.app, t.instituteId, async (c) =>
      (await c.query('SELECT token_hash FROM password_reset')).rows.map(
        (r) => r.token_hash as string,
      ),
    );
    expect(stored).toContain(createHash('sha256').update(raw).digest('hex'));
    expect(stored).not.toContain(raw);

    await call('PATCH', `/students/${s.res.json().user.id}/status`, t.adminToken, {
      status: 'inactive',
    });
    expect((await resetPassword(token, 'valid-passphrase-123')).statusCode).toBe(400);
  });
});

describe('breached passwords', () => {
  const breached = 'sunshine-and-rainbows-1';
  const sha1 = createHash('sha1').update(breached).digest('hex').toUpperCase();
  const requested: string[] = [];
  const fakeFetch = async (url: string) => {
    requested.push(url);
    const prefix = url.split('/').at(-1)!;
    const body =
      prefix === sha1.slice(0, 5)
        ? `0000000000000000000000000000000000A:0\r\n${sha1.slice(5)}:48213\r\nFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF:3`
        : '0000000000000000000000000000000000B:2';
    return { ok: true, text: async () => body };
  };

  it('recognises a breached password using only the first five characters of its hash', async () => {
    requested.length = 0;
    expect(await isBreachedPassword(breached, fakeFetch)).toBe(true);
    expect(await isBreachedPassword('a-password-nobody-has-used-9', fakeFetch)).toBe(false);
    expect(requested[0]).toBe(`https://api.pwnedpasswords.com/range/${sha1.slice(0, 5)}`);
    expect(requested[0]).not.toContain(sha1.slice(5));
    expect(requested[0]).not.toContain(breached);
  });

  it('ignores padding rows, and lets the password through when the service is down or slow', async () => {
    const padded = async () => ({ ok: true, text: async () => `${sha1.slice(5)}:0` });
    expect(await isBreachedPassword(breached, padded)).toBe(false);
    expect(
      await isBreachedPassword(breached, async () => Promise.reject(new Error('offline'))),
    ).toBe(false);
    expect(
      await isBreachedPassword(breached, async () => ({ ok: false, text: async () => 'oops' })),
    ).toBe(false);
  });

  it('is enforced on registration, student signup and reset when turned on', async () => {
    const c = await startApp({
      env: { BREACHED_PASSWORD_CHECK: 'true' },
      deps: { fetchImpl: fakeFetch },
    });
    try {
      const reg = await c.app.inject({
        method: 'POST',
        url: '/api/v1/institutes',
        payload: {
          name: 'Breach Test',
          slug: `breach-${Date.now().toString(36)}`,
          fullName: 'T',
          email: 'breach@example.com',
          password: breached,
          acceptTerms: true,
        },
      });
      expect(reg.statusCode).toBe(400);
      expect(reg.json().error.code).toBe('BREACHED_PASSWORD');

      const admin = (await createPlatformAdmin(c)).token;
      const t = await approvedTeacher(c, admin);
      const signup = await c.app.inject({
        method: 'POST',
        url: '/api/v1/auth/student-signup',
        payload: {
          slug: t.slug,
          fullName: 'S',
          email: 's@example.com',
          password: breached,
          phone: '9000000000',
        },
      });
      expect(signup.json().error.code).toBe('BREACHED_PASSWORD');

      await forgot(t.slug, t.email, c);
      const reset = await resetPassword(tokenFromLatestEmail(c), breached, c);
      expect(reset.json().error.code).toBe('BREACHED_PASSWORD');
      // The link is still good for a safe password.
      expect(
        (await resetPassword(tokenFromLatestEmail(c), 'a-safe-and-unusual-passphrase-8', c))
          .statusCode,
      ).toBe(204);
    } finally {
      await c.close();
    }
  });

  it('is off by default outside production, so tests and local development never call the network', async () => {
    const res = await registerTeacher(ctx);
    expect(res.res.statusCode).toBe(201);
  });
});

describe('dates and billing integrity', () => {
  it.each([
    ['a payment date', 'claim'],
    ['a holiday', 'holiday'],
    ['a batch start', 'batch'],
  ])('answers 400, not 500, for an impossible calendar date in %s', async (_name, kind) => {
    const bad = '2026-02-30';
    if (kind === 'holiday') {
      expect(
        (await call('POST', '/holidays', teacher.token, { date: bad, name: 'x' })).statusCode,
      ).toBe(400);
    } else if (kind === 'batch') {
      expect((await createBatch(ctx, teacher.token, { startDate: bad })).statusCode).toBe(400);
    } else {
      const s = await newStudent(ctx, teacher.slug);
      const batchId = (await createBatch(ctx, teacher.token)).json().batch.id as string;
      await call('POST', `/batches/${batchId}/enrollments`, teacher.token, { studentId: s.id });
      const inv = (await call('GET', '/me/invoices', s.token)).json().invoices[0].id as string;
      const res = await call('POST', `/invoices/${inv}/claims`, s.token, {
        amount: 100,
        method: 'upi',
        paidOn: bad,
      });
      expect(res.statusCode).toBe(400);
    }
  });

  it('will not backdate or postdate when a student leaves', async () => {
    const batchId = (await createBatch(ctx, teacher.token)).json().batch.id as string;
    const s = await newStudent(ctx, teacher.slug);
    const id = (
      await call('POST', `/batches/${batchId}/enrollments`, teacher.token, { studentId: s.id })
    ).json().enrollment.id as string;
    const withdraw = (leftOn: string) =>
      call('POST', `/enrollments/${id}/withdraw`, teacher.token, { leftOn });

    const early = await withdraw('2000-01-01');
    expect(early.statusCode).toBe(400);
    expect(early.json().error.code).toBe('INVALID_DATE');
    expect((await withdraw(addDays(todayIst(), 3))).statusCode).toBe(400);
    expect((await withdraw(todayIst())).statusCode).toBe(200);
  });

  it('still bills a batch that was archived late in the month, for the days before it was archived', async () => {
    const t = await approvedTeacher(ctx, adminToken);
    const batchId = (await createBatch(ctx, t.token)).json().batch.id as string;
    for (let i = 0; i < 3; i++) {
      const s = await newStudent(ctx, t.slug);
      await call('POST', `/batches/${batchId}/enrollments`, t.token, { studentId: s.id });
    }
    const nextMonth = (() => {
      const d = new Date(`${todayIst().slice(0, 7)}-01T00:00:00Z`);
      d.setUTCMonth(d.getUTCMonth() + 1);
      return d.toISOString().slice(0, 10);
    })();
    // Archived on the 20th of the month being billed: its students were there for 20 days.
    expect((await call('POST', `/batches/${batchId}/archive`, t.token)).statusCode).toBe(200);
    await ctx.db.platform.query('UPDATE batch SET archived_on = $2 WHERE id = $1', [
      batchId,
      addDays(nextMonth, 19),
    ]);

    const twoMonths = (() => {
      const d = new Date(`${nextMonth}T00:00:00Z`);
      d.setUTCMonth(d.getUTCMonth() + 1);
      return d.toISOString().slice(0, 10);
    })();
    await generatePlatformInvoices(ctx.db.platform, {
      asOf: twoMonths,
      instituteId: t.instituteId,
    });
    const invoices = (
      await call('GET', `/platform/invoices?instituteId=${t.instituteId}`, adminToken)
    ).json().invoices;
    expect(invoices).toHaveLength(1);
    expect(invoices[0].activeStudents).toBe(3);
  });
});

describe('database permissions', () => {
  it('stops the application role from changing or setting its own approval and suspension', async () => {
    await expect(
      withTenant(ctx.db.app, teacher.instituteId, (c) =>
        c.query(
          "UPDATE institute SET approval_status = 'approved', status = 'active' WHERE id = $1",
          [teacher.instituteId],
        ),
      ),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      ctx.db.app.query(
        "INSERT INTO institute (name, slug, approval_status) VALUES ('Sneaky', $1, 'approved')",
        [`sneaky-${Date.now().toString(36)}`],
      ),
    ).rejects.toThrow(/permission denied/i);
  });

  it('still lets a teacher register, which inserts only the allowed columns', async () => {
    expect((await registerTeacher(ctx)).res.statusCode).toBe(201);
  });
});

describe('concurrent money actions', () => {
  it('never leaves a payment on a cancelled invoice when accepting and cancelling race', async () => {
    const t = await approvedTeacher(ctx, adminToken);
    for (let round = 0; round < 6; round++) {
      const batchId = (await createBatch(ctx, t.token)).json().batch.id as string;
      const s = await newStudent(ctx, t.slug);
      await call('POST', `/batches/${batchId}/enrollments`, t.token, { studentId: s.id });
      const invoiceId = (await call('GET', '/me/invoices', s.token)).json().invoices[0]
        .id as string;
      const claimId = (
        await call('POST', `/invoices/${invoiceId}/claims`, s.token, {
          amount: 100000,
          method: 'upi',
          paidOn: todayIst(),
        })
      ).json().claim.id as string;

      const [accept, cancel] = await Promise.all([
        call('POST', `/claims/${claimId}/accept`, t.token, {}),
        call('POST', `/invoices/${invoiceId}/void`, t.token, { reason: 'race' }),
      ]);
      // Exactly one wins, and neither blows up.
      expect([accept.statusCode, cancel.statusCode].sort()).toEqual([200, 409]);

      const { rows } = await ctx.db.platform.query(
        `SELECT i.status, (SELECT count(*)::int FROM payment p WHERE p.invoice_id = i.id) AS payments
           FROM invoice i WHERE i.id = $1`,
        [invoiceId],
      );
      expect(rows[0].status === 'void' ? rows[0].payments : 1).toBe(
        rows[0].status === 'void' ? 0 : 1,
      );
    }
  });
});

describe('health', () => {
  it('verifies both database roles and rejects a privileged tenant connection before jobs run', async () => {
    await verifyRuntimeRoles(ctx.db);
    await expect(verifyRuntimeRoles({ ...ctx.db, app: ctx.db.platform })).rejects.toThrow(/RLS/);
    await expect(verifyRuntimeRoles({ ...ctx.db, platform: ctx.db.app })).rejects.toThrow(/RLS/);
  });

  it('reports ready when the database answers', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/v1/health/ready' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ready' });
    expect(testUrls.app).toBeTruthy();
  });
});
