import assert from "node:assert/strict";

import { test } from "vitest";

import { hasRealTransaction } from "./real-transactions";

test("an opening balance alone is no transaction of the household's own", () => {
  assert.equal(hasRealTransaction([{ transactionKey: -4 }]), false);
  assert.equal(hasRealTransaction([]), false);
  assert.equal(hasRealTransaction(undefined), false);
});

test("any real row, beside opening balances or not, is one", () => {
  assert.equal(
    hasRealTransaction([{ transactionKey: -4 }, { transactionKey: 81 }]),
    true,
  );
  assert.equal(hasRealTransaction([{ transactionKey: 81 }]), true);
});
