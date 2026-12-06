import assert from "node:assert/strict";

import { test, vi } from "vitest";

import {
  checkRecaptcha,
  errorNameOf,
  type RecaptchaCheckOptions,
  type RecaptchaFailure,
  recaptchaFailureKind,
  recaptchaFailureReport,
  signupRequestToken,
} from "./recaptcha";

const TOKEN =
  "03AFcWeA6-a-token-long-enough-to-be-a-real-one_with-no-place-in-any-report";
const EMAIL = "someone@example.com";

function answer(status: number, body: unknown) {
  return vi.fn(async () => Response.json(body, { status }));
}

async function failureOf(
  options: Partial<RecaptchaCheckOptions>,
): Promise<RecaptchaFailure> {
  const result = await checkRecaptcha({
    canBypassClientFailure: false,
    configured: true,
    waitForExecute: async () => async () => TOKEN,
    ...options,
  });
  assert.equal(result.ok, false, "the check passed");
  return (result as { failure: RecaptchaFailure }).failure;
}

test("an instance without a site key has no check to fail", async () => {
  const result = await checkRecaptcha({
    canBypassClientFailure: false,
    configured: false,
    waitForExecute: async () => undefined,
  });

  assert.deepEqual(result, { ok: true, action: "not_configured" });
});

test("a script that never loaded fails on the client, at the script", async () => {
  const failure = await failureOf({ waitForExecute: async () => undefined });

  assert.deepEqual(failure, { stage: "client_script" });
  assert.equal(recaptchaFailureKind(failure), "blocked");
});

test("a script that rejects without a token fails on the client, with what it rejected with", async () => {
  // reCAPTCHA rejects with null when the page has been changed under it, as a translator does.
  const failure = await failureOf({
    waitForExecute: async () => () => Promise.reject(null),
  });

  assert.deepEqual(failure, { stage: "client_token", errorName: "null" });
  assert.equal(recaptchaFailureKind(failure), "blocked");
});

test("a script that never answers times out instead of holding the form", async () => {
  const failure = await failureOf({
    tokenTimeoutMs: 5,
    waitForExecute: async () => () => new Promise<string>(() => {}),
  });

  assert.deepEqual(failure, {
    stage: "client_token",
    errorName: "TimeoutError",
  });
});

test("a request that never reaches the server fails on the client, at the network", async () => {
  const failure = await failureOf({
    fetch: vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }),
  });

  assert.deepEqual(failure, {
    stage: "client_network",
    errorName: "TypeError",
  });
  assert.equal(recaptchaFailureKind(failure), "network");
});

test("a server answer that is not the route's carries its status", async () => {
  const failure = await failureOf({
    fetch: vi.fn(
      async () => new Response("<html>Bad gateway</html>", { status: 502 }),
    ),
  });

  assert.deepEqual(failure, {
    stage: "server_verify",
    httpStatus: 502,
    errorName: "SyntaxError",
  });
  // The browser reached a server: its connection is fine, so it is told to try again in a moment.
  assert.equal(recaptchaFailureKind(failure), "unavailable");
});

test("a low score is its own stage, with the score", async () => {
  const failure = await failureOf({
    fetch: answer(400, {
      action: "signup",
      error: "Low reCAPTCHA score",
      hostname: "app.example.test",
      reason: "low_score",
      score: 0.1,
      success: false,
    }),
  });

  assert.deepEqual(failure, {
    stage: "score",
    httpStatus: 400,
    reason: "low_score",
    score: 0.1,
    action: "signup",
    hostname: "app.example.test",
  });
  assert.equal(recaptchaFailureKind(failure), "rejected");
});

test("Google's refusal is a server failure with Google's error codes", async () => {
  const failure = await failureOf({
    fetch: answer(400, {
      errorCodes: ["timeout-or-duplicate"],
      reason: "google_rejected",
      success: false,
    }),
  });

  assert.deepEqual(failure, {
    stage: "server_verify",
    httpStatus: 400,
    reason: "google_rejected",
    errorCodes: ["timeout-or-duplicate"],
  });
  assert.equal(recaptchaFailureKind(failure), "rejected");
});

test("Google out of reach from the server is not blamed on the person's connection", async () => {
  const failure = await failureOf({
    fetch: answer(502, { reason: "siteverify_unreachable", success: false }),
  });

  assert.equal(failure.stage, "server_verify");
  assert.equal(recaptchaFailureKind(failure), "unavailable");
});

test("a non-production E2E run passes a check the browser could not run, never a server refusal", async () => {
  const bypassed = await checkRecaptcha({
    canBypassClientFailure: true,
    configured: true,
    waitForExecute: async () => undefined,
  });
  assert.deepEqual(bypassed, { ok: true, action: "non_production_bypass" });

  const refused = await checkRecaptcha({
    canBypassClientFailure: true,
    configured: true,
    fetch: answer(400, { reason: "low_score", score: 0.1, success: false }),
    waitForExecute: async () => async () => TOKEN,
  });
  assert.equal(refused.ok, false);
});

test("the server sees the token, and the check passes on its word", async () => {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
    Response.json({ action: "signup", score: 0.9, success: true }),
  );

  const result = await checkRecaptcha({
    canBypassClientFailure: false,
    configured: true,
    fetch: fetchMock as unknown as typeof fetch,
    waitForExecute: async () => async () => TOKEN,
  });

  assert.deepEqual(result, { ok: true, action: "signup" });
  const sent = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
    token?: string;
  };
  assert.equal(sent.token, TOKEN);
});

test("the report carries where it failed, the status and the error, and nothing the person typed", async () => {
  // An answer from something in the way that echoes the request back.
  const failure = await failureOf({
    fetch: answer(400, {
      action: TOKEN,
      error: `${EMAIL} ${TOKEN}`,
      errorCodes: [EMAIL, "invalid-input-response", TOKEN],
      hostname: EMAIL,
      reason: EMAIL,
      success: false,
    }),
  });

  const report = recaptchaFailureReport(failure, {
    grecaptchaLoaded: true,
    pageTranslated: true,
    scriptElementPresent: true,
  });

  assert.deepEqual(report.tags, {
    type: "recaptcha_failed",
    action: "signup",
    recaptcha_stage: "server_verify",
  });
  assert.equal(report.extra.recaptchaStage, "server_verify");
  assert.equal(report.extra.httpStatus, 400);
  assert.deepEqual(report.extra.recaptchaErrorCodes, [
    "invalid-input-response",
  ]);
  assert.equal(report.extra.pageTranslated, true);
  const sent = JSON.stringify(report);
  assert.doesNotMatch(sent, /@/u);
  assert.ok(!sent.includes(TOKEN), "the token reached the report");
});

test("a client failure's report names the error, never its message", async () => {
  const failure = await failureOf({
    fetch: vi.fn(async () => {
      throw new TypeError(`Failed to fetch for ${EMAIL}`);
    }),
  });

  const report = recaptchaFailureReport(failure, {
    grecaptchaLoaded: false,
    pageTranslated: false,
    scriptElementPresent: true,
  });

  assert.equal(report.tags.recaptcha_stage, "client_network");
  assert.equal(report.extra.errorName, "TypeError");
  assert.doesNotMatch(JSON.stringify(report), /@|Failed to fetch/u);
});

test("an error name is a short code, or what kind of value was thrown", () => {
  assert.equal(
    errorNameOf(new DOMException("aborted", "AbortError")),
    "AbortError",
  );
  assert.equal(errorNameOf("Timeout"), "Timeout");
  assert.equal(errorNameOf(`token ${TOKEN}`), "string");
  assert.equal(errorNameOf(EMAIL), "string");
  assert.equal(errorNameOf(undefined), "undefined");
  assert.equal(errorNameOf(42), "number");
});

test("the sign-up request gets a fresh token for the signup action, or none when there is no script or it fails", async () => {
  const execute = vi.fn(async (_action: string) => TOKEN);
  assert.equal(await signupRequestToken(execute), TOKEN);
  assert.deepEqual(execute.mock.calls, [["signup"]]);

  assert.equal(await signupRequestToken(undefined), null);
  assert.equal(
    await signupRequestToken(async () => {
      throw new Error("blocked");
    }),
    null,
  );
  assert.equal(await signupRequestToken(async () => ""), null);
  assert.equal(
    await signupRequestToken(() => new Promise<string>(() => {}), 10),
    null,
  );
});
