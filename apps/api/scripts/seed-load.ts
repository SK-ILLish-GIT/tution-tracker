// Fills a separate database with the launch scale, to measure how the app copes:
//   50 teachers, 10,000 students, 200 batches, 90 days of classes with attendance,
//   three months of invoices and payments, a few hundred pending payment requests.
//
//   pnpm --filter @attendance/api load:seed            (adds the data if the database is empty)
//   pnpm --filter @attendance/api load:seed -- --reset (starts again from nothing)
//
// Everything is created by set-based SQL, so it takes seconds. Every login uses the password
// "load-test-password-1". Never point this at a real database: --reset drops everything in it.
import pg from 'pg';
import { runMigrations } from '../src/db/migrate.js';
import { hashPassword } from '../src/security.js';
import { requireLocalDatabase } from './local-database.js';

export const LOAD_PASSWORD = 'load-test-password-1';
export const loadUrls = {
  admin: process.env.LOAD_ADMIN_DATABASE_URL ?? 'postgres://localhost:5432/attendance_load',
  app:
    process.env.LOAD_DATABASE_URL ??
    'postgres://attendance_app:attendance_app@localhost:5432/attendance_load',
  platform:
    process.env.LOAD_PLATFORM_DATABASE_URL ??
    'postgres://attendance_platform:attendance_platform@localhost:5432/attendance_load',
};

const TEACHERS = 50;
const STUDENTS_PER_TEACHER = 200;
const BATCHES_PER_TEACHER = 4;

// Both load:seed --reset and load:run write data. Neither may target hosted data.
requireLocalDatabase(loadUrls, 'attendance_load');

async function ensureDatabase(): Promise<void> {
  const url = new URL(loadUrls.admin);
  const name = url.pathname.slice(1);
  if (!/^[a-z0-9_]+$/.test(name)) throw new Error(`Unexpected database name: ${name}`);
  url.pathname = '/postgres';
  const client = new pg.Client({ connectionString: url.toString() });
  await client.connect();
  try {
    const exists = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (!exists.rowCount) await client.query(`CREATE DATABASE ${name}`);
  } finally {
    await client.end();
  }
}

async function seed(): Promise<void> {
  const reset = process.argv.includes('--reset');
  await ensureDatabase();
  const client = new pg.Client({ connectionString: loadUrls.admin });
  await client.connect();
  try {
    if (reset) await client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await runMigrations(loadUrls.admin);
    const existing = await client.query('SELECT count(*)::int AS n FROM institute');
    if (existing.rows[0].n > 0) {
      console.log('Database already has data. Use --reset to start again.');
      return;
    }

    const hash = await hashPassword(LOAD_PASSWORD);
    const t0 = Date.now();
    const step = async (label: string, sql: string, params: unknown[] = []) => {
      const t = Date.now();
      const res = await client.query(sql, params);
      console.log(
        `  ${label.padEnd(26)} ${String(res.rowCount ?? 0).padStart(8)} rows  ${Date.now() - t} ms`,
      );
    };

    await client.query('BEGIN');
    await step(
      'institutes',
      `INSERT INTO institute (name, slug, approval_status, created_at)
       SELECT 'Load Tutor ' || n, 'load-' || lpad(n::text, 3, '0'), 'approved', now() - interval '150 days'
         FROM generate_series(1, $1::int) n`,
      [TEACHERS],
    );
    await step(
      'subscriptions',
      'INSERT INTO institute_subscription (institute_id) SELECT id FROM institute',
    );
    await step(
      'teachers',
      `INSERT INTO app_user (institute_id, role, email, password_hash, full_name, phone)
       SELECT id, 'teacher', 'teacher@' || slug || '.test', $1, 'Teacher ' || name, '9800000000' FROM institute`,
      [hash],
    );
    await step(
      'students',
      `INSERT INTO app_user (institute_id, role, email, password_hash, full_name, phone, guardian_name, guardian_phone)
       SELECT i.id, 'student', 's' || n || '@' || i.slug || '.test', $1, 'Student ' || n || ' of ' || i.slug,
              '9' || lpad((random() * 999999999)::bigint::text, 9, '0'), 'Guardian ' || n, '9811111111'
         FROM institute i CROSS JOIN generate_series(1, $2::int) n`,
      [hash, STUDENTS_PER_TEACHER],
    );
    await step(
      'batches',
      `INSERT INTO batch (institute_id, owner_teacher_id, name, subject, location, start_date, monthly_fee)
       SELECT i.id, t.id, 'Batch ' || b, 'Subject ' || b, 'Room ' || b, current_date - 150, 100000
         FROM institute i
         JOIN app_user t ON t.institute_id = i.id AND t.role = 'teacher'
         CROSS JOIN generate_series(1, $1::int) b`,
      [BATCHES_PER_TEACHER],
    );
    // Each batch meets three days a week at its own hour.
    await step(
      'schedule rules',
      `INSERT INTO schedule_rule (institute_id, batch_id, weekday, start_time, duration_min)
       SELECT b.institute_id, b.id, d, make_time(15 + (right(b.name, 1)::int), 0, 0), 60
         FROM batch b CROSS JOIN unnest(ARRAY[1, 3, 5]) d`,
    );
    await step(
      'sessions',
      `INSERT INTO session (institute_id, batch_id, starts_at, ends_at, status)
       SELECT b.institute_id, b.id, ts.t, ts.t + interval '60 minutes',
              CASE WHEN ts.t + interval '60 minutes' < now() THEN 'held' ELSE 'scheduled' END
         FROM batch b
         JOIN schedule_rule r ON r.batch_id = b.id
         CROSS JOIN LATERAL generate_series(current_date - 90, current_date + 30, interval '1 day') g(d)
         CROSS JOIN LATERAL (SELECT ((g.d::date + r.start_time) AT TIME ZONE 'Asia/Kolkata') AS t) ts
        WHERE extract(dow FROM g.d)::int = r.weekday`,
    );
    // Every student is in one batch; every other student is in a second one.
    await step(
      'enrollments',
      `WITH s AS (
         SELECT u.id, u.institute_id, row_number() OVER (PARTITION BY u.institute_id ORDER BY u.email) AS n
           FROM app_user u WHERE u.role = 'student'),
       b AS (
         SELECT id, institute_id, right(name, 1)::int AS k FROM batch)
       INSERT INTO enrollment (institute_id, batch_id, student_id, joined_on)
       SELECT s.institute_id, b.id, s.id, current_date - 140
         FROM s JOIN b ON b.institute_id = s.institute_id
        WHERE b.k = (s.n % 4) + 1 OR (s.n % 2 = 0 AND b.k = ((s.n + 1) % 4) + 1)`,
    );
    await step(
      'attendance',
      `INSERT INTO attendance (institute_id, session_id, enrollment_id, status, source, confirmed, marked_at)
       SELECT s.institute_id, s.id, e.id,
              CASE WHEN random() < 0.85 THEN 'present' ELSE 'absent' END, 'teacher', true, s.ends_at
         FROM session s JOIN enrollment e ON e.batch_id = s.batch_id
        WHERE s.status = 'held'`,
    );
    // Three months of invoices (this month and the two before it); about 80% of the older ones are paid.
    await step(
      'invoices',
      `INSERT INTO invoice (institute_id, enrollment_id, kind, period, amount_due, due_date, status)
       SELECT e.institute_id, e.id, 'monthly', m.p, 100000, m.p + 4,
              CASE WHEN m.p = date_trunc('month', current_date) THEN 'due'
                   WHEN random() < 0.8 THEN 'paid' ELSE 'due' END
         FROM enrollment e
         CROSS JOIN LATERAL (
           SELECT (date_trunc('month', current_date) - make_interval(months => k))::date AS p
             FROM generate_series(0, 2) k) m`,
    );
    await step(
      'payments',
      `INSERT INTO payment (institute_id, invoice_id, receipt_no, amount, method, received_on)
       SELECT institute_id, id, 'RC-' || upper(substr(md5(id::text), 1, 12)), amount_due,
              (ARRAY['upi', 'cash', 'bank'])[1 + floor(random() * 3)::int], due_date
         FROM invoice WHERE status = 'paid'`,
    );
    await step(
      'pending payment requests',
      `WITH pick AS (
         SELECT i.id, i.institute_id, i.amount_due, e.student_id
           FROM invoice i JOIN enrollment e ON e.id = i.enrollment_id
          WHERE i.status = 'due' ORDER BY random() LIMIT 400),
       claims AS (
         INSERT INTO payment_claim (institute_id, invoice_id, student_id, claimed_amount, method, paid_on)
         SELECT institute_id, id, student_id, amount_due, 'upi', current_date FROM pick RETURNING invoice_id)
       UPDATE invoice SET status = 'pending_approval' WHERE id IN (SELECT invoice_id FROM claims)`,
    );
    await step(
      'notifications',
      `INSERT INTO notification (institute_id, user_id, type, payload, read_at)
       SELECT u.institute_id, u.id, 'fee.invoice',
              jsonb_build_object('title', 'New fee invoice', 'body', 'Fee is due.', 'link', '/fees'),
              CASE WHEN random() < 0.6 THEN now() ELSE NULL END
         FROM app_user u CROSS JOIN generate_series(1, 3) k WHERE u.role = 'student'`,
    );
    await step(
      'notices',
      `INSERT INTO notice (institute_id, author_id, title, body)
       SELECT institute_id, id, 'Notice ' || k, 'Please read this announcement.'
         FROM app_user CROSS JOIN generate_series(1, 20) k WHERE role = 'teacher'`,
    );
    await step(
      'platform admin',
      `INSERT INTO platform_admin (email, password_hash, name) VALUES ('root@load.test', $1, 'Load Admin')`,
      [hash],
    );
    await client.query('COMMIT');
    await client.query('ANALYZE');

    const totals = await client.query(
      `SELECT (SELECT count(*) FROM institute) AS teachers,
              (SELECT count(*) FROM app_user WHERE role = 'student') AS students,
              (SELECT count(*) FROM batch) AS batches,
              (SELECT count(*) FROM session) AS sessions,
              (SELECT count(*) FROM attendance) AS attendance,
              (SELECT count(*) FROM invoice) AS invoices,
              (SELECT pg_size_pretty(pg_database_size(current_database()))) AS size`,
    );
    console.log(`Done in ${((Date.now() - t0) / 1000).toFixed(1)} s:`, totals.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    await client.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await seed();
}
