import assert from "node:assert/strict";

import { NextRequest } from "next/server";
import { test } from "vitest";

import {
  CALCULATOR_HANDOFF_COOKIE_NAME,
  decodeCalculatorHandoffCookie,
} from "@/lib/calculator-handoff/schema";

import { DELETE, POST } from "./route";

test("POST stores a validated budget handoff in an HttpOnly cookie and redirects to a clean URL with no amounts", async () => {
  const payload = {
    currency: "EUR",
    items: [
      {
        amount: 987.65,
        id: "mortgage_payment",
        recurrency: "MONTHLY",
        suggestedCategory: "MORTGAGE",
      },
    ],
    locale: "pt",
    source: "toolMortgage",
    target: "budget",
    version: 1,
  };

  const body = new URLSearchParams({ payload: JSON.stringify(payload) });
  const request = new NextRequest("https://app.wonder.money/api/calculator-handoff", {
    body: body.toString(),
    headers: { "content-type": "application/x-www-form-urlencoded" },
    method: "POST",
  });

  const response = await POST(request);

  assert.equal(response.status, 303);
  assert.equal(response.headers.get("cache-control"), "no-store, private");

  const location = response.headers.get("location");
  assert.ok(location);
  const destination = new URL(location);
  assert.equal(destination.pathname, "/pt/budgets/from-calculator");
  assert.equal(destination.search, "");
  assert.equal(destination.hash, "");
  assert.equal(location.includes("987"), false);

  const setCookie = response.headers.get("set-cookie") ?? "";
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=lax/i);
  assert.match(setCookie, /Path=\//i);
  assert.match(setCookie, /Secure/i);

  const cookie = response.cookies.get(CALCULATOR_HANDOFF_COOKIE_NAME);
  assert.ok(cookie?.value);
  assert.deepEqual(decodeCalculatorHandoffCookie(cookie.value), payload);
});

test("POST redirects goal handoffs to /goals/from-calculator without amounts in the URL", async () => {
  const payload = {
    currency: "EUR",
    goal: {
      monthlyContributionTarget: 125,
      presetKey: "irs_payable",
      targetAmount: 1500,
    },
    locale: "en",
    source: "toolIrsAnnual",
    target: "goal",
    version: 1,
  };

  const request = new NextRequest("https://app.wonder.money/api/calculator-handoff", {
    body: new URLSearchParams({ payload: JSON.stringify(payload) }).toString(),
    headers: { "content-type": "application/x-www-form-urlencoded" },
    method: "POST",
  });

  const response = await POST(request);
  assert.equal(response.status, 303);
  const location = response.headers.get("location") ?? "";
  assert.equal(new URL(location).pathname, "/en/goals/from-calculator");
  assert.equal(new URL(location).search, "");
  assert.equal(location.includes("1500"), false);
});

test("POST rejects invalid JSON payloads with 400 and clears any handoff cookie", async () => {
  const request = new NextRequest("https://app.wonder.money/api/calculator-handoff", {
    body: JSON.stringify({ target: "budget", items: [] }),
    headers: { "content-type": "application/json" },
    method: "POST",
  });

  const response = await POST(request);
  assert.equal(response.status, 400);
  assert.equal(response.headers.get("cache-control"), "no-store, private");
  assert.equal(response.cookies.get(CALCULATOR_HANDOFF_COOKIE_NAME)?.value, "");
});

test("DELETE clears the handoff cookie and returns 204 no-store", async () => {
  const request = new NextRequest("https://app.wonder.money/api/calculator-handoff", {
    method: "DELETE",
  });

  const response = await DELETE(request);
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("cache-control"), "no-store, private");
  assert.match(response.headers.get("set-cookie") ?? "", /Max-Age=0/i);
});
