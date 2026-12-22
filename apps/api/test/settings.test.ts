import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  approvedTeacher,
  bearer,
  createPlatformAdmin,
  newStudent,
  startApp,
  type ApprovedTeacher,
  type TestCtx,
} from './helpers.js';

let ctx: TestCtx;
let a: ApprovedTeacher;
let b: ApprovedTeacher;

beforeAll(async () => {
  ctx = await startApp();
  const admin = (await createPlatformAdmin(ctx)).token;
  a = await approvedTeacher(ctx, admin);
  b = await approvedTeacher(ctx, admin);
});
afterAll(() => ctx.close());

const call = (method: 'GET' | 'PATCH', token: string, payload?: object) =>
  ctx.app.inject({
    method,
    url: '/api/v1/settings',
    headers: bearer(token),
    ...(payload ? { payload } : {}),
  });

describe('workspace settings', () => {
  it('returns the defaults', async () => {
    const res = await call('GET', a.adminToken);
    expect(res.statusCode).toBe(200);
    expect(res.json().settings).toMatchObject({
      invoiceDueDay: 5,
      editWindowDays: 7,
      lowAttendancePct: 75,
      seriousAttendancePct: 50,
    });
  });

  it('saves a partial change and keeps the rest', async () => {
    const res = await call('PATCH', a.adminToken, { invoiceDueDay: 10, seriousAttendancePct: 40 });
    expect(res.statusCode).toBe(200);
    const again = (await call('GET', a.adminToken)).json().settings;
    expect(again).toMatchObject({
      invoiceDueDay: 10,
      seriousAttendancePct: 40,
      lowAttendancePct: 75,
    });
  });

  it('does not touch another workspace', async () => {
    const other = (await call('GET', b.adminToken)).json().settings;
    expect(other.invoiceDueDay).toBe(5);
  });

  it('rejects out-of-range values, unknown fields, and a serious level above the warning level', async () => {
    expect((await call('PATCH', a.adminToken, { invoiceDueDay: 31 })).statusCode).toBe(400);
    expect((await call('PATCH', a.adminToken, { slug: 'hijack' })).statusCode).toBe(400);
    const res = await call('PATCH', a.adminToken, { lowAttendancePct: 30 });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('INVALID_LEVELS');
  });

  it('is for teachers only', async () => {
    const s = await newStudent(ctx, a.slug);
    expect((await call('GET', s.token)).statusCode).toBe(403);
    expect((await call('PATCH', s.token, { invoiceDueDay: 3 })).statusCode).toBe(403);
  });
});
