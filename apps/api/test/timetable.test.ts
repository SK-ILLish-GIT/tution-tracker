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
  ctx.app.inject({ method: 'GET', url: `/api/v1/sessions/range?from=${from}&to=${to}`, headers: bearer(token) });

describe('timetable range', () => {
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
