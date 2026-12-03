import { Client } from 'pg';

import type { TestDatabase } from '@app/__tests__/__helpers__/pg-test-db';

type Isolation = 'read committed' | 'repeatable read';

/**
 * Set the transaction isolation every new session on this test database starts with
 * (`default_transaction_isolation`), the way a self-hoster may set it on their database or role,
 * and reconnect the test's MikroORM so none of its connections predate it. A pool created
 * afterwards (better-auth's, on first import) is opened under it too. The API's own pools override
 * it (`database/read-committed.ts`), so a test of code that relies on that runs against it here.
 *
 * Fails when a plain session, opened without those pools' options, does not start its transactions
 * at that level, so such a test cannot pass by accident on a database that ignored the setting.
 *
 * Only on a real server (`useTestDatabase({ postgresUrl })`): the database is the file's own copy.
 */
export async function setDefaultIsolation(db: TestDatabase, isolation: Isolation): Promise<void> {
  const name = String(db.orm.config.get('dbName'));
  await db.em().getConnection().execute(`alter database "${name.replaceAll('"', '""')}" set default_transaction_isolation = '${isolation}'`);
  await db.orm.reconnect();

  const config = db.orm.config;
  const plain = new Client({ database: name, host: config.get('host'), password: config.get('password'), port: config.get('port'), user: config.get('user') });
  await plain.connect();
  try {
    await plain.query('begin');
    const { rows: [row] } = await plain.query<{ level: string }>("select current_setting('transaction_isolation') as level");
    await plain.query('commit');
    if (row?.level !== isolation) throw new Error(`The test database still starts transactions at ${String(row?.level)}, not ${isolation}`);
  } finally {
    await plain.end();
  }
}

/** `setDefaultIsolation(db, 'repeatable read')`: the stricter default some servers run with. */
export const defaultToRepeatableRead = (db: TestDatabase): Promise<void> => setDefaultIsolation(db, 'repeatable read');
