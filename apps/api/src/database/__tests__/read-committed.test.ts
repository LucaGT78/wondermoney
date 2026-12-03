import { Configuration } from '@mikro-orm/core';
import { PostgreSqlConnection } from '@mikro-orm/postgresql';
import { type Db, PgBoss } from 'pg-boss';
import { beforeAll, describe, expect, it } from 'vitest';

import { defaultToRepeatableRead } from '@app/__tests__/__helpers__/default-isolation';
import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';
import { loadConfiguration } from '@app/config/configuration';
import { buildPgBossConfig } from '@app/jobs/pgboss.config';
import { createMikroOrmOptions } from '@app/mikro-orm.config';
import { buildBetterAuthPool } from '@service/auth/better-auth-pool';
import { createOwnedProducerRuntime } from '@service/queue/owned-producer-runtime';

const LEVEL_SQL = "select current_setting('transaction_isolation') as level";

/*
 * Code that takes an advisory lock and then looks for an operation already in progress relies on
 * that look seeing what a racing caller committed while it waited, which only READ COMMITTED gives.
 * A self-hoster may set `default_transaction_isolation` higher on the database or the role, so
 * every pool the API and the worker open starts its transactions at READ COMMITTED regardless.
 * The database here defaults to REPEATABLE READ; each pool is built the way the processes build it,
 * from the database given either way the configuration accepts.
 */
describe.runIf(process.env['TEST_POSTGRES_URL'])('the isolation level of every API and worker connection', () => {
  const db = useTestDatabase({ postgresUrl: process.env['TEST_POSTGRES_URL'] });
  const targets: Record<'DATABASE_URL' | 'DB_*', Record<string, string>> = { 'DATABASE_URL': {}, 'DB_*': {} };

  beforeAll(async () => {
    await defaultToRepeatableRead(db);
    const server = new URL(process.env['TEST_POSTGRES_URL'] ?? '');
    const database = String(db.orm.config.get('dbName'));
    const url = new URL(server);
    url.pathname = `/${encodeURIComponent(database)}`;
    targets.DATABASE_URL = { DATABASE_URL: url.toString(), NODE_ENV: 'test' };
    targets['DB_*'] = {
      DB_DATABASE: database,
      DB_HOST: server.hostname,
      DB_PASSWORD: decodeURIComponent(server.password),
      DB_PORT: server.port || '5432',
      DB_USERNAME: decodeURIComponent(server.username),
      NODE_ENV: 'test',
    };
  });

  describe.each(['DATABASE_URL', 'DB_*'] as const)('with the database given as %s', (given) => {
    it("MikroORM's", async () => {
      const config = new Configuration(createMikroOrmOptions(loadConfiguration('orm-cli', targets[given])), false);
      const connection = new PostgreSqlConnection(config);
      await connection.connect();
      try {
        const rows = await connection.transactional((trx) => connection.execute<{ level: string }[]>(LEVEL_SQL, [], 'all', trx));

        expect(rows[0]?.level).toBe('read committed');
      } finally {
        await connection.close(true);
      }
    });

    // `pg` reads PGOPTIONS only for a connection given no options of its own, so ours carry it.
    it("MikroORM's, keeping the operator's PGOPTIONS but not an isolation level they set", async () => {
      const pgOptions = '-c statement_timeout=1234 -c default_transaction_isolation=serializable';
      const config = new Configuration(createMikroOrmOptions(loadConfiguration('orm-cli', { ...targets[given], PGOPTIONS: pgOptions })), false);
      const connection = new PostgreSqlConnection(config);
      await connection.connect();
      try {
        const rows = await connection.transactional((trx) => connection.execute<{ level: string; timeout: string }[]>(
          `${LEVEL_SQL}, current_setting('statement_timeout') as timeout`,
          [],
          'all',
          trx,
        ));

        expect(rows[0]).toEqual({ level: 'read committed', timeout: '1234ms' });
      } finally {
        await connection.close(true);
      }
    });

    it("better-auth's, which still looks for its tables in the better_auth schema", async () => {
      const pool = buildBetterAuthPool(targets[given]);
      const client = await pool.connect();
      try {
        await client.query('begin');
        const { rows: [row] } = await client.query<{ level: string; searchPath: string }>(`${LEVEL_SQL}, current_setting('search_path') as "searchPath"`);
        await client.query('commit');

        expect(row).toEqual({ level: 'read committed', searchPath: 'better_auth' });
      } finally {
        client.release();
        await pool.end();
      }
    });

    // pg-boss sends one statement at a time, each in the transaction Postgres starts for it.
    it("the worker's pg-boss", async () => {
      const boss = new PgBoss(buildPgBossConfig(targets[given]));
      const database = boss.getDb() as Db & { close(): Promise<void>; open(): Promise<void> };
      await database.open();
      try {
        const { rows } = await database.executeSql(LEVEL_SQL);

        expect(rows[0]).toEqual({ level: 'read committed' });
      } finally {
        await database.close();
      }
    });

    it("the API process's own pg-boss producer", async () => {
      const databases: Db[] = [];
      const runtime = createOwnedProducerRuntime({
        createBoss: (options) => {
          databases.push(options.db);
          return new PgBoss(options);
        },
        env: targets[given],
      });
      try {
        const [database] = databases;
        if (!database) throw new Error('The producer runtime built no pg-boss');
        const { rows } = await database.executeSql(LEVEL_SQL);

        expect(rows[0]).toEqual({ level: 'read committed' });
      } finally {
        await runtime.dispose();
      }
    });
  });
});
