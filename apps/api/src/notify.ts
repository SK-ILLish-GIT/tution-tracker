import type pg from 'pg';

/** Rupees for people: ₹1,500 or ₹1,500.50. Amounts are stored as integer paise. */
export function formatRupees(paise: number): string {
  const whole = paise % 100 === 0;
  return `₹${(paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

interface NotificationInput {
  instituteId: string;
  userIds: string[];
  type: string;
  title: string;
  body: string;
  /** App path after /<workspace>/app, such as "/fees". */
  link: string;
  extra?: Record<string, unknown>;
}

/**
 * Adds an in-app notification for each user. Runs in the caller's transaction, so a notification
 * exists exactly when the change it describes was committed.
 */
export async function notify(client: pg.PoolClient, n: NotificationInput): Promise<void> {
  const userIds = [...new Set(n.userIds)];
  if (userIds.length === 0) return;
  await client.query(
    `INSERT INTO notification (institute_id, user_id, type, payload)
     SELECT $1, u, $3, $4::jsonb FROM unnest($2::uuid[]) AS u`,
    [
      n.instituteId,
      userIds,
      n.type,
      JSON.stringify({ title: n.title, body: n.body, link: n.link, ...n.extra }),
    ],
  );
}

/** The workspace's admin(s). Under row-level security this is only the current tenant's. */
export async function adminIds(client: pg.PoolClient): Promise<string[]> {
  const { rows } = await client.query<{ id: string }>(
    "SELECT id FROM app_user WHERE role = 'admin' AND status = 'active'",
  );
  return rows.map((r) => r.id);
}

/** Admins, plus a batch's own teacher when that batch has one who is not an admin already. */
export async function adminsAndTeacherOf(
  client: pg.PoolClient,
  batchId: string,
): Promise<string[]> {
  const ids = new Set(await adminIds(client));
  const { rows } = await client.query<{ id: string }>(
    `SELECT u.id FROM batch b JOIN app_user u ON u.id = b.owner_teacher_id
      WHERE b.id = $1 AND u.status = 'active'`,
    [batchId],
  );
  for (const r of rows) ids.add(r.id);
  return [...ids];
}

/** Active students in one batch, or in the whole workspace when no batch is given. */
export async function studentIds(
  client: pg.PoolClient,
  batchId?: string | null,
): Promise<string[]> {
  const { rows } = batchId
    ? await client.query<{ id: string }>(
        `SELECT DISTINCT e.student_id AS id FROM enrollment e
          JOIN app_user u ON u.id = e.student_id
          WHERE e.batch_id = $1 AND e.status = 'active' AND u.status = 'active'`,
        [batchId],
      )
    : await client.query<{ id: string }>(
        "SELECT id FROM app_user WHERE role = 'student' AND status = 'active'",
      );
  return rows.map((r) => r.id);
}

/** Tells each active student in the affected batches that a class was cancelled. */
export async function notifySessionsCancelled(
  client: pg.PoolClient,
  sessionIds: string[],
  reason?: string | null,
): Promise<void> {
  if (sessionIds.length === 0) return;
  await client.query(
    `INSERT INTO notification (institute_id, user_id, type, payload)
     SELECT s.institute_id, e.student_id, 'session.cancelled',
            jsonb_build_object(
              'title', 'Class cancelled',
              'body', b.name || ' on '
                      || to_char(s.starts_at AT TIME ZONE i.timezone, 'FMDy FMDD Mon, FMHH12:MI AM')
                      || ' was cancelled' || coalesce(': ' || $2::text, '') || '.',
              'link', '/', 'sessionId', s.id)
       FROM session s
       JOIN batch b ON b.id = s.batch_id
       JOIN institute i ON i.id = s.institute_id
       JOIN enrollment e ON e.batch_id = s.batch_id AND e.status = 'active'
      WHERE s.id = ANY($1::uuid[])`,
    [sessionIds, reason ?? null],
  );
}
