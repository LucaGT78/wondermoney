import { Pool } from 'pg';

import { readCommittedStartupOptions } from '@app/database/read-committed';
import { databaseUrlOrThrow } from '@config/database-target';

/**
 * The Postgres schema better-auth's tables live in, on the same database MikroORM uses. MikroORM
 * stays confined to `public`, so the two migration tools never collide. This mirrors the pg-boss
 * pattern (its own `pgboss` schema on the same database).
 */
export const BETTER_AUTH_SCHEMA = 'better_auth';

/**
 * Build a dedicated pg Pool for better-auth from the same database settings the app and pg-boss
 * use (`DATABASE_URL`, or `DB_*`: `config/database-target.ts`). Its connections pin `search_path`
 * to the `better_auth` schema, so every query (and better-auth's own CLI-generated schema) resolves
 * there instead of `public`, and start their transactions at READ COMMITTED, after the operator's
 * `PGOPTIONS` (`database/read-committed.ts`).
 */
export const buildBetterAuthPool = (env: NodeJS.ProcessEnv = process.env): Pool => {
  const options = readCommittedStartupOptions(`-c search_path=${BETTER_AUTH_SCHEMA}`, env);
  const url = databaseUrlOrThrow(env);
  if (url) return new Pool({ connectionString: url, options });

  const host = env['DB_HOST'];
  const port = env['DB_PORT'];
  const database = env['DB_DATABASE'];
  const username = env['DB_USERNAME'];
  const password = env['DB_PASSWORD'];

  if (!host || !port || !database || !username || !password) {
    throw new Error(
      'Invalid DB data in .env file for better-auth; expected DATABASE_URL, or DB_HOST, DB_PORT, DB_DATABASE, DB_USERNAME, DB_PASSWORD',
    );
  }

  const credentials = `${encodeURIComponent(username)}:${encodeURIComponent(password)}@`;
  const connectionString = `postgres://${credentials}${host}:${port}/${encodeURIComponent(database)}`;

  return new Pool({ connectionString, options });
};
