/**
 * The sign-up form's reCAPTCHA check, from the script on the page to the server's verdict
 * (`app/api/recaptcha/route.ts`), and what a failure of it reports to Sentry.
 *
 * A failure names where it happened (`RecaptchaFailureStage`), the HTTP status and an error name
 * or code, so the reports can be told apart. It never carries the token, the email or anything
 * else the person typed: every value is a status, a number or a short code that passes
 * `safeCode`.
 */

/** Why `/api/recaptcha` refused a sign-up: a code the client reports as it is. */
export const RECAPTCHA_REJECT_REASONS = [
  "forced_failure",
  "google_rejected",
  "invalid_request",
  "low_score",
  "not_configured",
  "siteverify_unreachable",
  "token_missing",
] as const;

export type RecaptchaRejectReason = (typeof RECAPTCHA_REJECT_REASONS)[number];

export interface RecaptchaVerifyResponse {
  success: boolean;
  score?: number;
  action?: string;
  hostname?: string;
  errorCodes?: string[];
  error?: string;
  reason?: RecaptchaRejectReason;
}

/**
 * Where a check failed: the script never loaded (`client_script`, typically a content blocker or
 * a translated page), the script did not hand over a token (`client_token`), the request to our
 * server did not complete (`client_network`), the server or Google refused the token
 * (`server_verify`), or Google scored the visit too low (`score`).
 */
export type RecaptchaFailureStage =
  | "client_network"
  | "client_script"
  | "client_token"
  | "score"
  | "server_verify";

export interface RecaptchaFailure {
  stage: RecaptchaFailureStage;
  httpStatus?: number;
  /** The thrown error's name (`TypeError`, `TimeoutError`), or what a non-error rejection was. */
  errorName?: string;
  reason?: RecaptchaRejectReason;
  errorCodes?: string[];
  score?: number;
  action?: string;
  hostname?: string;
}

export type RecaptchaCheckResult =
  { ok: true; action: string } | { failure: RecaptchaFailure; ok: false };

export type ExecuteRecaptcha = (action: string) => Promise<string>;

export interface RecaptchaCheckOptions {
  /** Whether the instance has a site key: without one there is no check to run. */
  configured: boolean;
  /** A non-production E2E run passes a check the browser could not run. */
  canBypassClientFailure: boolean;
  /** The script's execute function once it has loaded, or undefined if it did not in time. */
  waitForExecute: () => Promise<ExecuteRecaptcha | undefined>;
  forceFailure?: boolean;
  fetch?: typeof fetch;
  /** How long the script may take to hand over a token. */
  tokenTimeoutMs?: number;
  /** How long `/api/recaptcha` may take to answer. */
  requestTimeoutMs?: number;
}

const TOKEN_TIMEOUT_MS = 15_000;
const REQUEST_TIMEOUT_MS = 20_000;

const SAFE_CODE = /^[A-Za-z0-9][\w.-]{0,63}$/u;

/** A value fit for a report: a short code-like word (no spaces, no `@`), else nothing. */
export function safeCode(value: unknown): string | undefined {
  return typeof value === "string" && SAFE_CODE.test(value) ? value : undefined;
}

/** A thrown value's name, never its message: messages can hold addresses or other text. */
export function errorNameOf(error: unknown): string {
  if (error === null) return "null";
  if (
    error instanceof Error ||
    (typeof error === "object" && "name" in error)
  ) {
    return safeCode((error as { name?: unknown }).name) ?? "Error";
  }
  if (typeof error === "string") return safeCode(error) ?? "string";
  return typeof error;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(
        Object.assign(new Error("reCAPTCHA timed out"), {
          name: "TimeoutError",
        }),
      );
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function isRejectReason(value: unknown): value is RecaptchaRejectReason {
  return (RECAPTCHA_REJECT_REASONS as readonly unknown[]).includes(value);
}

/** The server's refusal, keeping only the fields a report may carry. */
function serverFailure(
  status: number,
  data: RecaptchaVerifyResponse,
): RecaptchaFailure {
  const reason = isRejectReason(data.reason) ? data.reason : undefined;
  const errorCodes = Array.isArray(data.errorCodes)
    ? data.errorCodes
        .map(safeCode)
        .filter((code): code is string => Boolean(code))
        .slice(0, 5)
    : undefined;
  return {
    stage: reason === "low_score" ? "score" : "server_verify",
    httpStatus: status,
    reason,
    ...(errorCodes?.length ? { errorCodes } : {}),
    ...(typeof data.score === "number" && Number.isFinite(data.score)
      ? { score: data.score }
      : {}),
    ...(safeCode(data.action) ? { action: data.action } : {}),
    ...(safeCode(data.hostname) ? { hostname: data.hostname } : {}),
  };
}

/** Runs the check for a sign-up. Never throws: every way it can fail is a `RecaptchaFailure`. */
export async function checkRecaptcha({
  configured,
  canBypassClientFailure,
  waitForExecute,
  forceFailure = false,
  fetch: fetchFn = globalThis.fetch,
  tokenTimeoutMs = TOKEN_TIMEOUT_MS,
  requestTimeoutMs = REQUEST_TIMEOUT_MS,
}: RecaptchaCheckOptions): Promise<RecaptchaCheckResult> {
  if (!configured) return { ok: true, action: "not_configured" };

  const clientFailure = (failure: RecaptchaFailure): RecaptchaCheckResult =>
    canBypassClientFailure
      ? { ok: true, action: "non_production_bypass" }
      : { failure, ok: false };

  const execute = await waitForExecute();
  if (!execute) return clientFailure({ stage: "client_script" });

  let token: string;
  try {
    token = await withTimeout(execute("signup"), tokenTimeoutMs);
  } catch (error) {
    return clientFailure({
      stage: "client_token",
      errorName: errorNameOf(error),
    });
  }
  if (typeof token !== "string" || token.length === 0) {
    return clientFailure({ stage: "client_token", errorName: "EmptyToken" });
  }

  let response: Response;
  try {
    response = await fetchFn("/api/recaptcha", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, forceFailure }),
      signal: AbortSignal.timeout(requestTimeoutMs),
    });
  } catch (error) {
    return clientFailure({
      stage: "client_network",
      errorName: errorNameOf(error),
    });
  }

  let data: RecaptchaVerifyResponse;
  try {
    data = (await response.json()) as RecaptchaVerifyResponse;
  } catch (error) {
    // Something answered, but not our route: a proxy's error page, a gateway timeout.
    return {
      failure: {
        stage: "server_verify",
        httpStatus: response.status,
        errorName: errorNameOf(error),
      },
      ok: false,
    };
  }

  if (data?.success === true)
    return { ok: true, action: safeCode(data.action) ?? "verified" };
  return {
    failure: serverFailure(response.status, data ?? { success: false }),
    ok: false,
  };
}

/**
 * A fresh token for the sign-up request itself, which the API verifies when the server asks for it
 * (`SIGNUP_RECAPTCHA_ENABLED`). Google verifies a token once, and `checkRecaptcha` spends its own
 * on `/api/recaptcha`, so the sign-up needs another. Null when there is no script or it fails: the
 * sign-up then goes without, and a server that needs one says so.
 */
export async function signupRequestToken(
  execute: ExecuteRecaptcha | undefined,
  tokenTimeoutMs: number = TOKEN_TIMEOUT_MS,
): Promise<string | null> {
  if (!execute) return null;
  try {
    const token = await withTimeout(execute("signup"), tokenTimeoutMs);
    return typeof token === "string" && token.length > 0 ? token : null;
  } catch {
    return null;
  }
}

/** What the page looked like when the check failed: tells a blocked script from a slow one. */
export interface RecaptchaPageState {
  /** A reCAPTCHA script element is in the page (a blocked one stays, without `grecaptcha`). */
  scriptElementPresent: boolean;
  grecaptchaLoaded: boolean;
  /** The browser translated the page (Chrome and Google Translate mark `<html>`). */
  pageTranslated: boolean;
}

export function readRecaptchaPageState(): RecaptchaPageState {
  if (typeof document === "undefined") {
    return {
      grecaptchaLoaded: false,
      pageTranslated: false,
      scriptElementPresent: false,
    };
  }
  const root = document.documentElement;
  const grecaptcha = (globalThis as { grecaptcha?: { execute?: unknown } })
    .grecaptcha;
  return {
    grecaptchaLoaded: typeof grecaptcha?.execute === "function",
    pageTranslated:
      root.classList.contains("translated-ltr") ||
      root.classList.contains("translated-rtl"),
    scriptElementPresent: Boolean(
      document.querySelector('script[src*="/recaptcha/"]'),
    ),
  };
}

/** The Sentry message's options for a failed check: fixed tags, and codes and numbers only. */
export function recaptchaFailureReport(
  failure: RecaptchaFailure,
  page: RecaptchaPageState,
) {
  return {
    level: "warning" as const,
    tags: {
      type: "recaptcha_failed",
      action: "signup",
      recaptcha_stage: failure.stage,
    },
    extra: {
      recaptchaStage: failure.stage,
      httpStatus: failure.httpStatus,
      errorName: failure.errorName,
      reason: failure.reason,
      recaptchaErrorCodes: failure.errorCodes,
      recaptchaScore: failure.score,
      recaptchaAction: failure.action,
      recaptchaHostname: failure.hostname,
      scriptElementPresent: page.scriptElementPresent,
      grecaptchaLoaded: page.grecaptchaLoaded,
      pageTranslated: page.pageTranslated,
    },
  };
}

/**
 * Which explanation the person gets: the check could not run in this browser (`blocked`), the
 * browser could not reach our server (`network`), our server answered but could not verify, as
 * when Google is out of its reach (`unavailable`: the person's connection is fine, so it says to
 * try again in a moment), or the check ran and refused (`rejected`). Each comes with a retry.
 */
export type RecaptchaFailureKind =
  "blocked" | "network" | "rejected" | "unavailable";

export function recaptchaFailureKind(
  failure: RecaptchaFailure,
): RecaptchaFailureKind {
  switch (failure.stage) {
    case "client_script":
    case "client_token":
      return "blocked";
    case "client_network":
      return "network";
    case "score":
      return "rejected";
    case "server_verify":
      return failure.reason === "siteverify_unreachable" ||
        (!failure.reason && (failure.httpStatus ?? 0) >= 500)
        ? "unavailable"
        : "rejected";
  }
}
