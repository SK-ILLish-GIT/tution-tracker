import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  approvedTeacher,
  bearer,
  createBatch,
  createPlatformAdmin,
  login,
  PASSWORD,
  platformAction,
  registerTeacher,
  startApp,
  unique,
  type ApprovedTeacher,
  type TestCtx,
} from './helpers.js';

let ctx: TestCtx;
let admin: string;
let a: ApprovedTeacher; // joins are instant
let b: ApprovedTeacher;
let gated: ApprovedTeacher; // joins wait for the teacher (the real default)
let gatedCode: string;

beforeAll(async () => {
  ctx = await startApp();
  admin = (await createPlatformAdmin(ctx)).token;
  a = await approvedTeacher(ctx, admin);
  b = await approvedTeacher(ctx, admin);
  const t = await registerTeacher(ctx);
  await platformAction(ctx, admin, t.instituteId, 'approve');
  // A new workspace opens in the Admin view, which is what the join-approval flow needs.
  const gatedToken = (await login(ctx, t.slug, t.email)).json().accessToken as string;
  gated = {
    slug: t.slug,
    email: t.email,
    instituteId: t.instituteId,
    token: gatedToken,
    adminToken: gatedToken,
  };
  gatedCode = await codeOf(gated);
  await createBatch(ctx, a.token, { name: 'A batch' });
  await createBatch(ctx, gated.token, { name: 'Gated batch' });
});
afterAll(() => ctx.close());

const call = (method: 'GET' | 'POST' | 'PATCH', url: string, token?: string, payload?: object) =>
  ctx.app.inject({
    method,
    url: `/api/v1${url}`,
    ...(token ? { headers: bearer(token) } : {}),
    ...(payload ? { payload } : {}),
  });

async function codeOf(t: ApprovedTeacher): Promise<string> {
  return (await call('GET', '/settings', t.adminToken)).json().settings.joinCode as string;
}

const signup = (slug: string, email: string, password = PASSWORD) =>
  call('POST', '/auth/student-signup', undefined, {
    slug,
    fullName: 'Rohan Mehta',
    email,
    password,
    phone: '9000000000',
  });
const profile = (email: string, password = PASSWORD) =>
  call('POST', '/auth/signup-profile', undefined, {
    fullName: 'Rohan Mehta',
    email,
    password,
    phone: '9000000000',
  });
const emailOf = (p: string) => `${unique(p)}@example.com`;

describe('joining a tuition needs the teacher’s approval', () => {
  it('signing up from a teacher’s link makes a profile and a waiting request, with nothing inside the tuition', async () => {
    const email = emailOf('wait');
    const res = await signup(gated.slug, email);
    expect(res.statusCode).toBe(202);
    expect(res.json()).toMatchObject({
      user: { role: 'person' },
      institute: null,
      pending: { slug: gated.slug },
    });
    const token = res.json().accessToken as string;

    // The profile token opens nothing inside the tuition.
    expect((await call('GET', '/batches', token)).statusCode).toBe(403);
    expect((await call('GET', '/notices', token)).statusCode).toBe(403);
    const hub = (await call('GET', '/me/hub', token)).json();
    expect(hub.tuitions).toEqual([]);
    expect(hub.requests).toMatchObject([{ status: 'pending', slug: gated.slug }]);

    const list = (await call('GET', '/join-requests', gated.token)).json().requests;
    expect(list.map((r: { email: string }) => r.email)).toContain(email);
    const notes = JSON.stringify((await call('GET', '/notifications', gated.token)).json());
    expect(notes).toContain('A student wants to join');
  });

  it('asking twice does not make a second request', async () => {
    const email = emailOf('twice');
    await signup(gated.slug, email);
    await signup(gated.slug, email);
    const list = (await call('GET', '/join-requests', gated.token)).json().requests;
    expect(list.filter((r: { email: string }) => r.email === email)).toHaveLength(1);
  });

  it('approving makes them a student who can sign in, ready to be put in a batch', async () => {
    const email = emailOf('approve');
    await signup(gated.slug, email);
    const req = (await call('GET', '/join-requests', gated.token))
      .json()
      .requests.find((r: { email: string }) => r.email === email);
    expect(
      (await call('POST', `/join-requests/${req.id}/approve`, gated.token, {})).statusCode,
    ).toBe(200);

    const waiting = (
      await call('GET', '/students?unassigned=true&pageSize=100', gated.token)
    ).json().students;
    expect(waiting.map((s: { email: string }) => s.email)).toContain(email);

    const signIn = await call('POST', '/auth/login', undefined, { email, password: PASSWORD });
    expect(signIn.json()).toMatchObject({
      user: { role: 'student' },
      institute: { slug: gated.slug },
    });
    // Inside, before any batch: the notices for everyone, and nothing else.
    expect((await call('GET', '/notices', signIn.json().accessToken)).statusCode).toBe(200);
    expect((await call('GET', '/batches', signIn.json().accessToken)).json().batches).toEqual([]);
    // The request is no longer waiting.
    expect(
      (await call('GET', '/join-requests', gated.token))
        .json()
        .requests.map((r: { id: string }) => r.id),
    ).not.toContain(req.id);
  });

  it('a rejected request stays out, and can be asked again', async () => {
    const email = emailOf('reject');
    const first = await signup(gated.slug, email);
    const req = (await call('GET', '/join-requests', gated.token))
      .json()
      .requests.find((r: { email: string }) => r.email === email);
    expect(
      (await call('POST', `/join-requests/${req.id}/reject`, gated.token, {})).statusCode,
    ).toBe(200);
    const hub = (await call('GET', '/me/hub', first.json().accessToken)).json();
    expect(hub.requests).toMatchObject([{ status: 'rejected' }]);
    expect(hub.tuitions).toEqual([]);
    expect((await signup(gated.slug, email)).statusCode).toBe(202);
  });

  it('a student can take back a waiting request', async () => {
    const first = await signup(gated.slug, emailOf('withdraw'));
    const hub = (await call('GET', '/me/hub', first.json().accessToken)).json();
    const id = hub.requests[0].id as string;
    expect(
      (await call('POST', `/me/requests/${id}/withdraw`, first.json().accessToken, {})).statusCode,
    ).toBe(204);
    expect((await call('GET', '/me/hub', first.json().accessToken)).json().requests).toEqual([]);
  });

  it('one teacher cannot see or decide another tuition’s requests', async () => {
    const email = emailOf('mine');
    await signup(gated.slug, email);
    const req = (await call('GET', '/join-requests', gated.token))
      .json()
      .requests.find((r: { email: string }) => r.email === email);
    expect((await call('GET', '/join-requests', a.adminToken)).json().requests).toEqual([]);
    expect(
      (await call('POST', `/join-requests/${req.id}/approve`, a.adminToken, {})).statusCode,
    ).toBe(404);
  });
});

describe('the tuition code', () => {
  it('lets a profile with no tuition ask to join with the code', async () => {
    const made = await profile(emailOf('code'));
    expect(made.statusCode).toBe(201);
    expect(made.json()).toMatchObject({ user: { role: 'person' }, institute: null });
    const res = await call('POST', '/me/join', made.json().accessToken, {
      code: gatedCode.toLowerCase(),
    });
    expect(res.statusCode).toBe(202);
    expect(res.json()).toMatchObject({ status: 'pending', tuition: { slug: gated.slug } });
    expect(
      (await call('POST', '/me/join', made.json().accessToken, { code: 'ZZZZZZZZ' })).statusCode,
    ).toBe(404);
  });

  it('shows only public details before anyone is in', async () => {
    const info = (await call('GET', `/public/join/${gatedCode}`)).json();
    expect(info).toMatchObject({ slug: gated.slug, batches: [{ name: 'Gated batch' }] });
    expect(JSON.stringify(info)).not.toMatch(/fee|student|monthly/i);
  });

  it('a reset stops the old code working', async () => {
    const t = await registerTeacher(ctx);
    await platformAction(ctx, admin, t.instituteId, 'approve');
    const tok = (await login(ctx, t.slug, t.email)).json().accessToken as string;
    const old = (await call('GET', '/settings', tok)).json().settings.joinCode as string;
    const fresh = (await call('POST', '/settings/join-code/reset', tok, {})).json()
      .joinCode as string;
    expect(fresh).not.toBe(old);
    expect(fresh).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    expect((await call('GET', `/public/join/${old}`)).statusCode).toBe(404);
    expect((await call('GET', `/public/join/${fresh}`)).statusCode).toBe(200);
  });

  it('joins at once when the teacher has switched approval off', async () => {
    const made = await profile(emailOf('instant'));
    const res = await call('POST', '/me/join', made.json().accessToken, { code: await codeOf(a) });
    expect(res.statusCode).toBe(201);
    expect(res.json().status).toBe('member');
    expect(
      (await call('POST', '/me/join', made.json().accessToken, { code: await codeOf(a) }))
        .statusCode,
    ).toBe(409);
  });
});

describe('a profile with no tuition', () => {
  it('signs in with just email and password, and can recover its password', async () => {
    const email = emailOf('solo');
    expect((await profile(email)).statusCode).toBe(201);
    const login1 = await call('POST', '/auth/login', undefined, { email, password: PASSWORD });
    expect(login1.statusCode).toBe(200);
    expect(login1.json()).toMatchObject({ user: { role: 'person' }, institute: null });

    await call('POST', '/auth/forgot-password', undefined, { email });
    const mail = ctx.app.mailer.outbox!.filter((m) => m.to === email).pop()!;
    const token = /token=([^\s]+)/.exec(mail.text)![1]!;
    expect(token.startsWith('p.')).toBe(true);
    const fresh = 'a-brand-new-password-4421';
    expect(
      (await call('POST', '/auth/reset-password', undefined, { token, password: fresh }))
        .statusCode,
    ).toBe(204);
    expect(
      (await call('POST', '/auth/login', undefined, { email, password: PASSWORD })).statusCode,
    ).toBe(401);
    expect(
      (await call('POST', '/auth/login', undefined, { email, password: fresh })).statusCode,
    ).toBe(200);
    // The link works once.
    expect(
      (await call('POST', '/auth/reset-password', undefined, { token, password: fresh }))
        .statusCode,
    ).toBe(400);
  });

  it('refuses a second profile for the same email with another password', async () => {
    const email = emailOf('dupe');
    await profile(email);
    const again = await profile(email, 'another-long-password-77');
    expect(again.statusCode).toBe(409);
    expect(again.json().error.code).toBe('EMAIL_TAKEN');
  });

  it('keeps a profile’s session across a refresh, and ends it on logout', async () => {
    const made = await profile(emailOf('cookie'));
    const cookie = made.cookies.find((c) => c.name === 'refresh')!.value;
    expect(cookie.startsWith('p.')).toBe(true);
    const refreshed = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      cookies: { refresh: cookie },
    });
    expect(refreshed.statusCode).toBe(200);
    expect(refreshed.json().user.role).toBe('person');
    const next = refreshed.cookies.find((c) => c.name === 'refresh')!.value;
    await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      cookies: { refresh: next },
    });
    expect(
      (
        await ctx.app.inject({
          method: 'POST',
          url: '/api/v1/auth/refresh',
          cookies: { refresh: next },
        })
      ).statusCode,
    ).toBe(401);
  });
});

describe('one profile in several tuitions', () => {
  it('switches between tuitions, sees them together, and cannot reach one it is not in', async () => {
    const email = emailOf('multi');
    const made = await profile(email);
    await call('POST', '/me/join', made.json().accessToken, { code: await codeOf(a) });
    await call('POST', '/me/join', made.json().accessToken, { code: await codeOf(b) });

    const login1 = await call('POST', '/auth/login', undefined, { email, password: PASSWORD });
    expect(
      login1
        .json()
        .tuitions.map((t: { slug: string }) => t.slug)
        .sort(),
    ).toEqual([a.slug, b.slug].sort());
    const list = (await call('GET', '/me/tuitions', login1.json().accessToken)).json().tuitions;
    expect(list).toHaveLength(2);

    const other = login1.json().institute.slug === a.slug ? b.slug : a.slug;
    const sw = await call('POST', '/auth/switch', login1.json().accessToken, { slug: other });
    expect(sw.statusCode).toBe(200);
    expect(sw.json().institute.slug).toBe(other);
    expect((await call('GET', '/students', sw.json().accessToken)).statusCode).toBe(403);
    expect(
      (await call('POST', '/auth/switch', sw.json().accessToken, { slug: gated.slug })).statusCode,
    ).toBe(404);

    const overview = (await call('GET', '/me/overview', sw.json().accessToken)).json();
    expect(overview.tuitions).toHaveLength(2);
    // A profile with no tuition open can switch in too.
    const hubToken = (
      await call('POST', '/auth/login', undefined, { email, password: PASSWORD })
    ).json().accessToken;
    expect(hubToken).toBeTruthy();
  });

  it('changes name and phone everywhere, on the profile and in every tuition', async () => {
    const email = emailOf('shared');
    const made = await profile(email);
    await call('POST', '/me/join', made.json().accessToken, { code: await codeOf(a) });
    await call('POST', '/me/join', made.json().accessToken, { code: await codeOf(b) });
    const patch = await call('PATCH', '/me/profile', made.json().accessToken, {
      fullName: 'Rohan K Mehta',
      phone: '9111111111',
    });
    expect(patch.statusCode).toBe(200);
    const rows = await ctx.db.platform.query<{ full_name: string; phone: string }>(
      `SELECT full_name, phone FROM person WHERE lower(email) = lower($1)
       UNION ALL SELECT full_name, phone FROM app_user WHERE lower(email) = lower($1)`,
      [email],
    );
    expect(rows.rows).toHaveLength(3);
    expect(
      rows.rows.every((r) => r.full_name === 'Rohan K Mehta' && r.phone === '9111111111'),
    ).toBe(true);
    expect((await call('GET', '/me/profile', a.token)).statusCode).toBe(403);
  });

  it('resets every tuition’s password with the profile', async () => {
    const email = emailOf('reset');
    const made = await profile(email);
    await call('POST', '/me/join', made.json().accessToken, { code: await codeOf(a) });
    await call('POST', '/me/join', made.json().accessToken, { code: await codeOf(b) });
    await call('POST', '/auth/forgot-password', undefined, { slug: a.slug, email });
    const mail = ctx.app.mailer.outbox!.filter((m) => m.to === email).pop()!;
    const token = /token=([^\s]+)/.exec(mail.text)![1]!;
    const fresh = 'a-brand-new-password-4421';
    expect(
      (await call('POST', '/auth/reset-password', undefined, { token, password: fresh }))
        .statusCode,
    ).toBe(204);
    const next = await call('POST', '/auth/login', undefined, { email, password: fresh });
    expect(next.statusCode).toBe(200);
    expect(next.json().tuitions).toHaveLength(2);
    expect(
      (await call('POST', '/auth/login', undefined, { slug: b.slug, email, password: PASSWORD }))
        .statusCode,
    ).toBe(401);
  });
});
