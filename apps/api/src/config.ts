import { z } from 'zod';

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().default(4000),
    ADMIN_DATABASE_URL: z.string().optional(),
    DATABASE_URL: z.string().min(1),
    PLATFORM_DATABASE_URL: z.string().min(1),
    DATABASE_CA_CERT: z.string().trim().optional(),
    JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
    WEB_ORIGIN: z.string().default('http://localhost:3000'),
    AUTH_RATE_LIMIT_MAX: z.coerce.number().default(10),
    // A classroom may restore hundreds of existing sessions from one public IP.
    REFRESH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(600),
    /** Most database connections the API holds for tenant requests (Postgres must allow at least this many). */
    DB_POOL_MAX: z.coerce.number().int().min(2).max(100).default(10),
    // Only enable when all API traffic comes from the private Railway web proxy.
    TRUST_RAILWAY_EDGE: z.enum(['true', 'false']).default('false'),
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
    MAIL_TRANSPORT: z.enum(['log', 'smtp', 'resend']).default('log'),
    SMTP_URL: z.string().optional(),
    RESEND_API_KEY: z.string().trim().optional(),
    MAIL_FROM: z.string().default('Tuitioni <no-reply@localhost>'),
  })
  .superRefine((env, ctx) => {
    const problem = (path: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message });
    if (env.MAIL_TRANSPORT === 'resend') {
      if (!env.RESEND_API_KEY) problem('RESEND_API_KEY', 'Required for Resend');
      const sender = env.MAIL_FROM.match(/<([^<>]+)>$/)?.[1] ?? env.MAIL_FROM;
      if (!z.string().email().safeParse(sender).success)
        problem('MAIL_FROM', 'Set a sender address on a verified Resend domain');
    }
    if (env.NODE_ENV !== 'production') return;
    if (/change-?me|dev-only|test-secret|example|secret-secret/i.test(env.JWT_SECRET)) {
      problem('JWT_SECRET', 'Looks like a placeholder. Generate one with: openssl rand -hex 32');
    }
    if (
      !URL.canParse(env.WEB_ORIGIN) ||
      !env.WEB_ORIGIN.startsWith('https://') ||
      new URL(env.WEB_ORIGIN).origin !== env.WEB_ORIGIN
    ) {
      problem('WEB_ORIGIN', 'Use the public HTTPS origin without a path or trailing slash');
    }
    if (env.MAIL_TRANSPORT === 'log')
      problem('MAIL_TRANSPORT', 'Production requires smtp or resend for password reset emails');
    if (env.MAIL_TRANSPORT === 'smtp' && !env.SMTP_URL)
      problem('SMTP_URL', 'Required for SMTP in production');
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
