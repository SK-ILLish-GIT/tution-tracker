import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { runMigrations } from '../src/db/migrate.js';
import {
  bearer,
  createBatch,
  login,
  registerTeacher,
  startApp,
  studentSignup,
  type TestCtx,
} from './helpers.js';

// Never use the developer's database or the integration suite's resettable schema.
const database = `attendance_e2e_${randomUUID().replaceAll('-', '')}`;
const port = Number(process.env.E2E_PGPORT ?? 5433);
const url = (role: string, db: string) => `postgres://${role}:${role}@127.0.0.1:${port}/${db}`;
const admin = new pg.Client({ connectionString: url('postgres', 'postgres') });

async function fixtures(ctx: TestCtx) {
  const { instituteId } = await registerTeacher(ctx, 'e2e');
  const pool = ctx.db.platform;
  await pool.query(
    `INSERT INTO platform_admin (email, password_hash, name)
     SELECT 'platform@example.test', password_hash, 'Platform tester' FROM app_user
      WHERE institute_id = $1 AND role = 'admin'`,
    [instituteId],
  );
  // Deliberately different from platform IST, process UTC and the browser timezone.
  await pool.query(
    `UPDATE institute SET approval_status = 'approved', timezone = 'Asia/Kathmandu',
            join_requires_approval = false, fees_handled_by = 'admin' WHERE id = $1`,
    [instituteId],
  );
  await pool.query(
    `INSERT INTO app_user (institute_id, role, full_name, email, password_hash)
     SELECT institute_id, 'teacher', 'Maths Teacher', 'teacher@example.test', password_hash
       FROM app_user WHERE institute_id = $1 AND role = 'admin'`,
    [instituteId],
  );
  const teacher = await login(ctx, 'e2e', 'teacher@example.test');
  const token = teacher.json().accessToken;
  const batch = await createBatch(ctx, token, {
    name: 'Class 8 Maths',
    startDate: '2020-01-01',
    schedule: [],
  });
  assert.equal(batch.statusCode, 201, batch.body);
  const { res } = await studentSignup(ctx, 'e2e', 'student@example.test');
  assert.equal(res.statusCode, 201);
  const enrolled = await ctx.app.inject({
    method: 'POST',
    url: `/api/v1/batches/${batch.json().batch.id}/enrollments`,
    headers: bearer(token),
    payload: { studentId: res.json().user.id },
  });
  assert.equal(enrolled.statusCode, 201, enrolled.body);
  await pool.query('UPDATE institute SET join_requires_approval = true WHERE id = $1', [
    instituteId,
  ]);
}

await admin.connect();
let ctx: TestCtx | undefined;
let created = false;
try {
  await admin.query(`CREATE DATABASE ${database}`);
  created = true;
  await runMigrations(url('postgres', database));
  ctx = await startApp({
    env: {
      DATABASE_URL: url('attendance_app', database),
      PLATFORM_DATABASE_URL: url('attendance_platform', database),
      WEB_ORIGIN: process.env.WEB_ORIGIN!,
    },
  });
  await fixtures(ctx);
  await ctx.app.listen({ host: '127.0.0.1', port: 4100 });
  await new Promise<void>((resolve) => {
    process.once('SIGTERM', resolve);
    process.once('SIGINT', resolve);
  });
} finally {
  await ctx?.close();
  if (created) await admin.query(`DROP DATABASE ${database}`);
  await admin.end();
}
