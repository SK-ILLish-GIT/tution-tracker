import type { Config } from './config.js';
import type { Db } from './db/pool.js';
import type { Mailer } from './mail.js';

/** `person` is a student's profile signed in on its own, before (or outside) any tuition. */
export type Role = 'admin' | 'teacher' | 'student' | 'platform' | 'person';

export interface AuthPayload {
  sub: string;
  role: Role;
  /** Institute (tenant) id. Absent for the platform super-admin. */
  inst?: string;
}

export interface TenantContext {
  id: string;
  slug: string;
  approvalStatus: 'pending' | 'approved' | 'rejected';
  status: 'active' | 'suspended';
  closed: boolean;
  /** Who handles fees: the admin or the teachers. Set by the platform admin. */
  feesHandledBy: 'admin' | 'teacher';
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: AuthPayload;
    user: AuthPayload;
  }
}

declare module 'fastify' {
  interface FastifyInstance {
    config: Config;
    db: Db;
    mailer: Mailer;
    /** True when the password is known from a data breach. Always false when the check is off. */
    isBreachedPassword(password: string): Promise<boolean>;
  }
  interface FastifyRequest {
    tenant: TenantContext | null;
    /** Set by personGuard: the student's profile id, from a profile or a student token. */
    personId?: string;
  }
}
