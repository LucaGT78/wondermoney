/**
 * Bank Sync Run — shared surface for the two requisition workers
 * (`account.initial-sync.worker.ts`, `account-auto-sync.worker.ts`).
 *
 * Per-flow differences stay in the workers: the `treatmentMode` vs
 * `treatmentEligible` shape of `incidents.finalizeAttempt`, whether bank-recovery
 * is scheduled, the Enable Banking credential precheck, and the per-flow error
 * classes the worker rethrows. This module owns the duplication that has no
 * per-flow reason to differ.
 *
 * Exports:
 *  - {@link safeAccountCount} / {@link safeInstitutionId}: sanitize phase output
 *    for incident persistence.
 *  - {@link classifyBankSyncError}: replaces the previous
 *    `isPermanentBankSyncError` + `safeThrownErrorCode` pair in each worker, with
 *    one parameterized classification.
 *  - {@link runBankSyncPhases}: runs account + transaction phases with an
 *    optional pre-phase hook (the credential check used by auto-sync), and reports
 *    the accounts the run failed on to Sentry once.
 *  - {@link BankSyncRunOutcomeError}: what a worker throws so pg-boss retries a run
 *    whose outcome is already recorded and reported.
 */
import * as Sentry from '@sentry/node';

import type { BankReportedErrorCode } from '@service/bank-providers/errors';
import type { BankConnectionRef, BankProvider } from '@service/bank-providers/types';

import { providerIncidentCodeOf, type ProviderRateLimit, providerRateLimitOf } from './provider-failure';

export type BankSyncPhaseStatus = 'failed' | 'full_success' | 'partial';

/**
 * The code a run is recorded under when it has one of its own: what the aggregator reported,
 * `balance_unavailable` for a run whose only shortfall is balances the bank did not give (the
 * transactions synced; the balances were derived from them), or `account_in_other_household` for a
 * run whose every account stays with a household its owner left (nothing to sync, now or on a retry).
 */
export type BankSyncRunErrorCode = 'account_in_other_household' | 'balance_unavailable' | BankReportedErrorCode;

/** The tags and extra that place a failed account: the account, the connection, the phase. */
export interface AccountFailureContext {
  extra?: Record<string, unknown>;
  tags: Record<string, string | undefined>;
}

/**
 * Where a sync phase sends an account it failed on. {@link runBankSyncPhases} collects them and
 * reports the run once; a phase run on its own uses {@link captureAccountFailure}.
 */
export type AccountFailureReporter = (error: unknown, context: AccountFailureContext) => void;

/** A phase run on its own reports each account it fails on as it goes. */
export const captureAccountFailure: AccountFailureReporter = (error, context) => {
  Sentry.captureException(error, context);
};

/**
 * Thrown by a requisition worker only so pg-boss retries the run: the outcome is already on the
 * run's incident, and {@link runBankSyncPhases} has reported what failed, so the job wrapper leaves
 * it out of Sentry (`expectedRetry` in `jobs/worker.ts`).
 */
export class BankSyncRunOutcomeError extends Error {}

export function isBankSyncRunOutcome(error: unknown): boolean {
  return error instanceof BankSyncRunOutcomeError;
}

/** Run codes a retry cannot change: the run is finished, not retried. */
const FINAL_RUN_ERROR_CODES: ReadonlySet<BankSyncRunErrorCode> = new Set<BankSyncRunErrorCode>(['account_in_other_household']);

/**
 * What a phase learned about why its accounts failed, beyond the status:
 *  - `rateLimited`: the provider answered 429 and the phase stopped calling it;
 *  - `everyAccountRejected`: no account succeeded and every one failed with 400 or 401, the
 *    usual sign that the bank ended the consent early.
 */
export interface BankSyncPhaseSignals {
  everyAccountRejected?: boolean;
  rateLimited?: ProviderRateLimit;
  /**
   * What the aggregator itself reported (SimpleFIN's error list), or `balance_unavailable` on a run
   * short only of balances; the run is recorded under it.
   */
  reportedErrorCode?: BankSyncRunErrorCode;
}

/**
 * Status strings produced by the underlying sync services
 * (`account-initial-sync-account.service.ts`, `…-transaction.service.ts`).
 * The run module normalizes `'completed'` to its own `'full_success'`.
 */
export interface BankSyncPhaseResult extends BankSyncPhaseSignals {
  accountsTotal?: number;
  institutionIds?: string[];
  status: BankSyncPhaseStatus;
}

export type ServicePhaseStatus = 'completed' | 'failed' | 'partial';

interface ServicePhaseResult extends BankSyncPhaseSignals {
  accountsTotal?: number;
  /** Account phase: accounts synced without a new balance; the transaction phase extends their chain forward. */
  balanceUnavailableAccountIds?: string[];
  /** Account phase: why the first of those balances failed, when the provider said. */
  balanceUnavailableCode?: BankReportedErrorCode;
  /** Account phase: whether one of those failures may pass on a retry (an outage, a timeout). */
  balanceUnavailableRetryable?: boolean;
  /** Account phase: accounts whose derived balance the bank's own figure has just replaced. */
  derivedBalanceReplacedAccountIds?: string[];
  failedAccountIds?: string[];
  institutionIds?: string[];
  status: ServicePhaseStatus;
}

/**
 * Sanitize an account-phase count for the incident record. pg-boss / Postgres
 * numeric columns reject non-integers; treat anything outside that as
 * "the phase didn't report a count" rather than crashing the finalize.
 */
export function safeAccountCount(value: number | undefined): number | undefined {
  return Number.isInteger(value) && (value ?? -1) >= 0 ? value : undefined;
}

/**
 * Sanitize an account-phase institution id list. The bank-sync incident column
 * is a single id (not an array) — accept only when exactly one valid id is
 * present, drop everything else. The regex matches the same character class
 * the persisted id column allows.
 */
export interface BankSyncErrorClassification {
  code: string;
  isPermanent: boolean;
  /** Set for `rate_limited` when the provider sent a `Retry-After`. */
  retryAfterSeconds?: number;
}

export interface BankSyncExtraCodeRule {
  /** Predicate that decides whether this rule applies to the thrown error. */
  match: (error: unknown) => boolean;
  /** The bank-sync error code to record when the rule matches. */
  code: string;
}

export interface ClassifyBankSyncErrorOpts {
  /**
   * Error class names treated as permanent for this run (auto-sync adds
   * `EnableBankingCredentialInvalidError` to the initial-sync set).
   */
  permanentErrorNames: readonly string[];
  /**
   * Optional extra mappings applied first. The auto-sync worker uses one to
   * pin `EnableBankingCredentialInvalidError` to the `authentication` code
   * instead of the generic `invalid_requisition`.
   */
  extraCodes?: readonly BankSyncExtraCodeRule[];
}

export function safeInstitutionId(values: string[] | undefined): string | undefined {
  const unique = [...new Set(values ?? [])];
  return unique.length === 1 && /^[\w.:/-]{1,128}$/.test(unique[0] ?? '') ? unique[0] : undefined;
}

/**
 * Classify a thrown error into the bank-sync error taxonomy that
 * `bank-sync-incident.service.ts` understands. Replaces the previous
 * `isPermanentBankSyncError` + `safeThrownErrorCode` pair — both workers now
 * share this classifier and pass in their per-flow extra rules.
 */
export interface RunBankSyncPhasesInput {
  accountService: {
    syncAccountsForRequisition: (input: {
      connection: BankConnectionRef;
      correlationId: string;
      queueJobId: string;
    }, deps?: { provider?: BankProvider; reportAccountFailure?: AccountFailureReporter }) => Promise<ServicePhaseResult>;
  };
  /** The provider-agnostic connection both phases sync. */
  connection: BankConnectionRef;
  correlationId: string;
  enqueue?: import('@service/queue/enqueue').Enqueue;
  fetchWindowDays: number;
  /** The aggregator both phases sync through. */
  provider: BankProvider;
  queueJobId: string;
  transactionService: {
    syncTransactionsForRequisition: (input: {
      connection: BankConnectionRef;
      correlationId: string;
      fetchWindowDays: number;
      queueJobId: string;
      /** Accounts whose derived balance the bank's own figure has just replaced. */
      derivedBalanceReplacedAccountIds?: string[];
      /** Accounts whose balance the account phase did not refresh: refused, missing, or failed. */
      staleBalanceAccountIds?: string[];
    }, deps?: { enqueue?: import('@service/queue/enqueue').Enqueue; provider?: BankProvider; reportAccountFailure?: AccountFailureReporter }) => Promise<ServicePhaseResult>;
  };
  /**
   * Optional hook that runs before the account phase. Auto-sync uses this for
   * the Enable Banking credential precheck; initial-sync omits it.
   */
  prePhase?: () => Promise<void>;
}

export function classifyBankSyncError(error: unknown, opts: ClassifyBankSyncErrorOpts): BankSyncErrorClassification {
  for (const rule of opts.extraCodes ?? []) {
    if (rule.match(error)) return { code: rule.code, isPermanent: true };
  }
  // A provider implementation's typed failure already names the incident code. Consent and
  // authentication need the user; a rate limit and an outage are retried later.
  const incidentCode = providerIncidentCodeOf(error);
  if (incidentCode) {
    const permanent = incidentCode === 'consent_expired' || incidentCode === 'authentication';
    return { code: incidentCode, isPermanent: permanent, ...(incidentCode === 'rate_limited' ? providerRateLimitOf(error) : {}) };
  }
  // Before the status checks below: a rate limit is temporary, so never permanent, but retrying
  // it straight away spends quota the provider has just refused. Callers decide when to try again.
  const rateLimit = providerRateLimitOf(error);
  if (rateLimit) return { code: 'rate_limited', isPermanent: false, ...rateLimit };
  const name = error instanceof Error ? error.name : '';
  const status = (error as { status?: unknown }).status;
  const isPermanent = opts.permanentErrorNames.includes(name)
    || status === 400
    || status === 404;
  if (isPermanent) return { code: 'invalid_requisition', isPermanent: true };
  const code = (error as { code?: unknown }).code;
  if (code === 'ETIMEDOUT') return { code: 'timeout', isPermanent: false };
  if (code === 'ECONNREFUSED') return { code: 'provider_unavailable', isPermanent: false };
  return { code: 'internal', isPermanent: false };
}

const toPhaseResult = (input: ServicePhaseResult): BankSyncPhaseResult => ({
  ...input,
  status: input.status === 'completed' ? 'full_success' : input.status,
});

export interface RunBankSyncPhasesResult extends BankSyncPhaseSignals {
  /**
   * False on a failed run a retry cannot change (`account_in_other_household`), so the workers
   * finish it instead of retrying. Omitted otherwise.
   */
  failureRetryable?: false;
  /**
   * False on a partial run whose only shortfall is balances the bank refused or did not send.
   * Retrying would spend another of the bank's daily calls to be refused again, so the workers
   * finish such a run instead. Omitted otherwise.
   */
  partialRetryable?: false;
  status: BankSyncPhaseStatus;
  /** Account-phase result (always present). */
  account: BankSyncPhaseResult;
  /** Transaction-phase result, or undefined if the account phase failed first. */
  transaction: BankSyncPhaseResult | undefined;
  /** Which phase failed first, if any. */
  failedAt: 'account' | 'transaction' | undefined;
}

/**
 * Run the account and transaction phases for a bank-sync run.
 *
 * Behaviour:
 *  - optional `prePhase` (credential precheck)
 *  - account phase
 *  - transaction phase only if account succeeded; an account synced without a new balance
 *    (the bank refused or timed out on it, or the account phase failed on it) still gets its
 *    transactions, and is named to the transaction phase, which derives its balance from the chain
 *  - either phase `failed` returns immediately
 *  - a rate-limited account phase returns immediately too, even when some accounts succeeded,
 *    so the transaction phase does not call a provider that has just refused us
 *  - the failing phase's signals (`rateLimited`, `everyAccountRejected`) are passed up
 *  - `partial` collapses: any partial anywhere returns `partial`; one whose only shortfall is
 *    balances the bank refused or did not send is recorded as `balance_unavailable`, and marked
 *    `partialRetryable: false` unless one of those failures may pass on a retry
 *  - both full success returns `full_success`
 *
 * The phases hand each account they fail on to this run rather than to Sentry, and a run that
 * finishes reports the first of them once, with how many accounts failed: a bank that is down for
 * every account of a connection is one event per run, not one per account. A phase that throws
 * reports nothing here; the worker handles what it threw.
 */
export async function runBankSyncPhases(input: RunBankSyncPhasesInput): Promise<RunBankSyncPhasesResult> {
  const failures = collectAccountFailures();
  const result = await runPhases(input, failures.record);
  failures.report({ correlationId: input.correlationId, status: result.status });
  return result;
}

function collectAccountFailures() {
  let first: undefined | { context: AccountFailureContext; error: unknown };
  let count = 0;
  return {
    record: ((error, context) => {
      count += 1;
      first ??= { context, error };
    }) satisfies AccountFailureReporter,
    report(run: { correlationId: string; status: BankSyncPhaseStatus }) {
      if (!first) return;
      Sentry.captureException(first.error, {
        extra: { ...first.context.extra, accountFailures: count, runStatus: run.status },
        tags: { ...first.context.tags, correlationId: run.correlationId },
      });
    },
  };
}

async function runPhases(input: RunBankSyncPhasesInput, reportAccountFailure: AccountFailureReporter): Promise<RunBankSyncPhasesResult> {
  await input.prePhase?.();
  const rawAccount = await input.accountService.syncAccountsForRequisition({
    connection: input.connection,
    correlationId: input.correlationId,
    queueJobId: input.queueJobId,
  }, { provider: input.provider, reportAccountFailure });
  const account = toPhaseResult(rawAccount);
  if (account.status === 'failed' || account.rateLimited) {
    const final = account.status === 'failed' && account.reportedErrorCode !== undefined && FINAL_RUN_ERROR_CODES.has(account.reportedErrorCode);
    return { account, ...signalsOf(account), failedAt: 'account', ...(final ? { failureRetryable: false as const } : {}), status: account.status === 'failed' ? 'failed' : 'partial', transaction: undefined };
  }
  // An account the account phase failed on has a stale balance too, so it gets the same treatment.
  const staleBalanceAccountIds = [...new Set([...rawAccount.balanceUnavailableAccountIds ?? [], ...rawAccount.failedAccountIds ?? []])];
  const derivedBalanceReplacedAccountIds = rawAccount.derivedBalanceReplacedAccountIds ?? [];
  const rawTransaction = await input.transactionService.syncTransactionsForRequisition({
    ...(derivedBalanceReplacedAccountIds.length > 0 ? { derivedBalanceReplacedAccountIds } : {}),
    ...(staleBalanceAccountIds.length > 0 ? { staleBalanceAccountIds } : {}),
    connection: input.connection,
    correlationId: input.correlationId,
    fetchWindowDays: input.fetchWindowDays,
    queueJobId: input.queueJobId,
  }, { enqueue: input.enqueue, provider: input.provider, reportAccountFailure });
  const transaction = toPhaseResult(rawTransaction);
  if (transaction.status === 'failed') {
    return { account, ...signalsOf(transaction), failedAt: 'transaction', status: 'failed', transaction };
  }
  if (transaction.rateLimited) {
    return { account, failedAt: 'transaction', rateLimited: transaction.rateLimited, status: 'partial', transaction };
  }
  if (account.status === 'partial' || transaction.status === 'partial') {
    const onlyBalancesMissing = transaction.status === 'full_success'
      && !account.reportedErrorCode
      && (rawAccount.failedAccountIds?.length ?? 0) === 0
      && (rawAccount.balanceUnavailableAccountIds?.length ?? 0) > 0;
    // Short only of balances, the transactions are in: the run says so, rather than the code of
    // why the bank gave no balance, which reads as though nothing synced.
    const reportedErrorCode: BankSyncRunErrorCode | undefined = onlyBalancesMissing
      ? 'balance_unavailable'
      : account.reportedErrorCode ?? transaction.reportedErrorCode ?? rawAccount.balanceUnavailableCode;
    const partialRetryable = !onlyBalancesMissing || rawAccount.balanceUnavailableRetryable === true;
    return { account, failedAt: undefined, ...(partialRetryable ? {} : { partialRetryable: false as const }), ...(reportedErrorCode ? { reportedErrorCode } : {}), status: 'partial', transaction };
  }
  return { account, failedAt: undefined, status: 'full_success', transaction };
}

function signalsOf(phase: BankSyncPhaseResult): BankSyncPhaseSignals {
  return {
    ...(phase.everyAccountRejected ? { everyAccountRejected: true } : {}),
    ...(phase.rateLimited ? { rateLimited: phase.rateLimited } : {}),
    ...(phase.reportedErrorCode ? { reportedErrorCode: phase.reportedErrorCode } : {}),
  };
}
