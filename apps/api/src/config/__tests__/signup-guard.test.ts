import { describe, expect, it } from 'vitest';

import { loadEnv } from '@config/env';
import {
  DEFAULT_PLAY_INTEGRITY_DAILY_DECODE_LIMIT,
  DEFAULT_UNATTESTED_APP_SIGNUP_HOURLY_LIMIT,
  loadSignupGuardConfiguration,
  readPlayIntegrityServiceAccount,
  SIGNUP_GUARD_OFF,
  signupGuardProblems,
  signupGuardWarnings,
  signupRecaptchaHostnames,
} from '@config/signup-guard';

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
    expect(loadSignupGuardConfiguration({})).toEqual(SIGNUP_GUARD_OFF);
    expect(loadSignupGuardConfiguration({ RECAPTCHA_SECRET_KEY: 'secret' })).toEqual(SIGNUP_GUARD_OFF);
    // The app's identity alone (shared with the web app's well-known files) turns nothing on.
    expect(loadSignupGuardConfiguration({ ANDROID_APP_PACKAGE: 'org.example.money' }).playIntegrity).toBeNull();
  });

  it('checks sign-up with its own reCAPTCHA secret when the contact form uses another key, else the shared one', () => {
    const on = { SIGNUP_RECAPTCHA_ENABLED: 'true' };

    expect(loadSignupGuardConfiguration({ ...on, RECAPTCHA_SECRET_KEY: 'contact-form', SIGNUP_RECAPTCHA_SECRET_KEY: 'web-sign-up' }).recaptcha?.secretKey).toBe('web-sign-up');
    expect(loadSignupGuardConfiguration({ ...on, RECAPTCHA_SECRET_KEY: 'shared' }).recaptcha?.secretKey).toBe('shared');
    expect(loadSignupGuardConfiguration({ ...on, RECAPTCHA_SECRET_KEY: 'shared', SIGNUP_RECAPTCHA_SECRET_KEY: '  ' }).recaptcha?.secretKey).toBe('shared');
    expect(loadSignupGuardConfiguration({ ...on, SIGNUP_RECAPTCHA_SECRET_KEY: 'web-sign-up' }).recaptcha?.secretKey).toBe('web-sign-up');
  });

  it('reads everything a fully protected server sets, without opening the key file', () => {
    const config = loadSignupGuardConfiguration({
      ...PLAY,
      APP_ATTEST_ALLOW_DEVELOPMENT: 'false',
      IOS_APP_BUNDLE_ID: 'org.example.money',
      IOS_APP_TEAM_ID: 'ABCDE12345',
      PLAY_INTEGRITY_SERVICE_ACCOUNT_FILE: '/run/secrets/not-mounted-here.json',
      RECAPTCHA_SECRET_KEY: 'secret',
      SIGNUP_APP_ATTESTATION_REQUIRED: 'true',
      SIGNUP_RECAPTCHA_ENABLED: 'true',
    });

    expect(config).toEqual({
      appAttest: { allowDevelopment: false, bundleId: 'org.example.money', teamId: 'ABCDE12345' },
      appAttestationRequired: true,
      playIntegrity: {
        cloudProjectNumber: '123456789012',
        dailyDecodeLimit: DEFAULT_PLAY_INTEGRITY_DAILY_DECODE_LIMIT,
        packageName: 'org.example.money',
        serviceAccountFile: '/run/secrets/not-mounted-here.json',
      },
      recaptcha: { allowedHostnames: [], secretKey: 'secret' },
      unattestedAppSignupHourlyLimit: DEFAULT_UNATTESTED_APP_SIGNUP_HOURLY_LIMIT,
    });
  });

  it('keeps the daily Play Integrity decodes inside Google\'s default quota of 10,000 unless told otherwise', () => {
    const config = loadSignupGuardConfiguration({ ...PLAY, PLAY_INTEGRITY_DAILY_DECODE_LIMIT: undefined });

    expect(config.playIntegrity?.dailyDecodeLimit).toBeLessThan(10_000);
    expect(config.playIntegrity?.dailyDecodeLimit).toBeGreaterThanOrEqual(5_000);
    expect(loadSignupGuardConfiguration({ ...PLAY, PLAY_INTEGRITY_DAILY_DECODE_LIMIT: '9500' }).playIntegrity?.dailyDecodeLimit).toBe(9_500);
  });

  it('caps app sign-ups without an attestation across the server, at 100 an hour unless told otherwise', () => {
    expect(loadSignupGuardConfiguration({}).unattestedAppSignupHourlyLimit).toBe(100);
    expect(loadSignupGuardConfiguration({ SIGNUP_APP_UNATTESTED_HOURLY_LIMIT: '20' }).unattestedAppSignupHourlyLimit).toBe(20);
  });

  it('accepts a reCAPTCHA token from the web app\'s hostname, or from the hostnames the operator lists', () => {
    const on = { RECAPTCHA_SECRET_KEY: 'secret', SIGNUP_RECAPTCHA_ENABLED: 'true' };
    const listed = loadSignupGuardConfiguration({ ...on, SIGNUP_RECAPTCHA_ALLOWED_HOSTNAMES: ' Money.example.test, www.money.example.test ,, ' });
    const unlisted = loadSignupGuardConfiguration(on);

    expect(signupRecaptchaHostnames(listed.recaptcha, 'https://app.example.test')).toEqual(['money.example.test', 'www.money.example.test']);
    expect(signupRecaptchaHostnames(unlisted.recaptcha, 'https://app.example.test:8443/en')).toEqual(['app.example.test']);
  });

  it('reads the service account key when asked, and names the file, never its contents, when it can\'t', () => {
    expect(readPlayIntegrityServiceAccount('/run/secrets/play.json', readFile)).toEqual({ clientEmail: 'signup@example.iam.gserviceaccount.test', privateKey: 'key' });
    expect(() => readPlayIntegrityServiceAccount('/run/secrets/gone.json', readFile)).toThrow(/gone\.json \(ENOENT\)/u);
    const withSecret = SERVICE_ACCOUNT.replace('"service_account"', '"other"').replace('"key"', '"-----BEGIN PRIVATE KEY-----"');
    expect(() => readPlayIntegrityServiceAccount('/run/secrets/x.json', () => withSecret)).toThrow(/x\.json is not a Google service account/u);
    expect(() => readPlayIntegrityServiceAccount('/run/secrets/x.json', () => withSecret)).not.toThrow(/BEGIN PRIVATE KEY/u);
  });

  it.each([
    ['reCAPTCHA on without its secret', { SIGNUP_RECAPTCHA_ENABLED: 'true' }, 'RECAPTCHA_SECRET_KEY'],
    ['attestation required without the captcha it replaces', { SIGNUP_APP_ATTESTATION_REQUIRED: 'true' }, 'SIGNUP_APP_ATTESTATION_REQUIRED'],
    ['half the App Attest identity', { IOS_APP_TEAM_ID: 'ABCDE12345' }, 'IOS_APP_BUNDLE_ID'],
    ['development builds allowed in production', { APP_ATTEST_ALLOW_DEVELOPMENT: 'true', NODE_ENV: 'production' }, 'APP_ATTEST_ALLOW_DEVELOPMENT'],
    ['Play Integrity without the package', { ...PLAY, ANDROID_APP_PACKAGE: undefined }, 'ANDROID_APP_PACKAGE'],
    ['Play Integrity with a project ID for a number', { ...PLAY, PLAY_INTEGRITY_CLOUD_PROJECT_NUMBER: 'my-project' }, 'PLAY_INTEGRITY_CLOUD_PROJECT_NUMBER'],
    ['Play Integrity without a service account', { ...PLAY, PLAY_INTEGRITY_SERVICE_ACCOUNT_FILE: undefined }, 'PLAY_INTEGRITY_SERVICE_ACCOUNT_FILE'],
    ['a daily decode limit that is no limit', { ...PLAY, PLAY_INTEGRITY_DAILY_DECODE_LIMIT: '0' }, 'PLAY_INTEGRITY_DAILY_DECODE_LIMIT'],
    ['an hourly ceiling on app sign-ups that is no ceiling', { SIGNUP_APP_UNATTESTED_HOURLY_LIMIT: '0' }, 'SIGNUP_APP_UNATTESTED_HOURLY_LIMIT'],
    ['an hourly ceiling on app sign-ups that is not a number', { SIGNUP_APP_UNATTESTED_HOURLY_LIMIT: 'lots' }, 'SIGNUP_APP_UNATTESTED_HOURLY_LIMIT'],
    ['an allowed reCAPTCHA hostname given as a URL', { RECAPTCHA_SECRET_KEY: 's', SIGNUP_RECAPTCHA_ALLOWED_HOSTNAMES: 'https://app.example.test', SIGNUP_RECAPTCHA_ENABLED: 'true' }, 'SIGNUP_RECAPTCHA_ALLOWED_HOSTNAMES'],
    ['an allowed reCAPTCHA hostname with a port', { RECAPTCHA_SECRET_KEY: 's', SIGNUP_RECAPTCHA_ALLOWED_HOSTNAMES: 'app.example.test:3000', SIGNUP_RECAPTCHA_ENABLED: 'true' }, 'SIGNUP_RECAPTCHA_ALLOWED_HOSTNAMES'],
    ['an unreadable service account file', { ...PLAY, PLAY_INTEGRITY_SERVICE_ACCOUNT_FILE: '/run/secrets/gone.json' }, 'ENOENT'],
    ['a file that is not a service account key', { ...PLAY, PLAY_INTEGRITY_SERVICE_ACCOUNT_FILE: '/run/secrets/not-a-key.json' }, 'not a Google service account'],
  ])('refuses %s at the API\'s start-up, naming what to fix', (_case, source, named) => {
    expect(signupGuardProblems(source, readFile).join('\n')).toContain(named);
  });

  it('lets a test server allow development builds in production only when it says so outright', () => {
    const source = { APP_ATTEST_ALLOW_DEVELOPMENT: 'true', IOS_APP_BUNDLE_ID: 'org.example.money', IOS_APP_TEAM_ID: 'ABCDE12345', NODE_ENV: 'production' };

    expect(signupGuardProblems({ ...source, APP_ATTEST_ALLOW_DEVELOPMENT_IN_PRODUCTION: 'true' }, readFile)).toEqual([]);
    expect(signupGuardProblems({ ...source, NODE_ENV: 'development' }, readFile)).toEqual([]);
  });

  it('stops the API at start-up on a broken setting or an unreadable key, beside every other problem', () => {
    expect(() => loadEnv({ readFile, role: 'api', source: { SIGNUP_RECAPTCHA_ENABLED: 'true' } })).toThrow(/SIGNUP_RECAPTCHA_SECRET_KEY \(or RECAPTCHA_SECRET_KEY\) is required when SIGNUP_RECAPTCHA_ENABLED/u);
    expect(() => loadEnv({ readFile, role: 'api', source: { ...PLAY, PLAY_INTEGRITY_SERVICE_ACCOUNT_FILE: '/run/secrets/gone.json' } })).toThrow(/PLAY_INTEGRITY_SERVICE_ACCOUNT_FILE: cannot read/u);
  });

  it('never stops the worker over them: the API\'s key file need not be there', () => {
    const problems = (() => {
      try {
        loadEnv({ readFile, role: 'worker', source: { ...PLAY, PLAY_INTEGRITY_SERVICE_ACCOUNT_FILE: '/run/secrets/gone.json', SIGNUP_RECAPTCHA_ENABLED: 'true' } });
        return [];
      } catch (error) {
        return (error as { problems?: string[] }).problems ?? [];
      }
    })();

    expect(problems.join('\n')).not.toMatch(/PLAY_INTEGRITY|RECAPTCHA|SIGNUP_/u);
  });

  it.each([
    ['App Attest without the captcha', { IOS_APP_BUNDLE_ID: 'org.example.money', IOS_APP_TEAM_ID: 'ABCDE12345' }, 'App Attest'],
    ['Play Integrity without the captcha', PLAY, 'Play Integrity'],
    ['the Android package alone', { ANDROID_APP_PACKAGE: 'org.example.money', SIGNUP_RECAPTCHA_ENABLED: 'true' }, 'ANDROID_APP_PACKAGE'],
    ['development builds allowed', { APP_ATTEST_ALLOW_DEVELOPMENT: 'true' }, 'APP_ATTEST_ALLOW_DEVELOPMENT'],
    ['allowed reCAPTCHA hostnames without the sign-up captcha', { SIGNUP_RECAPTCHA_ALLOWED_HOSTNAMES: 'app.example.test' }, 'SIGNUP_RECAPTCHA_ALLOWED_HOSTNAMES'],
  ])('warns at start-up about %s', (_case, source, named) => {
    expect(signupGuardWarnings(source).join('\n')).toContain(named);
  });

  it('warns about nothing on a server without the settings, or with all of them', () => {
    expect(signupGuardWarnings({})).toEqual([]);
    expect(signupGuardWarnings({ ...PLAY, IOS_APP_BUNDLE_ID: 'org.example.money', IOS_APP_TEAM_ID: 'ABCDE12345', RECAPTCHA_SECRET_KEY: 's', SIGNUP_RECAPTCHA_ENABLED: 'true' })).toEqual([]);
  });
});
