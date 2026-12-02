import { describe, expect, it } from 'vitest';

import { assertE2eHouseholdTargets, resolveE2eAuthPassword } from '../e2e-household-flow.auth';

const LOCAL_DB = { DB_DATABASE: 'wmdb', DB_HOST: 'localhost', DB_PORT: '5434' };

describe('e2e-household-flow auth target guards', () => {
  it('allows local database, local psql env, and default or local API_URL', () => {
    expect(assertE2eHouseholdTargets(LOCAL_DB)).toEqual({ apiUrl: 'http://localhost:3001' });
    expect(
      assertE2eHouseholdTargets({
        ...LOCAL_DB,
        API_URL: 'http://127.0.0.1:4001',
        PGDATABASE: 'wmdb',
        PGHOST: 'localhost',
      }),
    ).toEqual({ apiUrl: 'http://127.0.0.1:4001' });
    expect(
      assertE2eHouseholdTargets({
        API_URL: 'http://[::1]:3001',
        DATABASE_URL: 'postgres://wm:pw@127.0.0.1:5434/wmdb',
      }),
    ).toEqual({ apiUrl: 'http://[::1]:3001' });
  });

  it.each([
    ['remote DB_HOST', { DB_DATABASE: 'wmdb', DB_HOST: 'db.example.com' }],
    ['remote DB_HOST even with ALLOW_REMOTE_DB=1', { ALLOW_REMOTE_DB: '1', DB_DATABASE: 'wmdb', DB_HOST: 'db.example.com' }],
    ['remote DATABASE_URL', { DATABASE_URL: 'postgres://wm:secret@staging.example.com:5432/wmdb' }],
    ['missing database target', { API_URL: 'http://localhost:3001' }],
    ['remote API_URL', { ...LOCAL_DB, API_URL: 'https://staging.example.com' }],
    ['invalid API_URL', { ...LOCAL_DB, API_URL: 'not-a-url' }],
    ['remote PGHOST', { ...LOCAL_DB, PGHOST: 'db.example.com' }],
    ['remote PGHOSTADDR', { ...LOCAL_DB, PGHOSTADDR: '192.0.2.10' }],
    ['PGSERVICE redirect', { ...LOCAL_DB, PGSERVICE: 'staging' }],
    ['remote URI in PGDATABASE', { ...LOCAL_DB, PGDATABASE: 'postgres://wm:secret@db.example.com:5432/wmdb' }],
  ])('refuses %s', (_label, env) => {
    expect(() => assertE2eHouseholdTargets(env)).toThrow(/Refusing to run e2e-household-flow/u);
  });

  it('reads password from E2E_TEST_PASSWORD before falling back to the CLI argument', () => {
    expect(resolveE2eAuthPassword('cli-arg', { E2E_TEST_PASSWORD: 'env-password' })).toBe('env-password');
    expect(resolveE2eAuthPassword('cli-arg', { E2E_TEST_PASSWORD: '   ' })).toBe('cli-arg');
    expect(resolveE2eAuthPassword('cli-arg', {})).toBe('cli-arg');
    expect(resolveE2eAuthPassword(undefined, {})).toBeUndefined();
  });
});
