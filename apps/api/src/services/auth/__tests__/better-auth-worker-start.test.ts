import { afterAll, describe, expect, it, vi } from 'vitest';

// The real better-auth module, as the worker imports it before its own start-up check: the
// sign-up protection settings are read then, and must not stop a process that has no use for them.
vi.unmock('@service/auth/better-auth');

describe('better-auth in a process without the API\'s sign-up key file', () => {
  let auth: typeof import('@service/auth/better-auth') | undefined;

  afterAll(async () => {
    vi.unstubAllEnvs();
    await auth?.closeBetterAuthPool();
  });

  it('loads with Play Integrity configured and its key file missing, and with settings that don\'t add up', async () => {
    for (const [key, value] of Object.entries({
      ANDROID_APP_PACKAGE: 'org.example.money',
      PLAY_INTEGRITY_CLOUD_PROJECT_NUMBER: '123456789012',
      PLAY_INTEGRITY_SERVICE_ACCOUNT_FILE: '/run/secrets/not-mounted-in-this-container.json',
      SIGNUP_APP_ATTESTATION_REQUIRED: 'true',
    })) {
      vi.stubEnv(key, value);
    }

    auth = await import('@service/auth/better-auth');

    expect(auth.authHandler).toEqual(expect.any(Function));
  });
});
