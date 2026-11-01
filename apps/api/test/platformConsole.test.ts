import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  approvedTeacher,
  bearer,
  createPlatformAdmin,
  registerTeacher,
  startApp,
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
    for (const url of ['/platform/dashboard', '/platform/activity', `/platform/institutes/${t.instituteId}`]) {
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
    expect((await call('GET', '/platform/institutes/00000000-0000-4000-8000-000000000000', admin)).statusCode).toBe(404);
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
    const mine = log.activity.filter((a: { instituteId: string }) => a.instituteId === t.instituteId);
    expect(mine.map((a: { action: string }) => a.action)).toContain('platform.payment');
    expect(mine[0].by).toBe('Root');
  });

  it('logs a custom price and a suspension', async () => {
    const t = await approvedTeacher(ctx, admin);
    expect((await call('PATCH', `/platform/institutes/${t.instituteId}/subscription`, admin, { customPriceOverride: 123400 })).statusCode).toBe(200);
    expect((await call('POST', `/platform/institutes/${t.instituteId}/suspend`, admin, {})).statusCode).toBe(200);
    const detail = (await call('GET', `/platform/institutes/${t.instituteId}`, admin)).json();
    expect(detail.institute).toMatchObject({ customPrice: 123400, monthlyPrice: 123400, status: 'suspended' });
    expect(detail.activity.map((a: { action: string }) => a.action)).toEqual(
      expect.arrayContaining(['platform.price', 'platform.suspend']),
    );
    const dash = (await call('GET', '/platform/dashboard', admin)).json();
    expect(dash.attention.find((a: { id: string }) => a.id === t.instituteId)).toMatchObject({ kind: 'suspended' });
  });
});

describe('platform analytics', () => {
  it('stays behind the platform sign-in and checks the range', async () => {
    const t = await approvedTeacher(ctx, admin);
    expect((await ctx.app.inject({ method: 'GET', url: '/api/v1/platform/analytics' })).statusCode).toBe(401);
    expect((await call('GET', '/platform/analytics', t.adminToken)).statusCode).toBe(403);
    expect((await call('GET', '/platform/analytics?range=7d', admin)).statusCode).toBe(400);
  });

  it('gives a monthly series sized to the range, ending this month', async () => {
    for (const [range, n] of [['30d', 3], ['3m', 6], ['12m', 12]] as const) {
      const res = (await call('GET', `/platform/analytics?range=${range}`, admin)).json();
      expect(res.range).toBe(range);
      expect(res.months).toHaveLength(n);
      expect(res.months.at(-1).month.slice(0, 7)).toBe(new Date().toISOString().slice(0, 7));
    }
  });

  it('counts money received and tuitions added in the range', async () => {
    const before = (await call('GET', '/platform/analytics?range=30d', admin)).json();
    const t = await approvedTeacher(ctx, admin);
    await ctx.db.platform.query(
      `INSERT INTO platform_invoice (institute_id, period, active_student_count, amount, status, due_date)
       VALUES ($1, date_trunc('month', current_date)::date, 5, 50000, 'due', current_date + 5)`,
      [t.instituteId],
    );
    const inv = await ctx.db.platform.query<{ id: string }>(
      'SELECT id FROM platform_invoice WHERE institute_id = $1',
      [t.instituteId],
    );
    expect(
      (await call('POST', `/platform/invoices/${inv.rows[0]!.id}/payments`, admin, { amount: 20000, method: 'upi' })).statusCode,
    ).toBe(201);

    const after = (await call('GET', '/platform/analytics?range=30d', admin)).json();
    expect(after.headline.revenue.value - before.headline.revenue.value).toBe(20000);
    expect(after.headline.tuitions.value - before.headline.tuitions.value).toBe(1);
    expect(after.headline.tuitions.added - before.headline.tuitions.added).toBe(1);
    const thisMonth = after.months.at(-1);
    expect(thisMonth.billed - before.months.at(-1).billed).toBe(50000);
    expect(thisMonth.received - before.months.at(-1).received).toBe(20000);
    expect(after.headline.collected.billed).toBeGreaterThanOrEqual(50000);
  });

  it('lists size buckets, the biggest tuitions, usage and quiet tuitions', async () => {
    const res = (await call('GET', '/platform/analytics', admin)).json();
    expect(res.bySize[0].label).toBe('No students');
    expect(res.bySize.length).toBeGreaterThan(1);
    expect(res.usage.totals).toEqual(
      expect.objectContaining({ classesHeld: expect.any(Number), attendanceMarks: expect.any(Number), paymentsRecorded: expect.any(Number) }),
    );
    expect(res.biggest.length).toBeLessThanOrEqual(5);
    expect(Array.isArray(res.inactive)).toBe(true);
    expect(res.inactiveAfterDays).toBe(30);
  });
});

describe('public plans', () => {
  it('lists the plans and prices without signing in', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/v1/public/plans' });
    expect(res.statusCode).toBe(200);
    const { plans } = res.json();
    expect(plans.length).toBeGreaterThan(0);
    expect(plans[0]).toEqual(
      expect.objectContaining({ plan: expect.any(String), maxStudents: expect.anything(), monthlyPrice: expect.anything() }),
    );
    expect(JSON.stringify(plans)).not.toMatch(/institute|email/i);
  });
});
