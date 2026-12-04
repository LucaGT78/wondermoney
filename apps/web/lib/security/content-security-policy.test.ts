import assert from "node:assert/strict";

import { test } from "vitest";

import {
  buildContentSecurityPolicy,
  createNonce,
  type CspConfig,
  resolveCspConfig,
} from "./content-security-policy";

/** The policy as a map of directive to its sources. */
function parse(policy: string): Map<string, string[]> {
  return new Map(
    policy.split(";").map((directive) => {
      const [name = "", ...sources] = directive.trim().split(/\s+/);
      return [name, sources];
    }),
  );
}

const hosted: CspConfig = resolveCspConfig({
  NEXT_PUBLIC_API_URL: "https://api.example.com/",
  NEXT_PUBLIC_APP_URL: "https://app.example.com",
  NODE_ENV: "production",
});

test("scripts run only with the request's nonce, or when a nonced script loads them", () => {
  const policy = parse(buildContentSecurityPolicy(hosted, "abc123=="));

  assert.deepEqual(policy.get("script-src"), [
    "'self'",
    "'nonce-abc123=='",
    "'strict-dynamic'",
  ]);
  assert.deepEqual(policy.get("default-src"), ["'self'"]);
  assert.deepEqual(policy.get("object-src"), ["'none'"]);
  assert.deepEqual(policy.get("base-uri"), ["'self'"]);
  assert.deepEqual(policy.get("form-action"), ["'self'"]);
});

test("no site may frame the app, and the app frames nothing without reCAPTCHA", () => {
  const policy = parse(buildContentSecurityPolicy(hosted, "n"));

  assert.deepEqual(policy.get("frame-ancestors"), ["'none'"]);
  assert.deepEqual(policy.get("frame-src"), ["'none'"]);
});

test("reCAPTCHA's frame is allowed only when a site key is configured", () => {
  const config = resolveCspConfig({
    NEXT_PUBLIC_APP_URL: "https://app.example.com",
    NEXT_PUBLIC_RECAPTCHA_SITE_KEY: "site-key",
  });
  const policy = parse(buildContentSecurityPolicy(config, "n"));

  assert.deepEqual(policy.get("frame-src"), [
    "https://www.google.com/recaptcha/",
    "https://recaptcha.google.com/recaptcha/",
  ]);
});

test("Tag Manager's frame is allowed only when a container is configured", () => {
  const config = resolveCspConfig({
    NEXT_PUBLIC_APP_URL: "https://app.example.com",
    NEXT_PUBLIC_GTM_ID: "GTM-TEST",
  });

  assert.deepEqual(parse(buildContentSecurityPolicy(config, "n")).get("frame-src"), [
    "https://www.googletagmanager.com",
  ]);
  assert.deepEqual(parse(buildContentSecurityPolicy(hosted, "n")).get("frame-src"), [
    "'none'",
  ]);
});

test("reCAPTCHA and Tag Manager together allow both frames", () => {
  const config = resolveCspConfig({
    NEXT_PUBLIC_APP_URL: "https://app.example.com",
    NEXT_PUBLIC_GTM_ID: "GTM-TEST",
    NEXT_PUBLIC_RECAPTCHA_SITE_KEY: "site-key",
  });

  assert.deepEqual(parse(buildContentSecurityPolicy(config, "n")).get("frame-src"), [
    "https://www.google.com/recaptcha/",
    "https://recaptcha.google.com/recaptcha/",
    "https://www.googletagmanager.com",
  ]);
});

test("the browser may call the configured API, by its origin", () => {
  const policy = parse(buildContentSecurityPolicy(hosted, "n"));

  assert.deepEqual(policy.get("connect-src"), [
    "'self'",
    "https://api.example.com",
    "https:",
  ]);
});

test("an instance served over HTTPS allows no plain-HTTP origin", () => {
  const policy = parse(buildContentSecurityPolicy(hosted, "n"));

  assert.ok(!policy.get("connect-src")?.includes("http:"));
  assert.ok(!policy.get("img-src")?.includes("http:"));
});

test("an instance on plain HTTP reaches its API and object store on other ports", () => {
  const config = resolveCspConfig({
    NEXT_PUBLIC_API_URL: "http://192.0.2.10:3001",
    NEXT_PUBLIC_APP_URL: "http://192.0.2.10:3000",
    NODE_ENV: "production",
  });
  const policy = parse(buildContentSecurityPolicy(config, "n"));

  assert.deepEqual(policy.get("connect-src"), [
    "'self'",
    "http://192.0.2.10:3001",
    "https:",
    "http:",
  ]);
  assert.ok(policy.get("img-src")?.includes("http:"));
});

test("without an API address the policy names the client's default", () => {
  const policy = parse(buildContentSecurityPolicy(resolveCspConfig({}), "n"));

  assert.ok(policy.get("connect-src")?.includes("http://localhost:3001"));
});

test("an API address that is not an http(s) URL adds no source", () => {
  const config = resolveCspConfig({
    NEXT_PUBLIC_API_URL: "not a url",
    NEXT_PUBLIC_APP_URL: "https://app.example.com",
  });
  const policy = parse(buildContentSecurityPolicy(config, "n"));

  assert.deepEqual(policy.get("connect-src"), ["'self'", "https:"]);
});

test("eval is allowed in development only", () => {
  const development = resolveCspConfig({ NODE_ENV: "development" });

  assert.ok(
    parse(buildContentSecurityPolicy(development, "n"))
      .get("script-src")
      ?.includes("'unsafe-eval'"),
  );
  assert.ok(
    !parse(buildContentSecurityPolicy(hosted, "n"))
      .get("script-src")
      ?.includes("'unsafe-eval'"),
  );
});

test("each nonce is new and in the form Next.js reads from the header", () => {
  const nonces = new Set(Array.from({ length: 50 }, () => createNonce()));

  assert.equal(nonces.size, 50);
  for (const nonce of nonces) {
    assert.match(nonce, /^[A-Za-z0-9+/_-]{22}={0,2}$/);
  }
});
