import { randomInt } from 'node:crypto';
import type pg from 'pg';
import { randomToken, sha256, verifyPassword } from './security.js';

// Everything that reaches across tuitions for one student lives here, so the wide database role is
// used in a single, small place. A person (profile) belongs to no tuition; a student row in app_user
// is that person's membership in one tuition. Every function is keyed by an email the caller has just
// proved the password for, or by a person id taken from a verified token.

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L: easy to read aloud
export const newJoinCode = (): string =>
  Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');

export interface PersonRecord {
  id: string;
  email: string;
  password_hash: string;
  full_name: string;
  phone: string | null;
  guardian_name: string | null;
  guardian_phone: string | null;
  status: string;
}

const PERSON_COLUMNS =
  'id, email, password_hash, full_name, phone, guardian_name, guardian_phone, status';

/** Active profiles with this email (normally one). */
export async function personsByEmail(platform: pg.Pool, email: string): Promise<PersonRecord[]> {
  const { rows } = await platform.query<PersonRecord>(
    `SELECT ${PERSON_COLUMNS} FROM person WHERE lower(email) = lower($1) AND status = 'active' LIMIT 5`,
    [email],
  );
  return rows;
}

export async function personById(platform: pg.Pool, id: string): Promise<PersonRecord | undefined> {
  const { rows } = await platform.query<PersonRecord>(
    `SELECT ${PERSON_COLUMNS} FROM person WHERE id = $1 AND status = 'active'`,
    [id],
  );
  return rows[0];
}

export async function createPerson(
  platform: pg.Pool,
  input: {
    email: string;
    passwordHash: string;
    fullName: string;
    phone: string | null;
    guardianName?: string | null;
    guardianPhone?: string | null;
  },
): Promise<PersonRecord> {
  const { rows } = await platform.query<PersonRecord>(
    `INSERT INTO person (email, password_hash, full_name, phone, guardian_name, guardian_phone)
     VALUES (lower($1), $2, $3, $4, $5, $6) RETURNING ${PERSON_COLUMNS}`,
    [
      input.email,
      input.passwordHash,
      input.fullName,
      input.phone,
      input.guardianName ?? null,
      input.guardianPhone ?? null,
    ],
  );
  return rows[0]!;
}

// ── a person's tuitions ────────────────────────────────────────────────────────────────────────────

export interface PersonRow {
  id: string;
  institute_id: string;
  email: string;
  full_name: string;
  password_hash: string;
  person_id: string | null;
  role: 'admin' | 'teacher' | 'student';
  also_teaches: boolean;
  view_as: string | null;
  slug: string;
  institute_name: string;
  timezone: string;
  approval_status: string;
  institute_status: string;
  fees_handled_by: string;
}

const SELECT = `
  SELECT u.id, u.institute_id, u.email, u.full_name, u.password_hash, u.person_id, u.role, u.also_teaches, u.view_as,
         i.slug, i.name AS institute_name, i.timezone, i.approval_status, i.status AS institute_status, i.fees_handled_by
    FROM app_user u JOIN institute i ON i.id = u.institute_id`;

/** Active rows (any role) with this email in tuitions that are not closed. Used for teacher sign-in. */
export async function rowsByEmail(platform: pg.Pool, email: string): Promise<PersonRow[]> {
  const { rows } = await platform.query<PersonRow>(
    `${SELECT} WHERE lower(u.email) = lower($1) AND u.status = 'active' AND i.closed_at IS NULL
      ORDER BY i.name LIMIT 20`,
    [email],
  );
  return rows;
}

/** The rows among `rows` whose password this is. */
export async function whichMatch(rows: PersonRow[], password: string): Promise<PersonRow[]> {
  const out: PersonRow[] = [];
  for (const r of rows) if (await verifyPassword(r.password_hash, password)) out.push(r);
  return out;
}

/** The tuitions a person belongs to. */
export async function membershipsOfPerson(
  platform: pg.Pool,
  personId: string,
): Promise<PersonRow[]> {
  const { rows } = await platform.query<PersonRow>(
    `${SELECT}
      WHERE u.person_id = $1 AND u.role = 'student' AND u.status = 'active' AND i.closed_at IS NULL
      ORDER BY i.name`,
    [personId],
  );
  return rows;
}

/** Every membership of the person who owns `userId` (a student row), including itself. */
export async function siblingsOf(platform: pg.Pool, userId: string): Promise<PersonRow[]> {
  const { rows } = await platform.query<PersonRow>(
    `${SELECT}
      WHERE u.status = 'active' AND i.closed_at IS NULL AND u.role = 'student'
        AND u.person_id = (SELECT person_id FROM app_user WHERE id = $1)`,
    [userId],
  );
  return rows;
}

// ── sign-in for a profile that is not inside a tuition ────────────────────────────────────────────

const PERSON_REFRESH_DAYS = 30;
const GRACE = '20 seconds';

/** Creates a refresh token for a profile and returns the cookie value ("p." marks it as a profile's). */
export async function createPersonRefresh(platform: pg.Pool, personId: string): Promise<string> {
  const raw = randomToken();
  await platform.query(
    `INSERT INTO person_refresh_token (person_id, token_hash, expires_at)
     VALUES ($1, $2, now() + make_interval(days => $3))`,
    [personId, sha256(raw), PERSON_REFRESH_DAYS],
  );
  return `p.${raw}`;
}

/** Rotates a profile's refresh token (with the same short grace as a tuition's). Returns the person id. */
export async function rotatePersonRefresh(platform: pg.Pool, raw: string): Promise<string | null> {
  const hash = sha256(raw);
  const rotated = await platform.query<{ person_id: string }>(
    `UPDATE person_refresh_token SET revoked_at = now(), rotated_at = now()
      WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now()
      RETURNING person_id`,
    [hash],
  );
  if (rotated.rows[0]) return rotated.rows[0].person_id;
  const grace = await platform.query<{ person_id: string }>(
    `SELECT person_id FROM person_refresh_token
      WHERE token_hash = $1 AND rotated_at > now() - interval '${GRACE}' AND expires_at > now()`,
    [hash],
  );
  return grace.rows[0]?.person_id ?? null;
}

export async function revokePersonRefresh(platform: pg.Pool, raw: string): Promise<void> {
  await platform.query('UPDATE person_refresh_token SET revoked_at = now() WHERE token_hash = $1', [
    sha256(raw),
  ]);
}

export async function revokeAllPersonRefresh(platform: pg.Pool, personId: string): Promise<void> {
  await platform.query(
    'UPDATE person_refresh_token SET revoked_at = now() WHERE person_id = $1 AND revoked_at IS NULL',
    [personId],
  );
}
