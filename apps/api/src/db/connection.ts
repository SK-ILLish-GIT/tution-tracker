import type { ClientConfig } from 'pg';

// Apply the same TLS policy to both pools and the one-off migration and seed commands.
export function connectionConfig(
  connectionString: string,
  ca = process.env.DATABASE_CA_CERT,
): ClientConfig {
  if (!URL.canParse(connectionString)) throw new Error('Invalid PostgreSQL connection URL');
  const url = new URL(connectionString);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (local && !ca) return { connectionString };

  // node-postgres replaces the entire ssl object if the URL also supplies TLS options.
  if ([...url.searchParams.keys()].some((key) => key.startsWith('ssl'))) {
    throw new Error(
      'Remove ssl options from the PostgreSQL URL; use DATABASE_CA_CERT for a custom CA',
    );
  }
  return {
    connectionString,
    ssl: { rejectUnauthorized: true, ...(ca && { ca: ca.replace(/\\n/g, '\n') }) },
  };
}
