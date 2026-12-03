/**
 * The `pg` startup `options` that make a connection start every transaction at READ COMMITTED,
 * whatever `default_transaction_isolation` the database, the role or `postgresql.conf` sets.
 *
 * Every pool the API and the worker open passes it: MikroORM's (`mikro-orm.config.ts`),
 * better-auth's (`services/auth/better-auth-pool.ts`) and pg-boss's (`jobs/pgboss.config.ts`, and
 * the HTTP process's own producer pool). Code that takes an advisory lock and then checks for an
 * operation already in progress, or for existing data, relies on it: at READ COMMITTED the check
 * after the lock takes a new snapshot and sees what a racing caller committed during the wait,
 * where a REPEATABLE READ transaction would reuse the snapshot of its first statement and let both
 * callers through.
 *
 * A startup option rather than a `SET` on connect: it is in force from the first statement, and
 * `RESET ALL` returns to it. A connection pooler that drops or refuses startup `options` already
 * breaks better-auth, whose `search_path` is set the same way.
 *
 * The space in the value is escaped with a backslash, as the server parses `options`.
 */
export const READ_COMMITTED_STARTUP_OPTION = '-c default_transaction_isolation=read\\ committed';
