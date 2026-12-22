import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sendFeeReminders } from '../src/fees.js';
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

const call = (
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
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

interface Note {
  id: string;
  type: string;
  title: string;
  body: string;
  link: string;
  read: boolean;
}

const inbox = async (token: string, query = '') => {
  const body = (await call('GET', `/notifications${query}`, token)).json();
  return { notes: body.notifications as Note[], unread: body.unreadCount as number };
};
const types = async (token: string) => (await inbox(token)).notes.map((n) => n.type);

async function enrolled(t: ApprovedTeacher = teacher, batchOverrides: object = {}) {
  const batchId = (
    await createBatch(ctx, t.token, { monthlyFee: 100000, ...batchOverrides })
  ).json().batch.id as string;
  const student = await newStudent(ctx, t.slug);
  const res = await call('POST', `/batches/${batchId}/enrollments`, t.token, {
    studentId: student.id,
  });
  return { batchId, student, enrollmentId: res.json().enrollment.id as string };
}

const invoiceOf = async (token: string) =>
  (await call('GET', '/me/invoices', token)).json().invoices[0] as { id: string };

describe('notifications', () => {
  it('tells a student when they are added to a batch and when an invoice is issued', async () => {
    const { student } = await enrolled();
    const { notes, unread } = await inbox(student.token);
    expect(notes.map((n) => n.type).sort()).toEqual(['enrollment.created', 'fee.invoice']);
    expect(unread).toBe(2);
    expect(notes.find((n) => n.type === 'fee.invoice')).toMatchObject({
      title: 'New fee invoice',
      link: '/fees',
    });
  });

  it('tells the teacher about new signups and payment requests, and the student about decisions', async () => {
    const t = await approvedTeacher(ctx, adminToken);
    const { student } = await enrolled(t);
    expect(await types(t.token)).toContain('student.signup');

    const id = await invoiceOf(student.token);
    const claim = (
      await call('POST', `/invoices/${id.id}/claims`, student.token, {
        amount: 100000,
        method: 'upi',
        paidOn: todayIst(),
      })
    ).json().claim.id as string;
    const waiting = (await inbox(t.token)).notes.find((n) => n.type === 'claim.new');
    expect(waiting?.body).toContain('₹1,000');

    await call('POST', `/claims/${claim}/accept`, t.token, {});
    expect(
      (await inbox(student.token)).notes.find((n) => n.type === 'claim.accepted')?.body,
    ).toContain('₹1,000');

    const second = await enrolled(t);
    const inv2 = await invoiceOf(second.student.token);
    const claim2 = (
      await call('POST', `/invoices/${inv2.id}/claims`, second.student.token, {
        amount: 100000,
        method: 'cash',
        paidOn: todayIst(),
      })
    ).json().claim.id as string;
    await call('POST', `/claims/${claim2}/reject`, t.token, { reason: 'Not received' });
    expect(
      (await inbox(second.student.token)).notes.find((n) => n.type === 'claim.rejected')?.body,
    ).toContain('Not received');
  });

  it('tells only the affected batch when a class or a holiday cancels it', async () => {
    const t = await approvedTeacher(ctx, adminToken);
    const a = await enrolled(t, { name: 'Batch A' });
    const b = await enrolled(t, { name: 'Batch B' });
    const sessions = (await call('GET', `/batches/${a.batchId}/sessions`, t.token)).json().sessions;

    await call('POST', `/sessions/${sessions[3].id}/cancel`, t.token, { reason: 'Exam day' });
    const note = (await inbox(a.student.token)).notes.find((n) => n.type === 'session.cancelled');
    expect(note?.body).toContain('Batch A');
    expect(note?.body).toContain('Exam day');
    expect(await types(b.student.token)).not.toContain('session.cancelled');

    await call('POST', '/holidays', t.token, {
      date: addDays(todayIst(), 6),
      name: 'Festival',
      batchId: b.batchId,
    });
    expect(
      (await inbox(b.student.token)).notes.find((n) => n.type === 'session.cancelled')?.body,
    ).toContain('holiday (Festival)');
    expect(
      (await inbox(a.student.token)).notes.filter((n) => n.type === 'session.cancelled'),
    ).toHaveLength(1);
  });

  it('lets people read, filter and clear only their own notifications', async () => {
    const a = await enrolled();
    const b = await newStudent(ctx, teacher.slug);

    const first = (await inbox(a.student.token)).notes[0]!;
    expect(
      (await call('POST', `/notifications/${first.id}/read`, a.student.token)).statusCode,
    ).toBe(200);
    expect((await inbox(a.student.token)).unread).toBe(1);
    expect((await inbox(a.student.token, '?unread=1')).notes).toHaveLength(1);

    // Another student in the same workspace cannot touch it.
    expect((await call('POST', `/notifications/${first.id}/read`, b.token)).statusCode).toBe(404);
    expect((await inbox(b.token)).notes.some((n) => n.id === first.id)).toBe(false);

    await call('POST', '/notifications/read-all', a.student.token);
    expect((await inbox(a.student.token)).unread).toBe(0);
    // Reading again is harmless.
    expect(
      (await call('POST', `/notifications/${first.id}/read`, a.student.token)).statusCode,
    ).toBe(200);
  });

  it("keeps one workspace's notifications from another's", async () => {
    const other = await approvedTeacher(ctx, adminToken);
    const { student } = await enrolled();
    const mine = (await inbox(student.token)).notes[0]!;
    expect((await call('POST', `/notifications/${mine.id}/read`, other.token)).statusCode).toBe(
      404,
    );
    expect((await inbox(other.token)).notes.some((n) => n.id === mine.id)).toBe(false);
  });
});

describe('fee reminders', () => {
  const setDue = (id: string, daysFromToday: number) =>
    ctx.db.platform.query(
      "UPDATE invoice SET due_date = (now() AT TIME ZONE 'Asia/Kolkata')::date + $2::int WHERE id = $1",
      [id, daysFromToday],
    );
  const reminders = async (token: string) =>
    (await inbox(token)).notes.filter((n) => n.type === 'fee.reminder');

  it('reminds three days before and on the due date, once each', async () => {
    const { student } = await enrolled();
    const inv = await invoiceOf(student.token);

    await setDue(inv.id, 3);
    await sendFeeReminders(ctx.db.platform);
    expect((await reminders(student.token)).map((n) => n.title)).toEqual(['Fee due in 3 days']);
    await sendFeeReminders(ctx.db.platform);
    expect(await reminders(student.token)).toHaveLength(1);

    await setDue(inv.id, 0);
    await sendFeeReminders(ctx.db.platform);
    expect((await reminders(student.token)).map((n) => n.title).sort()).toEqual([
      'Fee due in 3 days',
      'Fee due today',
    ]);
    await sendFeeReminders(ctx.db.platform);
    expect(await reminders(student.token)).toHaveLength(2);
  });

  it('skips invoices that are paid or not near their due date', async () => {
    const paid = await enrolled();
    const far = await enrolled();
    const paidInv = await invoiceOf(paid.student.token);
    const farInv = await invoiceOf(far.student.token);
    await call('POST', `/invoices/${paidInv.id}/payments`, teacher.token, {
      amount: 100000,
      method: 'cash',
    });
    await setDue(paidInv.id, 0);
    await setDue(farInv.id, 10);
    await sendFeeReminders(ctx.db.platform);
    expect(await reminders(paid.student.token)).toHaveLength(0);
    expect(await reminders(far.student.token)).toHaveLength(0);
  });

  it('lets the teacher nudge a student, once a day per invoice', async () => {
    const { student } = await enrolled();
    const inv = await invoiceOf(student.token);
    expect((await call('POST', `/invoices/${inv.id}/remind`, student.token)).statusCode).toBe(403);

    expect((await call('POST', `/invoices/${inv.id}/remind`, teacher.token)).statusCode).toBe(200);
    const note = (await reminders(student.token))[0]!;
    expect(note).toMatchObject({ title: 'Fee reminder' });
    expect(note.body).toContain('₹1,000 left');
    expect(
      (await call('POST', `/invoices/${inv.id}/remind`, teacher.token)).json().error.code,
    ).toBe('REMINDED_RECENTLY');

    await call('POST', `/invoices/${inv.id}/payments`, teacher.token, {
      amount: 100000,
      method: 'cash',
    });
    expect(
      (await call('POST', `/invoices/${inv.id}/remind`, teacher.token)).json().error.code,
    ).toBe('INVOICE_CLOSED');
  });
});

describe('remind all overdue', () => {
  it('reminds every late student once a day, skips the rest, and is teacher-only', async () => {
    const t = await approvedTeacher(ctx, adminToken);
    const late = await enrolled(t);
    const onTime = await enrolled(t);
    const lateInv = (await call('GET', '/me/invoices', late.student.token)).json().invoices[0];
    await ctx.db.platform.query(
      "UPDATE invoice SET due_date = (now() AT TIME ZONE 'Asia/Kolkata')::date - 3 WHERE id = $1",
      [lateInv.id],
    );
    expect((await call('POST', '/invoices/remind-overdue', late.student.token)).statusCode).toBe(
      403,
    );

    const first = await call('POST', '/invoices/remind-overdue', t.token);
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({ sent: 1, skipped: 0 });
    const notes = (await call('GET', '/notifications', late.student.token)).json().notifications;
    expect(notes.filter((n: { type: string }) => n.type === 'fee.reminder')).toHaveLength(1);
    const quiet = (await call('GET', '/notifications', onTime.student.token)).json().notifications;
    expect(quiet.filter((n: { type: string }) => n.type === 'fee.reminder')).toHaveLength(0);

    expect((await call('POST', '/invoices/remind-overdue', t.token)).json()).toEqual({
      sent: 0,
      skipped: 1,
    });
  });
});

describe('notices', () => {
  it('reaches only the students in the chosen batch, or everyone when sent workspace-wide', async () => {
    const t = await approvedTeacher(ctx, adminToken);
    const a = await enrolled(t, { name: 'Batch A' });
    const b = await enrolled(t, { name: 'Batch B' });

    const res = await call('POST', '/notices', t.token, {
      batchId: a.batchId,
      title: 'Test on Monday',
      body: 'Chapters 1 to 3.',
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().notice).toMatchObject({ title: 'Test on Monday', batchName: 'Batch A' });

    const titles = async (token: string) =>
      ((await call('GET', '/notices', token)).json().notices as { title: string }[]).map(
        (n) => n.title,
      );
    expect(await titles(a.student.token)).toEqual(['Test on Monday']);
    expect(await titles(b.student.token)).toEqual([]);
    expect(await types(a.student.token)).toContain('notice.new');
    expect(await types(b.student.token)).not.toContain('notice.new');

    await call('POST', '/notices', t.adminToken, { title: 'Holiday on Friday', body: 'No class.' });
    expect((await titles(a.student.token)).sort()).toEqual(['Holiday on Friday', 'Test on Monday']);
    expect(await titles(b.student.token)).toEqual(['Holiday on Friday']);
    expect(await titles(t.token)).toHaveLength(2);
  });

  it('lets the teacher edit a notice, marks it edited, and stops students editing', async () => {
    const t = await approvedTeacher(ctx, adminToken);
    const a = await enrolled(t, { name: 'Edit batch' });
    const made = await call('POST', '/notices', t.adminToken, {
      title: 'Test on Mondy',
      body: 'Chapters 1 to 3.',
    });
    const id = made.json().notice.id as string;
    const res = await call('PATCH', `/notices/${id}`, t.adminToken, { title: 'Test on Monday' });
    expect(res.statusCode).toBe(200);
    expect(res.json().notice).toMatchObject({ title: 'Test on Monday', body: 'Chapters 1 to 3.' });
    expect(res.json().notice.editedAt).not.toBeNull();
    expect(
      (await call('PATCH', `/notices/${id}`, a.student.token, { title: 'x' })).statusCode,
    ).toBe(403);
    expect((await call('PATCH', `/notices/${id}`, t.adminToken, { title: '' })).statusCode).toBe(
      400,
    );
    expect(
      (await call('PATCH', `/notices/${id}`, t.adminToken, { batchId: a.batchId })).statusCode,
    ).toBe(400);
  });

  it('flags notices as new for a student until they open the page', async () => {
    const t = await approvedTeacher(ctx, adminToken);
    const a = await enrolled(t, { name: 'New chip batch' });
    await call('POST', '/notices', t.adminToken, { title: 'Fresh', body: 'Just posted.' });
    const first = (await call('GET', '/notices', a.student.token)).json().notices;
    expect(first.map((n: { isNew: boolean }) => n.isNew)).toEqual([true]);
    expect((await call('POST', '/notices/seen', a.student.token)).statusCode).toBe(204);
    const second = (await call('GET', '/notices', a.student.token)).json().notices;
    expect(second.map((n: { isNew: boolean }) => n.isNew)).toEqual([false]);
    const teacherView = (await call('GET', '/notices', t.token)).json().notices;
    expect(teacherView[0].isNew).toBe(false);
  });

  it('keeps students from posting or deleting, and validates input', async () => {
    const { student, batchId } = await enrolled();
    expect(
      (await call('POST', '/notices', student.token, { title: 'x', body: 'y' })).statusCode,
    ).toBe(403);
    expect(
      (await call('POST', '/notices', teacher.token, { title: '', body: 'y' })).statusCode,
    ).toBe(400);
    expect(
      (await call('POST', '/notices', teacher.token, { title: 'x', body: '' })).statusCode,
    ).toBe(400);
    expect(
      (
        await call('POST', '/notices', teacher.token, {
          title: 'x',
          body: 'y',
          batchId: '00000000-0000-4000-8000-000000000000',
        })
      ).statusCode,
    ).toBe(404);
    const id = (
      await call('POST', '/notices', teacher.token, { title: 'Hello', body: 'y', batchId })
    ).json().notice.id as string;
    expect((await call('DELETE', `/notices/${id}`, student.token)).statusCode).toBe(403);
  });

  it('can be deleted by the teacher, and not by another teacher', async () => {
    const other = await approvedTeacher(ctx, adminToken);
    const id = (
      await call('POST', '/notices', teacher.adminToken, { title: 'Temp', body: 'y' })
    ).json().notice.id as string;
    expect((await call('DELETE', `/notices/${id}`, other.token)).statusCode).toBe(404);
    expect((await call('DELETE', `/notices/${id}`, teacher.adminToken)).statusCode).toBe(204);
    expect((await call('DELETE', `/notices/${id}`, teacher.adminToken)).statusCode).toBe(404);
  });

  it('is read-only while the workspace is suspended', async () => {
    const t = await approvedTeacher(ctx, adminToken);
    await platformAction(ctx, adminToken, t.instituteId, 'suspend');
    const res = await call('POST', '/notices', t.token, { title: 'x', body: 'y' });
    expect(res.json().error.code).toBe('INSTITUTE_READ_ONLY');
    expect((await call('GET', '/notices', t.token)).statusCode).toBe(200);
  });
});

describe('attendance reports and CSV exports', () => {
  /** A class running now with the given students marked. */
  async function markedClass(t: ApprovedTeacher, names: string[], marks: ('present' | 'absent')[]) {
    const batchId = (await createBatch(ctx, t.token, { monthlyFee: 100000 })).json().batch
      .id as string;
    const enrollments: string[] = [];
    for (const fullName of names) {
      const signup = await ctx.app.inject({
        method: 'POST',
        url: '/api/v1/auth/student-signup',
        payload: {
          slug: t.slug,
          fullName,
          email: `s${enrollments.length}-${Date.now()}@example.com`,
          password: 'correct-horse-battery',
          phone: '9000000000',
        },
      });
      const res = await call('POST', `/batches/${batchId}/enrollments`, t.token, {
        studentId: signup.json().user.id,
      });
      enrollments.push(res.json().enrollment.id);
    }
    const sessions = (await call('GET', `/batches/${batchId}/sessions`, t.token)).json().sessions;
    const sessionId = sessions[0].id as string;
    await ctx.db.platform.query(
      "UPDATE session SET starts_at = now(), ends_at = now() + interval '1 hour' WHERE id = $1",
      [sessionId],
    );
    await call('PUT', `/sessions/${sessionId}/attendance`, t.token, {
      marks: enrollments.map((enrollmentId, i) => ({ enrollmentId, status: marks[i] })),
    });
    return { batchId, sessionId };
  }
  const month = todayIst().slice(0, 7);

  it('lists students below the attendance threshold', async () => {
    const t = await approvedTeacher(ctx, adminToken);
    await markedClass(t, ['Always Present', 'Often Absent'], ['present', 'absent']);
    const res = (await call('GET', '/reports/low-attendance', t.token)).json();
    expect(res.threshold).toBe(75);
    expect(res.students).toHaveLength(1);
    expect(res.students[0]).toMatchObject({
      fullName: 'Often Absent',
      present: 0,
      absent: 1,
      percentage: 0,
    });
    expect(
      (await call('GET', '/reports/low-attendance', (await newStudent(ctx, t.slug)).token))
        .statusCode,
    ).toBe(403);
  });

  it('builds the monthly register as JSON and as CSV', async () => {
    const t = await approvedTeacher(ctx, adminToken);
    const { batchId } = await markedClass(t, ['Asha Rao', 'Ben Thomas'], ['present', 'absent']);

    const json = (
      await call('GET', `/reports/attendance-sheet?batchId=${batchId}&month=${month}`, t.token)
    ).json();
    expect(json.sessions).toHaveLength(1);
    expect(json.students.map((s: { fullName: string }) => s.fullName)).toEqual([
      'Asha Rao',
      'Ben Thomas',
    ]);
    expect(json.students[0]).toMatchObject({ marks: ['present'], present: 1, percentage: 100 });
    expect(json.students[1]).toMatchObject({ marks: ['absent'], absent: 1, percentage: 0 });

    const csv = await call(
      'GET',
      `/reports/attendance-sheet?batchId=${batchId}&month=${month}&format=csv`,
      t.token,
    );
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.headers['content-disposition']).toContain(`attendance-${month}.csv`);
    const lines = csv.body.replace('﻿', '').trim().split('\r\n');
    expect(lines[0]).toBe(`Student,${todayIst()},Present,Absent,Attendance %`);
    expect(lines[1]).toBe('Asha Rao,P,1,0,100');
    expect(lines[2]).toBe('Ben Thomas,A,0,1,0');
  });

  it('shows an empty register for a month with no classes', async () => {
    const t = await approvedTeacher(ctx, adminToken);
    const { batchId } = await markedClass(t, ['Asha Rao'], ['present']);
    const json = (
      await call('GET', `/reports/attendance-sheet?batchId=${batchId}&month=1999-01`, t.token)
    ).json();
    expect(json.sessions).toHaveLength(0);
    expect(json.students[0].marks).toEqual([]);
  });

  it('does not let a spreadsheet run a student-chosen name as a formula', async () => {
    const t = await approvedTeacher(ctx, adminToken);
    const { batchId } = await markedClass(
      t,
      ['=HYPERLINK("http://evil.example","click")'],
      ['present'],
    );
    const csv = await call(
      'GET',
      `/reports/attendance-sheet?batchId=${batchId}&month=${month}&format=csv`,
      t.token,
    );
    expect(csv.body).toContain(`"'=HYPERLINK(""http://evil.example"",""click"")"`);
    expect(csv.body).not.toMatch(/(^|\r\n)=HYPERLINK/);
  });

  it("does not expose another teacher's batch", async () => {
    const t = await approvedTeacher(ctx, adminToken);
    const { batchId } = await markedClass(t, ['Asha Rao'], ['present']);
    const other = await approvedTeacher(ctx, adminToken);
    expect(
      (
        await call(
          'GET',
          `/reports/attendance-sheet?batchId=${batchId}&month=${month}`,
          other.token,
        )
      ).statusCode,
    ).toBe(404);
    const student = await newStudent(ctx, t.slug);
    expect(
      (
        await call(
          'GET',
          `/reports/attendance-sheet?batchId=${batchId}&month=${month}`,
          student.token,
        )
      ).statusCode,
    ).toBe(403);
  });

  it('exports invoices, overdue fees and collections as CSV with rupee amounts', async () => {
    const t = await approvedTeacher(ctx, adminToken);
    const { student } = await enrolled(t);
    const inv = await invoiceOf(student.token);
    await call('POST', `/invoices/${inv.id}/payments`, t.token, { amount: 25050, method: 'upi' });
    await ctx.db.platform.query('UPDATE invoice SET due_date = current_date - 40 WHERE id = $1', [
      inv.id,
    ]);

    const invoices = await call('GET', '/invoices?format=csv', t.token);
    expect(invoices.headers['content-type']).toContain('text/csv');
    const rows = invoices.body.replace('﻿', '').trim().split('\r\n');
    expect(rows[0]).toBe('Student,Batch,Invoice,Due date,Amount,Paid,Left,Status,Overdue');
    expect(rows[1]).toMatch(/,1000\.00,250\.50,749\.50,partially_paid,yes$/);

    const overdue = await call('GET', '/reports/defaulters?format=csv', t.token);
    expect(overdue.body.replace('﻿', '').split('\r\n')[0]).toContain('Overdue invoices');
    expect(overdue.body).toContain('749.50');

    const collected = await call(
      'GET',
      `/reports/collection?month=${month}&groupBy=method&format=csv`,
      t.token,
    );
    expect(collected.body).toContain('upi,1,250.50');
    expect(collected.body).toContain('Total,,250.50');

    const studentTry = await call('GET', '/invoices?format=csv', student.token);
    expect(studentTry.statusCode).toBe(403);
  });
});
