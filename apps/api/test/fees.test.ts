import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyCredits, generateInvoices } from '../src/fees.js';
import { withTenant } from '../src/db/pool.js';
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
let adminToken: string;
let teacher: ApprovedTeacher;

beforeAll(async () => {
  ctx = await startApp();
  adminToken = (await createPlatformAdmin(ctx)).token;
  teacher = await approvedTeacher(ctx, adminToken);
});
afterAll(() => ctx.close());

const call = (method: 'GET' | 'POST', url: string, token: string, payload?: unknown) =>
  ctx.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: bearer(token),
    ...(payload === undefined ? {} : { payload: payload as object }),
  });

const thisMonth = todayIst().slice(0, 7);
const expectedDue = todayIst() > `${thisMonth}-05` ? todayIst() : `${thisMonth}-05`;
const nextMonthStart = (() => {
  const d = new Date(`${thisMonth}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1);
  return d.toISOString().slice(0, 10);
})();

interface Invoice {
  id: string;
  kind: string;
  period: string | null;
  amountDue: number;
  paid: number;
  remaining: number;
  dueDate: string;
  status: string;
  overdue: boolean;
  pendingClaim: { id: string; claimedAmount: number } | null;
  lastRejection: { reason: string } | null;
  payments: { id: string; amount: number; method: string; receiptNo: string }[];
}

async function setup(
  opts: { monthlyFee?: number; admissionFee?: number; enroll?: object; t?: ApprovedTeacher } = {},
) {
  const t = opts.t ?? teacher;
  const batchId = (
    await createBatch(ctx, t.token, {
      monthlyFee: opts.monthlyFee ?? 100000,
      admissionFee: opts.admissionFee,
    })
  ).json().batch.id as string;
  const student = await newStudent(ctx, t.slug);
  const res = await call('POST', `/batches/${batchId}/enrollments`, t.token, {
    studentId: student.id,
    ...opts.enroll,
  });
  return { batchId, student, enrollmentId: res.json().enrollment.id as string, t };
}

const mine = async (token: string) => {
  const body = (await call('GET', '/me/invoices', token)).json();
  return { invoices: body.invoices as Invoice[], summary: body.summary };
};

const claim = (token: string, invoiceId: string, over: object = {}) =>
  call('POST', `/invoices/${invoiceId}/claims`, token, {
    amount: 100000,
    method: 'upi',
    reference: 'UPI-123',
    paidOn: todayIst(),
    ...over,
  });

describe('invoice browsing', () => {
  it('uses the tuition day for both payment claims and payments recorded by staff', async () => {
    const t = await approvedTeacher(ctx, adminToken);
    const { student } = await setup({ t });
    const [invoice] = (await mine(student.token)).invoices;
    // These two zones always have different calendar dates at the same instant.
    const west = 'Pacific/Pago_Pago';
    const east = 'Pacific/Kiritimati';
    const localDay = (timeZone: string) => new Date().toLocaleDateString('sv-SE', { timeZone });
    await ctx.db.platform.query('UPDATE institute SET timezone = $1 WHERE id = $2', [
      west,
      t.instituteId,
    ]);
    const tomorrow = addDays(localDay(west), 1);
    const pending = await claim(student.token, invoice!.id, { paidOn: tomorrow });
    expect(pending.json().error.code).toBe('FUTURE_DATE');
    const record = () =>
      call('POST', `/invoices/${invoice!.id}/payments`, t.token, {
        amount: 100000,
        method: 'cash',
        receivedOn: tomorrow,
      });
    expect((await record()).json().error.code).toBe('FUTURE_DATE');
    await ctx.db.platform.query('UPDATE institute SET timezone = $1 WHERE id = $2', [
      east,
      t.instituteId,
    ]);
    expect((await record()).statusCode).toBe(201);
  });

  it('searches across pages, breaks ties by id and counts days in the tuition timezone', async () => {
    const { batchId, student, enrollmentId } = await setup({ admissionFee: 5000 });
    await ctx.db.platform.query('UPDATE batch SET name = $1 WHERE id = $2', [
      'Algebra 100%',
      batchId,
    ]);
    await ctx.db.platform.query('UPDATE app_user SET full_name = $1 WHERE id = $2', [
      'Rina Sample',
      student.id,
    ]);
    await ctx.db.platform.query(
      'UPDATE invoice SET due_date = $1::date - 1 WHERE enrollment_id = $2',
      [todayIst(), enrollmentId],
    );
    const first = (await call('GET', '/invoices?q=rINA%20sample&pageSize=1', teacher.token)).json();
    const second = (
      await call('GET', '/invoices?q=100%25&pageSize=1&page=2', teacher.token)
    ).json();
    expect(first.total).toBe(2);
    expect(second.total).toBe(2);
    expect(first.invoices[0].id).not.toBe(second.invoices[0].id);
    expect(first.invoices[0]).toMatchObject({ overdue: true, daysUntilDue: -1 });
    const paid = await call('GET', '/invoices?q=algebra&status=paid', teacher.token);
    expect(paid.json().total).toBe(0);
    const open = await call('GET', `/invoices?status=open&studentId=${student.id}`, teacher.token);
    expect(open.json().total).toBe(2);
  });
});

describe('issuing invoices', () => {
  it("issues this month's invoice when a student is enrolled, due on the 5th", async () => {
    const { student } = await setup();
    const { invoices } = await mine(student.token);
    expect(invoices).toHaveLength(1);
    expect(invoices[0]).toMatchObject({
      kind: 'monthly',
      period: `${thisMonth}-01`,
      amountDue: 100000,
      paid: 0,
      remaining: 100000,
      // The 5th, unless the student joined after it: then it is due the day they join.
      dueDate: expectedDue,
      status: 'due',
    });
  });

  it('bills the discounted fee and keeps it when the batch fee changes later', async () => {
    const { student, batchId } = await setup({ enroll: { discountAmount: 20000 } });
    expect((await mine(student.token)).invoices[0]!.amountDue).toBe(80000);
    await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/batches/${batchId}`,
      headers: bearer(teacher.token),
      payload: { monthlyFee: 500000 },
    });
    expect((await mine(student.token)).invoices[0]!.amountDue).toBe(80000);
  });

  it('adds a one-time admission invoice', async () => {
    const { student } = await setup({ admissionFee: 50000 });
    const { invoices } = await mine(student.token);
    expect(invoices.map((i) => i.kind).sort()).toEqual(['admission', 'monthly']);
    expect(invoices.find((i) => i.kind === 'admission')).toMatchObject({
      amountDue: 50000,
      period: null,
    });
  });

  it('issues nothing for a free batch', async () => {
    const { student } = await setup({ monthlyFee: 0 });
    expect((await mine(student.token)).invoices).toHaveLength(0);
  });

  it('is idempotent and never bills a withdrawn enrollment', async () => {
    const { student, enrollmentId } = await setup();
    expect(await generateInvoices(ctx.db.platform)).toBe(0);
    await call('POST', `/enrollments/${enrollmentId}/withdraw`, teacher.token, {});
    await ctx.db.platform.query('DELETE FROM invoice WHERE enrollment_id = $1', [enrollmentId]);
    expect(await generateInvoices(ctx.db.platform)).toBe(0);
    expect((await mine(student.token)).invoices).toHaveLength(0);
  });

  it('does not bill twice when a student is re-enrolled in the same month', async () => {
    const { student, batchId, enrollmentId } = await setup({ admissionFee: 30000 });
    await call('POST', `/enrollments/${enrollmentId}/withdraw`, teacher.token, {});
    await call('POST', `/batches/${batchId}/enrollments`, teacher.token, { studentId: student.id });
    const { invoices } = await mine(student.token);
    expect(invoices.filter((i) => i.kind === 'monthly')).toHaveLength(1);
    expect(invoices.filter((i) => i.kind === 'admission')).toHaveLength(1);
  });

  it("keeps a transferred student on the old batch's invoice this month and moves their credit", async () => {
    const { student, enrollmentId } = await setup({ admissionFee: 10000 });
    await ctx.db.platform.query('UPDATE enrollment SET credit_balance = 7000 WHERE id = $1', [
      enrollmentId,
    ]);
    const to = (
      await createBatch(ctx, teacher.token, { name: 'Target', admissionFee: 99999 })
    ).json().batch.id as string;
    const res = await call('POST', `/enrollments/${enrollmentId}/transfer`, teacher.token, {
      toBatchId: to,
    });
    expect(res.statusCode).toBe(201);

    const { invoices } = await mine(student.token);
    expect(invoices).toHaveLength(2); // the old batch's monthly and admission invoices only
    const { rows } = await ctx.db.platform.query(
      'SELECT first_invoice_period::text AS p, credit_balance FROM enrollment WHERE id = $1',
      [res.json().enrollment.id],
    );
    expect(rows[0]).toMatchObject({ p: nextMonthStart, credit_balance: 7000 });
  });
});

describe('payment requests and approval', () => {
  it('walks a request through pending, rejection, resubmission and acceptance', async () => {
    const { student } = await setup();
    const inv = (await mine(student.token)).invoices[0]!;

    const first = await claim(student.token, inv.id);
    expect(first.statusCode).toBe(201);
    expect((await mine(student.token)).invoices[0]).toMatchObject({ status: 'pending_approval' });
    expect((await claim(student.token, inv.id)).json().error.code).toBe('CLAIM_PENDING');

    // The student can take it back, which returns the invoice to due.
    expect(
      (await call('POST', `/claims/${first.json().claim.id}/withdraw`, student.token)).statusCode,
    ).toBe(200);
    expect((await mine(student.token)).invoices[0]!.status).toBe('due');

    const second = (await claim(student.token, inv.id)).json().claim.id as string;
    const queue = (await call('GET', '/claims', teacher.token)).json().claims;
    expect(queue.find((c: { id: string }) => c.id === second)).toMatchObject({
      status: 'pending',
      claimedAmount: 100000,
      invoice: { remaining: 100000 },
    });

    const noReason = await call('POST', `/claims/${second}/reject`, teacher.token, {});
    expect(noReason.statusCode).toBe(400);
    await call('POST', `/claims/${second}/reject`, teacher.token, { reason: 'Not in my account' });
    const afterReject = (await mine(student.token)).invoices[0]!;
    expect(afterReject.status).toBe('due');
    expect(afterReject.lastRejection?.reason).toBe('Not in my account');

    const third = (await claim(student.token, inv.id)).json().claim.id as string;
    const accepted = await call('POST', `/claims/${third}/accept`, teacher.token, {});
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json().invoice).toMatchObject({ status: 'paid', remaining: 0 });
    expect(accepted.json().payments[0].receiptNo).toMatch(/^RC-[A-Z2-9]{4}-[A-Z2-9]{4}$/);

    const done = (await mine(student.token)).invoices[0]!;
    expect(done).toMatchObject({ status: 'paid', paid: 100000 });
    expect(done.payments).toHaveLength(1);

    expect(
      (await call('POST', `/claims/${third}/accept`, teacher.token, {})).json().error.code,
    ).toBe('ALREADY_DECIDED');
    expect((await claim(student.token, inv.id)).json().error.code).toBe('INVOICE_CLOSED');
  });

  it('records the amount the teacher actually received, leaving the rest due', async () => {
    const { student } = await setup();
    const inv = (await mine(student.token)).invoices[0]!;
    const id = (await claim(student.token, inv.id)).json().claim.id as string;
    const res = await call('POST', `/claims/${id}/accept`, teacher.token, { amount: 60000 });
    expect(res.json().invoice).toMatchObject({
      status: 'partially_paid',
      paid: 60000,
      remaining: 40000,
    });

    const queue = (await call('GET', '/claims?status=accepted', teacher.token)).json().claims;
    expect(queue.find((c: { id: string }) => c.id === id)).toMatchObject({
      claimedAmount: 100000,
      acceptedAmount: 60000,
    });

    const rest = await call('POST', `/invoices/${inv.id}/payments`, teacher.token, {
      amount: 40000,
      method: 'cash',
    });
    expect(rest.statusCode).toBe(201);
    expect(rest.json().invoice.status).toBe('paid');
  });

  it('applies an overpayment to older unpaid invoices first', async () => {
    const { student } = await setup({ admissionFee: 50000 });
    const monthly = (await mine(student.token)).invoices.find((i) => i.kind === 'monthly')!;
    const id = (await claim(student.token, monthly.id, { amount: 150000 })).json().claim
      .id as string;
    const res = await call('POST', `/claims/${id}/accept`, teacher.token, {});
    expect(res.json().payments).toHaveLength(2);
    expect(res.json().creditAdded).toBe(0);
    const { invoices, summary } = await mine(student.token);
    expect(invoices.every((i) => i.status === 'paid')).toBe(true);
    expect(summary.outstanding).toBe(0);
  });

  it('keeps an advance payment as credit and spends it on the next invoice', async () => {
    const { student, enrollmentId } = await setup();
    const inv = (await mine(student.token)).invoices[0]!;
    const id = (await claim(student.token, inv.id, { amount: 250000 })).json().claim.id as string;
    const res = await call('POST', `/claims/${id}/accept`, teacher.token, {});
    expect(res.json().creditAdded).toBe(150000);
    expect((await mine(student.token)).summary.credit).toBe(150000);

    // Next month's invoice arrives (as the monthly job would issue it).
    await ctx.db.platform.query(
      `INSERT INTO invoice (institute_id, enrollment_id, kind, period, amount_due, due_date)
       SELECT institute_id, id, 'monthly', $2::date, 100000, $2::date + 4 FROM enrollment WHERE id = $1`,
      [enrollmentId, nextMonthStart],
    );
    expect(await applyCredits(ctx.db.platform)).toBeGreaterThanOrEqual(100000);
    const after = await mine(student.token);
    const next = after.invoices.find((i) => i.period === nextMonthStart)!;
    expect(next).toMatchObject({ status: 'paid', paid: 100000 });
    expect(next.payments[0]!.method).toBe('credit');
    expect(after.summary.credit).toBe(50000);
  });

  it('lets the teacher record a payment made in person, once', async () => {
    const { student } = await setup();
    const inv = (await mine(student.token)).invoices[0]!;
    const res = await call('POST', `/invoices/${inv.id}/payments`, teacher.token, {
      amount: 100000,
      method: 'cash',
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().invoice.status).toBe('paid');
    const again = await call('POST', `/invoices/${inv.id}/payments`, teacher.token, {
      amount: 1,
      method: 'cash',
    });
    expect(again.json().error.code).toBe('INVOICE_CLOSED');
  });

  it.each([
    ['a zero amount', { amount: 0 }],
    ['an unknown method', { method: 'bitcoin' }],
    ['a future date', { paidOn: '2999-01-01' }],
    ['a malformed date', { paidOn: 'yesterday' }],
  ])('rejects %s', async (_name, override) => {
    const { student } = await setup();
    const inv = (await mine(student.token)).invoices[0]!;
    expect((await claim(student.token, inv.id, override)).statusCode).toBe(400);
  });
});

describe('voiding an invoice', () => {
  it('cancels an unpaid invoice and closes its pending request', async () => {
    const { student } = await setup();
    const inv = (await mine(student.token)).invoices[0]!;
    await claim(student.token, inv.id);

    expect((await call('POST', `/invoices/${inv.id}/void`, teacher.token, {})).statusCode).toBe(
      400,
    );
    const res = await call('POST', `/invoices/${inv.id}/void`, teacher.token, {
      reason: 'Left the batch',
    });
    expect(res.json().invoice).toMatchObject({ status: 'void', remaining: 0 });
    expect(
      (await call('GET', '/claims', teacher.token))
        .json()
        .claims.some((c: { invoiceId: string }) => c.invoiceId === inv.id),
    ).toBe(false);
    expect((await claim(student.token, inv.id)).json().error.code).toBe('INVOICE_CLOSED');
    expect((await mine(student.token)).summary.outstanding).toBe(0);
  });

  it('refuses once money has been recorded', async () => {
    const { student } = await setup();
    const inv = (await mine(student.token)).invoices[0]!;
    await call('POST', `/invoices/${inv.id}/payments`, teacher.token, {
      amount: 5000,
      method: 'cash',
    });
    const res = await call('POST', `/invoices/${inv.id}/void`, teacher.token, { reason: 'oops' });
    expect(res.json().error.code).toBe('HAS_PAYMENTS');
  });
});

describe('receipts', () => {
  it('lets the payer and the teacher see a receipt, and nobody else', async () => {
    const { student } = await setup();
    const inv = (await mine(student.token)).invoices[0]!;
    const paid = await call('POST', `/invoices/${inv.id}/payments`, teacher.token, {
      amount: 100000,
      method: 'upi',
      reference: 'REF9',
    });
    const paymentId = (await mine(student.token)).invoices[0]!.payments[0]!.id;
    expect(paid.statusCode).toBe(201);

    const own = await call('GET', `/payments/${paymentId}/receipt`, student.token);
    expect(own.json()).toMatchObject({
      amount: 100000,
      method: 'upi',
      reference: 'REF9',
      for: `Fee for ${new Date(`${thisMonth}-01T00:00:00Z`).toLocaleDateString('en-IN', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      })}`,
      institute: { name: expect.stringContaining('Classes') },
    });
    expect(own.json().receiptNo).toMatch(/^RC-/);
    expect((await call('GET', `/payments/${paymentId}/receipt`, teacher.token)).statusCode).toBe(
      200,
    );

    const stranger = await newStudent(ctx, teacher.slug);
    expect((await call('GET', `/payments/${paymentId}/receipt`, stranger.token)).statusCode).toBe(
      404,
    );
  });
});

describe('access control', () => {
  it("keeps one student's invoices from another", async () => {
    const a = await setup();
    const b = await newStudent(ctx, teacher.slug);
    const invoiceId = (await mine(a.student.token)).invoices[0]!.id;
    expect((await claim(b.token, invoiceId)).statusCode).toBe(404);
    expect((await mine(b.token)).invoices).toHaveLength(0);
    const pending = (await claim(a.student.token, invoiceId)).json().claim.id as string;
    expect((await call('POST', `/claims/${pending}/withdraw`, b.token)).statusCode).toBe(404);
  });

  it('keeps students off teacher routes, and teachers off the student ones', async () => {
    const { student } = await setup();
    const invoiceId = (await mine(student.token)).invoices[0]!.id;
    for (const [method, url] of [
      ['GET', '/invoices'],
      ['GET', '/claims'],
      ['GET', `/invoices/${invoiceId}`],
      ['GET', '/reports/fees/summary'],
      ['GET', '/reports/defaulters'],
      ['GET', '/reports/collection'],
    ] as const) {
      expect((await call(method, url, student.token)).statusCode).toBe(403);
    }
    for (const url of [`/invoices/${invoiceId}/payments`, `/invoices/${invoiceId}/void`]) {
      expect(
        (await call('POST', url, student.token, { amount: 1, method: 'cash', reason: 'x' }))
          .statusCode,
      ).toBe(403);
    }
    expect((await call('GET', '/me/invoices', teacher.token)).statusCode).toBe(403);
    expect((await claim(teacher.token, invoiceId)).statusCode).toBe(403);
  });

  it("hides one teacher's invoices and requests from another", async () => {
    const { student } = await setup();
    const other = await approvedTeacher(ctx, adminToken);
    const invoiceId = (await mine(student.token)).invoices[0]!.id;
    const claimId = (await claim(student.token, invoiceId)).json().claim.id as string;
    expect((await call('GET', `/invoices/${invoiceId}`, other.token)).statusCode).toBe(404);
    expect((await call('POST', `/claims/${claimId}/accept`, other.token, {})).statusCode).toBe(404);
    expect(
      (
        await call('POST', `/invoices/${invoiceId}/payments`, other.token, {
          amount: 1,
          method: 'cash',
        })
      ).statusCode,
    ).toBe(404);
    expect((await call('GET', '/invoices', other.token)).json().total).toBe(0);
    expect((await call('GET', '/claims', other.token)).json().claims).toHaveLength(0);
  });

  it('is read-only while the workspace is suspended', async () => {
    const t = await approvedTeacher(ctx, adminToken);
    const { student } = await setup({ t });
    const invoiceId = (await mine(student.token)).invoices[0]!.id;
    const claimId = (await claim(student.token, invoiceId)).json().claim.id as string;
    await platformAction(ctx, adminToken, t.instituteId, 'suspend');
    expect((await claim(student.token, invoiceId)).json().error.code).toBe('INSTITUTE_READ_ONLY');
    expect((await call('POST', `/claims/${claimId}/accept`, t.token, {})).json().error.code).toBe(
      'INSTITUTE_READ_ONLY',
    );
    expect((await call('GET', '/claims', t.token)).statusCode).toBe(200);
  });

  it('writes audit entries for every money decision', async () => {
    const t = await approvedTeacher(ctx, adminToken);
    const { student } = await setup({ t });
    const invoiceId = (await mine(student.token)).invoices[0]!.id;
    const claimId = (await claim(student.token, invoiceId, { amount: 90000 })).json().claim
      .id as string;
    await call('POST', `/claims/${claimId}/accept`, t.token, { amount: 80000 });
    const rows = await withTenant(
      ctx.db.app,
      t.instituteId,
      async (c) =>
        (
          await c.query(
            'SELECT action, before, after FROM audit_log WHERE entity_id = $1 ORDER BY created_at',
            [claimId],
          )
        ).rows,
    );
    expect(rows.map((r) => r.action)).toEqual(['claim.create', 'claim.accept']);
    expect(rows[1].before.claimedAmount).toBe(90000);
    expect(rows[1].after.acceptedAmount).toBe(80000);
  });
});

describe('dues and reports', () => {
  it('flags overdue invoices, lists defaulters, and totals collections without counting credit', async () => {
    const t = await approvedTeacher(ctx, adminToken);
    const owing = await setup({ t, monthlyFee: 100000 });
    const paying = await setup({ t, monthlyFee: 200000 });

    const owingInvoice = (await mine(owing.student.token)).invoices[0]!;
    expect(owingInvoice.overdue).toBe(false);
    await ctx.db.platform.query('UPDATE invoice SET due_date = current_date - 40 WHERE id = $1', [
      owingInvoice.id,
    ]);

    const flagged = (await mine(owing.student.token)).invoices[0]!;
    expect(flagged.overdue).toBe(true);
    expect((await mine(owing.student.token)).summary).toMatchObject({
      outstanding: 100000,
      overdue: 100000,
    });
    expect((await call('GET', '/invoices?status=overdue', t.token)).json().total).toBe(1);

    const payingInvoice = (await mine(paying.student.token)).invoices[0]!;
    await call('POST', `/invoices/${payingInvoice.id}/payments`, t.token, {
      amount: 200000,
      method: 'upi',
    });

    const defaulters = (await call('GET', '/reports/defaulters', t.token)).json().defaulters;
    expect(defaulters).toHaveLength(1);
    expect(defaulters[0]).toMatchObject({
      studentId: owing.student.id,
      batchId: owing.batchId,
      overdueInvoices: 1,
      outstanding: 100000,
    });
    expect(
      (await call('GET', '/reports/defaulters?minMonthsOverdue=2', t.token)).json().defaulters,
    ).toHaveLength(0);

    // Spending credit does not count as money collected.
    await ctx.db.platform.query('UPDATE enrollment SET credit_balance = 30000 WHERE id = $1', [
      owing.enrollmentId,
    ]);
    await applyCredits(ctx.db.platform);

    const summary = (await call('GET', '/reports/fees/summary', t.token)).json();
    expect(summary).toMatchObject({
      outstanding: 70000,
      overdue: 70000,
      studentsOwing: 1,
      pendingClaims: 0,
      collectedThisMonth: 200000,
    });

    const byMethod = (await call('GET', '/reports/collection?groupBy=method', t.token)).json();
    expect(byMethod.total).toBe(200000);
    expect(byMethod.rows).toEqual([{ label: 'upi', total: 200000, payments: 1 }]);
    const byBatch = (
      await call('GET', `/reports/collection?groupBy=batch&month=${thisMonth}`, t.token)
    ).json();
    expect(byBatch.rows).toHaveLength(1);
  });

  it('filters invoices by batch, student and month and paginates', async () => {
    const t = await approvedTeacher(ctx, adminToken);
    const a = await setup({ t });
    await setup({ t });
    const all = (await call('GET', '/invoices?pageSize=1&page=2', t.token)).json();
    expect(all).toMatchObject({ page: 2, pageSize: 1, total: 2 });
    expect(all.invoices).toHaveLength(1);
    const one = (
      await call(
        'GET',
        `/invoices?batchId=${a.batchId}&studentId=${a.student.id}&month=${thisMonth}`,
        t.token,
      )
    ).json();
    expect(one.invoices).toHaveLength(1);
    expect((await call('GET', '/invoices?month=1999-01', t.token)).json().total).toBe(0);
  });
});
