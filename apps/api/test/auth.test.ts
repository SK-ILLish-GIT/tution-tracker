import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bearer,
  createPlatformAdmin,
  login,
  PASSWORD,
  platformAction,
  registerTeacher,
  startApp,
  studentSignup,
  unique,
  type TestCtx,
} from './helpers.js';

let ctx: TestCtx;
let admin: { token: string };

beforeAll(async () => {
  ctx = await startApp();
  admin = await createPlatformAdmin(ctx);
});
afterAll(() => ctx.close());

describe('teacher registration', () => {
  it('creates a pending workspace', async () => {
    const { res } = await registerTeacher(ctx);
    expect(res.statusCode).toBe(201);
    expect(res.json().institute.approvalStatus).toBe('pending');
  });

  it('rejects a taken slug', async () => {
    const first = await registerTeacher(ctx);
    const second = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/institutes',
      payload: {
        name: 'Another',
        slug: first.slug,
        fullName: 'X',
        email: 'other@example.com',
        password: PASSWORD,
        acceptTerms: true,
      },
    });
    expect(second.statusCode).toBe(409);
    expect(second.json().error.code).toBe('SLUG_TAKEN');
  });

  it.each([
    ['reserved slug', { slug: 'login' }],
    ['short password', { password: 'short' }],
    ['common password', { password: 'password123' }],
    ['terms not accepted', { acceptTerms: false }],
    ['bad email', { email: 'not-an-email' }],
  ])('rejects %s', async (_name, override) => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/institutes',
      payload: {
        name: 'Valid Name',
        slug: unique('ok'),
        fullName: 'T',
        email: `${unique('v')}@example.com`,
        password: PASSWORD,
        acceptTerms: true,
        ...override,
      },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_ERROR');
  });
});

describe('approval gate', () => {
  it('hides pending workspaces and blocks student signup until approved', async () => {
    const t = await registerTeacher(ctx);

    const profile = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/public/institutes/${t.slug}`,
    });
    expect(profile.statusCode).toBe(404);
    const early = await studentSignup(ctx, t.slug);
    expect(early.res.statusCode).toBe(400);
    expect(early.res.json().error.code).toBe('INSTITUTE_UNAVAILABLE');

    // The pending teacher can sign in and sees their status.
    const teacherLogin = await login(ctx, t.slug, t.email);
    expect(teacherLogin.statusCode).toBe(200);
    expect(teacherLogin.json().institute.approvalStatus).toBe('pending');

    expect((await platformAction(ctx, admin.token, t.instituteId, 'approve')).statusCode).toBe(200);

    const approved = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/public/institutes/${t.slug}`,
    });
    expect(approved.statusCode).toBe(200);
    expect(approved.json()).toMatchObject({ slug: t.slug, subject: 'Maths' });
    // New students ask to join and wait for the teacher (the default).
    expect((await studentSignup(ctx, t.slug)).res.statusCode).toBe(202);
  });

  it('rejects duplicate student emails within a workspace', async () => {
    const t = await registerTeacher(ctx);
    await platformAction(ctx, admin.token, t.instituteId, 'approve');
    await ctx.db.platform.query(
      'UPDATE institute SET join_requires_approval = false WHERE id = $1',
      [t.instituteId],
    );
    const first = await studentSignup(ctx, t.slug, 'dup@example.com');
    const second = await studentSignup(ctx, t.slug, 'DUP@example.com');
    expect(first.res.statusCode).toBe(201);
    expect(second.res.statusCode).toBe(409);
    expect(second.res.json().error.code).toBe('ALREADY_MEMBER');
    // The same email with a different password is a different person's attempt, not a second profile.
    const other = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/student-signup',
      payload: {
        slug: t.slug,
        fullName: 'Someone',
        email: 'dup@example.com',
        password: 'a-different-long-password-77',
        phone: '9000000000',
      },
    });
    expect(other.statusCode).toBe(409);
    expect(other.json().error.code).toBe('EMAIL_TAKEN');
  });
});

describe('login', () => {
  it('gives the same generic error for a wrong password, unknown email and unknown workspace', async () => {
    const t = await registerTeacher(ctx);
    const wrongPassword = await login(ctx, t.slug, t.email, 'wrong-password-123');
    const unknownEmail = await login(ctx, t.slug, 'nobody@example.com');
    const unknownWorkspace = await login(ctx, 'does-not-exist', t.email);
    for (const res of [wrongPassword, unknownEmail, unknownWorkspace]) {
      expect(res.statusCode).toBe(401);
      expect(res.json().error.message).toBe('Invalid email or password');
    }
  });

  it('does not let a user sign in to a different workspace', async () => {
    const a = await registerTeacher(ctx);
    const b = await registerTeacher(ctx);
    const res = await login(ctx, b.slug, a.email);
    expect(res.statusCode).toBe(401);
  });
});

describe('refresh tokens', () => {
  it('rotates on refresh, rejects reuse, and revokes on logout', async () => {
    const t = await registerTeacher(ctx);
    const first = await login(ctx, t.slug, t.email);
    const cookie1 = first.cookies.find((c) => c.name === 'refresh')!.value;

    const refreshed = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      cookies: { refresh: cookie1 },
    });
    expect(refreshed.statusCode).toBe(200);
    const cookie2 = refreshed.cookies.find((c) => c.name === 'refresh')!.value;
    expect(cookie2).not.toBe(cookie1);

    // A page change can cancel the reply that carried cookie2, so cookie1 works once more, briefly.
    const grace = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      cookies: { refresh: cookie1 },
    });
    expect(grace.statusCode).toBe(200);
    // Later than the grace window, reuse of an old token is refused.
    await ctx.db.platform.query(
      "UPDATE refresh_token SET rotated_at = now() - interval '1 minute' WHERE rotated_at IS NOT NULL",
    );
    const reuse = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      cookies: { refresh: cookie1 },
    });
    expect(reuse.statusCode).toBe(401);

    await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      cookies: { refresh: cookie2 },
    });
    const afterLogout = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      cookies: { refresh: cookie2 },
    });
    expect(afterLogout.statusCode).toBe(401);
  });
});

describe('role guards', () => {
  it('requires a token on tenant routes', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/v1/me' });
    expect(res.statusCode).toBe(401);
  });

  it('keeps students and teachers out of the platform realm, and the platform out of tenant routes', async () => {
    const t = await registerTeacher(ctx);
    await platformAction(ctx, admin.token, t.instituteId, 'approve');
    const teacherToken = (await login(ctx, t.slug, t.email)).json().accessToken as string;
    const studentToken = (await studentSignup(ctx, t.slug)).res.json().accessToken as string;

    for (const token of [teacherToken, studentToken]) {
      const list = await ctx.app.inject({
        method: 'GET',
        url: '/api/v1/platform/institutes',
        headers: bearer(token),
      });
      expect(list.statusCode).toBe(403);
      const approve = await platformAction(ctx, token, t.instituteId, 'reject');
      expect(approve.statusCode).toBe(403);
    }

    const platformOnTenant = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: bearer(admin.token),
    });
    expect(platformOnTenant.statusCode).toBe(403);
  });
});
