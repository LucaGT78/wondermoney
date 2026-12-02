import { describe, expect, it } from 'vitest';

import { seedPassword } from '../seed';

describe('seedPassword', () => {
  it('falls back to the development default in a local development or test environment', () => {
    const devPassword = seedPassword('ADMIN', { DB_HOST: 'localhost', NODE_ENV: 'development' });
    const testPassword = seedPassword('ADMIN', { DB_HOST: '127.0.0.1', NODE_ENV: 'test' });
    const composePassword = seedPassword('DEMO', { DATABASE_URL: 'postgres://wm:pw@postgres:5432/wmdb', NODE_ENV: 'development' });

    expect(devPassword).toBeTruthy();
    expect(testPassword).toBe(devPassword);
    expect(composePassword).toBe(devPassword);
  });

  it('uses the trimmed explicit SEED_<NAME>_PASSWORD when provided', () => {
    expect(seedPassword('ADMIN', { NODE_ENV: 'production', SEED_ADMIN_PASSWORD: '  custom-admin-pass  ' })).toBe('custom-admin-pass');
    expect(seedPassword('DEMO', { NODE_ENV: 'production', SEED_DEMO_PASSWORD: 'custom-demo-pass' })).toBe('custom-demo-pass');
    expect(seedPassword('EMPTY', { NODE_ENV: 'staging', SEED_EMPTY_PASSWORD: 'custom-empty-pass' })).toBe('custom-empty-pass');
    expect(seedPassword('SCREENSHOTS', { NODE_ENV: 'development', SEED_SCREENSHOTS_PASSWORD: 'custom-shots-pass' })).toBe('custom-shots-pass');
  });

  it.each([
    ['production NODE_ENV', { DB_HOST: 'localhost', NODE_ENV: 'production' }],
    ['production NODE_ENV overriding development APP_ENV', { APP_ENV: 'development', DB_HOST: 'localhost', NODE_ENV: 'production' }],
    ['production APP_ENV with development NODE_ENV', { APP_ENV: 'production', DB_HOST: 'localhost', NODE_ENV: 'development' }],
    ['staging APP_ENV', { APP_ENV: 'staging', DB_HOST: 'localhost', NODE_ENV: 'development' }],
    ['production DEPLOY_ENV', { DB_HOST: 'localhost', DEPLOY_ENV: 'production', NODE_ENV: 'development' }],
    ['staging DEPLOY_ENV', { DB_HOST: 'localhost', DEPLOY_ENV: 'staging', NODE_ENV: 'development' }],
    ['unset environment variables', { DB_HOST: 'localhost' }],
    ['whitespace-only SEED_ADMIN_PASSWORD in production', { NODE_ENV: 'production', SEED_ADMIN_PASSWORD: '   ' }],
    ['non-local DB_HOST in development', { DB_HOST: 'db.example.test', NODE_ENV: 'development' }],
    ['non-local DATABASE_URL in development', { DATABASE_URL: 'postgres://wm:pw@db.example.test:5432/wmdb', NODE_ENV: 'development' }],
    ['unparseable DATABASE_URL in development', { DATABASE_URL: 'not-a-url', NODE_ENV: 'development' }],
    ['non-local MIKRO_ORM_HOST in development', { DB_HOST: 'localhost', MIKRO_ORM_HOST: 'db.example.test', NODE_ENV: 'development' }],
    ['non-local MIKRO_ORM_CLIENT_URL in development', { DB_HOST: 'localhost', MIKRO_ORM_CLIENT_URL: 'postgres://wm:pw@db.example.test:5432/wmdb', NODE_ENV: 'development' }],
  ])('refuses to fall back to the default password for %s', (_label, env) => {
    expect(() => seedPassword('ADMIN', env)).toThrow(/SEED_ADMIN_PASSWORD/);
  });

  it('refuses missing DEMO, EMPTY and SCREENSHOTS passwords in production too', () => {
    const prod = { DB_HOST: 'localhost', NODE_ENV: 'production' };

    expect(() => seedPassword('DEMO', prod)).toThrow(/SEED_DEMO_PASSWORD/);
    expect(() => seedPassword('EMPTY', prod)).toThrow(/SEED_EMPTY_PASSWORD/);
    expect(() => seedPassword('SCREENSHOTS', prod)).toThrow(/SEED_SCREENSHOTS_PASSWORD/);
  });

  it('refuses the published default password even if explicitly passed in production', () => {
    const publishedDefault = seedPassword('ADMIN', { DB_HOST: 'localhost', NODE_ENV: 'development' });

    expect(() =>
      seedPassword('ADMIN', { NODE_ENV: 'production', SEED_ADMIN_PASSWORD: publishedDefault }),
    ).toThrow(/SEED_ADMIN_PASSWORD/);
  });
});
