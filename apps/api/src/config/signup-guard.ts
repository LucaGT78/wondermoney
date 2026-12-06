import { readSecretFile } from '@utils/read-secret-file';

/**
 * What a new account must show before `POST /api/auth/sign-up/email` creates it
 * (`services/auth/signup-guard.ts`). Every part is off unless the operator configures it, so a
 * self-hosted server and a development machine sign up exactly as before.
 *
 * - `SIGNUP_RECAPTCHA_ENABLED` with `RECAPTCHA_SECRET_KEY`: a sign-up needs a reCAPTCHA v3 token
 *   (score 0.5 or more), which the web form sends in `x-captcha-response`.
 * - The mobile app cannot run reCAPTCHA. It proves itself with platform attestation instead:
 *   Apple App Attest (`IOS_APP_TEAM_ID`, `IOS_APP_BUNDLE_ID`) and Google Play Integrity
 *   (`ANDROID_APP_PACKAGE`, `PLAY_INTEGRITY_CLOUD_PROJECT_NUMBER`,
 *   `PLAY_INTEGRITY_SERVICE_ACCOUNT_FILE`).
 * - `SIGNUP_APP_ATTESTATION_REQUIRED`: until it is on, a sign-up from the app (one that carries
 *   the Expo client's `expo-origin` header) may go without either, so app builds from before
 *   attestation keep working. Turn it on once the build that attests is the one people have.
 *   It changes only what the captcha asks of the app, so it needs `SIGNUP_RECAPTCHA_ENABLED`.
 *
 * Problems are reported together at start-up (`config/env.ts`) and never include a secret.
 */

export interface AppAttestConfiguration {
  /** Accept attestations from development-signed builds (Xcode, EAS development). Never in production. */
  allowDevelopment: boolean;
  bundleId: string;
  teamId: string;
}

export interface PlayIntegrityConfiguration {
  /** The Google Cloud project linked to the app in Play Console; the app prepares its token provider with it. */
  cloudProjectNumber: string;
  packageName: string;
  serviceAccount: PlayIntegrityServiceAccount;
}

export interface PlayIntegrityServiceAccount {
  clientEmail: string;
  privateKey: string;
}

export interface SignupGuardConfiguration {
  appAttest: AppAttestConfiguration | null;
  /** Whether a sign-up from the app needs a verified attestation (it never skips the captcha otherwise). */
  appAttestationRequired: boolean;
  playIntegrity: null | PlayIntegrityConfiguration;
  /** reCAPTCHA on sign-up; null when it is off. */
  recaptcha: null | { secretKey: string };
}

export type SignupGuardSource = Readonly<Record<string, string | undefined>>;

export const SIGNUP_GUARD_OFF: SignupGuardConfiguration = Object.freeze({
  appAttest: null,
  appAttestationRequired: false,
  playIntegrity: null,
  recaptcha: null,
});

export class SignupGuardConfigurationError extends Error {
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(`Sign-up protection is misconfigured:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
    this.name = 'SignupGuardConfigurationError';
    this.problems = problems;
  }
}

function isOn(source: SignupGuardSource, key: string): boolean {
  const setting = value(source, key)?.toLowerCase();
  return setting === '1' || setting === 'true' || setting === 'on' || setting === 'yes';
}

function readServiceAccount(path: string, readFile: (path: string) => string, problems: string[]): null | PlayIntegrityServiceAccount {
  let text: string;
  try {
    text = readFile(path);
  } catch (error) {
    const code = (error as null | { code?: unknown })?.code;
    problems.push(`PLAY_INTEGRITY_SERVICE_ACCOUNT_FILE: cannot read ${path}${typeof code === 'string' ? ` (${code})` : ''}. Mount the service account's JSON key there, readable by the user the container runs as`);
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  const key = parsed as null | { client_email?: unknown; private_key?: unknown; type?: unknown };
  if (key?.type !== 'service_account' || typeof key.client_email !== 'string' || typeof key.private_key !== 'string') {
    problems.push(`PLAY_INTEGRITY_SERVICE_ACCOUNT_FILE: ${path} is not a Google service account JSON key (type service_account, with client_email and private_key)`);
    return null;
  }
  return { clientEmail: key.client_email, privateKey: key.private_key };
}

function value(source: SignupGuardSource, key: string): string | undefined {
  return source[key]?.trim() || undefined;
}

/**
 * Read and check the sign-up protection settings. Throws a {@link SignupGuardConfigurationError}
 * listing every problem when a part is configured but unusable.
 */
export function loadSignupGuardConfiguration(
  source: SignupGuardSource,
  readFile: (path: string) => string = readSecretFile,
): SignupGuardConfiguration {
  const problems: string[] = [];

  const recaptchaOn = isOn(source, 'SIGNUP_RECAPTCHA_ENABLED');
  const secretKey = value(source, 'RECAPTCHA_SECRET_KEY');
  if (recaptchaOn && !secretKey) {
    problems.push('RECAPTCHA_SECRET_KEY is required when SIGNUP_RECAPTCHA_ENABLED is on: the reCAPTCHA v3 secret of the site key the web app uses');
  }
  const appAttestationRequired = isOn(source, 'SIGNUP_APP_ATTESTATION_REQUIRED');
  if (appAttestationRequired && !recaptchaOn) {
    problems.push('SIGNUP_APP_ATTESTATION_REQUIRED needs SIGNUP_RECAPTCHA_ENABLED: it takes away the app\'s exemption from the sign-up captcha, which is off');
  }

  const teamId = value(source, 'IOS_APP_TEAM_ID');
  const bundleId = value(source, 'IOS_APP_BUNDLE_ID');
  if (Boolean(teamId) !== Boolean(bundleId)) {
    problems.push('IOS_APP_TEAM_ID and IOS_APP_BUNDLE_ID turn on App Attest together: set both, or neither');
  }
  const appAttest = teamId && bundleId
    ? { allowDevelopment: isOn(source, 'APP_ATTEST_ALLOW_DEVELOPMENT'), bundleId, teamId }
    : null;

  const packageName = value(source, 'ANDROID_APP_PACKAGE');
  const cloudProjectNumber = value(source, 'PLAY_INTEGRITY_CLOUD_PROJECT_NUMBER');
  const serviceAccountFile = value(source, 'PLAY_INTEGRITY_SERVICE_ACCOUNT_FILE');
  let playIntegrity: null | PlayIntegrityConfiguration = null;
  if (cloudProjectNumber || serviceAccountFile) {
    if (!packageName) problems.push('ANDROID_APP_PACKAGE is required for Play Integrity: the Android app\'s package name');
    if (!cloudProjectNumber) problems.push('PLAY_INTEGRITY_CLOUD_PROJECT_NUMBER is required for Play Integrity: the number of the Google Cloud project linked in Play Console');
    else if (!/^\d+$/u.test(cloudProjectNumber)) problems.push('PLAY_INTEGRITY_CLOUD_PROJECT_NUMBER must be the project number (digits), not the project ID');
    if (!serviceAccountFile) problems.push('PLAY_INTEGRITY_SERVICE_ACCOUNT_FILE is required for Play Integrity: the path of a service account JSON key in that project');
    const serviceAccount = serviceAccountFile ? readServiceAccount(serviceAccountFile, readFile, problems) : null;
    if (packageName && cloudProjectNumber && serviceAccount) playIntegrity = { cloudProjectNumber, packageName, serviceAccount };
  }

  if (problems.length > 0) throw new SignupGuardConfigurationError(problems);
  return {
    appAttest,
    appAttestationRequired,
    playIntegrity,
    recaptcha: recaptchaOn && secretKey ? { secretKey } : null,
  };
}

/** Every problem with the sign-up protection settings, for the start-up check. Empty when they are fine or off. */
export function signupGuardProblems(source: SignupGuardSource, readFile?: (path: string) => string): string[] {
  try {
    loadSignupGuardConfiguration(source, readFile);
    return [];
  } catch (error) {
    if (error instanceof SignupGuardConfigurationError) return [...error.problems];
    throw error;
  }
}
