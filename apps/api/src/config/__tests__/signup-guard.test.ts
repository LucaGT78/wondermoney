import { describe, expect, it } from 'vitest';

import { loadEnv } from '@config/env';
import { loadSignupGuardConfiguration, SIGNUP_GUARD_OFF, signupGuardProblems } from '@config/signup-guard';

const SERVICE_ACCOUNT = JSON.stringify({ client_email: 'signup@example.iam.gserviceaccount.test', private_key: 'key', type: 'service_account' });
const readFile = (path: string): string => {
  if (path === '/run/secrets/play.json') return SERVICE_ACCOUNT;
  if (path === '/run/secrets/not-a-key.json') return '{"type":"authorized_user"}';
  throw Object.assign(new Error('missing'), { code: 'ENOENT' });
};

const PLAY = {
  ANDROID_APP_PACKAGE: 'org.example.money',
  PLAY_INTEGRITY_CLOUD_PROJECT_NUMBER: '123456789012',
  PLAY_INTEGRITY_SERVICE_ACCOUNT_FILE: '/run/secrets/play.json',
};

describe('sign-up protection settings', () => {
  it('is all off when nothing is set, and when only the support form\'s reCAPTCHA key is', () => {
    expect(loadSignupGuardConfiguration({}, readFile)).toEqual(SIGNUP_GUARD_OFF);
    expect(loadSignupGuardConfiguration({ RECAPTCHA_SECRET_KEY: 'secret' }, readFile)).toEqual(SIGNUP_GUARD_OFF);
    // The app's identity alone (shared with the web app's well-known files) turns nothing on.
    expect(loadSignupGuardConfiguration({ ANDROID_APP_PACKAGE: 'org.example.money' }, readFile).playIntegrity).toBeNull();
  });

  it('reads everything a fully protected server sets', () => {
    const config = loadSignupGuardConfiguration({
      ...PLAY,
      APP_ATTEST_ALLOW_DEVELOPMENT: 'false',
      IOS_APP_BUNDLE_ID: 'org.example.money',
      IOS_APP_TEAM_ID: 'ABCDE12345',
      RECAPTCHA_SECRET_KEY: 'secret',
      SIGNUP_APP_ATTESTATION_REQUIRED: 'true',
      SIGNUP_RECAPTCHA_ENABLED: 'true',
    }, readFile);

    expect(config).toEqual({
      appAttest: { allowDevelopment: false, bundleId: 'org.example.money', teamId: 'ABCDE12345' },
      appAttestationRequired: true,
      playIntegrity: {
        cloudProjectNumber: '123456789012',
        packageName: 'org.example.money',
        serviceAccount: { clientEmail: 'signup@example.iam.gserviceaccount.test', privateKey: 'key' },
      },
      recaptcha: { secretKey: 'secret' },
    });
  });

  it.each([
    ['reCAPTCHA on without its secret', { SIGNUP_RECAPTCHA_ENABLED: 'true' }, 'RECAPTCHA_SECRET_KEY'],
    ['attestation required without the captcha it replaces', { SIGNUP_APP_ATTESTATION_REQUIRED: 'true' }, 'SIGNUP_APP_ATTESTATION_REQUIRED'],
    ['half the App Attest identity', { IOS_APP_TEAM_ID: 'ABCDE12345' }, 'IOS_APP_BUNDLE_ID'],
    ['Play Integrity without the package', { ...PLAY, ANDROID_APP_PACKAGE: undefined }, 'ANDROID_APP_PACKAGE'],
    ['Play Integrity with a project ID for a number', { ...PLAY, PLAY_INTEGRITY_CLOUD_PROJECT_NUMBER: 'my-project' }, 'PLAY_INTEGRITY_CLOUD_PROJECT_NUMBER'],
    ['Play Integrity without a service account', { ...PLAY, PLAY_INTEGRITY_SERVICE_ACCOUNT_FILE: undefined }, 'PLAY_INTEGRITY_SERVICE_ACCOUNT_FILE'],
    ['an unreadable service account file', { ...PLAY, PLAY_INTEGRITY_SERVICE_ACCOUNT_FILE: '/run/secrets/gone.json' }, 'ENOENT'],
    ['a file that is not a service account key', { ...PLAY, PLAY_INTEGRITY_SERVICE_ACCOUNT_FILE: '/run/secrets/not-a-key.json' }, 'not a Google service account'],
  ])('refuses %s, naming what to fix', (_case, source, named) => {
    const problems = signupGuardProblems(source, readFile);

    expect(problems.join('\n')).toContain(named);
  });

  it('never repeats the service account key in a problem', () => {
    const problems = signupGuardProblems({ ...PLAY, PLAY_INTEGRITY_CLOUD_PROJECT_NUMBER: 'x' }, () => SERVICE_ACCOUNT.replace('"key"', '"-----BEGIN PRIVATE KEY-----"'));

    expect(problems.join('\n')).not.toContain('BEGIN PRIVATE KEY');
  });

  it('stops the API at start-up on a broken setting, beside every other problem', () => {
    expect(() => loadEnv({ readFile, role: 'api', source: { SIGNUP_RECAPTCHA_ENABLED: 'true' } })).toThrow(/RECAPTCHA_SECRET_KEY is required when SIGNUP_RECAPTCHA_ENABLED/u);
  });
});
