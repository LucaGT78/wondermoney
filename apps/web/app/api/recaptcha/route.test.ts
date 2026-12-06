import assert from "node:assert/strict";

import { NextRequest } from "next/server";
import { afterEach, test, vi } from "vitest";

import type { RecaptchaVerifyResponse } from "./route";

/**
 * The signup form trusts this route's `success`. It must fail closed: the E2E
 * bypass flag is honoured only outside production, and a missing secret is a
 * refusal, never a pass.
 */
async function verify(env: Record<string, string | undefined>) {
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  vi.resetModules();
  const { POST } = await import("./route");
  const response = await POST(
    new NextRequest("http://localhost:3000/api/recaptcha", {
      body: JSON.stringify({ token: "client-token" }),
      method: "POST",
    }),
  );
  const body = (await response.json()) as RecaptchaVerifyResponse;
  return { body, status: response.status };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test("the E2E bypass passes signup outside production", async () => {
  const { body } = await verify({
    E2E_BYPASS_RECAPTCHA: "1",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    RECAPTCHA_SECRET_KEY: undefined,
    VERCEL_ENV: "preview",
  });

  assert.equal(body.success, true);
  assert.equal(body.action, "non_production_bypass");
});

test("the E2E bypass flag is ignored on a production deployment", async () => {
  const { body, status } = await verify({
    E2E_BYPASS_RECAPTCHA: "1",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    RECAPTCHA_SECRET_KEY: undefined,
    VERCEL_ENV: "production",
  });

  assert.equal(body.success, false);
  assert.equal(status, 503);
});

test("the E2E bypass flag is ignored on the production app origin", async () => {
  const { body } = await verify({
    E2E_BYPASS_RECAPTCHA: "1",
    NEXT_PUBLIC_APP_URL: "https://app.wonder.money",
    RECAPTCHA_SECRET_KEY: undefined,
    VERCEL_ENV: undefined,
  });

  assert.equal(body.success, false);
});

test("a missing secret refuses verification instead of passing it", async () => {
  const { body, status } = await verify({
    E2E_BYPASS_RECAPTCHA: undefined,
    RECAPTCHA_SECRET_KEY: undefined,
    VERCEL_ENV: undefined,
  });

  assert.equal(body.success, false);
  assert.equal(status, 503);
});

test("a low score from Google is a refusal", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({ action: "signup", score: 0.1, success: true }),
    ),
  );

  const { body } = await verify({
    E2E_BYPASS_RECAPTCHA: undefined,
    RECAPTCHA_SECRET_KEY: "secret",
    VERCEL_ENV: undefined,
  });

  assert.equal(body.success, false);
});

const LIVE_ENV = { E2E_BYPASS_RECAPTCHA: undefined, RECAPTCHA_SECRET_KEY: "secret", VERCEL_ENV: undefined };

test("every refusal names its reason, for the sign-up form's report", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ action: "signup", score: 0.1, success: true })),
  );
  assert.equal((await verify(LIVE_ENV)).body.reason, "low_score");

  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ "error-codes": ["timeout-or-duplicate"], success: false })),
  );
  const rejected = await verify(LIVE_ENV);
  assert.equal(rejected.body.reason, "google_rejected");
  assert.deepEqual(rejected.body.errorCodes, ["timeout-or-duplicate"]);

  const unconfigured = await verify({ ...LIVE_ENV, RECAPTCHA_SECRET_KEY: undefined });
  assert.equal(unconfigured.body.reason, "not_configured");
});

test("Google out of reach is a 502, not a pass", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw new TypeError("fetch failed");
    }),
  );

  const { body, status } = await verify(LIVE_ENV);

  assert.equal(body.success, false);
  assert.equal(status, 502);
  assert.equal(body.reason, "siteverify_unreachable");
});

test("the token reaches Google form-encoded", async () => {
  const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
    Response.json({ action: "signup", score: 0.9, success: true }),
  );
  vi.stubGlobal("fetch", fetchMock);

  const { body } = await verify(LIVE_ENV);

  assert.equal(body.success, true);
  const sent = new URLSearchParams(String(fetchMock.mock.calls[0]?.[1].body));
  assert.equal(sent.get("response"), "client-token");
  assert.equal(sent.get("secret"), "secret");
});
