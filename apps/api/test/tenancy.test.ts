import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTenant } from '../src/db/pool.js';
import {
  bearer,
  createPlatformAdmin,
  login,
  platformAction,
  registerTeacher,
  startApp,
  studentSignup,
  type TestCtx,
} from './helpers.js';

let ctx: TestCtx;
let admin: { token: string };
let a: Awaited<ReturnType<typeof registerTeacher>>;
let b: Awaited<ReturnType<typeof registerTeacher>>;

beforeAll(async () => {
  ctx = await startApp();
  admin = await createPlatformAdmin(ctx);
  a = await registerTeacher(ctx);
  b = await registerTeacher(ctx);
  for (const t of [a, b]) {
    await platformAction(ctx, admin.token, t.instituteId, 'approve');
    await studentSignup(ctx, t.slug);
  }
});
afterAll(() => ctx.close());

describe('cross-tenant isolation (row-level security)', () => {
  it("only returns the bound tenant's users", async () => {
    const rows = await withTenant(
      ctx.db.app,
      a.instituteId,
      async (c) =>
        (await c.query<{ institute_id: string }>('SELECT institute_id FROM app_user')).rows,
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.institute_id === a.instituteId)).toBe(true);
  });

  it('returns nothing when no tenant is bound', async () => {
    const { rows } = await ctx.db.app.query('SELECT id FROM app_user');
    expect(rows).toHaveLength(0);
  });

  it('refuses to insert a row into another tenant', async () => {
    await expect(
      withTenant(ctx.db.app, a.instituteId, (c) =>
        c.query(
          `INSERT INTO batch (institute_id, owner_teacher_id, name, start_date, monthly_fee)
           VALUES ($1, (SELECT id FROM app_user WHERE institute_id = $1 AND role = 'teacher'), 'x', current_date, 0)`,
          [b.instituteId],
        ),
      ),
    ).rejects.toThrow(/row-level security|violates/i);
  });

  it('lets a workspace change its own settings columns, and nothing else or anyone else’s', async () => {
    const own = await withTenant(ctx.db.app, a.instituteId, (c) =>
      c.query("UPDATE institute SET name = 'Renamed' WHERE id = $1", [a.instituteId]),
    );
    expect(own.rowCount).toBe(1);
    // Row-level security hides the other tenant's row, so nothing is updated.
    const other = await withTenant(ctx.db.app, a.instituteId, (c) =>
      c.query("UPDATE institute SET name = 'hijacked' WHERE id = $1", [b.instituteId]),
    );
    expect(other.rowCount).toBe(0);
    // Approval, suspension and the web address stay with the platform role.
    for (const set of [
      "status = 'active'",
      "approval_status = 'approved'",
      "slug = 'taken-slug'",
    ]) {
      await expect(
        withTenant(ctx.db.app, a.instituteId, (c) =>
          c.query(`UPDATE institute SET ${set} WHERE id = $1`, [a.instituteId]),
        ),
      ).rejects.toThrow(/permission denied/i);
    }
  });

  it("cannot read or revoke another tenant's refresh tokens", async () => {
    const res = await withTenant(ctx.db.app, a.instituteId, (c) =>
      c.query('UPDATE refresh_token SET revoked_at = now() WHERE institute_id = $1', [
        b.instituteId,
      ]),
    );
    expect(res.rowCount).toBe(0);
  });

  it('serves each token only its own workspace through the API', async () => {
    const tokenA = (await login(ctx, a.slug, a.email)).json().accessToken as string;
    const me = await ctx.app.inject({ method: 'GET', url: '/api/v1/me', headers: bearer(tokenA) });
    expect(me.statusCode).toBe(200);
    expect(me.json().institute.id).toBe(a.instituteId);
    expect(me.json().user.email).toBe(a.email);
  });

  it('keeps the payment ledger and audit log append-only for the app role', async () => {
    const { rows } = await ctx.db.app.query<{ upd: boolean; del: boolean; ins: boolean }>(
      `SELECT has_table_privilege('attendance_app', 'payment', 'UPDATE')    AS upd,
              has_table_privilege('attendance_app', 'payment', 'DELETE')    AS del,
              has_table_privilege('attendance_app', 'payment', 'INSERT')    AS ins`,
    );
    expect(rows[0]).toEqual({ upd: false, del: false, ins: true });
    const audit = await ctx.db.app.query<{ upd: boolean; del: boolean }>(
      `SELECT has_table_privilege('attendance_app', 'audit_log', 'UPDATE') AS upd,
              has_table_privilege('attendance_app', 'audit_log', 'DELETE') AS del`,
    );
    expect(audit.rows[0]).toEqual({ upd: false, del: false });
  });
});

describe('read-only workspaces', () => {
  it('blocks writes but allows reads while suspended, and restores on reactivation', async () => {
    const t = await registerTeacher(ctx);
    await platformAction(ctx, admin.token, t.instituteId, 'approve');
    const token = (await login(ctx, t.slug, t.email)).json().accessToken as string;
    const patch = () =>
      ctx.app.inject({
        method: 'PATCH',
        url: '/api/v1/me',
        headers: bearer(token),
        payload: { fullName: 'Renamed Teacher' },
      });

    expect((await patch()).statusCode).toBe(200);

    await platformAction(ctx, admin.token, t.instituteId, 'suspend');
    const blocked = await patch();
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().error.code).toBe('INSTITUTE_READ_ONLY');
    const read = await ctx.app.inject({ method: 'GET', url: '/api/v1/me', headers: bearer(token) });
    expect(read.statusCode).toBe(200);
    expect(read.json().institute.status).toBe('suspended');

    // New student signups are also blocked while suspended.
    expect((await studentSignup(ctx, t.slug)).res.statusCode).toBe(403);

    await platformAction(ctx, admin.token, t.instituteId, 'reactivate');
    expect((await patch()).statusCode).toBe(200);
  });

  it('writes an audit entry for profile changes', async () => {
    const token = (await login(ctx, a.slug, a.email)).json().accessToken as string;
    await ctx.app.inject({
      method: 'PATCH',
      url: '/api/v1/me',
      headers: bearer(token),
      payload: { phone: '9111111111' },
    });
    const rows = await withTenant(
      ctx.db.app,
      a.instituteId,
      async (c) =>
        (await c.query("SELECT action FROM audit_log WHERE action = 'profile.update'")).rows,
    );
    expect(rows.length).toBeGreaterThan(0);
  });
});
