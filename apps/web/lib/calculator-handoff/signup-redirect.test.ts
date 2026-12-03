import assert from "node:assert/strict";

import { test } from "vitest";

import {
  calculatorHandoffSignupPath,
  readCalculatorHandoffAttribution,
} from "./signup-redirect";

const VISITOR_ID = "01938a6e-7c1f-7a3b-9d2e-4f5a6b7c8d9e";

test("reads the website's attribution fields, keeping only well-formed values", () => {
  assert.deepEqual(
    readCalculatorHandoffAttribution(
      new URLSearchParams({
        landing_source: "toolSavingsGoal",
        landing_visitor: VISITOR_ID,
        referrer_class: "ai_assistant",
      }),
    ),
    {
      landingSource: "toolSavingsGoal",
      landingVisitorId: VISITOR_ID,
      referrerClass: "ai_assistant",
    },
  );
  assert.deepEqual(
    readCalculatorHandoffAttribution(
      new URLSearchParams({
        landing_source: "Tool With Spaces",
        // An account id is a UUID version 4: never a website visitor.
        landing_visitor: "3f2b8c1e-5d4a-4b6c-8e9f-0a1b2c3d4e5f",
        referrer_class: "",
      }),
    ),
    {},
  );
});

test("sends a handoff to signup in its language, returning to its review screen", () => {
  assert.equal(
    calculatorHandoffSignupPath(
      { locale: "it", target: "goal" },
      { landingSource: "toolChristmasAllowance", referrerClass: "direct" },
    ),
    "/it/auth/signup?next=%2Fit%2Fgoals%2Ffrom-calculator&landing_source=toolChristmasAllowance&referrer_class=direct",
  );
  assert.equal(
    calculatorHandoffSignupPath({ locale: "en", target: "budget" }, {}),
    "/en/auth/signup?next=%2Fen%2Fbudgets%2Ffrom-calculator",
  );
});
