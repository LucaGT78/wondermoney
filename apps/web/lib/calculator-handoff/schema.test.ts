import assert from "node:assert/strict";

import { test } from "vitest";

import type { Category } from "@/lib/api/category/useCategories";

import {
  calculatorHandoffDestinationPath,
  calculatorHandoffMonthlyEquivalent,
  decodeCalculatorHandoffCookie,
  encodeCalculatorHandoffCookie,
  parseCalculatorHandoffPayload,
  resolveSuggestedCategoryKey,
} from "./schema";

const SAMPLE_CATEGORIES: Category[] = [
  {
    bgColor: "#eee",
    categoryKey: 1,
    childCategory: [
      {
        bgColor: "#eee",
        categoryKey: 11,
        isSystemCategory: true,
        name: "MORTGAGE",
        textColor: "#111",
      },
      {
        bgColor: "#eee",
        categoryKey: 12,
        isSystemCategory: true,
        name: "RENT_AND_MAINTENANCE",
        textColor: "#111",
      },
    ],
    isSystemCategory: true,
    name: "HOUSING",
    textColor: "#111",
  },
  {
    bgColor: "#eee",
    categoryKey: 2,
    childCategory: [
      {
        bgColor: "#eee",
        categoryKey: 21,
        isSystemCategory: true,
        name: "TAXES_AND_GOVERNMENT_FEES",
        textColor: "#111",
      },
      {
        bgColor: "#eee",
        categoryKey: 22,
        isSystemCategory: true,
        name: "INSURANCE",
        textColor: "#111",
      },
    ],
    isSystemCategory: true,
    name: "GOVERNMENT_AND_NON_PROFIT",
    textColor: "#111",
  },
];

test("validates budget and goal handoffs and round-trips through cookie encoding", () => {
  const budget = parseCalculatorHandoffPayload({
    currency: "EUR",
    items: [
      {
        amount: 842.556,
        id: "mortgage_payment",
        recurrency: "MONTHLY",
        suggestedCategory: "MORTGAGE",
      },
    ],
    locale: "pt",
    source: "toolMortgage",
    target: "budget",
    version: 1,
  });

  assert.ok(budget && budget.target === "budget");
  assert.equal(budget.items[0]?.amount, 842.56);

  const encoded = encodeCalculatorHandoffCookie(budget);
  assert.deepEqual(decodeCalculatorHandoffCookie(encoded), budget);

  const goal = parseCalculatorHandoffPayload(
    JSON.stringify({
      currency: "EUR",
      goal: {
        monthlyContributionTarget: 150.25,
        presetKey: "irs_payable",
        targetAmount: 1803,
      },
      locale: "en",
      source: "toolIrsAnnual",
      target: "goal",
      version: 1,
    }),
  );

  assert.ok(goal && goal.target === "goal");
  assert.equal(goal.goal.targetAmount, 1803);
  assert.equal(goal.goal.monthlyContributionTarget, 150.25);
});

test("rejects invalid tools, amounts, unknown fields, and tampered cookies", () => {
  assert.equal(parseCalculatorHandoffPayload(null), null);
  assert.equal(parseCalculatorHandoffPayload("not-json"), null);
  assert.equal(
    parseCalculatorHandoffPayload({
      currency: "EUR",
      items: [
        {
          amount: -10,
          id: "mortgage_payment",
          recurrency: "MONTHLY",
          suggestedCategory: "MORTGAGE",
        },
      ],
      locale: "en",
      source: "toolMortgage",
      target: "budget",
      version: 1,
    }),
    null,
  );
  assert.equal(
    parseCalculatorHandoffPayload({
      currency: "EUR",
      items: [
        {
          amount: 500,
          id: "unknown_item",
          recurrency: "MONTHLY",
          suggestedCategory: "MORTGAGE",
        },
      ],
      locale: "en",
      source: "toolMortgage",
      target: "budget",
      version: 1,
    }),
    null,
  );
  assert.equal(decodeCalculatorHandoffCookie("!!!invalid!!!"), null);
});

test("destination paths never contain query parameters, hashes, or personal amounts", () => {
  const budgetPath = calculatorHandoffDestinationPath({
    locale: "pt",
    target: "budget",
  });
  const goalPath = calculatorHandoffDestinationPath({
    locale: "es",
    target: "goal",
  });

  assert.equal(budgetPath, "/pt/budgets/from-calculator");
  assert.equal(goalPath, "/es/goals/from-calculator");
  assert.equal(budgetPath.includes("?"), false);
  assert.equal(goalPath.includes("?"), false);
  assert.equal(budgetPath.includes("#"), false);
  assert.equal(goalPath.includes("#"), false);
});

test("resolves suggested categories against the user's real WonderMoney categories", () => {
  assert.equal(
    resolveSuggestedCategoryKey("MORTGAGE", SAMPLE_CATEGORIES),
    11,
  );
  assert.equal(
    resolveSuggestedCategoryKey("RENT_AND_MAINTENANCE", SAMPLE_CATEGORIES),
    12,
  );
  assert.equal(
    resolveSuggestedCategoryKey(
      "TAXES_AND_GOVERNMENT_FEES",
      SAMPLE_CATEGORIES,
    ),
    21,
  );
  assert.equal(
    resolveSuggestedCategoryKey("INSURANCE", SAMPLE_CATEGORIES),
    22,
  );
  assert.equal(resolveSuggestedCategoryKey("EDUCATION", SAMPLE_CATEGORIES), null);
});

test("calculates monthly equivalents for monthly and annual recurrencies", () => {
  assert.equal(calculatorHandoffMonthlyEquivalent(600, "MONTHLY"), 600);
  assert.equal(calculatorHandoffMonthlyEquivalent(1200, "ANNUALLY"), 100);
});
