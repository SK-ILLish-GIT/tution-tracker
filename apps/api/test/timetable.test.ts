import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addDays,
  approvedTeacher,
  bearer,
  createBatch,
  createPlatformAdmin,
  newStudent,
  startApp,
  todayIst,
  type ApprovedTeacher,
  type TestCtx,
} from './helpers.js';

let ctx: TestCtx;
let t: ApprovedTeacher;
let other: ApprovedTeacher;

beforeAll(async () => {
  ctx = await startApp();
  const admin = (await createPlatformAdmin(ctx)).token;
  t = await approvedTeacher(ctx, admin);
  other = await approvedTeacher(ctx, admin);
  await createBatch(ctx, t.token, { name: 'Daily' });
  await createBatch(ctx, other.token, { name: 'Not yours' });
});
afterAll(() => ctx.close());

const range = (token: string, from: string, to: string) =>
  ctx.app.inject({
    method: 'GET',
    url: `/api/v1/sessions/range?from=${from}&to=${to}`,
    headers: bearer(token),
  });

describe('timetable range', () => {
  it('resolves local extra classes across DST and refuses a nonexistent wall time', async () => {
    const admin = await createPlatformAdmin(ctx);
    const teacher = await approvedTeacher(ctx, admin.token);
    await ctx.db.platform.query(
      "UPDATE institute SET timezone = 'America/New_York' WHERE id = $1",
      [teacher.instituteId],
    );
    const batch = await createBatch(ctx, teacher.token, { schedule: [] });
    const extra = (date: string, startTime: string) =>
      ctx.app.inject({
        method: 'POST',
        url: `/api/v1/batches/${batch.json().batch.id}/sessions`,
        headers: bearer(teacher.token),
        payload: { date, startTime, durationMin: 60 },
      });
    const gap = await extra('2027-03-14', '02:30');
    expect(gap.statusCode).toBe(400);
    expect(gap.json().error.code).toBe('INVALID_TIME');
    const winter = await extra('2027-03-13', '23:30');
    const summer = await extra('2027-03-14', '23:30');
    expect(winter.json().session.startsAt).toBe('2027-03-14T04:30:00.000Z');
    expect(summer.json().session.startsAt).toBe('2027-03-15T03:30:00.000Z');
    const day = await range(teacher.token, '2027-03-14', '2027-03-14');
    expect(day.json().sessions).toMatchObject([
      { day: '2027-03-14', id: summer.json().session.id },
    ]);
  });

  it('lists this workspace’s classes in the range, grouped by local day', async () => {
    const today = todayIst();
    const res = await range(t.token, today, addDays(today, 6));
    expect(res.statusCode).toBe(200);
    const sessions = res.json().sessions as { batchName: string; day: string }[];
    expect(sessions.length).toBeGreaterThanOrEqual(6);
    expect(sessions.every((s) => s.batchName === 'Daily')).toBe(true);
    expect(sessions.every((s) => s.day >= today && s.day <= addDays(today, 6))).toBe(true);
  });

  it('rejects a range over 14 days or backwards', async () => {
    const today = todayIst();
    expect((await range(t.token, today, addDays(today, 30))).statusCode).toBe(400);
    expect((await range(t.token, addDays(today, 3), today)).statusCode).toBe(400);
  });

  it('is for teachers only', async () => {
    const s = await newStudent(ctx, t.slug);
    const today = todayIst();
    expect((await range(s.token, today, today)).statusCode).toBe(403);
  });
});

describe('students not in a batch, and the profile', () => {
  it('lists students without an active batch, and the profile shows batches and invoices', async () => {
    const stu = await newStudent(ctx, t.slug);
    const un = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/students?unassigned=true',
      headers: bearer(t.token),
    });
    expect(un.json().students.map((x: { id: string }) => x.id)).toContain(stu.id);

    const batches = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/batches',
      headers: bearer(t.token),
    });
    const batchId = batches.json().batches[0].id as string;
    await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/batches/${batchId}/enrollments`,
      headers: bearer(t.token),
      payload: { studentId: stu.id },
    });
    const after = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/students?unassigned=true',
      headers: bearer(t.token),
    });
    expect(after.json().students.map((x: { id: string }) => x.id)).not.toContain(stu.id);

    const prof = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/students/${stu.id}/profile`,
      headers: bearer(t.token),
    });
    expect(prof.statusCode).toBe(200);
    expect(prof.json().enrollments).toHaveLength(1);
    expect(prof.json().invoices.length).toBeGreaterThanOrEqual(1);
  });

  it('does not show another workspace’s student', async () => {
    const stu = await newStudent(ctx, other.slug);
    const res = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/students/${stu.id}/profile`,
      headers: bearer(t.token),
    });
    expect(res.statusCode).toBe(404);
  });
});

describe('batch overview', () => {
  it('returns next class, money owed and low-attendance count per batch, for this workspace only', async () => {
    const res = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/batches/overview',
      headers: bearer(t.token),
    });
    expect(res.statusCode).toBe(200);
    const list = res.json().batches as {
      id: string;
      nextClassAt: string | null;
      dueAmount: number;
      lowAttendanceCount: number;
    }[];
    expect(list.length).toBeGreaterThan(0);
    expect(list[0]).toMatchObject({
      dueAmount: expect.any(Number),
      lowAttendanceCount: expect.any(Number),
    });
    const mine = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/batches',
      headers: bearer(t.token),
    });
    const ids = mine
      .json()
      .batches.map((b: { id: string }) => b.id)
      .sort();
    expect(list.map((b) => b.id).sort()).toEqual(ids);
    const s = await newStudent(ctx, t.slug);
    expect(
      (
        await ctx.app.inject({
          method: 'GET',
          url: '/api/v1/batches/overview',
          headers: bearer(s.token),
        })
      ).statusCode,
    ).toBe(403);
  });
});

describe('range for one batch', () => {
  it('allows up to 92 days for a single batch and filters to it', async () => {
    const today = todayIst();
    const batches = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/batches',
      headers: bearer(t.token),
    });
    const batchId = batches.json().batches[0].id as string;
    const res = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/sessions/range?batchId=${batchId}&from=${today}&to=${addDays(today, 60)}`,
      headers: bearer(t.token),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().sessions.length).toBeGreaterThan(0);
    const wide = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/sessions/range?from=${today}&to=${addDays(today, 60)}`,
      headers: bearer(t.token),
    });
    expect(wide.statusCode).toBe(400);
  });
});

describe('undoing an enrollment', () => {
  const unassigned = async () =>
    (
      (
        await ctx.app.inject({
          method: 'GET',
          url: '/api/v1/students?unassigned=true',
          headers: bearer(t.token),
        })
      ).json().students as { id: string }[]
    ).map((s) => s.id);

  it('puts a just-enrolled student back on the waiting list and cancels the invoice', async () => {
    const stu = await newStudent(ctx, t.slug);
    const batches = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/batches',
      headers: bearer(t.token),
    });
    const batchId = batches.json().batches[0].id as string;
    const enr = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/batches/${batchId}/enrollments`,
      headers: bearer(t.token),
      payload: { studentId: stu.id },
    });
    const enrollmentId = enr.json().enrollment.id as string;
    expect(await unassigned()).not.toContain(stu.id);

    const undo = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/enrollments/${enrollmentId}/undo`,
      headers: bearer(t.token),
      payload: {},
    });
    expect(undo.statusCode).toBe(200);
    expect(await unassigned()).toContain(stu.id);
    const inv = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/invoices?studentId=${stu.id}`,
      headers: bearer(t.token),
    });
    expect(inv.json().invoices.every((i: { status: string }) => i.status === 'void')).toBe(true);
    expect(
      (
        await ctx.app.inject({
          method: 'POST',
          url: `/api/v1/enrollments/${enrollmentId}/undo`,
          headers: bearer(t.token),
          payload: {},
        })
      ).statusCode,
    ).toBe(400);
  });

  it('refuses once money has been recorded, and for students', async () => {
    const stu = await newStudent(ctx, t.slug);
    const batches = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/batches',
      headers: bearer(t.token),
    });
    const batchId = batches.json().batches[0].id as string;
    const enr = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/batches/${batchId}/enrollments`,
      headers: bearer(t.token),
      payload: { studentId: stu.id },
    });
    const enrollmentId = enr.json().enrollment.id as string;
    const inv = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/invoices?studentId=${stu.id}`,
      headers: bearer(t.token),
    });
    const invoiceId = inv.json().invoices[0]?.id as string | undefined;
    if (invoiceId) {
      await ctx.app.inject({
        method: 'POST',
        url: `/api/v1/invoices/${invoiceId}/payments`,
        headers: bearer(t.token),
        payload: { amount: 100, method: 'cash' },
      });
      const res = await ctx.app.inject({
        method: 'POST',
        url: `/api/v1/enrollments/${enrollmentId}/undo`,
        headers: bearer(t.token),
        payload: {},
      });
      expect(res.statusCode).toBe(409);
    }
    expect(
      (
        await ctx.app.inject({
          method: 'POST',
          url: `/api/v1/enrollments/${enrollmentId}/undo`,
          headers: bearer(stu.token),
          payload: {},
        })
      ).statusCode,
    ).toBe(403);
  });
});

describe('student attendance summary', () => {
  it('returns the streak, the warning level and the shared teacher contact', async () => {
    const stu = await newStudent(ctx, t.slug);
    const batches = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/batches',
      headers: bearer(t.token),
    });
    const batchId = batches.json().batches[0].id as string;
    const enr = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/batches/${batchId}/enrollments`,
      headers: bearer(t.token),
      payload: { studentId: stu.id },
    });
    const enrollmentId = enr.json().enrollment.id as string;
    // Four past held classes, oldest to newest: absent, present, present, present.
    const marks = ['absent', 'present', 'present', 'present'];
    for (let i = 0; i < marks.length; i++) {
      const s = await ctx.db.platform.query<{ id: string }>(
        `INSERT INTO session (institute_id, batch_id, starts_at, ends_at, status, is_extra)
         VALUES ($1, $2, now() - ($3 || ' days')::interval, now() - ($3 || ' days')::interval + interval '1 hour', 'held', true)
         RETURNING id`,
        [t.instituteId, batchId, String(10 - i)],
      );
      await ctx.db.platform.query(
        `INSERT INTO attendance (institute_id, session_id, enrollment_id, status, source, confirmed)
         VALUES ($1, $2, $3, $4, 'teacher', true)`,
        [t.instituteId, s.rows[0]!.id, enrollmentId, marks[i]],
      );
    }
    await ctx.db.platform.query("UPDATE institute SET contact_phone = '9876500000' WHERE id = $1", [
      t.instituteId,
    ]);
    const res = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/me/attendance',
      headers: bearer(stu.token),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      streak: 3,
      warnBelow: 75,
      teacher: { phone: '9876500000' },
    });
    expect(res.json().batches[0]).toMatchObject({ present: 3, absent: 1 });
    const hist = res.json().history as { status: string; batchId: string }[];
    expect(hist.map((h) => h.status)).toEqual(['absent', 'present', 'present', 'present']);
    expect(hist.every((h) => h.batchId === batchId)).toBe(true);
  });
});
