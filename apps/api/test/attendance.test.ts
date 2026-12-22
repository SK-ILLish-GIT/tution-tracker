import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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

const call = (method: 'GET' | 'POST' | 'PUT', url: string, token: string, payload?: unknown) =>
  ctx.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: bearer(token),
    ...(payload === undefined ? {} : { payload: payload as object }),
  });

interface Setup {
  batchId: string;
  sessionId: string;
  students: { id: string; token: string; email: string; enrollmentId: string }[];
}

/** A batch with `n` enrolled students and one class that is running right now. */
async function classInProgress(t: ApprovedTeacher = teacher, n = 3): Promise<Setup> {
  const batchId = (await createBatch(ctx, t.token)).json().batch.id as string;
  const students: Setup['students'] = [];
  for (let i = 0; i < n; i++) {
    const s = await newStudent(ctx, t.slug);
    const res = await call('POST', `/batches/${batchId}/enrollments`, t.token, { studentId: s.id });
    students.push({ ...s, enrollmentId: res.json().enrollment.id });
  }
  const sessions = (await call('GET', `/batches/${batchId}/sessions`, t.token)).json().sessions;
  const sessionId = sessions[0].id as string;
  // Some tests move a second class back two days; these students already attended then.
  await ctx.db.platform.query('UPDATE enrollment SET joined_on = $1 WHERE batch_id = $2', [
    addDays(todayIst(), -3),
    batchId,
  ]);
  // Backdating by a few minutes can put the class on yesterday's roster just after midnight.
  await setTimes(sessionId, 'now()', "now() + interval '1 hour'");
  return { batchId, sessionId, students };
}

// Moves a class in time so rules that depend on "now" can be tested at any hour.
async function setTimes(sessionId: string, starts: string, ends: string) {
  await ctx.db.platform.query(
    `UPDATE session SET starts_at = ${starts}, ends_at = ${ends} WHERE id = $1`,
    [sessionId],
  );
}

const rosterOf = async (sessionId: string, token = teacher.token) =>
  (await call('GET', `/sessions/${sessionId}`, token)).json().roster as {
    studentId: string;
    status: string | null;
    awaitingApproval: boolean;
  }[];

describe('historical attendance', () => {
  it('uses membership on the class day for the roster, manual marks and automatic absences', async () => {
    const { sessionId, students } = await classInProgress();
    const [late, former, left] = students;
    await setTimes(sessionId, "now() - interval '2 days'", "now() - interval '47 hours'");
    await ctx.db.platform.query('UPDATE enrollment SET joined_on = $1 WHERE id = $2', [
      todayIst(),
      late!.enrollmentId,
    ]);
    await ctx.db.platform.query(
      `UPDATE enrollment SET status = 'withdrawn', left_on = CASE WHEN id = $1 THEN $3::date ELSE $4::date END
        WHERE id IN ($1, $2)`,
      [former!.enrollmentId, left!.enrollmentId, todayIst(), addDays(todayIst(), -3)],
    );
    expect(await rosterOf(sessionId)).toMatchObject([{ studentId: former!.id }]);
    const invalid = await call('PUT', `/sessions/${sessionId}/attendance`, teacher.token, {
      marks: [{ enrollmentId: late!.enrollmentId, status: 'present' }],
    });
    expect(invalid.json().error.code).toBe('NOT_IN_BATCH');
    const approved = await call(
      'POST',
      `/sessions/${sessionId}/checkin/approve-all`,
      teacher.token,
    );
    expect(approved.json().roster).toMatchObject([{ studentId: former!.id, status: 'absent' }]);
    const marks = await ctx.db.platform.query(
      'SELECT enrollment_id FROM attendance WHERE session_id = $1',
      [sessionId],
    );
    expect(marks.rows).toEqual([{ enrollment_id: former!.enrollmentId }]);
  });

  it('fetches an older calendar month separately from the recent trend', async () => {
    const { sessionId, students } = await classInProgress(teacher, 1);
    const student = students[0]!;
    await call('POST', `/sessions/${sessionId}/checkin/approve-all`, teacher.token);
    await ctx.db.platform.query('UPDATE enrollment SET joined_on = joined_on - 250 WHERE id = $1', [
      student.enrollmentId,
    ]);
    await setTimes(
      sessionId,
      "now() - interval '240 days'",
      "now() - interval '239 days 23 hours'",
    );
    const day = addDays(todayIst(), -240);
    expect((await call('GET', '/me/attendance', student.token)).json().history).toEqual([]);
    const res = await call('GET', `/me/attendance?month=${day.slice(0, 7)}`, student.token);
    expect(res.json().history).toMatchObject([{ day, sessionId, status: 'absent' }]);
  });
});

describe('check-in with a 6-digit code', () => {
  it('builds a list from codes, then approves everyone at once', async () => {
    const { sessionId, students } = await classInProgress();
    const [a, b, c] = students as [
      Setup['students'][0],
      Setup['students'][0],
      Setup['students'][0],
    ];

    const early = await call('POST', `/sessions/${sessionId}/checkin`, a.token, { code: '123456' });
    expect(early.json().error.code).toBe('CHECKIN_CLOSED');

    const open = await call('POST', `/sessions/${sessionId}/checkin/open`, teacher.token);
    expect(open.statusCode).toBe(200);
    const code = open.json().session.checkinCode as string;
    expect(code).toMatch(/^\d{6}$/);

    // Students never receive the code.
    const mine = await call('GET', '/sessions/today', a.token);
    expect(JSON.stringify(mine.json())).not.toContain(code);
    expect(mine.json().today[0].checkinOpen).toBe(true);

    const wrong = await call('POST', `/sessions/${sessionId}/checkin`, b.token, {
      code: code === '000000' ? '111111' : '000000',
    });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json().error.code).toBe('INVALID_CODE');

    expect(
      (await call('POST', `/sessions/${sessionId}/checkin`, a.token, { code })).json(),
    ).toEqual({
      checkedIn: true,
      alreadyCheckedIn: false,
    });
    expect(
      (await call('POST', `/sessions/${sessionId}/checkin`, a.token, { code })).json(),
    ).toEqual({
      checkedIn: true,
      alreadyCheckedIn: true,
    });

    const list = await rosterOf(sessionId);
    expect(list.find((r) => r.studentId === a.id)).toMatchObject({
      status: 'present',
      awaitingApproval: true,
    });
    expect(list.find((r) => r.studentId === b.id)?.status).toBeNull();

    const approved = await call(
      'POST',
      `/sessions/${sessionId}/checkin/approve-all`,
      teacher.token,
    );
    expect(approved.statusCode).toBe(200);
    expect(approved.json().session).toMatchObject({
      status: 'held',
      listApproved: true,
      checkinOpen: false,
    });
    const after = approved.json().roster as {
      studentId: string;
      status: string;
      awaitingApproval: boolean;
    }[];
    expect(after.find((r) => r.studentId === a.id)).toMatchObject({
      status: 'present',
      awaitingApproval: false,
    });
    expect(after.find((r) => r.studentId === b.id)?.status).toBe('absent');
    expect(after.find((r) => r.studentId === c.id)?.status).toBe('absent');

    const late = await call('POST', `/sessions/${sessionId}/checkin`, c.token, { code });
    expect(late.json().error.code).toBe('CHECKIN_CLOSED');
  });

  it('lets the teacher fix one student after approval, and records it', async () => {
    const { sessionId, students, batchId } = await classInProgress();
    const [a, b] = students as [Setup['students'][0], Setup['students'][0]];
    const code = (await call('POST', `/sessions/${sessionId}/checkin/open`, teacher.token)).json()
      .session.checkinCode as string;
    await call('POST', `/sessions/${sessionId}/checkin`, a.token, { code });
    await call('POST', `/sessions/${sessionId}/checkin/approve-all`, teacher.token);

    const flip = await call('PUT', `/sessions/${sessionId}/attendance`, teacher.token, {
      marks: [
        { enrollmentId: a.enrollmentId, status: 'absent' },
        { enrollmentId: b.enrollmentId, status: 'present' },
      ],
    });
    expect(flip.statusCode).toBe(200);
    const roster = flip.json().roster as { studentId: string; status: string }[];
    expect(roster.find((r) => r.studentId === a.id)?.status).toBe('absent');
    expect(roster.find((r) => r.studentId === b.id)?.status).toBe('present');

    const history = await withTenant(
      ctx.db.app,
      teacher.instituteId,
      async (c) =>
        (
          await c.query(
            "SELECT before, after FROM audit_log WHERE action = 'attendance.change' AND after->>'sessionId' = $1",
            [sessionId],
          )
        ).rows,
    );
    expect(history).toHaveLength(2);
    expect(history.find((h) => h.after.enrollmentId === a.enrollmentId).before.status).toBe(
      'present',
    );

    const summary = (
      await call('GET', `/batches/${batchId}/attendance-summary`, teacher.token)
    ).json();
    expect(summary.students.find((s: { studentId: string }) => s.studentId === a.id)).toMatchObject(
      {
        present: 0,
        absent: 1,
        percentage: 0,
        low: true,
      },
    );
  });

  it('closes the window on request and issues a new code when reopened', async () => {
    const { sessionId, students } = await classInProgress();
    const first = (await call('POST', `/sessions/${sessionId}/checkin/open`, teacher.token)).json()
      .session.checkinCode as string;
    await call('POST', `/sessions/${sessionId}/checkin/close`, teacher.token);
    const closed = await call('POST', `/sessions/${sessionId}/checkin`, students[0]!.token, {
      code: first,
    });
    expect(closed.json().error.code).toBe('CHECKIN_CLOSED');

    const reopened = await call('POST', `/sessions/${sessionId}/checkin/open`, teacher.token);
    expect(reopened.json().session.checkinOpen).toBe(true);
    const ok = await call('POST', `/sessions/${sessionId}/checkin`, students[0]!.token, {
      code: reopened.json().session.checkinCode,
    });
    expect(ok.statusCode).toBe(200);
  });

  it('stops guessing: five wrong codes lock the student out of that class', async () => {
    const { sessionId, students } = await classInProgress();
    const code = (await call('POST', `/sessions/${sessionId}/checkin/open`, teacher.token)).json()
      .session.checkinCode as string;
    const wrong = code === '000000' ? '111111' : '000000';
    const s = students[0]!;
    for (let i = 0; i < 5; i++) {
      expect(
        (await call('POST', `/sessions/${sessionId}/checkin`, s.token, { code: wrong })).statusCode,
      ).toBe(400);
    }
    const blocked = await call('POST', `/sessions/${sessionId}/checkin`, s.token, { code });
    expect(blocked.statusCode).toBe(429);
    // Other students are unaffected.
    expect(
      (await call('POST', `/sessions/${sessionId}/checkin`, students[1]!.token, { code }))
        .statusCode,
    ).toBe(200);
  });

  it('only accepts students enrolled in that batch', async () => {
    const { sessionId } = await classInProgress();
    await call('POST', `/sessions/${sessionId}/checkin/open`, teacher.token);
    const outsider = await newStudent(ctx, teacher.slug);
    const res = await call('POST', `/sessions/${sessionId}/checkin`, outsider.token, {
      code: '123456',
    });
    expect(res.statusCode).toBe(404);
  });

  it('rejects malformed codes', async () => {
    const { sessionId, students } = await classInProgress();
    const res = await call('POST', `/sessions/${sessionId}/checkin`, students[0]!.token, {
      code: '12ab',
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_ERROR');
  });
});

describe('marking by hand', () => {
  it('marks without any code and marks the class as held', async () => {
    const { sessionId, students } = await classInProgress();
    const res = await call('PUT', `/sessions/${sessionId}/attendance`, teacher.token, {
      marks: students.map((s, i) => ({
        enrollmentId: s.enrollmentId,
        status: i === 0 ? 'absent' : 'present',
      })),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().session.status).toBe('held');
    const roster = res.json().roster as { status: string }[];
    expect(roster.filter((r) => r.status === 'present')).toHaveLength(2);
  });

  it('rejects students who are not in the batch', async () => {
    const { sessionId } = await classInProgress();
    const other = await classInProgress(teacher, 1);
    const res = await call('PUT', `/sessions/${sessionId}/attendance`, teacher.token, {
      marks: [{ enrollmentId: other.students[0]!.enrollmentId, status: 'present' }],
    });
    expect(res.json().error.code).toBe('NOT_IN_BATCH');
  });

  it('refuses classes that have not started, cancelled classes, and ones past the edit window', async () => {
    const { sessionId, students, batchId } = await classInProgress();
    const mark = (id: string) =>
      call('PUT', `/sessions/${id}/attendance`, teacher.token, {
        marks: [{ enrollmentId: students[0]!.enrollmentId, status: 'present' }],
      });

    await setTimes(sessionId, "now() + interval '1 day'", "now() + interval '1 day 1 hour'");
    expect((await mark(sessionId)).json().error.code).toBe('SESSION_NOT_STARTED');

    await setTimes(sessionId, "now() - interval '10 days 1 hour'", "now() - interval '10 days'");
    const stale = await mark(sessionId);
    expect(stale.statusCode).toBe(403);
    expect(stale.json().error.code).toBe('EDIT_WINDOW_CLOSED');

    const next = (await call('GET', `/batches/${batchId}/sessions`, teacher.token)).json()
      .sessions[1].id as string;
    await setTimes(next, "now() - interval '5 minutes'", "now() + interval '55 minutes'");
    await call('POST', `/sessions/${next}/cancel`, teacher.token, { reason: 'Teacher unwell' });
    expect((await mark(next)).json().error.code).toBe('SESSION_CANCELLED');
  });

  it('does not count a student who was enrolled after the class as absent', async () => {
    const { sessionId, batchId } = await classInProgress(teacher, 1);
    await call('POST', `/sessions/${sessionId}/checkin/approve-all`, teacher.token);
    const newcomer = await newStudent(ctx, teacher.slug);
    await call('POST', `/batches/${batchId}/enrollments`, teacher.token, {
      studentId: newcomer.id,
    });
    const mine = await call('GET', '/me/attendance', newcomer.token);
    expect(mine.json().batches[0]).toMatchObject({ held: 0, percentage: null });
  });
});

describe('cancelling and extra classes', () => {
  it('cancels a class with a reason, but not one that already has attendance', async () => {
    const { sessionId, students, batchId } = await classInProgress();
    await call('PUT', `/sessions/${sessionId}/attendance`, teacher.token, {
      marks: [{ enrollmentId: students[0]!.enrollmentId, status: 'present' }],
    });
    const blocked = await call('POST', `/sessions/${sessionId}/cancel`, teacher.token);
    expect(blocked.json().error.code).toBe('HAS_ATTENDANCE');

    const other = (await call('GET', `/batches/${batchId}/sessions`, teacher.token)).json()
      .sessions[2].id as string;
    const ok = await call('POST', `/sessions/${other}/cancel`, teacher.token, {
      reason: 'Exam day',
    });
    expect(ok.json().session).toMatchObject({ status: 'cancelled', cancelReason: 'Exam day' });
    expect((await call('POST', `/sessions/${other}/cancel`, teacher.token)).json().error.code).toBe(
      'ALREADY_CANCELLED',
    );
  });

  it('keeps cancelled classes out of attendance percentages', async () => {
    const { sessionId, students, batchId } = await classInProgress(teacher, 1);
    await call('PUT', `/sessions/${sessionId}/attendance`, teacher.token, {
      marks: [{ enrollmentId: students[0]!.enrollmentId, status: 'present' }],
    });
    const next = (await call('GET', `/batches/${batchId}/sessions`, teacher.token)).json()
      .sessions[1].id as string;
    await call('POST', `/sessions/${next}/cancel`, teacher.token);
    const mine = await call('GET', '/me/attendance', students[0]!.token);
    expect(mine.json().batches[0]).toMatchObject({
      present: 1,
      absent: 0,
      held: 1,
      percentage: 100,
    });
  });

  it('adds an extra class and rejects a duplicate time', async () => {
    const { batchId } = await classInProgress(teacher, 0);
    const startsAt = `${addDays(todayIst(), 40)}T09:00:00+05:30`;
    const res = await call('POST', `/batches/${batchId}/sessions`, teacher.token, {
      startsAt,
      durationMin: 60,
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().session).toMatchObject({ isExtra: true, status: 'scheduled' });
    const dup = await call('POST', `/batches/${batchId}/sessions`, teacher.token, {
      startsAt,
      durationMin: 60,
    });
    expect(dup.statusCode).toBe(409);
  });
});

describe("today's classes and reports", () => {
  it("shows the teacher the day's counts and unmarked past classes, and the student their own mark", async () => {
    const t = await approvedTeacher(ctx, adminToken);
    const { sessionId, students, batchId } = await classInProgress(t, 2);
    await call('PUT', `/sessions/${sessionId}/attendance`, t.token, {
      marks: [{ enrollmentId: students[0]!.enrollmentId, status: 'present' }],
    });
    // Yesterday-style class that nobody marked.
    const sessions = (await call('GET', `/batches/${batchId}/sessions`, t.token)).json().sessions;
    await setTimes(sessions[1].id, "now() - interval '2 days 1 hour'", "now() - interval '2 days'");

    const view = (await call('GET', '/sessions/today', t.token)).json();
    expect(view.today.find((s: { id: string }) => s.id === sessionId)).toMatchObject({
      present: 1,
      absent: 0,
      enrolled: 2,
    });
    expect(view.unmarked.map((u: { id: string }) => u.id)).toContain(sessions[1].id);

    const mine = (await call('GET', '/sessions/today', students[0]!.token)).json();
    expect(mine.today[0]).toMatchObject({ myStatus: 'present' });
    expect(mine.unmarked).toBeUndefined();
  });

  it('reports each student percentage and flags low attendance', async () => {
    const { sessionId, batchId, students } = await classInProgress(teacher, 2);
    await call('PUT', `/sessions/${sessionId}/attendance`, teacher.token, {
      marks: [
        { enrollmentId: students[0]!.enrollmentId, status: 'present' },
        { enrollmentId: students[1]!.enrollmentId, status: 'absent' },
      ],
    });
    const second = (await call('GET', `/batches/${batchId}/sessions`, teacher.token)).json()
      .sessions[1].id as string;
    await setTimes(second, "now() - interval '1 day 1 hour'", "now() - interval '1 day'");
    await call('PUT', `/sessions/${second}/attendance`, teacher.token, {
      marks: [
        { enrollmentId: students[0]!.enrollmentId, status: 'present' },
        { enrollmentId: students[1]!.enrollmentId, status: 'present' },
      ],
    });
    const { students: rows, lowThreshold } = (
      await call('GET', `/batches/${batchId}/attendance-summary`, teacher.token)
    ).json();
    expect(lowThreshold).toBe(75);
    const byId = (id: string) => rows.find((r: { studentId: string }) => r.studentId === id);
    expect(byId(students[0]!.id)).toMatchObject({ percentage: 100, low: false });
    expect(byId(students[1]!.id)).toMatchObject({
      present: 1,
      absent: 1,
      percentage: 50,
      low: true,
    });

    const own = (await call('GET', '/me/attendance', students[1]!.token)).json().batches[0];
    expect(own).toMatchObject({ held: 2, percentage: 50 });
    expect(own.recent).toHaveLength(2);
  });

  it('does not count a self check-in the teacher has not approved', async () => {
    const { sessionId, students } = await classInProgress(teacher, 1);
    const code = (await call('POST', `/sessions/${sessionId}/checkin/open`, teacher.token)).json()
      .session.checkinCode as string;
    await call('POST', `/sessions/${sessionId}/checkin`, students[0]!.token, { code });
    const mine = (await call('GET', '/me/attendance', students[0]!.token)).json().batches[0];
    expect(mine).toMatchObject({ held: 0, percentage: null });
  });
});

describe('access control', () => {
  it('keeps marking, opening and approving to the teacher', async () => {
    const { sessionId, students } = await classInProgress();
    const s = students[0]!;
    for (const [method, url, body] of [
      ['GET', `/sessions/${sessionId}`, undefined],
      [
        'PUT',
        `/sessions/${sessionId}/attendance`,
        { marks: [{ enrollmentId: s.enrollmentId, status: 'present' }] },
      ],
      ['POST', `/sessions/${sessionId}/checkin/open`, {}],
      ['POST', `/sessions/${sessionId}/checkin/approve-all`, {}],
      ['POST', `/sessions/${sessionId}/cancel`, {}],
    ] as const) {
      expect((await call(method, url, s.token, body)).statusCode).toBe(403);
    }
    expect(
      (await call('POST', `/sessions/${sessionId}/checkin`, teacher.token, { code: '123456' }))
        .statusCode,
    ).toBe(403);
    expect((await call('GET', '/me/attendance', teacher.token)).statusCode).toBe(403);
  });

  it("hides one teacher's classes from another", async () => {
    const other = await approvedTeacher(ctx, adminToken);
    const { sessionId } = await classInProgress();
    expect((await call('GET', `/sessions/${sessionId}`, other.token)).statusCode).toBe(404);
    expect(
      (await call('POST', `/sessions/${sessionId}/checkin/open`, other.token)).statusCode,
    ).toBe(404);
    expect((await call('POST', `/sessions/${sessionId}/cancel`, other.token)).statusCode).toBe(404);
  });

  it('is read-only while the workspace is suspended', async () => {
    const t = await approvedTeacher(ctx, adminToken);
    const { sessionId, students } = await classInProgress(t, 1);
    const code = (await call('POST', `/sessions/${sessionId}/checkin/open`, t.token)).json().session
      .checkinCode as string;
    await platformAction(ctx, adminToken, t.instituteId, 'suspend');
    const checkin = await call('POST', `/sessions/${sessionId}/checkin`, students[0]!.token, {
      code,
    });
    expect(checkin.statusCode).toBe(403);
    expect(checkin.json().error.code).toBe('INSTITUTE_READ_ONLY');
    const mark = await call('PUT', `/sessions/${sessionId}/attendance`, t.token, {
      marks: [{ enrollmentId: students[0]!.enrollmentId, status: 'present' }],
    });
    expect(mark.json().error.code).toBe('INSTITUTE_READ_ONLY');
  });

  it('refuses to open check-in on an archived batch', async () => {
    const { sessionId, batchId } = await classInProgress();
    await call('POST', `/batches/${batchId}/archive`, teacher.token);
    // Archiving removes untouched future classes, so this class is gone.
    const res = await call('POST', `/sessions/${sessionId}/checkin/open`, teacher.token);
    expect([400, 404]).toContain(res.statusCode);
  });
});
