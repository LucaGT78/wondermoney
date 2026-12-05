import { createAuthFailureLimiter, type RateLimitRefusal, type RateLimitRequestLabel, type RateLimitSubject } from '@middleware/rate-limit';

/**
 * The authenticator-code check of a sensitive action, for an account with two-factor on: the
 * `/v1` routes behind `requireSensitiveSession` (API tokens, pairing a phone, the calendar feed,
 * Enable Banking keys) and better-auth's passkey registration (`services/auth/passkey.ts`).
 *
 * Every caller counts wrong codes against the same two budgets, per person (5) and per address
 * (30) in 15 minutes (`sensitiveTotpFailure*`), so a person cannot get more guesses by spreading
 * them over several of those actions. Once either budget is spent the check answers 429 before
 * any code is looked at, right or wrong. A right code does not clear the count.
 */
const failuresPerPerson = createAuthFailureLimiter('sensitiveTotpFailure');
const failuresPerAddress = createAuthFailureLimiter('sensitiveTotpFailureIp');

export type TotpStepUpOutcome =
  | { refusal: RateLimitRefusal; status: 'over-budget' }
  | { status: 'invalid' }
  | { status: 'verified' };

/** For tests: forget every counted wrong code. */
export async function resetTotpStepUpFailures(): Promise<void> {
  await Promise.all([failuresPerPerson.reset(), failuresPerAddress.reset()]);
}

/**
 * Check an authenticator code for the person `subject` names, within their budgets. `verify`
 * throws unless the code is that person's current TOTP code (better-auth's
 * `/two-factor/verify-totp`); `where` names the request in the log when a budget refuses it.
 */
export async function checkTotpStepUp({ subject, verify, where }: {
  subject: RateLimitSubject;
  verify: () => Promise<void>;
  where: RateLimitRequestLabel;
}): Promise<TotpStepUpOutcome> {
  const [person, address] = await Promise.all([
    failuresPerPerson.checkSubject(subject, where),
    failuresPerAddress.checkSubject(subject, where),
  ]);
  const spent = [person, address].find((budget) => budget.overBudget);
  if (spent) return { refusal: spent.refusal(), status: 'over-budget' };
  try {
    await verify();
  } catch {
    // Past either budget (a race of concurrent guesses), the failure itself answers 429.
    const refusal = await person.failed() ?? await address.failed();
    return refusal ? { refusal, status: 'over-budget' } : { status: 'invalid' };
  }
  return { status: 'verified' };
}
