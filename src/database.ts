import { Logger } from '@nestjs/common';
import pg from 'pg';

export function createPool(connectionString: string): pg.Pool {
  const pool = new pg.Pool({
    connectionString,
    // The smallest Cloud SQL allows 25 connections. Three instances use 9, and 18 while a new
    // revision replaces the old one.
    max: 3,
    // Bounded, so a stuck database becomes a 5xx and the provider retries.
    connectionTimeoutMillis: 3_000,
    statement_timeout: 3_000,
    query_timeout: 4_000,
  });
  // Without a listener, a dropped idle connection would crash the process.
  pool.on('error', (error) =>
    new Logger('Database').warn(`idle connection lost: ${error.message}`),
  );
  return pool;
}
