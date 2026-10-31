// Drives the real HTTP API with the launch workload and prints how long each screen takes.
//
//   pnpm --filter @attendance/api load:seed -- --reset    (once)
//   pnpm --filter @attendance/api load:run                 (needs the seeded database)
//
// The API runs in this process against the seeded database; requests go over real HTTP. Each
// scenario holds a fixed number of "users" busy for a few seconds. A user repeats its action as
// soon as the last one finishes, which is harsher than real people (who pause), so the figures
// are a worst case for that many people acting at once.
import pg from 'pg';
import { buildApp } from '../src/app.js';
import { generatePlatformInvoices, suspendOverdueWorkspaces } from '../src/billing.js';
import { loadConfig } from '../src/config.js';
import { createDb } from '../src/db/pool.js';
import { applyCredits, generateInvoices, sendFeeReminders } from '../src/fees.js';
import { generateSessions } from '../src/sessions.js';
import { LOAD_PASSWORD, loadUrls } from './seed-load.js';

const PORT = 4200;
const BASE = `http://127.0.0.1:${PORT}/api/v1`;
const SECONDS = Number(process.env.LOAD_SECONDS ?? 6);
const poolMax = Number(process.env.DB_POOL_MAX ?? 10);

interface Result {
  name: string;
  users: number;
  actions: number;
  perSecond: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
  failures: number;
  firstFailure?: string;
}
const results: Result[] = [];

const pct = (sorted: number[], p: number) =>
  sorted.length === 0
    ? 0
    : sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]!;

async function http(method: string, path: string, token: string | null, body?: unknown) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  await res.arrayBuffer();
  return res.status;
}

/** Keeps `users` busy repeating `action` for SECONDS, and records how long each action took. */
async function scenario(
  name: string,
  users: number,
  action: (user: number) => Promise<string | null>,
  seconds = SECONDS,
): Promise<void> {
  const times: number[] = [];
  let failures = 0;
  let firstFailure: string | undefined;
  const end = Date.now() + seconds * 1000;
  const started = Date.now();
  await Promise.all(
    Array.from({ length: users }, async (_, user) => {
      while (Date.now() < end) {
        const t = performance.now();
        let problem: string | null;
        try {
          problem = await action(user);
        } catch (err) {
          problem = (err as Error).message;
        }
        times.push(performance.now() - t);
        if (problem) {
          failures += 1;
          firstFailure ??= problem;
        }
      }
    }),
  );
  const sorted = times.sort((a, b) => a - b);
  const r: Result = {
    name,
    users,
    actions: sorted.length,
    perSecond: Math.round((sorted.length / (Date.now() - started)) * 1000),
    p50: Math.round(pct(sorted, 50)),
    p95: Math.round(pct(sorted, 95)),
    p99: Math.round(pct(sorted, 99)),
    max: Math.round(sorted.at(-1) ?? 0),
    failures,
    firstFailure,
  };
  results.push(r);
  console.log(
    `${name.padEnd(46)} ${String(users).padStart(4)} users  ${String(r.perSecond).padStart(5)}/s  p50 ${String(r.p50).padStart(5)} ms  p95 ${String(r.p95).padStart(5)} ms  p99 ${String(r.p99).padStart(5)} ms  ${failures ? `FAILED ${failures}: ${firstFailure}` : 'ok'}`,
  );
}

/** Every response in the group must be a 200; returns a problem description otherwise. */
async function allOk(calls: Promise<number>[], label: string): Promise<string | null> {
  const codes = await Promise.all(calls);
  const bad = codes.find((c) => c !== 200);
  return bad === undefined ? null : `${label}: got ${bad}`;
}

async function main() {
  const config = loadConfig({
    NODE_ENV: 'test', // quiet logs while measuring
    DATABASE_URL: loadUrls.app,
    PLATFORM_DATABASE_URL: loadUrls.platform,
    JWT_SECRET: 'load-test-secret-load-test-secret-123456',
    AUTH_RATE_LIMIT_MAX: '100000',
    DB_POOL_MAX: String(poolMax),
  });
  const db = createDb(
    { app: config.DATABASE_URL, platform: config.PLATFORM_DATABASE_URL },
    { appMax: poolMax },
  );
  const app = await buildApp(config, db);
  await app.listen({ port: PORT, host: '127.0.0.1' });

  const admin = new pg.Client({ connectionString: loadUrls.admin });
  await admin.connect();
  const q = async <T extends object>(sql: string, p: unknown[] = []) =>
    (await admin.query<T>(sql, p)).rows;

  // Who acts, and what they act on, all taken from the seeded data.
  const teachers = await q<{ id: string; institute_id: string }>(
    "SELECT id, institute_id FROM app_user WHERE role = 'teacher' ORDER BY email",
  );
  const students = await q<{ id: string; institute_id: string }>(
    `SELECT id, institute_id FROM app_user WHERE role = 'student'
      ORDER BY email LIMIT 1000`,
  );
  // One recent, still-editable held class per teacher, with its roster.
  const classes = await q<{
    session_id: string;
    institute_id: string;
    batch_id: string;
    enrollments: string[];
  }>(
    `SELECT DISTINCT ON (s.institute_id) s.id AS session_id, s.institute_id, s.batch_id,
            (SELECT array_agg(e.id) FROM enrollment e WHERE e.batch_id = s.batch_id) AS enrollments
       FROM session s
      WHERE s.status = 'held' AND s.ends_at < now() AND s.ends_at > now() - interval '5 days'
      ORDER BY s.institute_id, s.starts_at DESC`,
  );
  const logins = await q<{ email: string; slug: string }>(
    `SELECT u.email, i.slug FROM app_user u JOIN institute i ON i.id = u.institute_id
      WHERE u.role = 'student' ORDER BY u.email LIMIT 200`,
  );
  const adminId = (await q<{ id: string }>('SELECT id FROM platform_admin LIMIT 1'))[0]!.id;
  const month = new Date().toISOString().slice(0, 7);

  const token = (sub: string, role: string, inst?: string) =>
    app.jwt.sign({ sub, role: role as 'teacher', ...(inst ? { inst } : {}) }, { expiresIn: '2h' });
  const teacherToken = teachers.map((t) => token(t.id, 'teacher', t.institute_id));
  const studentToken = students.map((s) => token(s.id, 'student', s.institute_id));
  const platformToken = token(adminId, 'platform');
  const classOf = (user: number) => {
    const teacher = teachers[user % teachers.length]!;
    return classes.find((c) => c.institute_id === teacher.institute_id)!;
  };

  console.log(
    `\nDatabase pool: ${poolMax} connections. ${teachers.length} teachers, ${students.length} students sampled, ${SECONDS} s per scenario.\n`,
  );

  // 0. One person on their own: what each screen costs with nothing else going on.
  await scenario(
    'ALONE: student home screen (6 requests)',
    1,
    async () =>
      allOk(
        [
          '/sessions/today',
          '/me/attendance',
          '/me/invoices',
          '/notices?pageSize=3',
          '/notifications?limit=15',
          '/batches?status=active',
        ].map((p) => http('GET', p, studentToken[0]!)),
        'alone student',
      ),
    3,
  );
  await scenario(
    'ALONE: teacher home screen (5 requests)',
    1,
    async () =>
      allOk(
        [
          '/sessions/today',
          '/reports/fees/summary',
          '/reports/low-attendance',
          '/batches?status=active',
          '/notifications?limit=15',
        ].map((p) => http('GET', p, teacherToken[0]!)),
        'alone teacher home',
      ),
    3,
  );
  await scenario(
    'ALONE: teacher fees page (5 requests)',
    1,
    async () =>
      allOk(
        [
          '/reports/fees/summary',
          '/claims?status=pending',
          '/reports/defaulters',
          `/reports/collection?month=${month}`,
          '/invoices?pageSize=25',
        ].map((p) => http('GET', p, teacherToken[0]!)),
        'alone fees',
      ),
    3,
  );

  // 1. Everyone's most common screen opens.
  await scenario('Teacher opens the attendance list (~75 students)', 50, async (u) =>
    allOk(
      [http('GET', `/sessions/${classOf(u).session_id}`, teacherToken[u % teachers.length]!)],
      'roster',
    ),
  );
  await scenario('Teacher saves attendance for the whole class', 50, async (u) => {
    const c = classOf(u);
    const marks = c.enrollments.map((id, i) => ({
      enrollmentId: id,
      status: i % 5 === 0 ? 'absent' : 'present',
    }));
    const code = await http(
      'PUT',
      `/sessions/${c.session_id}/attendance`,
      teacherToken[u % teachers.length]!,
      { marks },
    );
    return code === 200 ? null : `save: got ${code}`;
  });
  await scenario('Student opens their home screen (6 requests)', 200, async (u) => {
    const t = studentToken[u % studentToken.length]!;
    return allOk(
      [
        '/sessions/today',
        '/me/attendance',
        '/me/invoices',
        '/notices?pageSize=3',
        '/notifications?limit=15',
        '/batches?status=active',
      ].map((p) => http('GET', p, t)),
      'student home',
    );
  });
  await scenario('Teacher opens their home screen (5 requests)', 50, async (u) => {
    const t = teacherToken[u % teachers.length]!;
    return allOk(
      [
        '/sessions/today',
        '/reports/fees/summary',
        '/reports/low-attendance',
        '/batches?status=active',
        '/notifications?limit=15',
      ].map((p) => http('GET', p, t)),
      'teacher home',
    );
  });
  await scenario('Teacher opens the fees page (5 requests)', 50, async (u) => {
    const t = teacherToken[u % teachers.length]!;
    return allOk(
      [
        '/reports/fees/summary',
        '/claims?status=pending',
        '/reports/defaulters',
        `/reports/collection?month=${month}`,
        '/invoices?pageSize=25',
      ].map((p) => http('GET', p, t)),
      'fees page',
    );
  });
  await scenario('Teacher opens the monthly attendance register', 20, async (u) => {
    const c = classOf(u);
    return allOk(
      [
        http(
          'GET',
          `/reports/attendance-sheet?batchId=${c.batch_id}&month=${month}`,
          teacherToken[u % teachers.length]!,
        ),
      ],
      'register',
    );
  });
  await scenario('Teacher downloads the register as CSV', 20, async (u) => {
    const c = classOf(u);
    return allOk(
      [
        http(
          'GET',
          `/reports/attendance-sheet?batchId=${c.batch_id}&month=${month}&format=csv`,
          teacherToken[u % teachers.length]!,
        ),
      ],
      'csv',
    );
  });
  await scenario('Super-admin console (3 requests)', 3, async () =>
    allOk(
      ['/platform/institutes', '/platform/invoices?pageSize=25', '/platform/billing/summary'].map(
        (p) => http('GET', p, platformToken),
      ),
      'console',
    ),
  );

  // 2. Everyone at once, the 6 PM rush: teachers saving, students opening, with the same pool.
  const rush = Promise.all([
    scenario('RUSH: teachers saving attendance', 50, async (u) => {
      const c = classOf(u);
      const marks = c.enrollments.map((id) => ({ enrollmentId: id, status: 'present' as const }));
      const code = await http(
        'PUT',
        `/sessions/${c.session_id}/attendance`,
        teacherToken[u % teachers.length]!,
        { marks },
      );
      return code === 200 ? null : `save: got ${code}`;
    }),
    scenario('RUSH: students opening home screen', 300, async (u) => {
      const t = studentToken[u % studentToken.length]!;
      return allOk(
        ['/sessions/today', '/me/attendance', '/me/invoices', '/notices?pageSize=3'].map((p) =>
          http('GET', p, t),
        ),
        'rush home',
      );
    }),
  ]);
  await rush;

  // 3. Real sign-ins use the password hash, which is deliberately slow.
  await scenario(
    'Sign-in with a password (argon2)',
    20,
    async (u) => {
      const l = logins[u % logins.length]!;
      const code = await http('POST', '/auth/login', null, {
        slug: l.slug,
        email: l.email,
        password: LOAD_PASSWORD,
      });
      return code === 200 ? null : `login: got ${code}`;
    },
    5,
  );

  // 4. The hourly background jobs, run once each over all 50 teachers.
  console.log('\nBackground jobs (one run each, all teachers):');
  const job = async (label: string, fn: () => Promise<unknown>) => {
    const t = performance.now();
    const out = await fn();
    console.log(
      `  ${label.padEnd(34)} ${String(Math.round(performance.now() - t)).padStart(6)} ms  ${JSON.stringify(out)}`,
    );
  };
  await job('generate class sessions', () => generateSessions(db.platform));
  await job('generate monthly invoices', () => generateInvoices(db.platform));
  await job('apply advance credit', () => applyCredits(db.platform));
  await job('send fee reminders', () => sendFeeReminders(db.platform));
  await job('bill the teachers (platform)', () => generatePlatformInvoices(db.platform));
  await job('suspend overdue workspaces', () => suspendOverdueWorkspaces(db.platform));

  await admin.end();
  await app.close();
  await db.close();

  const failed = results.filter((r) => r.failures > 0);
  console.log(
    `\n${failed.length === 0 ? 'No request failed.' : `${failed.length} scenario(s) had failures.`}`,
  );
  if (process.env.LOAD_JSON) console.log(JSON.stringify(results));
  process.exit(failed.length === 0 ? 0 : 1);
}

await main();
