import type { Config } from './config.js';
import type { Db } from './db/pool.js';
import type { Mailer } from './mail.js';

export type Role = 'teacher' | 'student' | 'platform';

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
  }
}
