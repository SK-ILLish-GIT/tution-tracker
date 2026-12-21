import { z } from 'zod';

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().default(4000),
    ADMIN_DATABASE_URL: z.string().optional(),
    DATABASE_URL: z.string(),
    PLATFORM_DATABASE_URL: z.string(),
    JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
    WEB_ORIGIN: z.string().default('http://localhost:3000'),
    AUTH_RATE_LIMIT_MAX: z.coerce.number().default(10),
    // A classroom may restore hundreds of existing sessions from one public IP.
    REFRESH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(600),
    /** Most database connections the API holds for tenant requests (Postgres must allow at least this many). */
    DB_POOL_MAX: z.coerce.number().int().min(2).max(100).default(10),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    /**
     * Whether to believe X-Forwarded-For. Leave it false unless the API sits behind a reverse proxy
     * you control; then set the number of proxies in front of it (usually 1). Believing the header
     * with no proxy lets anyone pick their own IP and walk around the login rate limit.
     */
    TRUST_PROXY: z
      .string()
      .default('false')
      .refine(
        (v) => v === 'true' || v === 'false' || /^\d+$/.test(v),
        'Use true, false or a number',
      ),
    /** Look new passwords up in the Pwned Passwords range API. Defaults to on in production. */
    BREACHED_PASSWORD_CHECK: z.enum(['true', 'false']).optional(),
    MAIL_TRANSPORT: z.enum(['log', 'smtp']).default('log'),
    SMTP_URL: z.string().optional(),
    MAIL_FROM: z.string().default('Tuitioni <no-reply@localhost>'),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== 'production') return;
    const problem = (path: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message });
    if (/change-?me|dev-only|test-secret|example|secret-secret/i.test(env.JWT_SECRET)) {
      problem('JWT_SECRET', 'Looks like a placeholder. Generate one with: openssl rand -hex 32');
    }
    if (!env.WEB_ORIGIN.startsWith('https://')) {
      problem('WEB_ORIGIN', 'Must be an https:// origin in production');
    }
    if (env.MAIL_TRANSPORT !== 'smtp' || !env.SMTP_URL) {
      problem(
        'MAIL_TRANSPORT',
        'Production needs MAIL_TRANSPORT=smtp and SMTP_URL, or password reset emails go nowhere',
      );
    }
  })
  .transform((env) => ({
    ...env,
    trustProxy:
      env.TRUST_PROXY === 'true'
        ? true
        : env.TRUST_PROXY === 'false'
          ? false
          : Number(env.TRUST_PROXY),
    breachedPasswordCheck:
      (env.BREACHED_PASSWORD_CHECK ?? String(env.NODE_ENV === 'production')) === 'true',
  }));

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment:\n${issues}`);
  }
  return parsed.data;
}
