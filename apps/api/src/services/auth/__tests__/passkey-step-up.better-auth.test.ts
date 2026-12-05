import { createHmac } from 'node:crypto';

import { RequestContext } from '@mikro-orm/postgresql';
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
import { DI } from '@app/database/di';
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

/** A six-digit code that is not `right`. */
const wrongCode = (right: string) => (right === '000000' ? '111111' : '000000');

/*
 * Adding a passkey through the instance's own better-auth configuration: a two-factor account
 * needs its authenticator code on the options request, whether its session arrives as a cookie or
 * as a bearer token, and its wrong codes count against the budget the `/v1` sensitive actions use;
 * an account without two-factor needs none. Renaming or deleting someone else's passkey answers
 * 404 by cookie and by bearer token alike. Needs a real server (`TEST_POSTGRES_URL`).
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
    const { configureClientIp } = await import('@middleware/client-ip');
    const { authedTenant } = await import('@middleware/stacks');
    const { errorHandler } = await import('@middleware/error-handler');
    const authRoutes = (await import('@route/auth')).default;
    const userRoutes = (await import('@route/user')).default;
    appOrigin = new URL((await import('@utils/constants')).FRONTEND_URL).origin;
    closePool = auth.closeBetterAuthPool;
    // Mounted as app.ts mounts them, behind one proxy that names the client in X-Forwarded-For.
    app = express();
    configureClientIp(app, 1);
    app.all('/api/auth/*splat', auth.authHandler);
    app.use((_req, _res, next) => {
      if (!DI.orm) throw new Error('Test database is not started');
      RequestContext.create(DI.orm.em, next);
    });
    app.use(express.json());
    app.use('/v1/auth', authRoutes);
    app.use('/v1/user', ...authedTenant(), userRoutes);
    app.use(errorHandler);
  }, 60_000);

  afterAll(async () => {
    await closePool();
  });

  beforeEach(async () => {
    DI.em = db.orm.em;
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

  /** A new account with its household, as the web app's sign-up leaves it. */
  const signUp = async (email: string) => {
    const cookie = cookieOf(
      await request(app).post('/api/auth/sign-up/email').set('Origin', appOrigin).send({ email, name: email, password: PASSWORD }).expect(200),
    );
    await request(app).post('/v1/auth/callback').set('Origin', appOrigin).set('Cookie', cookie).send({ locale: 'en' }).expect(200);
    return cookie;
  };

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
    const wrong = await registerOptions({ Cookie: cookie, 'x-totp-code': wrongCode(await totp(email)) });
    expect([wrong.status, wrong.body.code]).toEqual([403, 'invalid_totp']);

    const options = await registerOptions({ Cookie: cookie, 'x-totp-code': await totp(email) }).expect(200);
    const challengeCookie = [cookie, cookieOf(options)].filter(Boolean).join('; ');
    const registration = softAuthenticator({ origin: appOrigin }).register(options.body as RegistrationOptions);

    // The code was checked on the options request; the verification needs none.
    await request(app).post('/api/auth/passkey/verify-registration').set('Origin', appOrigin).set('Cookie', challengeCookie)
      .send({ name: 'Laptop', response: registration }).expect(200);

    expect(await sql('select p.name from better_auth.passkey p join better_auth."user" u on u.id = p."userId" where u.email = ?', [email]))
      .toEqual([{ name: 'Laptop' }]);
  });

  it('counts wrong passkey codes against the budget creating an API token uses', async () => {
    const email = 'cara@example.test';
    const { cookie } = await turnOnTwoFactor(email, await signUp(email));

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const wrong = await registerOptions({ Cookie: cookie, 'X-Forwarded-For': '192.0.2.30', 'x-totp-code': wrongCode(await totp(email)) });
      expect([wrong.status, wrong.body.code]).toEqual([403, 'invalid_totp']);
    }

    const token = await request(app).post('/v1/user/api-tokens').set('Origin', appOrigin).set('Cookie', cookie)
      .set('X-Forwarded-For', '198.51.100.30').set('x-totp-code', await totp(email))
      .send({ expiresInDays: 30, name: 'Script', scopes: ['read'] });
    expect(token.status).toBe(429);
    expect(token.body).toMatchObject({ code: 'RATE_LIMITED', family: 'sensitiveTotpFailure' });
    expect(Number(token.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('answers 404 to another person\'s passkey by cookie or bearer token alike, and leaves it alone', async () => {
    const ownerCookie = await signUp('olga@example.test');
    const options = await registerOptions({ Cookie: ownerCookie }).expect(200);
    const registration = softAuthenticator({ origin: appOrigin }).register(options.body as RegistrationOptions);
    await request(app).post('/api/auth/passkey/verify-registration').set('Origin', appOrigin).set('Cookie', [ownerCookie, cookieOf(options)].filter(Boolean).join('; '))
      .send({ name: 'Owner key', response: registration }).expect(200);
    const [owned] = await sql<{ id: string }>('select p.id from better_auth.passkey p join better_auth."user" u on u.id = p."userId" where u.email = ?', ['olga@example.test']);
    const id = String(owned?.id);

    const otherCookie = await signUp('otto@example.test');
    const otherBearer = decodeURIComponent(/(?:^|; )[^=;]*session_token=([^;]+)/.exec(otherCookie)?.[1] ?? '');
    const asOther = (credentials: Record<string, string>, path: string, body: object) => {
      const call = request(app).post(`/api/auth/passkey/${path}`).set('Origin', appOrigin);
      for (const [name, value] of Object.entries(credentials)) call.set(name, value);
      return call.send(body);
    };
    const callers: [string, Record<string, string>][] = [['cookie', { Cookie: otherCookie }], ['bearer', { Authorization: `Bearer ${otherBearer}` }]];
    const attempts = [['delete-passkey', { id }], ['update-passkey', { id, name: 'Mine now' }], ['delete-passkey', { id: 'no-such-passkey' }]] as const;
    for (const [caller, credentials] of callers) {
      for (const [path, body] of attempts) {
        const response = await asOther(credentials, path, body);
        // Labelled, so a failure names the caller and the request.
        expect({ caller, code: response.body.code, passkey: body.id, path, status: response.status })
          .toEqual({ caller, code: 'PASSKEY_NOT_FOUND', passkey: body.id, path, status: 404 });
      }
    }

    expect(await sql('select name from better_auth.passkey where id = ?', [id])).toEqual([{ name: 'Owner key' }]);
  });

  it('still lets an account without two-factor add a passkey without a code', async () => {
    const cookie = await signUp('ana@example.test');

    const options = await registerOptions({ Cookie: cookie });
    expect(options.status).toBe(200);
  });
});
