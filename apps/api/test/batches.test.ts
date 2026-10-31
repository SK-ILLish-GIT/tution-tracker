import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTenant } from '../src/db/pool.js';
import { generateSessions } from '../src/sessions.js';
import {
  addDays,
  approvedTeacher,
  bearer,
  createBatch,
  createPlatformAdmin,
  newStudent,
  platformAction,
  registerTeacher,
  login,
  startApp,
  todayIst,
  weekdayOf,
  type ApprovedTeacher,
  type TestCtx,
} from './helpers.js';

let ctx: TestCtx;
let adminToken: string;
let teacher: ApprovedTeacher;

beforeAll(async () => {
  ctx = await startApp();
  adminToken = (await createPlatformAdmin(ctx)).token;
  teacher = await approvedTeacher(ctx, adminToken);
});
afterAll(() => ctx.close());

const sessionsOf = async (token: string, batchId: string, from = todayIst(), days = 30) => {
  const res = await ctx.app.inject({
    method: 'GET',
    url: `/api/v1/batches/${batchId}/sessions?from=${from}&to=${addDays(from, days)}`,
    headers: bearer(token),
  });
  return res.json().sessions as {
    id: string;
    startsAt: string;
    status: string;
    cancelReason: string | null;
  }[];
};

const countWeekday = (weekday: number, from = todayIst(), days = 30) =>
  Array.from({ length: days + 1 }, (_, i) => addDays(from, i)).filter(
    (d) => weekdayOf(d) === weekday,
  ).length;

describe('creating batches and generating sessions', () => {
  it('creates a batch and a 30-day window of sessions in the workspace timezone', async () => {
    const res = await createBatch(ctx, teacher.token);
    expect(res.statusCode).toBe(201);
    const batch = res.json().batch;
    expect(batch).toMatchObject({ name: 'Class 10 Maths', monthlyFee: 150000, status: 'active' });
    expect(batch.schedule).toHaveLength(7);

    const sessions = await sessionsOf(teacher.token, batch.id);
    expect(sessions).toHaveLength(31); // today + 30 days, one session a day
    // 23:00 in Asia/Kolkata (UTC+5:30) is 17:30 UTC. Late enough that today's class is still ahead.
    expect(new Date(sessions[0]!.startsAt).toISOString().slice(11, 16)).toBe('17:30');
  });

  it('only creates sessions on scheduled weekdays', async () => {
    const monday = [{ weekday: 1, startTime: '09:00', durationMin: 90 }];
    const res = await createBatch(ctx, teacher.token, { name: 'Mondays', schedule: monday });
    const sessions = await sessionsOf(teacher.token, res.json().batch.id);
    expect(sessions).toHaveLength(countWeekday(1));
  });

  it('is idempotent', async () => {
    await createBatch(ctx, teacher.token, { name: 'Idempotent' });
    const again = await withTenant(ctx.db.app, teacher.instituteId, (c) =>
      generateSessions(c, { instituteId: teacher.instituteId }),
    );
    expect(again).toBe(0);
  });

  it('does not generate sessions before the start date or after the end date', async () => {
    const start = addDays(todayIst(), 10);
    const end = addDays(todayIst(), 12);
    const res = await createBatch(ctx, teacher.token, {
      name: 'Short',
      startDate: start,
      endDate: end,
    });
    const sessions = await sessionsOf(teacher.token, res.json().batch.id);
    expect(sessions).toHaveLength(3);
  });

  it('warns, without blocking, when two batches overlap', async () => {
    const slot = [{ weekday: 3, startTime: '18:00', durationMin: 60 }];
    await createBatch(ctx, teacher.token, { name: 'Wed A', schedule: slot });
    const second = await createBatch(ctx, teacher.token, {
      name: 'Wed B',
      schedule: [{ weekday: 3, startTime: '18:30', durationMin: 60 }],
    });
    expect(second.statusCode).toBe(201);
    expect(second.json().warnings).toEqual([
      expect.objectContaining({ code: 'SCHEDULE_CLASH', name: 'Wed A' }),
    ]);
  });

  it('writes an audit entry', async () => {
    const res = await createBatch(ctx, teacher.token, { name: 'Audited' });
    const rows = await withTenant(
      ctx.db.app,
      teacher.instituteId,
      async (c) =>
        (
          await c.query(
            "SELECT action FROM audit_log WHERE entity_id = $1 AND action = 'batch.create'",
            [res.json().batch.id],
          )
        ).rows,
    );
    expect(rows).toHaveLength(1);
  });

  it.each([
    ['end before start', { startDate: '2030-02-01', endDate: '2030-01-01' }],
    ['negative fee', { monthlyFee: -1 }],
    ['bad time', { schedule: [{ weekday: 1, startTime: '25:00', durationMin: 60 }] }],
    ['bad weekday', { schedule: [{ weekday: 9, startTime: '10:00', durationMin: 60 }] }],
    [
      'duplicate schedule entry',
      {
        schedule: [
          { weekday: 1, startTime: '10:00', durationMin: 60 },
          { weekday: 1, startTime: '10:00', durationMin: 30 },
        ],
      },
    ],
  ])('rejects %s', async (_name, override) => {
    const res = await createBatch(ctx, teacher.token, override);
    expect(res.statusCode).toBe(400);
  });
});

describe('changing a batch', () => {
  it('regenerates future sessions when the schedule changes', async () => {
    const batchId = (await createBatch(ctx, teacher.token, { name: 'Reschedule' })).json().batch
      .id as string;
    expect(await sessionsOf(teacher.token, batchId)).toHaveLength(31);

    const res = await ctx.app.inject({
      method: 'PUT',
      url: `/api/v1/batches/${batchId}/schedule`,
      headers: bearer(teacher.token),
      payload: { schedule: [{ weekday: 2, startTime: '16:00', durationMin: 45 }] },
    });
    expect(res.statusCode).toBe(200);
    expect(await sessionsOf(teacher.token, batchId)).toHaveLength(countWeekday(2));
  });

  it('updates fields and shortens the batch by end date', async () => {
    const batchId = (await createBatch(ctx, teacher.token, { name: 'Edit me' })).json().batch
      .id as string;
    const res = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/batches/${batchId}`,
      headers: bearer(teacher.token),
      payload: { name: 'Edited', monthlyFee: 200000, endDate: addDays(todayIst(), 4) },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().batch).toMatchObject({ name: 'Edited', monthlyFee: 200000 });
    expect(await sessionsOf(teacher.token, batchId)).toHaveLength(5);
  });

  it('rejects an end date before the start date on update', async () => {
    const batchId = (await createBatch(ctx, teacher.token, { name: 'Dates' })).json().batch
      .id as string;
    const res = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/batches/${batchId}`,
      headers: bearer(teacher.token),
      payload: { endDate: addDays(todayIst(), -5) },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('INVALID_DATES');
  });

  it('archives a batch and removes its future sessions', async () => {
    const batchId = (await createBatch(ctx, teacher.token, { name: 'Archive me' })).json().batch
      .id as string;
    const res = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/batches/${batchId}/archive`,
      headers: bearer(teacher.token),
    });
    expect(res.json().batch.status).toBe('archived');
    expect(await sessionsOf(teacher.token, batchId)).toHaveLength(0);
  });
});

describe('holidays', () => {
  it('cancels sessions on a holiday and restores them when it is removed', async () => {
    const t = await approvedTeacher(ctx, adminToken);
    const batchId = (await createBatch(ctx, t.token)).json().batch.id as string;
    const day = addDays(todayIst(), 5);

    const created = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/holidays',
      headers: bearer(t.token),
      payload: { date: day, name: 'Festival' },
    });
    expect(created.statusCode).toBe(201);

    const cancelled = (await sessionsOf(t.token, batchId)).filter((s) => s.status === 'cancelled');
    expect(cancelled).toHaveLength(1);
    expect(cancelled[0]!.cancelReason).toBe('holiday');

    await ctx.app.inject({
      method: 'DELETE',
      url: `/api/v1/holidays/${created.json().holiday.id}`,
      headers: bearer(t.token),
    });
    const restored = await sessionsOf(t.token, batchId);
    expect(restored.filter((s) => s.status === 'cancelled')).toHaveLength(0);
    expect(restored).toHaveLength(31);
  });

  it('does not create sessions on a holiday declared in advance', async () => {
    const t = await approvedTeacher(ctx, adminToken);
    const day = addDays(todayIst(), 3);
    await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/holidays',
      headers: bearer(t.token),
      payload: { date: day, name: 'Early notice' },
    });
    const batchId = (await createBatch(ctx, t.token)).json().batch.id as string;
    expect(await sessionsOf(t.token, batchId)).toHaveLength(30);
  });

  it('applies a batch-specific holiday to that batch only', async () => {
    const t = await approvedTeacher(ctx, adminToken);
    const a = (await createBatch(ctx, t.token, { name: 'A' })).json().batch.id as string;
    const b = (await createBatch(ctx, t.token, { name: 'B' })).json().batch.id as string;
    await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/holidays',
      headers: bearer(t.token),
      payload: { date: addDays(todayIst(), 2), name: 'A only', batchId: a },
    });
    expect((await sessionsOf(t.token, a)).filter((s) => s.status === 'cancelled')).toHaveLength(1);
    expect((await sessionsOf(t.token, b)).filter((s) => s.status === 'cancelled')).toHaveLength(0);
  });
});

describe('access control', () => {
  it('stops a workspace awaiting approval from creating batches', async () => {
    const pending = await registerTeacher(ctx);
    const token = (await login(ctx, pending.slug, pending.email)).json().accessToken as string;
    const res = await createBatch(ctx, token);
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('INSTITUTE_NOT_APPROVED');
  });

  it('stops students from managing batches, holidays and the student directory', async () => {
    const s = await newStudent(ctx, teacher.slug);
    expect((await createBatch(ctx, s.token)).statusCode).toBe(403);
    const holiday = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/holidays',
      headers: bearer(s.token),
      payload: { date: todayIst(), name: 'x' },
    });
    expect(holiday.statusCode).toBe(403);
    const directory = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/students',
      headers: bearer(s.token),
    });
    expect(directory.statusCode).toBe(403);
  });

  it("hides one teacher's batches and students from another", async () => {
    const other = await approvedTeacher(ctx, adminToken);
    const batchId = (await createBatch(ctx, teacher.token, { name: 'Private' })).json().batch
      .id as string;
    const student = await newStudent(ctx, teacher.slug);

    const get = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/batches/${batchId}`,
      headers: bearer(other.token),
    });
    expect(get.statusCode).toBe(404);

    const list = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/batches',
      headers: bearer(other.token),
    });
    expect(list.json().batches).toHaveLength(0);

    const enrollIntoForeign = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/batches/${batchId}/enrollments`,
      headers: bearer(other.token),
      payload: { studentId: student.id },
    });
    expect(enrollIntoForeign.statusCode).toBe(404);

    const otherBatch = (await createBatch(ctx, other.token)).json().batch.id as string;
    const foreignStudent = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/batches/${otherBatch}/enrollments`,
      headers: bearer(other.token),
      payload: { studentId: student.id },
    });
    expect(foreignStudent.statusCode).toBe(404);

    const peek = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/students/${student.id}`,
      headers: bearer(other.token),
    });
    expect(peek.statusCode).toBe(404);
  });

  it('makes writes read-only while the workspace is suspended', async () => {
    const t = await approvedTeacher(ctx, adminToken);
    await platformAction(ctx, adminToken, t.instituteId, 'suspend');
    const res = await createBatch(ctx, t.token);
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('INSTITUTE_READ_ONLY');
    const read = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/batches',
      headers: bearer(t.token),
    });
    expect(read.statusCode).toBe(200);
  });
});
