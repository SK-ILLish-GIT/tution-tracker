import pg from 'pg';
import { hashPassword, passwordSchema } from '../security.js';
import { connectionConfig } from './connection.js';

// Creates (or updates the password of) the platform super-admin.
// Credentials come from the environment so none are committed to the repo.
const email = process.env.SEED_ADMIN_EMAIL;
const password = process.env.SEED_ADMIN_PASSWORD;
const url = process.env.PLATFORM_DATABASE_URL;
if (!email || !password || !url) {
  throw new Error('Set SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD and PLATFORM_DATABASE_URL');
}
passwordSchema.parse(password);

const client = new pg.Client(connectionConfig(url));
await client.connect();
try {
  await client.query(
    `INSERT INTO platform_admin (email, password_hash, name) VALUES (lower($1), $2, $3)
     ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash`,
    [email, await hashPassword(password), process.env.SEED_ADMIN_NAME ?? 'Platform Admin'],
  );
  console.log(`Super-admin ready: ${email}`);
} finally {
  await client.end();
}
