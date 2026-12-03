import assert from "node:assert/strict";

import { test } from "vitest";

import { incomeSchema } from "./store";

const income = {
  amount: 1500,
  id: "1",
  isRecurrent: true,
  name: "Salary",
  recurrency: "MONTHLY" as const,
};

test("the income step refuses a name of only spaces, which the API would refuse at the last step", () => {
  assert.equal(
    incomeSchema.safeParse({ incomes: [{ ...income, name: "   " }] }).success,
    false,
  );
  assert.equal(
    incomeSchema.parse({ incomes: [{ ...income, name: " Salary " }] })
      .incomes[0]?.name,
    "Salary",
  );
});
