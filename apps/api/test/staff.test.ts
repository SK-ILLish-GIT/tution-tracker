import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  approvedTeacher,
  bearer,
  createBatch,
  createPlatformAdmin,
  login,
  newStudent,
  PASSWORD,
  startApp,
  unique,
  type ApprovedTeacher,
  type TestCtx,
} from './helpers.js';

let ctx: TestCtx;
let platform: string;
let owner: ApprovedTeacher; // an admin who also teaches; fees are handled by teachers
let tara: { id: string; token: string; email: string }; // a teacher
let batchOwner: string; // the owner's own batch (Teacher view)
let batchTara: string; // Tara's batch

const call = (
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  token?: string,
  payload?: object,
) =>
  ctx.app.inject({
    method,
    url: `/api/v1${url}`,
    ...(token ? { headers: bearer(token) } : {}),
    ...(payload ? { payload } : {}),
  });

async function invite(adminToken: string) {
  const res = await call('POST', '/teachers/invites', adminToken, { note: 'Maths' });
  return res.json().token as string;
}

async function accept(token: string, email = `${unique('tara')}@example.com`) {
  const res = await call('POST', '/auth/accept-invite', undefined, {
    token,
    fullName: 'Tara Teacher',
    email,
    password: PASSWORD,
  });
  return { res, email, id: res.json().user?.id as string, token: res.json().accessToken as string };
}

beforeAll(async () => {
  ctx = await startApp();
  platform = (await createPlatformAdmin(ctx)).token;
  owner = await approvedTeacher(ctx, platform);
  const t = await accept(await invite(owner.adminToken));
  tara = { id: t.id, token: t.token, email: t.email };
  batchOwner = (await createBatch(ctx, owner.token, { name: 'Owner batch' })).json().batch.id;
  batchTara = (await createBatch(ctx, tara.token, { name: 'Tara batch' })).json().batch.id;
});

afterAll(async () => {
  await ctx.close();
});

describe('views for an admin who also teaches', () => {
  it('switches between the Admin and Teacher view, and the token follows', async () => {
    const asAdmin = await call('POST', '/auth/role', owner.token, { role: 'admin' });
    expect(asAdmin.statusCode).toBe(200);
    expect(asAdmin.json().user).toMatchObject({ role: 'admin', roles: ['admin', 'teacher'] });
    expect((await call('GET', '/teachers', asAdmin.json().accessToken)).statusCode).toBe(200);
    expect((await call('GET', '/teachers', owner.token)).statusCode).toBe(403);
    // The view is remembered: signing in again opens the last one used.
    const back = await call('POST', '/auth/role', asAdmin.json().accessToken, { role: 'teacher' });
    expect(back.json().user.role).toBe('teacher');
    expect((await login(ctx, owner.slug, owner.email)).json().user.role).toBe('teacher');
  });

  it('does not let a plain teacher into the Admin view', async () => {
    const res = await call('POST', '/auth/role', tara.token, { role: 'admin' });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('NOT_YOUR_VIEW');
  });

  it('turns the Teacher view off only when no batches are left', async () => {
    const t = await approvedTeacher(ctx, platform);
    await createBatch(ctx, t.token);
    const blocked = await call('PATCH', '/me/staff', t.adminToken, { alsoTeaches: false });
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().error.code).toBe('HAS_BATCHES');
  });
});

describe('inviting a teacher', () => {
  it('works once, and shows the tuition before sign-up', async () => {
    const token = await invite(owner.adminToken);
    const peek = await call('GET', `/public/invites/${token}`);
    expect(peek.statusCode).toBe(200);
    expect(peek.json().institute.slug).toBe(owner.slug);
    const first = await accept(token);
    expect(first.res.statusCode).toBe(201);
    expect(first.res.json().user.role).toBe('teacher');
    expect((await accept(token)).res.statusCode).toBe(404);
  });

  it('refuses an expired or taken-back link, and an email already in this tuition', async () => {
    const expired = await invite(owner.adminToken);
    await ctx.db.platform.query(
      "UPDATE staff_invite SET expires_at = now() - interval '1 minute' WHERE created_by IS NOT NULL AND institute_id = $1 AND used_at IS NULL",
      [owner.instituteId],
    );
    expect((await accept(expired)).res.statusCode).toBe(404);

    const res = await call('POST', '/teachers/invites', owner.adminToken, {});
    await call('DELETE', `/teachers/invites/${res.json().id}`, owner.adminToken);
    expect((await accept(res.json().token)).res.statusCode).toBe(404);

    const again = await accept(await invite(owner.adminToken), tara.email);
    expect(again.res.statusCode).toBe(409);
  });

  it('is only for the admin', async () => {
    expect((await call('POST', '/teachers/invites', tara.token, {})).statusCode).toBe(403);
    expect((await call('POST', '/teachers/invites', owner.token, {})).statusCode).toBe(403);
    expect((await call('GET', '/teachers', tara.token)).statusCode).toBe(403);
  });

  it('lists everyone who teaches, with their batches', async () => {
    const res = await call('GET', '/teachers', owner.adminToken);
    const people = res.json().teachers as { fullName: string; role: string; batches: number }[];
    expect(people.find((p) => p.role === 'admin')).toMatchObject({ batches: 1 });
    expect(people.find((p) => p.fullName === 'Tara Teacher')).toMatchObject({
      role: 'teacher',
      batches: 1,
    });
  });
});

describe('a teacher only reaches their own batches', () => {
  it('lists, opens and changes only their own', async () => {
    const mine = (await call('GET', '/batches', tara.token)).json().batches as { id: string }[];
    expect(mine.map((b) => b.id)).toEqual([batchTara]);
    expect((await call('GET', `/batches/${batchOwner}`, tara.token)).statusCode).toBe(404);
    expect(
      (await call('PATCH', `/batches/${batchOwner}`, tara.token, { name: 'Mine now' })).statusCode,
    ).toBe(404);
    expect((await call('GET', `/batches/${batchOwner}/enrollments`, tara.token)).statusCode).toBe(
      404,
    );
    expect((await call('GET', `/batches/${batchOwner}/sessions`, tara.token)).statusCode).toBe(404);
    expect((await call('POST', `/batches/${batchOwner}/archive`, tara.token)).statusCode).toBe(404);
  });

  it('shows the admin every batch with its teacher', async () => {
    const all = (await call('GET', '/batches', owner.adminToken)).json().batches as {
      id: string;
      teacher: { name: string };
    }[];
    expect(all.map((b) => b.id).sort()).toEqual([batchOwner, batchTara].sort());
    expect(all.find((b) => b.id === batchTara)!.teacher.name).toBe('Tara Teacher');
  });

  it('keeps classes, reports and the overview to their own batches', async () => {
    const sessions = (await call('GET', `/batches/${batchOwner}/sessions`, owner.adminToken)).json()
      .sessions;
    expect((await call('GET', `/sessions/${sessions[0].id}`, tara.token)).statusCode).toBe(404);
    expect((await call('GET', `/sessions/${sessions[0].id}`, owner.token)).statusCode).toBe(200);
    const overview = (await call('GET', '/batches/overview', tara.token)).json().batches as {
      id: string;
    }[];
    expect(overview.map((b) => b.id)).toEqual([batchTara]);
    expect(
      (await call('GET', `/batches/${batchOwner}/attendance-summary`, tara.token)).statusCode,
    ).toBe(404);
  });

  it('lets the admin give a batch to a teacher, and only to someone who teaches', async () => {
    const made = await call('POST', '/batches', owner.adminToken, {
      name: 'For Tara',
      startDate: '2026-01-01',
      monthlyFee: 100000,
      schedule: [],
      teacherId: tara.id,
    });
    expect(made.statusCode).toBe(201);
    expect(made.json().batch.teacher.id).toBe(tara.id);
    expect((await call('GET', '/batches', tara.token)).json().batches).toHaveLength(2);

    const stu = await newStudent(ctx, owner.slug);
    const bad = await call('PATCH', `/batches/${made.json().batch.id}`, owner.adminToken, {
      teacherId: stu.id,
    });
    expect(bad.json().error.code).toBe('NOT_A_TEACHER');

    // A teacher cannot name someone else, and cannot hand a batch over.
    const sneaky = await call('POST', '/batches', tara.token, {
      name: 'x',
      startDate: '2026-01-01',
      monthlyFee: 1,
      schedule: [],
      teacherId: owner.adminToken
        ? (await call('GET', '/teachers', owner.adminToken)).json().me
        : undefined,
    });
    expect(sneaky.statusCode).toBe(403);
    expect(
      (await call('PATCH', `/batches/${batchTara}`, tara.token, { teacherId: tara.id })).statusCode,
    ).toBe(403);
    await call('POST', `/batches/${made.json().batch.id}/archive`, owner.adminToken);
  });
});

describe('students and a teacher', () => {
  it('shows an unassigned student by name only, then in full once they are in the batch', async () => {
    const s = await newStudent(ctx, owner.slug);
    const listed = (await call('GET', '/students?unassigned=true', tara.token)).json().students as {
      id: string;
      email: string | null;
      nameOnly: boolean;
    }[];
    const row = listed.find((x) => x.id === s.id)!;
    expect(row).toMatchObject({ nameOnly: true, email: null });
    expect((await call('GET', `/students/${s.id}`, tara.token)).statusCode).toBe(404);

    const enrol = await call('POST', `/batches/${batchTara}/enrollments`, tara.token, {
      studentId: s.id,
    });
    expect(enrol.statusCode).toBe(201);
    const full = await call('GET', `/students/${s.id}`, tara.token);
    expect(full.statusCode).toBe(200);
    expect(full.json().student).toMatchObject({ email: s.email, nameOnly: false });
  });

  it('keeps another teacher’s students out of reach', async () => {
    const s = await newStudent(ctx, owner.slug);
    await call('POST', `/batches/${batchOwner}/enrollments`, owner.token, { studentId: s.id });
    expect((await call('GET', `/students/${s.id}`, tara.token)).statusCode).toBe(404);
    expect((await call('GET', `/students/${s.id}/profile`, tara.token)).statusCode).toBe(404);
    const enrol = await call('POST', `/batches/${batchTara}/enrollments`, tara.token, {
      studentId: s.id,
    });
    expect(enrol.statusCode).toBe(404);
    const all = (await call('GET', '/students', tara.token)).json().students as { id: string }[];
    expect(all.map((x) => x.id)).not.toContain(s.id);
  });

  it('leaves taking a student out of the tuition to the admin', async () => {
    const s = await newStudent(ctx, owner.slug);
    await call('POST', `/batches/${batchTara}/enrollments`, tara.token, { studentId: s.id });
    expect(
      (await call('PATCH', `/students/${s.id}/status`, tara.token, { status: 'inactive' }))
        .statusCode,
    ).toBe(403);
    expect(
      (await call('PATCH', `/students/${s.id}/status`, owner.adminToken, { status: 'inactive' }))
        .statusCode,
    ).toBe(200);
  });
});

describe('who handles fees', () => {
  it('lets teachers record payments for their own batches when teachers handle fees', async () => {
    const s = await newStudent(ctx, owner.slug);
    await call('POST', `/batches/${batchTara}/enrollments`, tara.token, { studentId: s.id });
    const mine = (await call('GET', '/invoices', tara.token)).json().invoices as {
      id: string;
      student: { id: string };
    }[];
    const inv = mine.find((i) => i.student.id === s.id)!;
    expect(inv).toBeTruthy();
    // Only their own batches' invoices show.
    const other = (await call('GET', '/invoices', owner.token)).json().invoices as {
      batch: { id: string };
    }[];
    expect(other.every((i) => i.batch.id === batchOwner)).toBe(true);
    expect((await call('GET', `/invoices/${inv.id}`, owner.token)).statusCode).toBe(404);

    // The admin can look, but does not handle fees here.
    expect((await call('GET', `/invoices/${inv.id}`, owner.adminToken)).statusCode).toBe(200);
    const denied = await call('POST', `/invoices/${inv.id}/payments`, owner.adminToken, {
      amount: 1000,
      method: 'cash',
    });
    expect(denied.statusCode).toBe(403);
    expect(denied.json().error.code).toBe('FEES_NOT_YOURS');
    expect(
      (
        await call('POST', `/invoices/${inv.id}/payments`, owner.token, {
          amount: 1000,
          method: 'cash',
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await call('POST', `/invoices/${inv.id}/payments`, tara.token, {
          amount: 1000,
          method: 'cash',
        })
      ).statusCode,
    ).toBe(201);
  });

  it('moves fee control to the admin when the platform says so', async () => {
    const res = await call(
      'POST',
      `/platform/institutes/${owner.instituteId}/fees-handler`,
      platform,
      {
        handledBy: 'admin',
      },
    );
    expect(res.json().institute.feesHandledBy).toBe('admin');
    const inv = (
      (await call('GET', '/invoices', owner.adminToken)).json().invoices as {
        id: string;
        status: string;
      }[]
    ).find((i) => i.status !== 'paid')!;
    expect(
      (
        await call('POST', `/invoices/${inv.id}/payments`, tara.token, {
          amount: 100,
          method: 'cash',
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await call('POST', `/invoices/${inv.id}/payments`, owner.token, {
          amount: 100,
          method: 'cash',
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await call('POST', `/invoices/${inv.id}/payments`, owner.adminToken, {
          amount: 100,
          method: 'cash',
        })
      ).statusCode,
    ).toBe(201);
    // A teacher cannot set custom fees on an enrolment either.
    const s = await newStudent(ctx, owner.slug);
    const custom = await call('POST', `/batches/${batchTara}/enrollments`, tara.token, {
      studentId: s.id,
      discountAmount: 100,
    });
    expect(custom.statusCode).toBe(403);
    await call('POST', `/platform/institutes/${owner.instituteId}/fees-handler`, platform, {
      handledBy: 'teacher',
    });
  });

  it('only lets the platform change it', async () => {
    const res = await call(
      'POST',
      `/platform/institutes/${owner.instituteId}/fees-handler`,
      owner.adminToken,
      {
        handledBy: 'admin',
      },
    );
    expect(res.statusCode).toBe(403);
  });
});

describe('notices, requests and settings', () => {
  it('lets a teacher write only to their own batches', async () => {
    expect(
      (await call('POST', '/notices', tara.token, { title: 'Hi all', body: 'x' })).statusCode,
    ).toBe(403);
    expect(
      (
        await call('POST', '/notices', tara.token, {
          title: 'Mine',
          body: 'x',
          batchId: batchOwner,
        })
      ).statusCode,
    ).toBe(404);
    const own = await call('POST', '/notices', tara.token, {
      title: 'Mine',
      body: 'x',
      batchId: batchTara,
    });
    expect(own.statusCode).toBe(201);
    const all = await call('POST', '/notices', owner.adminToken, {
      title: 'For everyone',
      body: 'x',
    });
    expect(all.statusCode).toBe(201);
    // Tara sees the notice for everyone and her own, can't change or delete the admin's.
    const seen = (
      (await call('GET', '/notices', tara.token)).json().notices as { title: string }[]
    ).map((n) => n.title);
    expect(seen).toEqual(expect.arrayContaining(['For everyone', 'Mine']));
    expect((await call('DELETE', `/notices/${all.json().notice.id}`, tara.token)).statusCode).toBe(
      404,
    );
    expect(
      (await call('PATCH', `/notices/${all.json().notice.id}`, tara.token, { title: 'x' }))
        .statusCode,
    ).toBe(404);
    expect((await call('DELETE', `/notices/${own.json().notice.id}`, tara.token)).statusCode).toBe(
      204,
    );
  });

  it('keeps join requests, the join code and tuition settings with the admin', async () => {
    expect((await call('GET', '/join-requests', tara.token)).statusCode).toBe(403);
    expect((await call('GET', '/join-requests', owner.token)).statusCode).toBe(403);
    expect((await call('GET', '/join-requests', owner.adminToken)).statusCode).toBe(200);
    const seen = (await call('GET', '/settings', tara.token)).json().settings;
    expect(seen).not.toHaveProperty('joinCode');
    expect((await call('GET', '/settings', owner.adminToken)).json().settings).toHaveProperty(
      'joinCode',
    );
    expect((await call('PATCH', '/settings', tara.token, { invoiceDueDay: 9 })).statusCode).toBe(
      403,
    );
    expect((await call('POST', '/settings/join-code/reset', tara.token, {})).statusCode).toBe(403);
    expect((await call('GET', '/institute/billing', tara.token)).statusCode).toBe(403);
  });

  it('sends join requests to the admin', async () => {
    const t = await approvedTeacher(ctx, platform);
    await ctx.db.platform.query(
      'UPDATE institute SET join_requires_approval = true WHERE id = $1',
      [t.instituteId],
    );
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/student-signup',
      payload: {
        slug: t.slug,
        fullName: 'Ask Me',
        email: `${unique('ask')}@example.com`,
        password: PASSWORD,
        phone: '9000000001',
      },
    });
    expect(res.statusCode).toBe(202);
    const notes = (await call('GET', '/notifications', t.adminToken)).json().notifications as {
      type: string;
    }[];
    expect(notes.map((n) => n.type)).toContain('join.request');
  });
});

describe('removing a teacher', () => {
  it('waits until their batches are handed over, then ends their access but keeps their records', async () => {
    const t = await accept(await invite(owner.adminToken));
    const batch = (await createBatch(ctx, t.token, { name: 'Leaving batch' })).json().batch
      .id as string;
    const blocked = await call('POST', `/teachers/${t.id}/remove`, owner.adminToken);
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().error.code).toBe('HAS_BATCHES');

    await call('PATCH', `/batches/${batch}`, owner.adminToken, { teacherId: tara.id });
    expect((await call('POST', `/teachers/${t.id}/remove`, owner.adminToken)).statusCode).toBe(200);
    expect((await call('GET', '/batches', t.token)).statusCode).toBe(401);
    expect((await login(ctx, owner.slug, t.email)).statusCode).toBe(401);
    // Their name stays on what they did.
    const left = (await call('GET', '/teachers', owner.adminToken)).json().teachers as {
      id: string;
      status: string;
    }[];
    expect(left.find((p) => p.id === t.id)!.status).toBe('inactive');
  });

  it('does not remove an admin, a student, or someone outside the tuition', async () => {
    const me = (await call('GET', '/teachers', owner.adminToken)).json().me as string;
    expect((await call('POST', `/teachers/${me}/remove`, owner.adminToken)).statusCode).toBe(400);
    const stu = await newStudent(ctx, owner.slug);
    expect((await call('POST', `/teachers/${stu.id}/remove`, owner.adminToken)).statusCode).toBe(
      404,
    );
    const other = await approvedTeacher(ctx, platform);
    expect((await call('POST', `/teachers/${tara.id}/remove`, other.adminToken)).statusCode).toBe(
      404,
    );
  });
});

describe('one sign-in for everyone', () => {
  const signIn = (email: string, password = PASSWORD) =>
    call('POST', '/auth/login', undefined, { email, password });

  it('finds the role itself: no tuition name needed', async () => {
    const asTeacher = await signIn(tara.email);
    expect(asTeacher.statusCode).toBe(200);
    expect(asTeacher.json().user.role).toBe('teacher');
    expect(asTeacher.json().institute.slug).toBe(owner.slug);

    // The owner opens in the view they used last.
    const asOwner = await signIn(owner.email);
    expect(asOwner.json().user).toMatchObject({ role: 'teacher', roles: ['admin', 'teacher'] });

    expect((await signIn(tara.email, 'wrong-password-123')).statusCode).toBe(401);
  });

  it('keeps students and institute staff apart by the door they choose', async () => {
    const stu = await newStudent(ctx, owner.slug);
    const door = (email: string, as: 'student' | 'institute') =>
      call('POST', '/auth/login', undefined, { email, password: PASSWORD, as });
    expect((await door(tara.email, 'institute')).json().user.role).toBe('teacher');
    const staffAtStudentDoor = await door(tara.email, 'student');
    expect(staffAtStudentDoor.statusCode).toBe(401);
    expect(staffAtStudentDoor.json().error.message).toContain('Institute');
    expect((await door(stu.email, 'student')).json().user.role).toBe('student');
    const studentAtStaffDoor = await door(stu.email, 'institute');
    expect(studentAtStaffDoor.statusCode).toBe(401);
    expect(studentAtStaffDoor.json().error.message).toContain('Student');
    // A wrong password still looks like any other failed sign-in.
    const bad = await call('POST', '/auth/login', undefined, {
      email: stu.email,
      password: 'nope-nope-nope',
      as: 'institute',
    });
    expect(bad.json().error.message).not.toContain('Student');
  });

  it('resets a staff password from the email alone', async () => {
    const before = ctx.app.mailer.outbox!.length;
    const res = await call('POST', '/auth/forgot-password', undefined, { email: tara.email });
    expect(res.statusCode).toBe(202);
    const mail = ctx.app.mailer.outbox!.slice(before).find((m) => m.to === tara.email);
    expect(mail).toBeTruthy();
    const token = /token=([^\s]+)/.exec(mail!.text)![1]!;
    const reset = await call('POST', '/auth/reset-password', undefined, {
      token,
      password: 'a-brand-new-passphrase-77',
    });
    expect(reset.statusCode).toBe(204);
    expect((await signIn(tara.email, 'a-brand-new-passphrase-77')).statusCode).toBe(200);
  });
});
