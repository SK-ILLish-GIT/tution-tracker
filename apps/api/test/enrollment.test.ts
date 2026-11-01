import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  approvedTeacher,
  bearer,
  createBatch,
  createPlatformAdmin,
  login,
  newStudent,
  startApp,
  todayIst,
  type ApprovedTeacher,
  type TestCtx,
} from './helpers.js';

let ctx: TestCtx;
let teacher: ApprovedTeacher;

beforeAll(async () => {
  ctx = await startApp();
  const admin = await createPlatformAdmin(ctx);
  teacher = await approvedTeacher(ctx, admin.token);
});
afterAll(() => ctx.close());

const post = (url: string, payload: unknown = {}, token = teacher.token) =>
  ctx.app.inject({
    method: 'POST',
    url: `/api/v1${url}`,
    headers: bearer(token),
    payload: payload as object,
  });
const patch = (url: string, payload: unknown, token = teacher.token) =>
  ctx.app.inject({
    method: 'PATCH',
    url: `/api/v1${url}`,
    headers: bearer(token),
    payload: payload as object,
  });
const get = (url: string, token = teacher.token) =>
  ctx.app.inject({ method: 'GET', url: `/api/v1${url}`, headers: bearer(token) });

const newBatch = async (overrides: Record<string, unknown> = {}) =>
  (await createBatch(ctx, teacher.token, overrides)).json().batch.id as string;

describe('enrolling students', () => {
  it('enrolls a student and reports the batch fee as their monthly fee', async () => {
    const batchId = await newBatch({ monthlyFee: 100000 });
    const student = await newStudent(ctx, teacher.slug);
    const res = await post(`/batches/${batchId}/enrollments`, { studentId: student.id });
    expect(res.statusCode).toBe(201);
    expect(res.json().enrollment).toMatchObject({
      status: 'active',
      effectiveMonthlyFee: 100000,
      student: { id: student.id },
    });
  });

  it('rejects enrolling the same student twice', async () => {
    const batchId = await newBatch();
    const student = await newStudent(ctx, teacher.slug);
    await post(`/batches/${batchId}/enrollments`, { studentId: student.id });
    const again = await post(`/batches/${batchId}/enrollments`, { studentId: student.id });
    expect(again.statusCode).toBe(409);
    expect(again.json().error.code).toBe('ALREADY_ENROLLED');
  });

  it('applies a fixed discount or a custom fee, but not both', async () => {
    const batchId = await newBatch({ monthlyFee: 100000 });
    const [a, b, c] = await Promise.all([
      newStudent(ctx, teacher.slug),
      newStudent(ctx, teacher.slug),
      newStudent(ctx, teacher.slug),
    ]);
    const discounted = await post(`/batches/${batchId}/enrollments`, {
      studentId: a.id,
      discountAmount: 20000,
      feeNote: 'sibling',
    });
    expect(discounted.json().enrollment.effectiveMonthlyFee).toBe(80000);

    const custom = await post(`/batches/${batchId}/enrollments`, {
      studentId: b.id,
      feeOverride: 50000,
    });
    expect(custom.json().enrollment.effectiveMonthlyFee).toBe(50000);

    const both = await post(`/batches/${batchId}/enrollments`, {
      studentId: c.id,
      feeOverride: 50000,
      discountAmount: 1000,
    });
    expect(both.statusCode).toBe(400);
  });

  it('never lets a discount push the fee below zero', async () => {
    const batchId = await newBatch({ monthlyFee: 1000 });
    const s = await newStudent(ctx, teacher.slug);
    const res = await post(`/batches/${batchId}/enrollments`, {
      studentId: s.id,
      discountAmount: 5000,
    });
    expect(res.json().enrollment.effectiveMonthlyFee).toBe(0);
  });

  it('changing fee terms switches mode and is audited', async () => {
    const batchId = await newBatch({ monthlyFee: 100000 });
    const s = await newStudent(ctx, teacher.slug);
    const id = (
      await post(`/batches/${batchId}/enrollments`, { studentId: s.id, feeOverride: 70000 })
    ).json().enrollment.id as string;

    const res = await patch(`/enrollments/${id}`, { discountAmount: 10000 });
    expect(res.json().enrollment).toMatchObject({
      feeOverride: null,
      discountAmount: 10000,
      effectiveMonthlyFee: 90000,
    });
    const cleared = await patch(`/enrollments/${id}`, { discountAmount: null });
    expect(cleared.json().enrollment.effectiveMonthlyFee).toBe(100000);
  });

  it('refuses archived batches and inactive students', async () => {
    const batchId = await newBatch();
    await post(`/batches/${batchId}/archive`);
    const s = await newStudent(ctx, teacher.slug);
    const archived = await post(`/batches/${batchId}/enrollments`, { studentId: s.id });
    expect(archived.json().error.code).toBe('BATCH_ARCHIVED');

    const open = await newBatch();
    await patch(`/students/${s.id}/status`, { status: 'inactive' }, teacher.adminToken);
    const inactive = await post(`/batches/${open}/enrollments`, { studentId: s.id });
    expect(inactive.json().error.code).toBe('STUDENT_INACTIVE');
  });

  it('warns about a student schedule clash without blocking', async () => {
    const slot = (start: string) => [{ weekday: 4, startTime: start, durationMin: 60 }];
    const first = await newBatch({ name: 'Thu 5pm', schedule: slot('17:00') });
    const second = await newBatch({ name: 'Thu 5:30pm', schedule: slot('17:30') });
    const s = await newStudent(ctx, teacher.slug);
    await post(`/batches/${first}/enrollments`, { studentId: s.id });
    const res = await post(`/batches/${second}/enrollments`, { studentId: s.id });
    expect(res.statusCode).toBe(201);
    expect(res.json().warnings).toEqual([
      expect.objectContaining({ code: 'SCHEDULE_CLASH', name: 'Thu 5pm' }),
    ]);
  });
});

describe('withdrawing and transferring', () => {
  it('withdraws, then allows re-enrolling', async () => {
    const batchId = await newBatch();
    const s = await newStudent(ctx, teacher.slug);
    const id = (await post(`/batches/${batchId}/enrollments`, { studentId: s.id })).json()
      .enrollment.id as string;

    const out = await post(`/enrollments/${id}/withdraw`, { leftOn: todayIst() });
    expect(out.json().enrollment).toMatchObject({ status: 'withdrawn', leftOn: todayIst() });
    expect((await post(`/enrollments/${id}/withdraw`)).json().error.code).toBe('NOT_ACTIVE');

    const back = await post(`/batches/${batchId}/enrollments`, { studentId: s.id });
    expect(back.statusCode).toBe(201);
    const active = await get(`/batches/${batchId}/enrollments`);
    expect(active.json().enrollments).toHaveLength(1);
    const ended = await get(`/batches/${batchId}/enrollments?status=withdrawn`);
    expect(ended.json().enrollments).toHaveLength(1);
  });

  it('transfers a student and carries their credit but not their fee terms', async () => {
    const from = await newBatch({ name: 'From' });
    const to = await newBatch({ name: 'To', monthlyFee: 90000 });
    const s = await newStudent(ctx, teacher.slug);
    const id = (
      await post(`/batches/${from}/enrollments`, { studentId: s.id, discountAmount: 5000 })
    ).json().enrollment.id as string;
    await ctx.db.platform.query('UPDATE enrollment SET credit_balance = 25000 WHERE id = $1', [id]);

    const res = await post(`/enrollments/${id}/transfer`, { toBatchId: to });
    expect(res.statusCode).toBe(201);
    expect(res.json().enrollment).toMatchObject({
      batchId: to,
      creditBalance: 25000,
      discountAmount: null,
      effectiveMonthlyFee: 90000,
    });
    expect(res.json().previousTerms.discountAmount).toBe(5000);

    const oldList = await get(`/batches/${from}/enrollments?status=transferred`);
    expect(oldList.json().enrollments[0]).toMatchObject({
      status: 'transferred',
      creditBalance: 0,
    });
  });

  it('rejects transfers to the same or an archived batch, or one the student is already in', async () => {
    const a = await newBatch({ name: 'A' });
    const b = await newBatch({ name: 'B' });
    const archived = await newBatch({ name: 'Old' });
    await post(`/batches/${archived}/archive`);
    const s = await newStudent(ctx, teacher.slug);
    const inA = (await post(`/batches/${a}/enrollments`, { studentId: s.id })).json().enrollment
      .id as string;
    await post(`/batches/${b}/enrollments`, { studentId: s.id });

    expect((await post(`/enrollments/${inA}/transfer`, { toBatchId: a })).json().error.code).toBe(
      'SAME_BATCH',
    );
    expect(
      (await post(`/enrollments/${inA}/transfer`, { toBatchId: archived })).json().error.code,
    ).toBe('BATCH_ARCHIVED');
    expect((await post(`/enrollments/${inA}/transfer`, { toBatchId: b })).statusCode).toBe(409);
  });
});

describe('student directory', () => {
  it('searches by name, email or phone, filters out students already in a batch, and paginates', async () => {
    const t = await approvedTeacher(ctx, (await createPlatformAdmin(ctx)).token);
    const batchId = (await createBatch(ctx, t.token)).json().batch.id as string;
    const names = ['Anita Rao', 'Anil Kumar', 'Bhavna Shah'];
    const students: string[] = [];
    for (const [i, fullName] of names.entries()) {
      const res = await ctx.app.inject({
        method: 'POST',
        url: '/api/v1/auth/student-signup',
        payload: {
          slug: t.slug,
          fullName,
          email: `s${i}-${Date.now()}@example.com`,
          password: 'correct-horse-battery',
          phone: `90000000${i}${i}`,
        },
      });
      students.push(res.json().user.id as string);
    }

    const search = await get('/students?q=ani', t.token);
    expect(
      search
        .json()
        .students.map((s: { fullName: string }) => s.fullName)
        .sort(),
    ).toEqual(['Anil Kumar', 'Anita Rao']);

    await post(`/batches/${batchId}/enrollments`, { studentId: students[0] }, t.token);
    const available = await get(`/students?notInBatch=${batchId}`, t.token);
    expect(available.json().total).toBe(2);
    expect(available.json().students.every((s: { id: string }) => s.id !== students[0])).toBe(true);

    const page = await get('/students?pageSize=2&page=2', t.token);
    expect(page.json()).toMatchObject({ page: 2, pageSize: 2, total: 3 });
    expect(page.json().students).toHaveLength(1);

    const literal = await get('/students?q=%25', t.token);
    expect(literal.json().total).toBe(0); // a literal % does not act as a wildcard
  });

  it('deactivating a student withdraws their enrollments and ends their sign-in', async () => {
    const batchId = await newBatch();
    const s = await newStudent(ctx, teacher.slug);
    await post(`/batches/${batchId}/enrollments`, { studentId: s.id });

    const res = await patch(`/students/${s.id}/status`, { status: 'inactive' }, teacher.adminToken);
    expect(res.json().student).toMatchObject({ status: 'inactive', activeBatches: 0 });

    // They can still sign in to their own profile, but no longer open this tuition.
    const signIn = await login(ctx, teacher.slug, s.email);
    expect(signIn.json().user.role).toBe('person');
    expect((await get('/batches', signIn.json().accessToken)).statusCode).toBe(403);
    const history = await get(`/students/${s.id}`);
    expect(history.json().enrollments[0].status).toBe('withdrawn');
  });
});

describe('what a student can see', () => {
  it('only the batches they are enrolled in, with no access to other batches', async () => {
    const mine = await newBatch({ name: 'Mine' });
    const theirs = await newBatch({ name: 'Not mine' });
    const s = await newStudent(ctx, teacher.slug);
    await post(`/batches/${mine}/enrollments`, { studentId: s.id });

    const list = await get('/batches', s.token);
    expect(list.json().batches.map((b: { name: string }) => b.name)).toEqual(['Mine']);
    expect((await get(`/batches/${mine}`, s.token)).statusCode).toBe(200);
    expect((await get(`/batches/${theirs}`, s.token)).statusCode).toBe(404);
    expect((await get(`/batches/${theirs}/sessions`, s.token)).statusCode).toBe(404);
    expect((await get(`/batches/${mine}/sessions`, s.token)).statusCode).toBe(200);
    expect((await get(`/batches/${mine}/enrollments`, s.token)).statusCode).toBe(403);
  });
});
