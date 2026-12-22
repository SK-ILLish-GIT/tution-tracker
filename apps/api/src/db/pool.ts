import pg from 'pg';
import { connectionConfig } from './connection.js';

// DATE columns stay 'YYYY-MM-DD' strings (no timezone shifting) and bigint (money in paise,
// counts) becomes a number; both are safe at this app's scale.
pg.types.setTypeParser(1082, (v) => v);
pg.types.setTypeParser(20, (v) => Number(v));

export interface Db {
  /** RLS-enforced role. Tenant-scoped work must go through withTenant(). */
  app: pg.Pool;
  /** BYPASSRLS role, used only by the super-admin (platform) routes. */
  platform: pg.Pool;
  close(): Promise<void>;
}

export function createDb(
  urls: { app: string; platform: string },
  pool: { appMax?: number; platformMax?: number; ca?: string } = {},
): Db {
  // Platform-wide reports and date defaults use IST even on a UTC host.
  // Tuition-specific calendar dates use AT TIME ZONE institute.timezone.
  const options = '-c timezone=Asia/Kolkata';
  const app = new pg.Pool({
    ...connectionConfig(urls.app, pool.ca),
    max: pool.appMax ?? 10,
    options,
  });
  const platform = new pg.Pool({
    ...connectionConfig(urls.platform, pool.ca),
    max: pool.platformMax ?? 3,
    options,
  });
  return {
    app,
    platform,
    close: async () => {
      await Promise.all([app.end(), platform.end()]);
    },
  };
}

// A successful SELECT 1 alone doesn't establish that the two runtime URLs are safe
// or that the database has been migrated. Check before starting any scheduled jobs.
export async function verifyRuntimeRoles(db: Db): Promise<void> {
  const [app, platform] = await Promise.all([
    db.app.query<{ ok: boolean }>(
      `SELECT current_user = 'attendance_app' AND row_security_active('app_user')
          AND has_table_privilege('app_user', 'SELECT') AS ok`,
    ),
    db.platform.query<{ ok: boolean }>(
      `SELECT current_user = 'attendance_platform' AND NOT row_security_active('app_user')
          AND has_column_privilege('institute_subscription', 'plan_name', 'SELECT') AS ok`,
    ),
  ]);
  if (!app.rows[0]?.ok || !platform.rows[0]?.ok) {
    throw new Error(
      'Check DATABASE_URL and PLATFORM_DATABASE_URL: expected separate Tuitioni roles and RLS',
    );
  }
}

/**
 * Runs `fn` in one transaction with the tenant bound for row-level security.
 * The tenant id must come from a verified token or a server-side lookup, never from request input.
 */
export async function withTenant<T>(
  pool: pg.Pool,
  instituteId: string,
  fn: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.institute_id', $1, true)", [instituteId]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export async function audit(
  client: pg.PoolClient,
  entry: {
    instituteId: string;
    actorId: string | null;
    entity: string;
    entityId: string | null;
    action: string;
    before?: unknown;
    after?: unknown;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO audit_log (institute_id, actor_id, entity, entity_id, action, before, after)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      entry.instituteId,
      entry.actorId,
      entry.entity,
      entry.entityId,
      entry.action,
      entry.before === undefined ? null : JSON.stringify(entry.before),
      entry.after === undefined ? null : JSON.stringify(entry.after),
    ],
  );
}

export const isUniqueViolation = (err: unknown): boolean =>
  typeof err === 'object' && err !== null && (err as { code?: string }).code === '23505';
