import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import { isIP } from 'node:net';
import { ZodError } from 'zod';
import { isBreachedPassword } from './breached.js';
import type { Config } from './config.js';
import { createMailer, type Mailer } from './mail.js';
import type { Db } from './db/pool.js';
import { AppError } from './errors.js';
import { authRoutes } from './routes/auth.js';
import { attendanceReportRoutes } from './routes/attendanceReports.js';
import { attendanceRoutes } from './routes/attendance.js';
import { noticeRoutes } from './routes/notices.js';
import { notificationRoutes } from './routes/notifications.js';
import { batchRoutes } from './routes/batches.js';
import { enrollmentRoutes } from './routes/enrollments.js';
import { feeReportRoutes } from './routes/feeReports.js';
import { feeRoutes } from './routes/fees.js';
import { holidayRoutes } from './routes/holidays.js';
import { instituteRoutes } from './routes/institutes.js';
import { studentRoutes } from './routes/students.js';
import { meRoutes } from './routes/me.js';
import { settingsRoutes } from './routes/settings.js';
import { joinRequestRoutes } from './routes/joinRequests.js';
import { staffRoutes } from './routes/staff.js';
import { tuitionRoutes } from './routes/tuitions.js';
import { sessionRoutes } from './routes/sessions.js';
import { platformAnalyticsRoutes } from './routes/platformAnalytics.js';
import { platformBillingRoutes } from './routes/platformBilling.js';
import { platformRoutes } from './routes/platform.js';

/** Outside services, replaceable so tests never touch the network or send real email. */
export interface Deps {
  mailer?: Mailer;
  fetchImpl?: Parameters<typeof isBreachedPassword>[1];
}

export async function buildApp(config: Config, db: Db, deps: Deps = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger:
      config.NODE_ENV === 'test'
        ? false
        : {
            level: config.LOG_LEVEL,
            // Credentials never go to the logs.
            redact: [
              'req.headers.authorization',
              'req.headers.cookie',
              'res.headers["set-cookie"]',
            ],
          },
    // Only believe X-Forwarded-For when told a trusted proxy is in front (see config.ts).
    trustProxy:
      typeof config.trustProxy === 'number'
        ? // Believe only the nearest N proxies; hop 0 is the connection itself.
          (_address: string, hop: number) => hop < (config.trustProxy as number)
        : config.trustProxy,
    // Every body here is a small JSON document.
    bodyLimit: 100 * 1024,
  });

  app.decorate('config', config);
  app.decorate('db', db);
  app.decorate('mailer', deps.mailer ?? createMailer(config, app.log));
  app.decorate('isBreachedPassword', async (password: string) =>
    config.breachedPasswordCheck ? isBreachedPassword(password, deps.fetchImpl) : false,
  );
  app.decorateRequest('tenant', null);

  await app.register(helmet);
  await app.register(cors, { origin: config.WEB_ORIGIN, credentials: true });
  await app.register(cookie);
  await app.register(jwt, { secret: config.JWT_SECRET });
  await app.register(rateLimit, {
    global: false,
    keyGenerator(request) {
      // Railway sets X-Real-IP at its edge. The Next.js rewrite preserves that header.
      const client = request.headers['x-real-ip'];
      if (config.TRUST_RAILWAY_EDGE === 'true' && typeof client === 'string' && isIP(client)) {
        return client;
      }
      return request.ip;
    },
  });

  app.setErrorHandler((err, request, reply) => {
    if (err instanceof AppError) {
      return reply
        .code(err.status)
        .send({ error: { code: err.code, message: err.message, details: err.details } });
    }
    if (err instanceof ZodError) {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Some fields are invalid',
          details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        },
      });
    }
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) request.log.error(err);
    const code = status === 429 ? 'RATE_LIMITED' : status >= 500 ? 'INTERNAL' : 'BAD_REQUEST';
    return reply.code(status).send({
      error: { code, message: status >= 500 ? 'Something went wrong' : (err as Error).message },
    });
  });

  app.setNotFoundHandler((_req, reply) =>
    reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Route not found' } }),
  );

  await app.register(
    async (v1) => {
      v1.get('/health', async () => ({ status: 'ok' }));
      // For a load balancer or uptime monitor: ok only if both database roles can answer.
      v1.get('/health/ready', async (_request, reply) => {
        try {
          await Promise.all([db.app.query('SELECT 1'), db.platform.query('SELECT 1')]);
          return { status: 'ready' };
        } catch {
          return reply.code(503).send({ status: 'database unavailable' });
        }
      });
      await v1.register(instituteRoutes);
      await v1.register(authRoutes);
      await v1.register(meRoutes);
      await v1.register(batchRoutes);
      await v1.register(enrollmentRoutes);
      await v1.register(studentRoutes);
      await v1.register(holidayRoutes);
      await v1.register(attendanceRoutes);
      await v1.register(attendanceReportRoutes);
      await v1.register(noticeRoutes);
      await v1.register(notificationRoutes);
      await v1.register(feeRoutes);
      await v1.register(feeReportRoutes);
      await v1.register(sessionRoutes);
      await v1.register(settingsRoutes);
      await v1.register(tuitionRoutes);
      await v1.register(joinRequestRoutes);
      await v1.register(staffRoutes);
      await v1.register(platformRoutes);
      await v1.register(platformBillingRoutes);
      await v1.register(platformAnalyticsRoutes);
    },
    { prefix: '/api/v1' },
  );

  return app;
}
