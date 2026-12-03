import { randomUUID } from 'node:crypto';

import express from 'express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// The real better-auth, against a real database built from the migrations (its `better_auth`
// schema has no entities). Its pool reads `DB_*` when the module is first imported, so it is
// imported only once the test database exists.
vi.unmock('@service/auth/better-auth');

import { defaultToRepeatableRead } from '@app/__tests__/__helpers__/default-isolation';
import { seedHousehold } from '@app/__tests__/__helpers__/finance-fixtures';
import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';
import { HouseholdInvite, HouseholdInviteStatus } from '@entity/HouseholdInvite';

type BetterAuthModule = typeof import('@service/auth/better-auth');

const APP = 'https://app.example.test';
const PASSWORD = 'correct horse battery staple';

async function waitFor(condition: () => Promise<boolean>, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for concurrent sign-ups to line up');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

/*
 * On a fresh instance with `SIGNUP_MODE=closed` or `invite`, the first account is allowed so
 * whoever installs the server can get in — and only that one. Several sign-ups arriving at the
 * same moment must serialize across the existence check and the user insert so at most one wins
 * the first-account slot and the rest receive 403 `SIGNUP_DISABLED`.
 * Needs a real server (`TEST_POSTGRES_URL`) so concurrent sessions contend on a pool.
 *
 * The database here defaults to REPEATABLE READ, as a self-hoster may set it: the gate looks for a
 * user again after waiting on its lock, which sees a racing sign-up's committed user only when
 * better-auth's transactions run at READ COMMITTED whatever the database's default.
 */
describe.runIf(process.env['TEST_POSTGRES_URL'])('signup policy first-user concurrency in better-auth', () => {
  const db = useTestDatabase({ postgresUrl: process.env['TEST_POSTGRES_URL'], schema: 'migrations' });
  let auth: BetterAuthModule;
  let app: express.Express;
  const originalSignupMode = process.env['SIGNUP_MODE'];

  beforeAll(async () => {
    await defaultToRepeatableRead(db);
    const server = new URL(process.env['TEST_POSTGRES_URL'] ?? '');
    Object.assign(process.env, {
      BETTER_AUTH_SECRET: 'signup-policy-test-secret-'.padEnd(40, '0'),
      DB_DATABASE: String(db.orm.config.get('dbName')),
      DB_HOST: server.hostname,
      DB_PASSWORD: decodeURIComponent(server.password),
      DB_PORT: server.port || '5432',
      DB_USERNAME: decodeURIComponent(server.username),
    });
    auth = await import('@service/auth/better-auth');
    app = express();
    app.all('/api/auth/*splat', auth.authHandler);
  }, 60_000);

  afterAll(async () => {
    if (originalSignupMode === undefined) delete process.env['SIGNUP_MODE'];
    else process.env['SIGNUP_MODE'] = originalSignupMode;
    await auth.closeBetterAuthPool();
  });

  beforeEach(async () => {
    await db.em().getConnection().execute('delete from better_auth."user"');
  });

  afterEach(() => {
    if (originalSignupMode === undefined) delete process.env['SIGNUP_MODE'];
    else process.env['SIGNUP_MODE'] = originalSignupMode;
  });

  const signUp = (email: string) =>
    request(app)
      .post('/api/auth/sign-up/email')
      .set('Origin', APP)
      .send({ email, name: email.split('@')[0], password: PASSWORD });

  const userCount = async () => {
    const [row] = await db.em().getConnection().execute<{ count: number }[]>(
      'select count(*)::int as count from better_auth."user"',
    );
    return row?.count ?? 0;
  };

  /**
   * Hold `better_auth."user"` under a SHARE lock while `emails` all attempt to sign up: SELECTs
   * still run (so every request observes the empty table), while INSERTs block until every
   * concurrent request has lined up on a Postgres lock and the gate releases.
   */
  async function raceSignUps(emails: string[]) {
    const gate = db.em();
    await gate.begin();
    try {
      await gate.getConnection().execute('lock table better_auth."user" in share mode', [], 'all', gate.getTransactionContext());
      const responses = Promise.all(emails.map((email) => signUp(email)));
      await waitFor(async () => {
        const [row] = await db.em().getConnection().execute<{ waiting: number }[]>(
          `select count(*)::int as waiting from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`,
        );
        return row?.waiting === emails.length;
      });
      await gate.commit();
      return await responses;
    } catch (error) {
      await gate.rollback().catch(() => undefined);
      throw error;
    }
  }

  it.each(['closed', 'invite'] as const)(
    'admits exactly one first account when concurrent sign-ups race on an empty instance with SIGNUP_MODE=%s',
    async (mode) => {
      process.env['SIGNUP_MODE'] = mode;
      const emails = ['ada@example.test', 'alan@example.test', 'grace@example.test', 'edsger@example.test'];

      const responses = await raceSignUps(emails);

      const allowed = responses.filter((res) => res.status === 200);
      const refused = responses.filter((res) => res.status === 403);
      expect(allowed).toHaveLength(1);
      expect(refused).toHaveLength(emails.length - 1);
      for (const res of refused) {
        expect(res.body).toMatchObject({ code: 'SIGNUP_DISABLED' });
      }
      expect(await userCount()).toBe(1);
    },
  );

  it('still allows all concurrent sign-ups when SIGNUP_MODE=open', async () => {
    process.env['SIGNUP_MODE'] = 'open';
    const emails = ['open-1@example.test', 'open-2@example.test', 'open-3@example.test'];

    const responses = await raceSignUps(emails);

    expect(responses.every((res) => res.status === 200)).toBe(true);
    expect(await userCount()).toBe(emails.length);
  });

  it('admits an invited email and refuses an uninvited one on a non-empty instance with SIGNUP_MODE=invite', async () => {
    process.env['SIGNUP_MODE'] = 'invite';
    expect((await signUp('owner@example.test')).status).toBe(200);

    const em = db.em();
    const household = await seedHousehold(em);
    em.create(HouseholdInvite, {
      emailAddress: 'Invited@Example.Test',
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      inviterAppuserKey: household.appuser,
      status: HouseholdInviteStatus.PENDING,
      tenantKey: household.tenant,
      token: randomUUID(),
    }, { partial: true });
    await em.flush();

    const [invitedRes, strangerRes] = await Promise.all([
      signUp('invited@example.test'),
      signUp('stranger@example.test'),
    ]);

    expect(invitedRes.status).toBe(200);
    expect(strangerRes.status).toBe(403);
    expect(strangerRes.body).toMatchObject({ code: 'SIGNUP_DISABLED' });
    expect(await userCount()).toBe(2);
  });

  it('does not deadlock the pool when more concurrent sign-ups arrive than pool connections', async () => {
    process.env['SIGNUP_MODE'] = 'closed';
    const emails = Array.from({ length: 12 }, (_, index) => `burst-${index}@example.test`);

    const responses = await Promise.all(emails.map((email) => signUp(email)));

    const allowed = responses.filter((res) => res.status === 200);
    const refused = responses.filter((res) => res.status === 403);
    expect(allowed).toHaveLength(1);
    expect(refused).toHaveLength(emails.length - 1);
    expect(await userCount()).toBe(1);
  });
});
