import assert from "node:assert/strict";

import { test } from "vitest";

import { passkeyStepUpClient, withPasskeyStepUpCode } from "./passkey-step-up";

const API = "https://api.money.example.test/api/auth";

/** The headers the auth client would send to `path`, through the plugin's request hook. */
async function headersFor(path: string): Promise<Headers> {
  const onRequest = passkeyStepUpClient().fetchPlugins[0]!.hooks.onRequest;
  const context = {
    body: undefined,
    headers: new Headers(),
    method: "GET",
    signal: new AbortController().signal,
    url: `${API}${path}`,
  };
  await onRequest(context);
  return context.headers;
}

test("sends the code on both passkey registration requests while one is being added", async () => {
  await withPasskeyStepUpCode(" 123456 ", async () => {
    assert.equal(
      (await headersFor("/passkey/generate-register-options?name=Laptop")).get(
        "x-totp-code",
      ),
      "123456",
    );
    assert.equal(
      (await headersFor("/passkey/verify-registration")).get("x-totp-code"),
      "123456",
    );
  });
});

test("never sends the code anywhere else, or after the passkey is added", async () => {
  await withPasskeyStepUpCode("123456", async () => {
    assert.equal(
      (await headersFor("/passkey/generate-authenticate-options")).get(
        "x-totp-code",
      ),
      null,
    );
    assert.equal((await headersFor("/get-session")).get("x-totp-code"), null);
  });
  assert.equal(
    (await headersFor("/passkey/generate-register-options")).get("x-totp-code"),
    null,
  );
});

test("forgets the code when adding the passkey fails", async () => {
  await assert.rejects(
    withPasskeyStepUpCode("123456", () => Promise.reject(new Error("nope"))),
  );
  assert.equal(
    (await headersFor("/passkey/verify-registration")).get("x-totp-code"),
    null,
  );
});
