import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addDays,
  approvedTeacher,
  bearer,
  createBatch,
  createPlatformAdmin,
  newStudent,
  registerTeacher,
  startApp,
  todayIst,
  type TestCtx,
} from './helpers.js';

let ctx: TestCtx;
let admin: string;

beforeAll(async () => {
  ctx = await startApp();
  admin = (await createPlatformAdmin(ctx)).token;
});
afterAll(() => ctx.close());

const call = (method: 'GET' | 'POST' | 'PATCH', url: string, token: string, payload?: unknown) =>
  ctx.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: bearer(token),
    ...(payload === undefined ? {} : { payload: payload as object }),
  });

describe('platform console', () => {
  it('keeps every page behind the platform sign-in', async () => {
    const t = await approvedTeacher(ctx, admin);
    for (const url of [
      '/platform/dashboard',
      '/platform/activity',
      `/platform/institutes/${t.instituteId}`,
    ]) {
      expect((await ctx.app.inject({ method: 'GET', url: `/api/v1${url}` })).statusCode).toBe(401);
      // A tuition's own admin is not a platform admin.
      expect((await call('GET', url, t.adminToken)).statusCode).toBe(403);
    }
  });

  it('shows a new tuition as waiting, with its owner', async () => {
    const t = await registerTeacher(ctx);
    const res = await call('GET', '/platform/dashboard', admin);
    expect(res.statusCode).toBe(200);
    const row = res.json().pending.find((p: { id: string }) => p.id === t.instituteId);
    expect(row).toMatchObject({ slug: t.slug, ownerEmail: t.email });
  });

  it('describes one tuition: owner, size, price and bills', async () => {
    const t = await approvedTeacher(ctx, admin);
    const res = await call('GET', `/platform/institutes/${t.instituteId}`, admin);
    expect(res.statusCode).toBe(200);
    const { institute, invoices, activity } = res.json();
    expect(institute).toMatchObject({
      id: t.instituteId,
      slug: t.slug,
      ownerEmail: t.email,
      approvalStatus: 'approved',
      owes: 0,
    });
    expect(invoices).toEqual([]);
    // Approving it is the first thing in its log.
    expect(activity[0].action).toBe('platform.approve');
    expect(
      (await call('GET', '/platform/institutes/00000000-0000-4000-8000-000000000000', admin))
        .statusCode,
    ).toBe(404);
  });

  it('flags an overdue bill and clears it once paid, and logs what was done', async () => {
    const t = await approvedTeacher(ctx, admin);
    await ctx.db.platform.query(
      `INSERT INTO platform_invoice (institute_id, period, active_student_count, amount, status, due_date)
       VALUES ($1, date_trunc('month', current_date - 40)::date, 12, 49900, 'due', current_date - 12)`,
      [t.instituteId],
    );
    let dash = (await call('GET', '/platform/dashboard', admin)).json();
    const flagged = dash.attention.find((a: { id: string }) => a.id === t.instituteId);
    expect(flagged).toMatchObject({ kind: 'overdue', days: 12 });
    expect(dash.totals.overdueAmount).toBeGreaterThanOrEqual(49900);

    const detail = (await call('GET', `/platform/institutes/${t.instituteId}`, admin)).json();
    expect(detail.institute).toMatchObject({ owes: 49900, overdueDays: 12 });
    const invoiceId = detail.invoices[0].id as string;

    const paid = await call('POST', `/platform/invoices/${invoiceId}/payments`, admin, {
      amount: 49900,
      method: 'upi',
    });
    expect(paid.statusCode).toBe(201);
    dash = (await call('GET', '/platform/dashboard', admin)).json();
    expect(dash.attention.some((a: { id: string }) => a.id === t.instituteId)).toBe(false);

    const log = (await call('GET', '/platform/activity', admin)).json();
    const mine = log.activity.filter(
      (a: { instituteId: string }) => a.instituteId === t.instituteId,
    );
    expect(mine.map((a: { action: string }) => a.action)).toContain('platform.payment');
    expect(mine[0].by).toBe('Root');
  });

  it('logs a custom price and a suspension', async () => {
    const t = await approvedTeacher(ctx, admin);
    expect(
      (
        await call('PATCH', `/platform/institutes/${t.instituteId}/subscription`, admin, {
          customPriceOverride: 123400,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await call('POST', `/platform/institutes/${t.instituteId}/suspend`, admin, {})).statusCode,
    ).toBe(200);
    const detail = (await call('GET', `/platform/institutes/${t.instituteId}`, admin)).json();
    expect(detail.institute).toMatchObject({
      customPrice: 123400,
      monthlyPrice: 123400,
      status: 'suspended',
    });
    expect(detail.activity.map((a: { action: string }) => a.action)).toEqual(
      expect.arrayContaining(['platform.price', 'platform.suspend']),
    );
    const dash = (await call('GET', '/platform/dashboard', admin)).json();
    expect(dash.attention.find((a: { id: string }) => a.id === t.instituteId)).toMatchObject({
      kind: 'suspended',
    });
  });
});

describe('platform analytics', () => {
  it('stays behind the platform sign-in and checks the range', async () => {
    const t = await approvedTeacher(ctx, admin);
    expect(
      (await ctx.app.inject({ method: 'GET', url: '/api/v1/platform/analytics' })).statusCode,
    ).toBe(401);
    expect((await call('GET', '/platform/analytics', t.adminToken)).statusCode).toBe(403);
    for (const query of [
      'range=7d',
      'from=2024-01-01',
      'to=2024-01-01',
      'from=2024-02-30&to=2024-03-01',
      'from=2024-03-01&to=2024-02-29',
      `from=${todayIst()}&to=${addDays(todayIst(), 1)}`,
      'from=2019-01-01&to=2024-01-01',
      'instituteId=invalid',
    ]) {
      expect((await call('GET', `/platform/analytics?${query}`, admin)).statusCode, query).toBe(
        400,
      );
    }
    const pending = await registerTeacher(ctx);
    expect(
      (await call('GET', `/platform/analytics?instituteId=${pending.instituteId}`, admin))
        .statusCode,
    ).toBe(404);
  });

  it('defaults to all tuitions through today and supports a single calendar day', async () => {
    const res = (await call('GET', '/platform/analytics', admin)).json();
    expect(res).toMatchObject({ to: todayIst(), instituteId: null });
    expect(res.months).toHaveLength(12);
    const day = (
      await call('GET', '/platform/analytics?from=2024-03-01&to=2024-03-01', admin)
    ).json();
    expect(day.months).toHaveLength(1);
    expect(day.previous).toEqual({ from: '2024-02-29', to: '2024-02-29' });
  });

  it('counts money received and tuitions added in the range', async () => {
    const url = `/platform/analytics?from=${todayIst()}&to=${todayIst()}`;
    const before = (await call('GET', url, admin)).json();
    const t = await approvedTeacher(ctx, admin);
    await ctx.db.platform.query(
      `INSERT INTO platform_invoice (institute_id, period, active_student_count, amount, status, due_date)
       VALUES ($1, date_trunc('month', current_date)::date, 5, 50000, 'due', current_date)`,
      [t.instituteId],
    );
    const inv = await ctx.db.platform.query<{ id: string }>(
      'SELECT id FROM platform_invoice WHERE institute_id = $1',
      [t.instituteId],
    );
    expect(
      (
        await call('POST', `/platform/invoices/${inv.rows[0]!.id}/payments`, admin, {
          amount: 20000,
          method: 'upi',
        })
      ).statusCode,
    ).toBe(201);

    const after = (await call('GET', url, admin)).json();
    expect(after.headline.revenue.value - before.headline.revenue.value).toBe(20000);
    expect(after.headline.tuitions.value - before.headline.tuitions.value).toBe(1);
    expect(after.headline.tuitions.added - before.headline.tuitions.added).toBe(1);
    expect(after.months[0].received - before.months[0].received).toBe(20000);
    expect(after.headline.collected.billed - before.headline.collected.billed).toBe(50000);
  });

  it('scopes partial months, collections and the comparison period to one tuition', async () => {
    const first = await approvedTeacher(ctx, admin);
    const other = await approvedTeacher(ctx, admin);
    for (const { instituteId } of [first, other]) {
      await ctx.db.platform.query("UPDATE institute SET created_at = '2024-01-01' WHERE id = $1", [
        instituteId,
      ]);
      await ctx.db.platform.query(
        `WITH bill AS (
           INSERT INTO platform_invoice (institute_id, period, active_student_count, amount, due_date)
           VALUES ($1, '2024-03-01', 5, 10000, '2024-03-01') RETURNING id
         )
         INSERT INTO platform_payment (platform_invoice_id, received_on, amount, method)
         SELECT bill.id, d::date, amount, 'cash' FROM bill CROSS JOIN
           (VALUES ('2024-02-28', 1000), ('2024-02-29', 2000), ('2024-03-01', 3000), ('2024-03-02', 4000)) p(d, amount)`,
        [instituteId],
      );
    }
    const path = '/platform/analytics?from=2024-02-29&to=2024-03-01';
    const res = (await call('GET', `${path}&instituteId=${first.instituteId}`, admin)).json();
    expect(res.previous).toEqual({ from: '2024-02-27', to: '2024-02-28' });
    expect(res.headline.revenue).toEqual({ value: 5000, previous: 1000 });
    expect(res.headline.collected).toEqual({ billed: 10000, collected: 6000, share: 60 });
    expect(res.headline.tuitions.value).toBe(1);
    expect(res.months).toMatchObject([
      { month: '2024-02-01', billed: 0, received: 2000 },
      { month: '2024-03-01', billed: 10000, received: 3000 },
    ]);
    expect(res.inactive).toMatchObject([{ id: first.instituteId }]);
    expect(res.bySize[0].count).toBe(1);
    expect((await call('GET', path, admin)).json().headline.revenue.value).toBe(10000);
  });

  it('includes both IST date boundaries, excludes the next midnight and uses historical enrollment', async () => {
    const t = await approvedTeacher(ctx, admin);
    const student = await newStudent(ctx, t.slug);
    const batch = (await createBatch(ctx, t.token, { schedule: [] })).json().batch;
    const db = ctx.db.platform;
    await db.query("UPDATE institute SET created_at = '2024-01-01' WHERE id = $1", [t.instituteId]);
    await db.query(
      `INSERT INTO enrollment (institute_id, batch_id, student_id, joined_on, left_on, status)
       VALUES ($1, $2, $3, '2024-03-01', '2024-03-02', 'withdrawn')`,
      [t.instituteId, batch.id, student.id],
    );
    await db.query(
      `WITH classes AS (
         INSERT INTO session (institute_id, batch_id, starts_at, ends_at, status)
         SELECT $1, $2, ts, ts + interval '1 hour', 'held' FROM unnest(ARRAY[
           '2024-02-29 18:29:59Z', '2024-02-29 18:30Z', '2024-03-01 18:29:59Z', '2024-03-01 18:30Z'
         ]::timestamptz[]) ts RETURNING id, starts_at
       )
       INSERT INTO attendance (institute_id, session_id, enrollment_id, status, source, confirmed, marked_at)
       SELECT $1, c.id, e.id, 'present', 'teacher', true, c.starts_at
       FROM classes c CROSS JOIN enrollment e WHERE e.batch_id = $2`,
      [t.instituteId, batch.id],
    );
    const path = `/platform/analytics?instituteId=${t.instituteId}&from=2024-03-01&to=2024-03-01`;
    const result = (await call('GET', path, admin)).json();
    expect(result.usage.totals).toEqual({
      classesHeld: 2,
      attendanceMarks: 2,
      paymentsRecorded: 0,
    });
    expect(result.usage.perTuition).toMatchObject([{ id: t.instituteId, marks: 2 }]);
    expect(result.inactive).toEqual([]);
    expect(result.biggest).toMatchObject([{ id: t.instituteId, students: 1 }]);
    expect(result.headline.students).toEqual({ value: 1, atStart: 0 });
    expect(result.months[0].students).toBe(1);
  });

  it('lists size buckets, the biggest tuitions, usage and quiet tuitions', async () => {
    const res = (await call('GET', '/platform/analytics', admin)).json();
    expect(res.bySize[0].label).toBe('No students');
    expect(res.bySize.length).toBeGreaterThan(1);
    expect(res.usage.totals).toEqual(
      expect.objectContaining({
        classesHeld: expect.any(Number),
        attendanceMarks: expect.any(Number),
        paymentsRecorded: expect.any(Number),
      }),
    );
    expect(res.biggest.length).toBeLessThanOrEqual(5);
    expect(Array.isArray(res.inactive)).toBe(true);
  });
});

describe('public plans', () => {
  it('lists the plans and prices without signing in', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/v1/public/plans' });
    expect(res.statusCode).toBe(200);
    const { plans } = res.json();
    expect(plans.length).toBeGreaterThan(0);
    expect(plans[0]).toEqual(
      expect.objectContaining({
        plan: expect.any(String),
        maxStudents: expect.anything(),
        monthlyPrice: expect.anything(),
      }),
    );
    expect(JSON.stringify(plans)).not.toMatch(/institute|email/i);
  });
});
