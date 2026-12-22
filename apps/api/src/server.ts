import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createDb, verifyRuntimeRoles } from './db/pool.js';
import { startSessionJob } from './jobs.js';

const config = loadConfig();
const db = createDb(
  { app: config.DATABASE_URL, platform: config.PLATFORM_DATABASE_URL },
  { appMax: config.DB_POOL_MAX, ca: config.DATABASE_CA_CERT },
);
if (config.NODE_ENV === 'production') await verifyRuntimeRoles(db);
const app = await buildApp(config, db);

const stopJobs = startSessionJob(db, app.log);

const shutdown = async () => {
  stopJobs();
  await app.close();
  await db.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await app.listen({ port: config.PORT, host: '0.0.0.0' });
