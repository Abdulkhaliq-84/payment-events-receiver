import { Logger } from '@nestjs/common';
import pg from 'pg';

export function createPool(connectionString: string): pg.Pool {
  const pool = new pg.Pool({
    connectionString,
    // Small on purpose: Cloud Run runs several instances against one small database.
    max: 5,
    // Bounded, so a stuck database becomes a 5xx and the provider retries.
    connectionTimeoutMillis: 5_000,
    statement_timeout: 5_000,
    query_timeout: 6_000,
  });
  // Without a listener, a dropped idle connection would crash the process.
  pool.on('error', (error) =>
    new Logger('Database').warn(`idle connection lost: ${error.message}`),
  );
  return pool;
}
