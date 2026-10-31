import type { FastifyInstance, FastifyReply } from 'fastify';
import type pg from 'pg';
import { randomToken, sha256 } from './security.js';

const REFRESH_DAYS = 30;
const COOKIE_NAME = 'refresh';
const COOKIE_PATH = '/api/v1/auth';

export interface SessionUser {
  id: string;
  role: 'teacher' | 'student';
  email: string;
  full_name: string;
}

export interface SessionInstitute {
  id: string;
  slug: string;
  name: string;
  approval_status: string;
  status: string;
}

export function setRefreshCookie(app: FastifyInstance, reply: FastifyReply, value: string): void {
  reply.setCookie(COOKIE_NAME, value, {
    httpOnly: true,
    sameSite: 'lax',
    secure: app.config.NODE_ENV === 'production',
    path: COOKIE_PATH,
    maxAge: REFRESH_DAYS * 24 * 60 * 60,
  });
}

export function clearRefreshCookie(reply: FastifyReply): void {
  reply.clearCookie(COOKIE_NAME, { path: COOKIE_PATH });
}

export const REFRESH_COOKIE_NAME = COOKIE_NAME;

/** Creates a refresh token row (inside the caller's tenant transaction) and returns the cookie value. */
export async function createRefreshToken(
  client: pg.PoolClient,
  instituteId: string,
  userId: string,
): Promise<string> {
  const raw = randomToken();
  await client.query(
    `INSERT INTO refresh_token (institute_id, user_id, token_hash, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(days => $4))`,
    [instituteId, userId, sha256(raw), REFRESH_DAYS],
  );
  // The institute id prefix lets /auth/refresh bind the tenant before it can query under RLS.
  return `${instituteId}.${raw}`;
}

export function signAccessToken(app: FastifyInstance, user: SessionUser, instituteId: string) {
  return app.jwt.sign({ sub: user.id, role: user.role, inst: instituteId }, { expiresIn: '15m' });
}

export function sessionBody(accessToken: string, user: SessionUser, institute: SessionInstitute) {
  return {
    accessToken,
    user: { id: user.id, role: user.role, email: user.email, fullName: user.full_name },
    institute: {
      id: institute.id,
      slug: institute.slug,
      name: institute.name,
      approvalStatus: institute.approval_status,
      status: institute.status,
    },
  };
}

/** A student's profile signed in on its own: no tuition, so no institute in the token. */
export function signPersonToken(app: FastifyInstance, personId: string) {
  return app.jwt.sign({ sub: personId, role: 'person' }, { expiresIn: '15m' });
}

export function personSessionBody(
  accessToken: string,
  person: { id: string; email: string; full_name: string },
) {
  return {
    accessToken,
    user: { id: person.id, role: 'person' as const, email: person.email, fullName: person.full_name },
    institute: null,
  };
}
