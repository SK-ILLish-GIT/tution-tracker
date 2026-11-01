import type { FastifyInstance } from 'fastify';
import { buildApp, type Deps } from '../src/app.js';
import type { Mailer } from '../src/mail.js';
import { loadConfig } from '../src/config.js';
import { createDb, type Db } from '../src/db/pool.js';
import { hashPassword } from '../src/security.js';
import { testUrls } from './urls.js';

export const PASSWORD = 'correct-horse-battery';

export interface TestCtx {
  app: FastifyInstance;
  db: Db;
  close(): Promise<void>;
}

export async function startApp(
  overrides: { env?: Record<string, string>; deps?: Deps } = {},
): Promise<TestCtx> {
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: testUrls.app,
    PLATFORM_DATABASE_URL: testUrls.platform,
    JWT_SECRET: 'test-secret-test-secret-test-secret-123',
    AUTH_RATE_LIMIT_MAX: '1000',
    ...overrides.env,
  });
  const db = createDb({ app: config.DATABASE_URL, platform: config.PLATFORM_DATABASE_URL });
  // Tests never send real email: mail goes to an in-memory outbox (ctx.app.mailer.outbox).
  const mailer: Mailer = { outbox: [], send: async (m) => void mailer.outbox!.push(m) };
  const app = await buildApp(config, db, { mailer, ...overrides.deps });
  await app.ready();
  return {
    app,
    db,
    close: async () => {
      await app.close();
      await db.close();
    },
  };
}

let counter = 0;
export const unique = (prefix: string) => `${prefix}${Date.now().toString(36)}${counter++}`;

export async function registerTeacher(ctx: TestCtx, slug = unique('tutor')) {
  const email = `${slug}@example.com`;
  const res = await ctx.app.inject({
    method: 'POST',
    url: '/api/v1/institutes',
    payload: {
      name: `${slug} Classes`,
      slug,
      subject: 'Maths',
      contactPhone: '9876543210',
      fullName: 'Test Teacher',
      email,
      password: PASSWORD,
      acceptTerms: true,
    },
  });
  return { res, slug, email, instituteId: res.json().institute?.id as string };
}

export async function createPlatformAdmin(ctx: TestCtx) {
  const email = `${unique('root')}@example.com`;
  await ctx.db.platform.query(
    'INSERT INTO platform_admin (email, password_hash, name) VALUES ($1, $2, $3)',
    [email, await hashPassword(PASSWORD), 'Root'],
  );
  const res = await ctx.app.inject({
    method: 'POST',
    url: '/api/v1/platform/auth/login',
    payload: { email, password: PASSWORD },
  });
  return { token: res.json().accessToken as string };
}

export const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

export async function platformAction(
  ctx: TestCtx,
  token: string,
  instituteId: string,
  action: 'approve' | 'reject' | 'suspend' | 'reactivate',
) {
  return ctx.app.inject({
    method: 'POST',
    url: `/api/v1/platform/institutes/${instituteId}/${action}`,
    headers: bearer(token),
  });
}

export async function login(ctx: TestCtx, slug: string, email: string, password = PASSWORD) {
  return ctx.app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { slug, email, password },
  });
}

export async function studentSignup(
  ctx: TestCtx,
  slug: string,
  email = `${unique('stu')}@example.com`,
) {
  const res = await ctx.app.inject({
    method: 'POST',
    url: '/api/v1/auth/student-signup',
    payload: { slug, fullName: 'Test Student', email, password: PASSWORD, phone: '9000000000' },
  });
  return { res, email };
}

export interface ApprovedTeacher {
  slug: string;
  email: string;
  instituteId: string;
  /** The Teacher view of the owner (an admin who also teaches). */
  token: string;
  /** The same person in the Admin view. */
  adminToken: string;
}

/** Registers a teacher, has the super-admin approve them, and signs them in. */
export async function approvedTeacher(ctx: TestCtx, adminToken: string): Promise<ApprovedTeacher> {
  const t = await registerTeacher(ctx);
  await platformAction(ctx, adminToken, t.instituteId, 'approve');
  // Most tests want a student who is in straight away. The approval flow has its own tests.
  await ctx.db.platform.query('UPDATE institute SET join_requires_approval = false WHERE id = $1', [
    t.instituteId,
  ]);
  // The owner registers as an admin who also teaches. Most tests drive the Teacher view and let
  // teachers handle fees, as before; `adminToken` is the same person in the Admin view.
  await ctx.db.platform.query(
    "UPDATE institute SET fees_handled_by = 'teacher' WHERE id = $1",
    [t.instituteId],
  );
  await ctx.db.platform.query("UPDATE app_user SET view_as = 'teacher' WHERE institute_id = $1", [
    t.instituteId,
  ]);
  const first = (await login(ctx, t.slug, t.email)).json().accessToken as string;
  const asAdmin = await ctx.app.inject({
    method: 'POST',
    url: '/api/v1/auth/role',
    headers: bearer(first),
    payload: { role: 'admin' },
  });
  const ownerAdmin = asAdmin.json().accessToken as string;
  const back = await ctx.app.inject({
    method: 'POST',
    url: '/api/v1/auth/role',
    headers: bearer(ownerAdmin),
    payload: { role: 'teacher' },
  });
  const token = back.json().accessToken as string;
  return { slug: t.slug, email: t.email, instituteId: t.instituteId, token, adminToken: ownerAdmin };
}

export async function newStudent(ctx: TestCtx, slug: string) {
  const { res, email } = await studentSignup(ctx, slug);
  return { id: res.json().user.id as string, token: res.json().accessToken as string, email };
}

/** Today's date in the workspace timezone (Asia/Kolkata by default), as YYYY-MM-DD. */
export const todayIst = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

export const addDays = (isoDate: string, days: number) => {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

export const weekdayOf = (isoDate: string) => new Date(`${isoDate}T00:00:00Z`).getUTCDay();

export const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
  weekday,
  startTime: '23:59',
  durationMin: 60,
}));

export async function createBatch(
  ctx: TestCtx,
  token: string,
  overrides: Record<string, unknown> = {},
) {
  return ctx.app.inject({
    method: 'POST',
    url: '/api/v1/batches',
    headers: bearer(token),
    payload: {
      name: 'Class 10 Maths',
      startDate: todayIst(),
      monthlyFee: 150000,
      schedule: ALL_DAYS,
      ...overrides,
    },
  });
}
