import { randomUUID } from 'node:crypto';

import express from 'express';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

// The real better-auth behind the real application middleware, against a real database built from
// the migrations (its `better_auth` schema has no entities). The module builds its pool from `DB_*`
// when it is first imported, so it is imported only once the test database exists.
vi.unmock('@service/auth/better-auth');

const makeRouter = () => {
  const router = express.Router();
  router.all('/', (_req, res) => res.status(200).json({ ok: true }));
  return router;
};

vi.mock('@app/database/di', () => ({
  connectDatabase: vi.fn().mockResolvedValue({
    em: {
      fork: vi.fn(() => ({ getConnection: () => ({ isConnected: vi.fn().mockResolvedValue(true) }) })),
      getConnection: () => ({ isConnected: vi.fn().mockResolvedValue(true) }),
    },
  }),
  DI: {
    em: {
      fork: vi.fn(() => ({ getConnection: () => ({ isConnected: vi.fn().mockResolvedValue(true) }) })),
      getConnection: () => ({ isConnected: vi.fn().mockResolvedValue(true) }),
    },
  },
}));
vi.mock('@route/account', () => ({ default: makeRouter() }));
vi.mock('@route/admin', () => ({ default: makeRouter() }));
vi.mock('@route/assistant', () => ({ default: makeRouter() }));
vi.mock('@route/auth', () => ({ default: makeRouter() }));
vi.mock('@route/banking', () => ({ default: makeRouter() }));
vi.mock('@route/budget', () => ({ default: makeRouter() }));
vi.mock('@route/portfolio', () => ({ default: makeRouter() }));
vi.mock('@route/portfolio-import-session', () => ({ default: makeRouter() }));
vi.mock('@route/user', () => ({ default: makeRouter() }));
vi.mock('@service/sentry', () => ({}));

import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';
import { type RawClient, rawClient, type RawResponse } from '@app/__tests__/__helpers__/raw-http';
import { demoPersona } from '@app/database/seeders/demo/demo-fixtures';

type BetterAuthModule = typeof import('@service/auth/better-auth');

const DEMO_NAME = 'Sofia Martins';
const ORIGIN = 'http://localhost:3000';

/*
 * A demo session sends account changes on paths that start with a prefix the demo guard lets
 * through but that better-auth would resolve to an account route. None of them reaches it: the
 * shared account keeps its name and the other visitors keep their sessions. Signing in and out,
 * and a regular account's own changes, work as before. Needs a real server (`TEST_POSTGRES_URL`):
 * the harness builds the `better_auth` schema only there.
 */
describe.runIf(process.env['TEST_POSTGRES_URL'])('better-auth behind the application middleware', () => {
  const db = useTestDatabase({ postgresUrl: process.env['TEST_POSTGRES_URL'], schema: 'migrations' });
  let auth: BetterAuthModule;
  let client: RawClient;

  beforeAll(async () => {
    const server = new URL(process.env['TEST_POSTGRES_URL'] ?? '');
    Object.assign(process.env, {
      ADMIN_API_KEY: 'admin-key',
      BETTER_AUTH_SECRET: 'demo-auth-guard-test-secret-0123456789abcdef',
      DB_DATABASE: String(db.orm.config.get('dbName')),
      DB_HOST: server.hostname,
      DB_PASSWORD: decodeURIComponent(server.password),
      DB_PORT: server.port || '5432',
      DB_USERNAME: decodeURIComponent(server.username),
      PORT: '3001',
    });
    auth = await import('@service/auth/better-auth');
    const { default: Application } = await import('../app');
    const app = new Application();
    await app.connect();
    await app.init(false);
    client = await rawClient(app.host);
  }, 60_000);

  afterAll(async () => {
    await client.close();
    await auth.closeBetterAuthPool();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  const sql = <T extends object>(text: string, values: unknown[] = []) => db.em().getConnection().execute<T[]>(text, values);
  const nameOf = async (userId: string) => (await sql<{ name: string }>('select name from better_auth."user" where id = ?', [userId]))[0]?.name;
  const cookieOf = (session: { cookieName: string; cookieValue: string }) => `${session.cookieName}=${session.cookieValue}`;
  const sessionCookies = (res: RawResponse) => (res.headers['set-cookie'] ?? []).map((value) => value.split(';')[0]).join('; ');

  async function demoVisitors() {
    const demo = await auth.ensureDemoAuthUser({ email: demoPersona.email, name: DEMO_NAME });
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
    const visitor = await auth.createDemoSession({ expiresAt, userId: demo.id });
    const otherVisitor = await auth.createDemoSession({ expiresAt, userId: demo.id });
    return { demo, otherVisitor: cookieOf(otherVisitor), visitor: cookieOf(visitor) };
  }

  const send = (method: string, path: string, cookie: string, extra: { body?: unknown; headers?: Record<string, string> } = {}) =>
    client.send(method, path, { body: method === 'GET' ? undefined : (extra.body ?? {}), headers: { cookie, origin: ORIGIN, ...extra.headers } });

  it.each([
    '/api/auth/sign-in/%2e%2e/update-user',
    '/api/auth/sign-in/%2E%2E/update-user',
    '/api/auth/sign-in/../update-user',
    '/api/auth/sign-in/..\\update-user',
    '/api/auth/sign-in/%2e%2e%5cupdate-user',
  ])('keeps the shared account\'s name when the demo session sends %s', async (path) => {
    const { demo, visitor } = await demoVisitors();

    const res = await send('POST', path, visitor, { body: { name: 'Changed' } });

    expect([400, 403]).toContain(res.status);
    expect(await nameOf(demo.id)).toBe(DEMO_NAME);
  });

  it('keeps the shared account\'s name when a forwarded protocol header would move sign-in to update-user', async () => {
    const { demo, visitor } = await demoVisitors();

    const res = await send('POST', '/api/auth/sign-in/email', visitor, {
      body: { name: 'Changed' },
      headers: { 'x-forwarded-proto': 'http://localhost/api/auth/update-user?' },
    });

    expect([400, 403]).toContain(res.status);
    expect(await nameOf(demo.id)).toBe(DEMO_NAME);
  });

  it('keeps the other demo visitors signed in and their sessions unlisted', async () => {
    const { otherVisitor, visitor } = await demoVisitors();

    const revoke = await send('POST', '/api/auth/sign-in/%2e%2e/revoke-other-sessions', visitor);
    const list = await send('GET', '/api/auth/sign-in/%2e%2e/list-sessions', visitor);

    expect([400, 403]).toContain(revoke.status);
    expect([400, 403]).toContain(list.status);
    expect(list.body).not.toContain('token');
    expect(JSON.parse((await send('GET', '/api/auth/get-session', otherVisitor)).body)).toMatchObject({ user: { email: demoPersona.email } });
  });

  it('lets the demo session read itself and sign out', async () => {
    const { visitor } = await demoVisitors();

    const session = await send('GET', '/api/auth/get-session?disableCookieCache=true', visitor);
    expect(session.status).toBe(200);
    expect(JSON.parse(session.body)).toMatchObject({ user: { email: demoPersona.email } });

    expect((await send('POST', '/api/auth/sign-out', visitor)).status).toBe(200);
    expect(JSON.parse((await send('GET', '/api/auth/get-session', visitor)).body)).toBeNull();
  });

  it('lets a regular account sign in with a query string, change its name and sign out', async () => {
    const email = `owner-${randomUUID()}@example.test`;
    const password = 'correct horse battery staple';
    const user = await auth.createBetterAuthUser({ email, name: 'Owner', password });

    const signIn = await send('POST', '/api/auth/sign-in/email?callbackURL=%2Fdashboard%3Ftab%3Dall', '', { body: { email, password } });
    expect(signIn.status).toBe(200);
    const cookie = sessionCookies(signIn);

    expect(JSON.parse((await send('GET', '/api/auth/get-session', cookie)).body)).toMatchObject({ user: { email } });
    expect((await send('POST', '/api/auth/update-user', cookie, { body: { name: 'Renamed' } })).status).toBe(200);
    expect(await nameOf(user.id)).toBe('Renamed');
    expect((await send('POST', '/api/auth/sign-out', cookie)).status).toBe(200);
  });

  it('hands a social sign-in callback with its query string to better-auth', async () => {
    const res = await send('GET', '/api/auth/callback/google?code=4%2F0Ab..%5Cx&state=a%2Fb&scope=email%20profile', '');

    // No Google client in this environment: better-auth itself sends the browser back with an error.
    expect(res.status).toBe(302);
    expect(res.headers.location).toMatch(/error=/);
  });
});
