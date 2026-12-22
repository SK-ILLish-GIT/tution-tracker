import pg from 'pg';
import { requireLocalDatabase } from '../scripts/local-database.js';
import { runMigrations } from '../src/db/migrate.js';
import { testUrls } from './urls.js';

// Rebuilds the test database schema from the migrations before every run.
export default async function setup(): Promise<void> {
  requireLocalDatabase(testUrls, 'attendance_test');
  const client = new pg.Client({ connectionString: testUrls.admin });
  await client.connect();
  try {
    await client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  } finally {
    await client.end();
  }
  await runMigrations(testUrls.admin);
}
