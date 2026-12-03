import type { TestDatabase } from '@app/__tests__/__helpers__/pg-test-db';

type Isolation = 'read committed' | 'repeatable read';

/**
 * Set the transaction isolation every new session on this test database starts with
 * (`default_transaction_isolation`), the way a self-hoster may set it on their database or role,
 * and reconnect the test's MikroORM so its pool picks it up. A pool created afterwards (better-auth's,
 * on first import) gets it too. Fails when a new transaction does not start at that level, so a
 * test of code that must pin its own level cannot pass by accident.
 *
 * Only on a real server (`useTestDatabase({ postgresUrl })`): the database is the file's own copy.
 */
export async function setDefaultIsolation(db: TestDatabase, isolation: Isolation): Promise<void> {
  const name = String(db.orm.config.get('dbName')).replaceAll('"', '""');
  await db.em().getConnection().execute(`alter database "${name}" set default_transaction_isolation = '${isolation}'`);
  await db.orm.reconnect();
  const level = await db.em().transactional(async (em) => {
    const [row] = await em.getConnection().execute<{ level: string }[]>(
      "select current_setting('transaction_isolation') as level",
      [],
      'all',
      em.getTransactionContext(),
    );
    return row?.level;
  });
  if (level !== isolation) throw new Error(`The test database still starts transactions at ${String(level)}, not ${isolation}`);
}

/** `setDefaultIsolation(db, 'repeatable read')`: the stricter default some servers run with. */
export const defaultToRepeatableRead = (db: TestDatabase): Promise<void> => setDefaultIsolation(db, 'repeatable read');
