import { describe, expect, it } from 'vitest';

import { assertSetupTestUserTarget, resolveSetupTestUserPassword } from '../setup-test-user.helpers';

describe('setup-test-user guards and password resolution', () => {
  describe('assertSetupTestUserTarget', () => {
    it('allows local DB_HOST and local DATABASE_URL targets', () => {
      expect(() => {
        assertSetupTestUserTarget({ DB_DATABASE: 'wmdb', DB_HOST: 'localhost', DB_PORT: '5434' });
      }).not.toThrow();
      expect(() => {
        assertSetupTestUserTarget({ DATABASE_URL: 'postgres://wm:pw@127.0.0.1:5434/wmdb' });
      }).not.toThrow();
    });

    it.each([
      ['remote DB_HOST', { DB_DATABASE: 'wmdb', DB_HOST: 'db.example.com' }],
      ['remote DB_HOST even with ALLOW_REMOTE_DB=1', { ALLOW_REMOTE_DB: '1', DB_DATABASE: 'wmdb', DB_HOST: 'db.example.com' }],
      ['remote DATABASE_URL', { DATABASE_URL: 'postgres://wm:secret@staging.example.com:5432/wmdb' }],
      ['remote DATABASE_URL even with ALLOW_REMOTE_DB=1', { ALLOW_REMOTE_DB: '1', DATABASE_URL: 'postgres://wm:secret@staging.example.com:5432/wmdb' }],
      ['missing target', {}],
      ['remote MIKRO_ORM_HOST override', { DB_HOST: 'localhost', MIKRO_ORM_HOST: 'db.example.com' }],
      ['remote MIKRO_ORM_CLIENT_URL override', { DB_HOST: 'localhost', MIKRO_ORM_CLIENT_URL: 'postgres://wm:secret@db.example.com:5432/wmdb' }],
    ])('refuses %s', (_label, env) => {
      expect(() => {
        assertSetupTestUserTarget(env);
      }).toThrow(/Refusing to run setup:test/u);
    });
  });

  describe('resolveSetupTestUserPassword', () => {
    it('uses the trimmed SETUP_TEST_USER_PASSWORD when provided', () => {
      expect(resolveSetupTestUserPassword({ SETUP_TEST_USER_PASSWORD: '  my-custom-pass-123  ' })).toEqual({
        generated: false,
        password: 'my-custom-pass-123',
      });
    });

    it('generates a random high-entropy password when SETUP_TEST_USER_PASSWORD is unset or blank', () => {
      const first = resolveSetupTestUserPassword({});
      const second = resolveSetupTestUserPassword({ SETUP_TEST_USER_PASSWORD: '   ' });

      expect(first.generated).toBe(true);
      expect(second.generated).toBe(true);
      expect(first.password).toMatch(/^[\w-]{32}$/u);
      expect(second.password).toMatch(/^[\w-]{32}$/u);
      expect(first.password).not.toBe(second.password);
    });
  });
});
