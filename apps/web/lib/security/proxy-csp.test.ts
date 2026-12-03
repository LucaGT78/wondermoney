import assert from "node:assert/strict";

import { NextRequest, type NextResponse } from "next/server";
import { test } from "vitest";

import { proxy } from "@/proxy";

import { NONCE_HEADER } from "./content-security-policy";

/** The request headers the proxy forwards to the page it lets through. */
function forwardedRequestHeaders(response: NextResponse): Headers {
  const forwarded = new Headers();
  const names = response.headers.get("x-middleware-override-headers") ?? "";
  for (const name of names.split(",").filter(Boolean)) {
    const value = response.headers.get(`x-middleware-request-${name}`);
    if (value !== null) forwarded.set(name, value);
  }
  return forwarded;
}

function nonceOf(policy: null | string): string | undefined {
  return policy?.match(/'nonce-([^']+)'/)?.[1];
}

test("a page response carries the policy, and the page renders with the same nonce", async () => {
  const response = await proxy(
    new NextRequest("http://localhost:3000/en/auth/login", {
      // A nonce the client chose must never reach the page.
      headers: { [NONCE_HEADER]: "chosen-by-client" },
    }),
  );
  const policy = response.headers.get("Content-Security-Policy");
  const nonce = nonceOf(policy);
  const forwarded = forwardedRequestHeaders(response);

  assert.ok(nonce);
  assert.match(policy ?? "", /frame-ancestors 'none'/);
  // Next.js takes its scripts' nonce from the forwarded policy, the layout from x-nonce.
  assert.equal(forwarded.get("content-security-policy"), policy);
  assert.equal(forwarded.get(NONCE_HEADER), nonce);
});

test("every response gets a new nonce", async () => {
  const nonces = await Promise.all(
    [1, 2, 3].map(async () =>
      nonceOf(
        (
          await proxy(new NextRequest("http://localhost:3000/en/auth/login"))
        ).headers.get("Content-Security-Policy"),
      ),
    ),
  );

  assert.equal(new Set(nonces).size, 3);
});

test("a redirect to the login page carries the policy too", async () => {
  const response = await proxy(
    new NextRequest("http://localhost:3000/en/accounts"),
  );

  assert.ok(response.headers.get("location"));
  assert.ok(nonceOf(response.headers.get("Content-Security-Policy")));
});
