import assert from "node:assert/strict";

import { test } from "vitest";

import { securityHeaders } from "./security-headers";

function asMap(production: boolean) {
  return new Map(
    securityHeaders({ production }).map(({ key, value }) => [key, value]),
  );
}

test("every response forbids sniffing, framing and full cross-origin referrers", () => {
  const headers = asMap(true);

  assert.equal(headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(headers.get("X-Frame-Options"), "DENY");
  assert.equal(
    headers.get("Referrer-Policy"),
    "strict-origin-when-cross-origin",
  );
});

test("a production build pins browsers to HTTPS for two years", () => {
  assert.equal(
    asMap(true).get("Strict-Transport-Security"),
    "max-age=63072000; includeSubDomains",
  );
  assert.equal(asMap(false).has("Strict-Transport-Security"), false);
});

test("features the app never uses are denied, and passkeys are left alone", () => {
  const policy = asMap(true).get("Permissions-Policy") ?? "";

  for (const feature of ["camera", "microphone", "geolocation", "payment"]) {
    assert.ok(policy.includes(`${feature}=()`), feature);
  }
  assert.ok(!policy.includes("publickey-credentials"));
});
