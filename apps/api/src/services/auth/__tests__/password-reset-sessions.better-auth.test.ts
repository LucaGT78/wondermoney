import { randomUUID } from 'node:crypto';

import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// The real better-auth and the real `requireAuth`, against a real database built from the
// migrations (its `better_auth` schema has no entities). Its pool reads `DB_*` when the module is
// first imported, so it and the middleware that imports it are imported only once the database
// exists. The reset email is caught before it is sent, for its link.
const resetLinks = vi.hoisted(() => [] as string[]);
vi.unmock('@service/auth/better-auth');
vi.mock('@service/email/email', async (importOriginal) => ({
  ...await importOriginal<object>(),
  sendPasswordResetEmail: vi.fn((_to: unknown, link: string) => {
    resetLinks.push(link);
    return Promise.resolve();
  }),
}));

import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';
import { errorHandler } from '@middleware/error-handler';

type BetterAuthModule = typeof import('@service/auth/better-auth');

const APP = 'https://app.example.test';
const PASSWORD = 'correct horse battery staple';
const NEW_PASSWORD = 'a whole new passphrase';

/*
 * A password reset proves the inbox, so it ends every session the account had before it: other
 * browsers and QR-paired phones alike, on better-auth's own routes and on the `/v1` routes behind
 * `requireAuth`. The new password then signs in. A password change that signs out other devices
 * (what the web and mobile clients send) does the same and keeps the caller signed in.
 * Needs a real server (`TEST_POSTGRES_URL`).
 */
describe.runIf(process.env['TEST_POSTGRES_URL'])('sessions across a password reset', () => {
  const db = useTestDatabase({ postgresUrl: process.env['TEST_POSTGRES_URL'], schema: 'migrations' });
  let auth: BetterAuthModule;
  let app: express.Express;

  beforeAll(async () => {
    const server = new URL(process.env['TEST_POSTGRES_URL'] ?? '');
    Object.assign(process.env, {
      BETTER_AUTH_SECRET: 'password-reset-sessions-test-secret-0123456789',
      DB_DATABASE: String(db.orm.config.get('dbName')),
      DB_HOST: server.hostname,
      DB_PASSWORD: decodeURIComponent(server.password),
      DB_PORT: server.port || '5432',
      DB_USERNAME: decodeURIComponent(server.username),
    });
    auth = await import('@service/auth/better-auth');
    const { requireAuth } = await import('@middleware/auth');
    app = express();
    app.all('/api/auth/*splat', auth.authHandler);
    app.get('/v1/whoami', requireAuth, (req, res) => {
      res.json({ userId: req.authUser?.user.id });
    });
    app.use(errorHandler);
  }, 60_000);

  afterAll(async () => {
    await auth.closeBetterAuthPool();
  });

  beforeEach(() => {
    resetLinks.length = 0;
  });

  const sql = <T extends object>(text: string, values: unknown[] = []) => db.em().getConnection().execute<T[]>(text, values);
  const sessionCount = async (userId: string) => (await sql('select id from better_auth.session where "userId" = ?', [userId])).length;
  const cookieOf = (response: request.Response) => (response.headers['set-cookie'] as unknown as string[] | undefined ?? [])
    .map((cookie) => cookie.split(';')[0])
    .join('; ');
  const post = (path: string, body: object, cookie?: string) => {
    const call = request(app).post(`/api/auth${path}`).set('Origin', APP);
    return (cookie ? call.set('Cookie', cookie) : call).send(body);
  };
  const signIn = async (email: string, password: string) => cookieOf(await post('/sign-in/email', { email, password }).expect(200));
  const whoami = (cookie: string) => request(app).get('/v1/whoami').set('Cookie', cookie);
  const getSession = async (cookie: string) => (await request(app).get('/api/auth/get-session').set('Origin', APP).set('Cookie', cookie).expect(200)).body as unknown;

  async function account() {
    const email = `${randomUUID()}@example.test`;
    const user = await auth.createBetterAuthUser({ email, password: PASSWORD });
    return { email, userId: user.id };
  }

  async function resetPassword(email: string, newPassword: string) {
    await post('/request-password-reset', { email, redirectTo: `${APP}/en/auth/reset-password` }).expect(200);
    const link = resetLinks.at(-1);
    if (!link) throw new Error('No reset email was sent');
    const token = /\/api\/auth\/reset-password\/([^/?#]+)/u.exec(link)?.[1];
    if (!token) throw new Error(`No reset token in ${link}`);
    return post('/reset-password', { newPassword, token });
  }

  it('ends every earlier session, a paired phone included, and the new password signs in', async () => {
    const { email, userId } = await account();
    const browser = await signIn(email, PASSWORD);
    const paired = await auth.createPairedSession({ userAgent: 'WonderMoney/1.0 (iPhone)', userId });
    const phone = `${paired.cookieName}=${paired.cookieValue}`;
    for (const cookie of [browser, phone]) {
      expect((await whoami(cookie).expect(200)).body).toEqual({ userId });
    }

    expect((await resetPassword(email, NEW_PASSWORD)).status).toBe(200);

    for (const cookie of [browser, phone]) {
      expect(await getSession(cookie)).toBeNull();
      expect((await whoami(cookie)).status).toBe(401);
    }
    expect(await sessionCount(userId)).toBe(0);

    expect((await post('/sign-in/email', { email, password: PASSWORD })).status).toBe(401);
    const fresh = await signIn(email, NEW_PASSWORD);
    expect((await whoami(fresh).expect(200)).body).toEqual({ userId });
  });

  it('leaves the sessions of other accounts alone', async () => {
    const owner = await account();
    const other = await account();
    const otherCookie = await signIn(other.email, PASSWORD);

    expect((await resetPassword(owner.email, NEW_PASSWORD)).status).toBe(200);

    expect((await whoami(otherCookie).expect(200)).body).toEqual({ userId: other.userId });
  });

  it('keeps every session when the reset token is wrong', async () => {
    const { email, userId } = await account();
    const browser = await signIn(email, PASSWORD);

    expect((await post('/reset-password', { newPassword: NEW_PASSWORD, token: 'not-a-real-token' })).status).toBe(400);

    expect((await whoami(browser).expect(200)).body).toEqual({ userId });
  });

  it('ends the other sessions on a password change that signs out other devices, and keeps the caller signed in', async () => {
    const { email, userId } = await account();
    const here = await signIn(email, PASSWORD);
    const elsewhere = await signIn(email, PASSWORD);

    const changed = await post('/change-password', { currentPassword: PASSWORD, newPassword: NEW_PASSWORD, revokeOtherSessions: true }, here).expect(200);

    expect((await whoami(elsewhere)).status).toBe(401);
    expect((await whoami(here)).status).toBe(401);
    expect((await whoami(cookieOf(changed)).expect(200)).body).toEqual({ userId });
    expect(await sessionCount(userId)).toBe(1);
  });
});
