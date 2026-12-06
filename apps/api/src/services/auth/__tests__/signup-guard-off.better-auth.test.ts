import { randomUUID } from 'node:crypto';

import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// The real better-auth with no sign-up protection configured, as a self-hosted server and a
// development machine run it.
vi.unmock('@service/auth/better-auth');

import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';

type BetterAuthModule = typeof import('@service/auth/better-auth');

const PASSWORD = 'correct horse battery staple';

describe.runIf(process.env['TEST_POSTGRES_URL'])('sign-up with no protection configured', () => {
  const db = useTestDatabase({ postgresUrl: process.env['TEST_POSTGRES_URL'], schema: 'migrations' });
  let auth: BetterAuthModule;
  let app: express.Express;

  beforeAll(async () => {
    const server = new URL(process.env['TEST_POSTGRES_URL'] ?? '');
    Object.assign(process.env, {
      BETTER_AUTH_SECRET: 'signup-guard-off-test-secret-0123456789ab',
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
    await auth.closeBetterAuthPool();
  });

  it('creates accounts from the web and from the app with no captcha and no attestation, as before', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    try {
      const web = await request(app).post('/api/auth/sign-up/email').set('Origin', 'https://app.example.test')
        .send({ email: `${randomUUID()}@example.test`, name: 'ana', password: PASSWORD });
      const mobile = await request(app).post('/api/auth/sign-up/email').set('expo-origin', 'wondermoney://')
        .send({ email: `${randomUUID()}@example.test`, name: 'ana', password: PASSWORD });

      expect(web.status).toBe(200);
      expect(mobile.status).toBe(200);
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('offers the app no challenge, so it signs up without attesting', async () => {
    for (const platform of ['ios', 'android']) {
      const response = await request(app).post('/api/auth/app-attestation/challenge').set('expo-origin', 'wondermoney://').send({ platform });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ challenge: null });
    }
  });
});
