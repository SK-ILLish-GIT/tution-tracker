import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  currentSlabs,
  generatePlatformInvoices,
  pickSlab,
  suspendOverdueWorkspaces,
  validateSlabs,
} from '../src/billing.js';
import {
  addDays,
  approvedTeacher,
  bearer,
  createBatch,
  createPlatformAdmin,
  newStudent,
  platformAction,
  startApp,
  todayIst,
  type ApprovedTeacher,
  type TestCtx,
} from './helpers.js';

let ctx: TestCtx;
let admin: string;

beforeAll(async () => {
  ctx = await startApp();
  admin = (await createPlatformAdmin(ctx)).token;
  // These tests assume one plain set of slabs, whatever the launch plans are.
  await call('PUT', '/platform/slabs', admin, { slabs: DEFAULT_SLABS });
});
afterAll(() => ctx.close());

const call = (
  method: 'GET' | 'POST' | 'PUT' | 'PATCH',
  url: string,
  token: string,
  payload?: unknown,
) =>
  ctx.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: bearer(token),
    ...(payload === undefined ? {} : { payload: payload as object }),
  });

/** First day of the month `n` months from now, in the workspace's timezone: monthStart(0) is this month. */
function monthStart(n: number): string {
  const d = new Date(`${todayIst().slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
}

const DEFAULT_SLABS = [
  { minStudents: 1, maxStudents: 50, monthlyPrice: 49900 },
  { minStudents: 51, maxStudents: 100, monthlyPrice: 89900 },
  { minStudents: 101, maxStudents: 250, monthlyPrice: 199900 },
  { minStudents: 251, maxStudents: 500, monthlyPrice: 349900 },
  { minStudents: 501, maxStudents: 1000, monthlyPrice: 599900 },
  { minStudents: 1001, maxStudents: null, monthlyPrice: null },
];

/** Runs a test that changes the shared slabs, and always puts the launch slabs back. */
async function withSlabs<T>(slabs: object[], fn: () => Promise<T>): Promise<T> {
  try {
    const res = await call('PUT', '/platform/slabs', admin, { slabs });
    expect(res.statusCode).toBe(200);
    return await fn();
  } finally {
    await call('PUT', '/platform/slabs', admin, { slabs: DEFAULT_SLABS });
  }
}

async function teacherWithStudents(n: number, batchOverrides: Record<string, unknown> = {}) {
  const t = await approvedTeacher(ctx, admin);
  const batchId = (await createBatch(ctx, t.token, batchOverrides)).json().batch.id as string;
  const enrollments: { studentId: string; enrollmentId: string }[] = [];
  for (let i = 0; i < n; i++) {
    const s = await newStudent(ctx, t.slug);
    const res = await call('POST', `/batches/${batchId}/enrollments`, t.token, { studentId: s.id });
    enrollments.push({ studentId: s.id, enrollmentId: res.json().enrollment.id });
  }
  return { t, batchId, enrollments };
}

/** Bills the month after signup: the first full month. */
const billFirstMonth = (t: ApprovedTeacher) =>
  generatePlatformInvoices(ctx.db.platform, { asOf: monthStart(2), instituteId: t.instituteId });

const invoicesOf = async (t: ApprovedTeacher) =>
  (await call('GET', `/platform/invoices?instituteId=${t.instituteId}`, admin)).json().invoices as {
    id: string;
    period: string;
    activeStudents: number;
    amount: number;
    paid: number;
    remaining: number;
    status: string;
    dueDate: string;
    slab: {
      name: string;
      label: string;
      plan: string;
      maxTeachers: number | null;
      minStudents: number;
      maxStudents: number | null;
    } | null;
  }[];

describe('slabs', () => {
  it('puts each student count in exactly one slab, boundaries included', async () => {
    const slabs = await currentSlabs(ctx.db.platform);
    const at = (n: number) => pickSlab(slabs, n)?.minStudents;
    expect([1, 50].map(at)).toEqual([1, 1]);
    expect([51, 100].map(at)).toEqual([51, 51]);
    expect([101, 250].map(at)).toEqual([101, 101]);
    expect([251, 500].map(at)).toEqual([251, 251]);
    expect([501, 1000].map(at)).toEqual([501, 501]);
    expect([1001, 5000].map(at)).toEqual([1001, 1001]);
    expect(pickSlab(slabs, 1001)?.monthlyPrice).toBeNull(); // a custom quote
  });

  it('lets a plan stop short, since anything bigger is custom', () => {
    expect(
      validateSlabs([{ name: 'Solo', maxTeachers: 1, minStudents: 1, maxStudents: 10 }]),
    ).toBeNull();
  });

  it.each([
    [
      'a gap',
      [
        { minStudents: 1, maxStudents: 10 },
        { minStudents: 12, maxStudents: null },
      ],
      /no gap or overlap/,
    ],
    [
      'an overlap',
      [
        { minStudents: 1, maxStudents: 10 },
        { minStudents: 10, maxStudents: null },
      ],
      /no gap or overlap/,
    ],
    ['not starting at 1', [{ minStudents: 5, maxStudents: null }], /start at 1/],
    [
      'an open slab in the middle',
      [
        { minStudents: 1, maxStudents: null },
        { minStudents: 20, maxStudents: null },
      ],
      /only the last/i,
    ],
    ['an inverted slab', [{ minStudents: 10, maxStudents: 5 }], /start at 1|before it starts/],
  ])('rejects slabs with %s', (_name, slabs, message) => {
    expect(validateSlabs(slabs)).toMatch(message);
  });

  it('replaces the set but keeps old slabs so past invoices still show theirs', async () => {
    const { t } = await teacherWithStudents(2);
    await billFirstMonth(t);
    const before = (await invoicesOf(t))[0]!;
    expect(before.slab).toEqual({
      name: 'Standard',
      label: '',
      plan: 'Standard',
      maxTeachers: null,
      minStudents: 1,
      maxStudents: 50,
    });

    await withSlabs(
      [
        { minStudents: 1, maxStudents: 5, monthlyPrice: 10000 },
        { minStudents: 6, maxStudents: null, monthlyPrice: 20000 },
      ],
      async () => {
        const shown = (await call('GET', '/platform/slabs', admin)).json().slabs;
        expect(shown).toHaveLength(2);
        // The invoice already issued is unchanged and still points at the slab it was billed under.
        const after = (await invoicesOf(t))[0]!;
        expect(after).toMatchObject({ amount: 49900, slab: { minStudents: 1, maxStudents: 50 } });
      },
    );
    const { rows } = await ctx.db.platform.query(
      'SELECT count(*)::int AS n FROM billing_slab WHERE active_to IS NULL',
    );
    expect(rows[0].n).toBe(6);
  });

  it('refuses invalid slab sets through the API and leaves the current ones alone', async () => {
    const bad = await call('PUT', '/platform/slabs', admin, {
      slabs: [
        { minStudents: 1, maxStudents: 10, monthlyPrice: 100 },
        { minStudents: 20, maxStudents: null, monthlyPrice: 200 },
      ],
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error.code).toBe('INVALID_SLABS');
    expect((await call('GET', '/platform/slabs', admin)).json().slabs).toHaveLength(6);
  });
});

describe('monthly invoices', () => {
  it('bills the month that ended, in arrears, and waives the month the teacher signed up in', async () => {
    const { t } = await teacherWithStudents(3);

    // Still in the signup month's follow-on month: nothing has ended that is billable.
    const early = await generatePlatformInvoices(ctx.db.platform, {
      asOf: monthStart(1),
      instituteId: t.instituteId,
    });
    expect(early.created).toBe(0);

    const first = await billFirstMonth(t);
    expect(first.created).toBe(1);
    const [inv] = await invoicesOf(t);
    expect(inv).toMatchObject({
      period: monthStart(1),
      activeStudents: 3,
      amount: 49900,
      status: 'due',
      dueDate: addDays(monthStart(2), 7),
      slab: { minStudents: 1, maxStudents: 50 },
    });

    // The teacher is told.
    const notes = (await call('GET', '/notifications', t.token)).json().notifications;
    expect(notes.find((n: { type: string }) => n.type === 'platform.invoice')).toMatchObject({
      link: '/billing',
    });

    // Running it again changes nothing.
    expect((await billFirstMonth(t)).created).toBe(0);
    expect(await invoicesOf(t)).toHaveLength(1);
  });

  it('bills the peak number of students at once, counting a student in two batches once', async () => {
    const { t, batchId, enrollments } = await teacherWithStudents(3);
    const [a, b, c] = enrollments as [
      (typeof enrollments)[0],
      (typeof enrollments)[0],
      (typeof enrollments)[0],
    ];
    const second = (await createBatch(ctx, t.token, { name: 'Second' })).json().batch.id as string;
    await call('POST', `/batches/${second}/enrollments`, t.token, { studentId: a.studentId });

    const set = (id: string, joined: string, left: string | null) =>
      ctx.db.platform.query('UPDATE enrollment SET joined_on = $2, left_on = $3 WHERE id = $1', [
        id,
        joined,
        left,
      ]);
    // Days 1–9: A and C. Days 10–14: A only. From day 15: A and B. The most at once is 2.
    await set(a.enrollmentId, monthStart(0), null);
    await set(b.enrollmentId, addDays(monthStart(1), 14), null);
    await set(c.enrollmentId, monthStart(0), addDays(monthStart(1), 8));
    await ctx.db.platform.query('UPDATE enrollment SET joined_on = $2 WHERE batch_id = $1', [
      second,
      monthStart(0),
    ]);
    expect(batchId).toBeTruthy();

    await billFirstMonth(t);
    expect((await invoicesOf(t))[0]).toMatchObject({ activeStudents: 2, amount: 49900 });
  });

  it('does not bill for students left in an archived batch, or for a workspace with none', async () => {
    const { t, batchId } = await teacherWithStudents(2);
    await call('POST', `/batches/${batchId}/archive`, t.token);
    await billFirstMonth(t);
    expect(await invoicesOf(t)).toHaveLength(0);

    const empty = await approvedTeacher(ctx, admin);
    expect(
      (
        await generatePlatformInvoices(ctx.db.platform, {
          asOf: monthStart(2),
          instituteId: empty.instituteId,
        })
      ).created,
    ).toBe(0);
  });

  it('does not bill a workspace that has not been approved', async () => {
    const { t } = await teacherWithStudents(1);
    await platformAction(ctx, admin, t.instituteId, 'reject');
    expect((await billFirstMonth(t)).created).toBe(0);
  });

  it('uses a negotiated price instead of the slab price', async () => {
    const { t } = await teacherWithStudents(2);
    const set = await call('PATCH', `/platform/institutes/${t.instituteId}/subscription`, admin, {
      customPriceOverride: 150000,
    });
    expect(set.statusCode).toBe(200);
    await billFirstMonth(t);
    expect((await invoicesOf(t))[0]).toMatchObject({ amount: 150000, slab: { minStudents: 1 } });
  });

  it('holds back a custom-quote slab until the workspace has a price, then bills it', async () => {
    const { t } = await teacherWithStudents(2);
    await withSlabs([{ minStudents: 1, maxStudents: null, monthlyPrice: null }], async () => {
      const listed = (await call('GET', '/platform/institutes', admin)).json().institutes as {
        id: string;
        needsPrice: boolean;
      }[];
      expect(listed.find((i) => i.id === t.instituteId)?.needsPrice).toBe(true);

      const held = await billFirstMonth(t);
      expect(held.created).toBe(0);
      expect(held.needsPrice).toEqual([
        { instituteId: t.instituteId, period: monthStart(1), students: 2 },
      ]);

      await call('PATCH', `/platform/institutes/${t.instituteId}/subscription`, admin, {
        customPriceOverride: 70000,
      });
      expect((await billFirstMonth(t)).created).toBe(1);
      expect((await invoicesOf(t))[0]!.amount).toBe(70000);
    });
  });

  it('can be run from the console for any date', async () => {
    const { t } = await teacherWithStudents(1);
    const res = await call('POST', '/platform/billing/run', admin, { asOf: monthStart(2) });
    expect(res.statusCode).toBe(200);
    expect(res.json().invoicesCreated).toBeGreaterThanOrEqual(1);
    expect(await invoicesOf(t)).toHaveLength(1);
  });
});

describe('platform payments', () => {
  async function invoiceFor() {
    const { t } = await teacherWithStudents(2);
    await billFirstMonth(t);
    return { t, invoice: (await invoicesOf(t))[0]! };
  }
  const pay = (id: string, body: object) =>
    call('POST', `/platform/invoices/${id}/payments`, admin, body);

  it('tracks part payments until the invoice is cleared, and refuses overpaying', async () => {
    const { invoice } = await invoiceFor();
    const part = await pay(invoice.id, { amount: 20000, method: 'upi', reference: 'UPI-9' });
    expect(part.statusCode).toBe(201);
    expect(part.json().invoice).toMatchObject({ status: 'due', paid: 20000, remaining: 29900 });

    expect((await pay(invoice.id, { amount: 30000, method: 'bank' })).json().error.code).toBe(
      'AMOUNT_TOO_HIGH',
    );
    expect((await pay(invoice.id, { amount: 0, method: 'bank' })).statusCode).toBe(400);

    const rest = await pay(invoice.id, { amount: 29900, method: 'bank' });
    expect(rest.json().invoice).toMatchObject({ status: 'paid', paid: 49900, remaining: 0 });
    expect((await pay(invoice.id, { amount: 1, method: 'bank' })).json().error.code).toBe(
      'INVOICE_CLOSED',
    );

    const summary = (await call('GET', '/platform/billing/summary', admin)).json();
    expect(summary.collectedThisMonth).toBeGreaterThanOrEqual(49900);
  });

  it('voids an unpaid invoice once and never re-issues it', async () => {
    const { t, invoice } = await invoiceFor();
    expect(
      (await call('POST', `/platform/invoices/${invoice.id}/void`, admin, {})).statusCode,
    ).toBe(400);
    const res = await call('POST', `/platform/invoices/${invoice.id}/void`, admin, {
      reason: 'Billed in error',
    });
    expect(res.json().invoice).toMatchObject({ status: 'void', remaining: 0 });
    expect(
      (await call('POST', `/platform/invoices/${invoice.id}/void`, admin, { reason: 'x' })).json()
        .error.code,
    ).toBe('ALREADY_VOID');
    expect((await billFirstMonth(t)).created).toBe(0);
  });

  it('will not void an invoice that has money on it', async () => {
    const { invoice } = await invoiceFor();
    await pay(invoice.id, { amount: 100, method: 'cash' });
    const res = await call('POST', `/platform/invoices/${invoice.id}/void`, admin, { reason: 'x' });
    expect(res.json().error.code).toBe('HAS_PAYMENTS');
  });

  it('filters and pages the invoice list', async () => {
    const { t } = await invoiceFor();
    const all = (
      await call('GET', `/platform/invoices?instituteId=${t.instituteId}&pageSize=1`, admin)
    ).json();
    expect(all).toMatchObject({ total: 1, page: 1, pageSize: 1 });
    expect(
      (
        await call('GET', `/platform/invoices?instituteId=${t.instituteId}&status=paid`, admin)
      ).json().total,
    ).toBe(0);
    expect(
      (
        await call(
          'GET',
          `/platform/invoices?instituteId=${t.instituteId}&period=${monthStart(1).slice(0, 7)}`,
          admin,
        )
      ).json().total,
    ).toBe(1);
  });
});

describe('read-only after 30 days overdue', () => {
  async function overdueBy(days: number) {
    const { t } = await teacherWithStudents(2);
    await billFirstMonth(t);
    const inv = (await invoicesOf(t))[0]!;
    await ctx.db.platform.query(
      'UPDATE platform_invoice SET due_date = current_date - $2::int WHERE id = $1',
      [inv.id, days],
    );
    return { t, inv };
  }
  const writeProbe = (t: ApprovedTeacher) =>
    call('PATCH', '/me', t.token, { fullName: 'Still Here' });

  it('suspends once the invoice is more than 30 days past due, and a payment lifts it', async () => {
    const { t, inv } = await overdueBy(30);
    expect(await suspendOverdueWorkspaces(ctx.db.platform)).not.toContain(t.instituteId); // exactly 30 days is still allowed
    expect((await writeProbe(t)).statusCode).toBe(200);

    await ctx.db.platform.query(
      'UPDATE platform_invoice SET due_date = current_date - 31 WHERE id = $1',
      [inv.id],
    );
    expect(await suspendOverdueWorkspaces(ctx.db.platform)).toContain(t.instituteId);

    const blocked = await writeProbe(t);
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().error.code).toBe('INSTITUTE_READ_ONLY');
    const page = (await call('GET', '/institute/billing', t.adminToken)).json();
    expect(page.readOnly).toEqual({ reason: 'overdue' });
    expect(page.invoices[0]).toMatchObject({ status: 'due', overdue: true });
    const types = (await call('GET', '/notifications', t.token))
      .json()
      .notifications.map((n: { type: string }) => n.type);
    expect(types).toContain('platform.suspended');

    const paid = await call('POST', `/platform/invoices/${inv.id}/payments`, admin, {
      amount: inv.amount,
      method: 'bank',
    });
    expect(paid.json().workspaceRestored).toBe(true);
    expect((await writeProbe(t)).statusCode).toBe(200);
    expect((await call('GET', '/institute/billing', t.adminToken)).json().readOnly).toBeNull();
  });

  it('keeps a manual suspension after payment, until the super-admin lifts it', async () => {
    const { t, inv } = await overdueBy(40);
    await platformAction(ctx, admin, t.instituteId, 'suspend');
    expect((await call('GET', '/institute/billing', t.adminToken)).json().readOnly).toEqual({
      reason: 'manual',
    });

    const paid = await call('POST', `/platform/invoices/${inv.id}/payments`, admin, {
      amount: inv.amount,
      method: 'bank',
    });
    expect(paid.json().workspaceRestored).toBe(false);
    expect((await writeProbe(t)).statusCode).toBe(403);

    expect((await platformAction(ctx, admin, t.instituteId, 'reactivate')).statusCode).toBe(200);
    expect((await writeProbe(t)).statusCode).toBe(200);
  });

  it('lifts the suspension when the overdue invoice is voided', async () => {
    const { t, inv } = await overdueBy(45);
    await suspendOverdueWorkspaces(ctx.db.platform);
    expect((await writeProbe(t)).statusCode).toBe(403);
    await call('POST', `/platform/invoices/${inv.id}/void`, admin, { reason: 'Waived' });
    expect((await writeProbe(t)).statusCode).toBe(200);
  });
});

describe('the teacher billing page', () => {
  it('shows this month so far, the slab and the invoices, and only for the teacher', async () => {
    const { t } = await teacherWithStudents(3);
    const before = (await call('GET', '/institute/billing', t.adminToken)).json();
    expect(before.thisMonth).toMatchObject({
      activeStudents: 3,
      slab: { minStudents: 1, maxStudents: 50 },
      estimatedAmount: 49900,
      customPrice: null,
      billed: false, // the signup month is free
    });
    expect(before.billingStartsOn).toBe(monthStart(1));
    expect(before.invoices).toEqual([]);

    await billFirstMonth(t);
    const after = (await call('GET', '/institute/billing', t.adminToken)).json();
    expect(after.invoices).toEqual([
      expect.objectContaining({
        period: monthStart(1),
        activeStudents: 3,
        amount: 49900,
        status: 'due',
        overdue: false,
      }),
    ]);

    await call('PATCH', `/platform/institutes/${t.instituteId}/subscription`, admin, {
      customPriceOverride: 120000,
    });
    const priced = (await call('GET', '/institute/billing', t.adminToken)).json();
    expect(priced.thisMonth).toMatchObject({ customPrice: 120000, estimatedAmount: 120000 });

    const student = await newStudent(ctx, t.slug);
    expect((await call('GET', '/institute/billing', student.token)).statusCode).toBe(403);
  });

  it("never shows another workspace's invoices", async () => {
    const a = await teacherWithStudents(1);
    const b = await teacherWithStudents(1);
    await billFirstMonth(a.t);
    await billFirstMonth(b.t);
    const mine = (await call('GET', '/institute/billing', a.t.adminToken)).json().invoices;
    expect(mine).toHaveLength(1);
    const inv = (await invoicesOf(b.t))[0]!;
    const peek = await ctx.db.app.query('SELECT 1 FROM platform_invoice WHERE id = $1', [inv.id]);
    expect(peek.rowCount).toBe(0); // row-level security hides it from the application role
  });
});

describe('access', () => {
  it('keeps every billing action for the super-admin', async () => {
    const { t } = await teacherWithStudents(1);
    await billFirstMonth(t);
    const invoiceId = (await invoicesOf(t))[0]!.id;
    for (const [method, url, body] of [
      ['GET', '/platform/slabs', undefined],
      ['PUT', '/platform/slabs', { slabs: DEFAULT_SLABS }],
      ['GET', '/platform/invoices', undefined],
      ['GET', '/platform/billing/summary', undefined],
      ['POST', '/platform/billing/run', {}],
      ['POST', `/platform/invoices/${invoiceId}/payments`, { amount: 1, method: 'cash' }],
      ['POST', `/platform/invoices/${invoiceId}/void`, { reason: 'x' }],
      ['PATCH', `/platform/institutes/${t.instituteId}/subscription`, { customPriceOverride: 1 }],
    ] as const) {
      expect((await call(method, url, t.token, body)).statusCode).toBe(403);
      expect((await ctx.app.inject({ method, url: `/api/v1${url}` })).statusCode).toBe(401);
    }
  });
});

// Plans: named groups of size options with a teacher limit. Bigger than every plan is custom.
const PLANS = [
  { name: 'Solo', maxTeachers: 1, minStudents: 1, maxStudents: 25, monthlyPrice: 19900 },
  { name: 'Solo', maxTeachers: 1, minStudents: 26, maxStudents: 50, monthlyPrice: 29900 },
  { name: 'Team', maxTeachers: 5, minStudents: 1, maxStudents: 100, monthlyPrice: 59900 },
  { name: 'Team', maxTeachers: 5, minStudents: 101, maxStudents: 200, monthlyPrice: 89900 },
];

describe('plans', () => {
  it('picks the cheapest option that fits both the students and the teachers', async () => {
    await withSlabs(PLANS, async () => {
      const slabs = await currentSlabs(ctx.db.platform);
      const pick = (students: number, teachers: number) => {
        const s = pickSlab(slabs, students, teachers);
        return s ? `${s.name} ${s.maxStudents}` : null;
      };
      expect(pick(20, 1)).toBe('Solo 25');
      expect(pick(30, 1)).toBe('Solo 50');
      expect(pick(80, 1)).toBe('Team 100'); // too big for Solo, so it moves up
      expect(pick(120, 1)).toBe('Team 200');
      expect(pick(20, 3)).toBe('Team 100'); // more than one teacher is not Solo
      expect(pick(20, 6)).toBeNull(); // more teachers than any plan: custom
      expect(pick(250, 1)).toBeNull(); // more students than any plan: custom
    });
  });

  it('checks each plan on its own and keeps one teacher limit per plan', () => {
    expect(validateSlabs(PLANS)).toBeNull(); // two plans may each start at 1
    expect(
      validateSlabs([
        { name: 'Team', maxTeachers: 5, minStudents: 1, maxStudents: 10 },
        { name: 'Team', maxTeachers: 5, minStudents: 12, maxStudents: 20 },
      ]),
    ).toMatch(/Team: options must follow on/);
    expect(
      validateSlabs([
        { name: 'Team', maxTeachers: 5, minStudents: 1, maxStudents: 10 },
        { name: 'Team', maxTeachers: 3, minStudents: 11, maxStudents: 20 },
      ]),
    ).toMatch(/one teacher limit/);
  });

  it('bills a solo tuition on Solo and a tuition with another teacher on Team', async () => {
    await withSlabs(PLANS, async () => {
      const solo = await teacherWithStudents(3);
      const team = await teacherWithStudents(3);
      await ctx.db.platform.query(
        `INSERT INTO app_user (institute_id, role, email, password_hash, full_name)
         VALUES ($1, 'teacher', $2, 'x', 'Second Teacher')`,
        [team.t.instituteId, `second-${Date.now()}@example.com`],
      );
      await billFirstMonth(solo.t);
      await billFirstMonth(team.t);
      expect((await invoicesOf(solo.t))[0]).toMatchObject({
        amount: 19900,
        slab: { name: 'Solo', maxStudents: 25 },
      });
      expect((await invoicesOf(team.t))[0]).toMatchObject({
        amount: 59900,
        slab: { name: 'Team', maxStudents: 100 },
      });
    });
  });

  it('holds back a tuition bigger than every plan until it has a custom price, then bills that', async () => {
    const tiny = [
      { name: 'Solo', maxTeachers: 1, minStudents: 1, maxStudents: 2, monthlyPrice: 10000 },
    ];
    await withSlabs(tiny, async () => {
      const { t } = await teacherWithStudents(3);
      const listed = (await call('GET', '/platform/institutes', admin)).json().institutes as {
        id: string;
        needsPrice: boolean;
        slab: unknown;
      }[];
      expect(listed.find((i) => i.id === t.instituteId)).toMatchObject({
        needsPrice: true,
        slab: null,
      });
      const held = await billFirstMonth(t);
      expect(held.created).toBe(0);
      expect(held.needsPrice).toHaveLength(1);

      await call('PATCH', `/platform/institutes/${t.instituteId}/subscription`, admin, {
        customPriceOverride: 123400,
      });
      expect((await billFirstMonth(t)).created).toBe(1);
      expect((await invoicesOf(t))[0]).toMatchObject({ amount: 123400, slab: null });
    });
  });
});

// A tuition chooses one named plan; its limits then hold.
const NAMED = [
  {
    name: 'Solo',
    label: 'Basic',
    maxTeachers: 1,
    minStudents: 1,
    maxStudents: 2,
    monthlyPrice: 10000,
  },
  {
    name: 'Solo',
    label: 'Pro',
    maxTeachers: 1,
    minStudents: 3,
    maxStudents: 5,
    monthlyPrice: 20000,
  },
  {
    name: 'Team',
    label: 'Basic',
    maxTeachers: 5,
    minStudents: 1,
    maxStudents: 10,
    monthlyPrice: 30000,
  },
];

describe('choosing a plan', () => {
  it('releases archived seats for plan selection and enrollment without changing the monthly peak', async () => {
    await withSlabs(NAMED, async () => {
      const { t, batchId, enrollments } = await teacherWithStudents(3);
      await call('POST', `/batches/${batchId}/archive`, t.token);
      const view = (await call('GET', '/institute/billing', t.adminToken)).json();
      expect(view.usage.students).toBe(0);
      expect(view.thisMonth.activeStudents).toBe(3);
      const plan = await call('POST', '/institute/billing/plan', t.adminToken, {
        planName: 'Solo Basic',
      });
      expect(plan.statusCode).toBe(200);
      const next = (await createBatch(ctx, t.token, { name: 'Next term' })).json().batch.id;
      for (const { studentId } of enrollments.slice(0, 2)) {
        expect(
          (await call('POST', `/batches/${next}/enrollments`, t.token, { studentId })).statusCode,
        ).toBe(201);
      }
      const over = await call(
        'POST',
        `/enrollments/${enrollments[2]!.enrollmentId}/transfer`,
        t.token,
        { toBatchId: next },
      );
      expect(over.json().error.code).toBe('PLAN_LIMIT');
    });
  });

  it('shows each plan by name, and which ones fit today', async () => {
    await withSlabs(NAMED, async () => {
      const { t } = await teacherWithStudents(3);
      const res = (await call('GET', '/institute/billing', t.adminToken)).json();
      expect(res.chosenPlan).toBeNull();
      expect(res.usage).toEqual({ students: 3, teachers: 1 });
      expect(res.plans.map((p: { plan: string; fits: boolean }) => [p.plan, p.fits])).toEqual([
        ['Solo Basic', false],
        ['Solo Pro', true],
        ['Team Basic', true],
      ]);
    });
  });

  it('bills the plan the tuition chose, even when a cheaper one would fit', async () => {
    await withSlabs(NAMED, async () => {
      const { t } = await teacherWithStudents(2);
      const chose = await call('POST', '/institute/billing/plan', t.adminToken, {
        planName: 'Solo Pro',
      });
      expect(chose.statusCode).toBe(200);
      expect((await call('GET', '/institute/billing', t.adminToken)).json().chosenPlan).toBe(
        'Solo Pro',
      );
      await billFirstMonth(t);
      expect((await invoicesOf(t))[0]).toMatchObject({ amount: 20000, slab: { plan: 'Solo Pro' } });
    });
  });

  it('refuses a plan that is too small, an unknown plan, and anyone but the admin', async () => {
    await withSlabs(NAMED, async () => {
      const { t } = await teacherWithStudents(3);
      const small = await call('POST', '/institute/billing/plan', t.adminToken, {
        planName: 'Solo Basic',
      });
      expect(small.statusCode).toBe(409);
      expect(small.json().error.code).toBe('PLAN_TOO_SMALL');
      expect(
        (await call('POST', '/institute/billing/plan', t.adminToken, { planName: 'Nope' }))
          .statusCode,
      ).toBe(404);
      expect(
        (await call('POST', '/institute/billing/plan', t.token, { planName: 'Solo Pro' }))
          .statusCode,
      ).toBe(403);
    });
  });

  it('stops adding students or teachers past the chosen plan, and never before one is chosen', async () => {
    await withSlabs(NAMED, async () => {
      const { t, batchId } = await teacherWithStudents(2);
      // Nothing chosen yet: no limit.
      const extra = await newStudent(ctx, t.slug);
      expect(
        (await call('POST', `/batches/${batchId}/enrollments`, t.token, { studentId: extra.id }))
          .statusCode,
      ).toBe(201);
      expect(
        (await call('POST', '/institute/billing/plan', t.adminToken, { planName: 'Solo Pro' }))
          .statusCode,
      ).toBe(200);

      // 3 students now, Solo Pro allows 5.
      const s4 = await newStudent(ctx, t.slug);
      const s5 = await newStudent(ctx, t.slug);
      const s6 = await newStudent(ctx, t.slug);
      expect(
        (await call('POST', `/batches/${batchId}/enrollments`, t.token, { studentId: s4.id }))
          .statusCode,
      ).toBe(201);
      expect(
        (await call('POST', `/batches/${batchId}/enrollments`, t.token, { studentId: s5.id }))
          .statusCode,
      ).toBe(201);
      const over = await call('POST', `/batches/${batchId}/enrollments`, t.token, {
        studentId: s6.id,
      });
      expect(over.statusCode).toBe(409);
      expect(over.json().error).toMatchObject({ code: 'PLAN_LIMIT' });
      expect(over.json().error.message).toMatch(/Solo Pro plan allows 5 students/);

      // Solo allows one teacher, and the owner already teaches.
      const invite = await call('POST', '/teachers/invites', t.adminToken, {});
      expect(invite.statusCode).toBe(409);
      expect(invite.json().error.code).toBe('PLAN_LIMIT');
    });
  });

  it('lets the platform set or clear a tuition’s plan, and flags one that has outgrown it', async () => {
    await withSlabs(NAMED, async () => {
      const { t } = await teacherWithStudents(3);
      const row = async () =>
        (
          (await call('GET', '/platform/institutes', admin)).json().institutes as {
            id: string;
            planName: string | null;
            overLimit: boolean;
          }[]
        ).find((i) => i.id === t.instituteId)!;
      expect(
        (
          await call('PATCH', `/platform/institutes/${t.instituteId}/subscription`, admin, {
            planName: 'Nope',
          })
        ).statusCode,
      ).toBe(404);
      expect(
        (
          await call('PATCH', `/platform/institutes/${t.instituteId}/subscription`, admin, {
            planName: 'Solo Basic',
          })
        ).statusCode,
      ).toBe(200);
      expect(await row()).toMatchObject({ planName: 'Solo Basic', overLimit: true });
      expect(
        (
          await call('PATCH', `/platform/institutes/${t.instituteId}/subscription`, admin, {
            planName: null,
          })
        ).statusCode,
      ).toBe(200);
      expect(await row()).toMatchObject({ planName: null, overLimit: false });
    });
  });
});
