import { createHmac } from 'node:crypto';

import { symmetricDecrypt } from 'better-auth/crypto';
import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// The real better-auth with this instance's plugins, against a real database built from the
// migrations (its `better_auth` schema has no entities). Its pool reads `DB_*` when the module is
// first imported, so it is imported only once the database exists.
vi.unmock('@service/auth/better-auth');
vi.mock('@app/app', async () => ({ DI: (await import('@app/database/di')).DI }));
vi.mock('@service/email/email', async (importOriginal) => ({
  ...await importOriginal<object>(),
  sendRenderedEmail: vi.fn(() => Promise.resolve({ providerMessageIds: ['message'], type: 'accepted' })),
  sendSignupEmail: vi.fn(() => Promise.resolve()),
  sendWelcomeEmail: vi.fn(() => Promise.resolve({ type: 'intercepted' })),
}));

import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';
import { Currency } from '@entity/Currency';
import { TenantStatus } from '@entity/TenantStatus';
import { resetTotpStepUpFailures } from '@service/auth/totp-step-up';

import { type RegistrationOptions, softAuthenticator } from './__helpers__/soft-authenticator';

const SECRET = 'passkey-step-up-test-secret-0123456789abcdef';
const PASSWORD = 'correct horse battery staple';

const totpFor = (key: string): string => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const digest = createHmac('sha1', key).update(counter).digest();
  const offset = (digest.at(-1) ?? 0) & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
};

/*
 * Adding a passkey through the instance's own better-auth configuration: a two-factor account
 * needs its authenticator code on both registration requests, whether its session arrives as a
 * cookie or as a bearer token; an account without two-factor needs none. Needs a real server
 * (`TEST_POSTGRES_URL`).
 */
describe.runIf(process.env['TEST_POSTGRES_URL'])('adding a passkey through the configured better-auth', () => {
  const db = useTestDatabase({ postgresUrl: process.env['TEST_POSTGRES_URL'], schema: 'migrations' });
  let closePool: () => Promise<void>;
  let app: express.Express;
  let appOrigin: string;

  beforeAll(async () => {
    const server = new URL(process.env['TEST_POSTGRES_URL'] ?? '');
    Object.assign(process.env, {
      BETTER_AUTH_SECRET: SECRET,
      DB_DATABASE: String(db.orm.config.get('dbName')),
      DB_HOST: server.hostname,
      DB_PASSWORD: decodeURIComponent(server.password),
      DB_PORT: server.port || '5432',
      DB_USERNAME: decodeURIComponent(server.username),
    });
    const auth = await import('@service/auth/better-auth');
    appOrigin = new URL((await import('@utils/constants')).FRONTEND_URL).origin;
    closePool = auth.closeBetterAuthPool;
    app = express();
    app.all('/api/auth/*splat', auth.authHandler);
  }, 60_000);

  afterAll(async () => {
    await closePool();
  });

  beforeEach(async () => {
    await resetTotpStepUpFailures();
    const em = db.em();
    em.create(Currency, { code: 'EUR', num: '978' }, { partial: true });
    em.create(TenantStatus, { description: 'Active' }, { partial: true });
    await em.flush();
  });

  const sql = <T extends object>(text: string, values: unknown[] = []) => db.em().getConnection().execute<T[]>(text, values);
  const cookieOf = (response: request.Response) => ((response.headers['set-cookie'] ?? []) as unknown as string[])
    .map((cookie) => cookie.split(';')[0])
    .join('; ');

  const signUp = async (email: string) => cookieOf(
    await request(app).post('/api/auth/sign-up/email').set('Origin', appOrigin).send({ email, name: email, password: PASSWORD }).expect(200),
  );

  const totp = async (email: string) => {
    const [row] = await sql<{ secret: string }>(
      'select f.secret from better_auth."twoFactor" f join better_auth."user" u on u.id = f."userId" where u.email = ?',
      [email],
    );
    return totpFor(await symmetricDecrypt({ data: String(row?.secret), key: SECRET }));
  };

  /** Turn two-factor on; answers the new session's cookie and bearer token. */
  const turnOnTwoFactor = async (email: string, cookie: string) => {
    await request(app).post('/api/auth/two-factor/enable').set('Origin', appOrigin).set('Cookie', cookie).send({ password: PASSWORD }).expect(200);
    const verified = await request(app).post('/api/auth/two-factor/verify-totp').set('Origin', appOrigin).set('Cookie', cookie)
      .send({ code: await totp(email) }).expect(200);
    return { bearer: String(verified.headers['set-auth-token']), cookie: cookieOf(verified) };
  };

  const registerOptions = (credentials: Record<string, string>) => {
    const call = request(app).get('/api/auth/passkey/generate-register-options').set('Origin', appOrigin);
    for (const [name, value] of Object.entries(credentials)) call.set(name, value);
    return call;
  };

  it('refuses a two-factor account without its code, by cookie or bearer token, and adds the passkey with it', async () => {
    const email = 'bea@example.test';
    const { bearer, cookie } = await turnOnTwoFactor(email, await signUp(email));

    const byCookie = await registerOptions({ Cookie: cookie });
    expect([byCookie.status, byCookie.body.code]).toEqual([403, 'totp_required']);
    const byBearer = await registerOptions({ Authorization: `Bearer ${bearer}` });
    expect([byBearer.status, byBearer.body.code]).toEqual([403, 'totp_required']);
    const wrong = await registerOptions({ Cookie: cookie, 'x-totp-code': '000000' === await totp(email) ? '111111' : '000000' });
    expect([wrong.status, wrong.body.code]).toEqual([403, 'invalid_totp']);

    const options = await registerOptions({ Cookie: cookie, 'x-totp-code': await totp(email) }).expect(200);
    const challengeCookie = [cookie, cookieOf(options)].filter(Boolean).join('; ');
    const registration = softAuthenticator({ origin: appOrigin }).register(options.body as RegistrationOptions);
    const verify = (headers: Record<string, string>) => {
      const call = request(app).post('/api/auth/passkey/verify-registration').set('Origin', appOrigin).set('Cookie', challengeCookie);
      for (const [name, value] of Object.entries(headers)) call.set(name, value);
      return call.send({ name: 'Laptop', response: registration });
    };

    const withoutCode = await verify({});
    expect([withoutCode.status, withoutCode.body.code]).toEqual([403, 'totp_required']);
    await verify({ 'x-totp-code': await totp(email) }).expect(200);

    expect(await sql('select p.name from better_auth.passkey p join better_auth."user" u on u.id = p."userId" where u.email = ?', [email]))
      .toEqual([{ name: 'Laptop' }]);
  });

  it('still lets an account without two-factor add a passkey without a code', async () => {
    const cookie = await signUp('ana@example.test');

    const options = await registerOptions({ Cookie: cookie });
    expect(options.status).toBe(200);
  });
});
