import assert from "node:assert/strict";

import { test } from "vitest";

import {
  addBudgetIncomes,
  type BudgetAddIncomesClient,
  budgetIncomeNameKey,
} from "../useAddBudgetIncomes";

test("incomes are added to the budget they name", async () => {
  const calls: { url: string; body: unknown }[] = [];
  const client = {
    post: async (url: string, body: unknown) => {
      calls.push({ url, body });
      return { data: { incomes: [] } };
    },
  } as unknown as BudgetAddIncomesClient;
  const incomes = [
    {
      amount: 183.34,
      isRecurrent: true,
      name: "Allowances",
      recurrency: "ANNUALLY",
    },
  ];

  await addBudgetIncomes({ budgetKey: 7, incomes }, client);

  assert.deepEqual(calls, [{ url: "/v1/budget/7/incomes", body: { incomes } }]);
});

test("incomes are the same when their names differ only in case and surrounding spaces", () => {
  assert.equal(
    budgetIncomeNameKey(" Net Salary "),
    budgetIncomeNameKey("net salary"),
  );
  assert.notEqual(
    budgetIncomeNameKey("Net salary"),
    budgetIncomeNameKey("Net salary 2"),
  );
});
