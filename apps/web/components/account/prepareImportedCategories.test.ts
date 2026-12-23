import assert from "node:assert/strict";

import { test } from "vitest";

import type { Category } from "@/lib/api/category/useCategories";
import type { ImportSourceCategory } from "@/lib/api/transaction-import/useTransactionImport";

import { prepareImportedCategories } from "./prepareImportedCategories";

const source = (group: string, name: string): ImportSourceCategory => ({
  group,
  label: `${group}: ${name}`,
  name,
  rowCount: 1,
});

const category = (
  categoryKey: number,
  name: string,
  children: Category[] = [],
): Category => ({
  bgColor: "#ffffff",
  categoryKey,
  childCategory: children,
  isSystemCategory: false,
  name,
  textColor: "#000000",
});

test("creates missing category groups and maps equal child names under their own groups", async () => {
  const created: Array<{ name: string; parentCategoryKey?: string }> = [];
  let next = 10;
  const mapping = await prepareImportedCategories(
    [source("Car", "Fuel"), source("Home", "Fuel"), source("CAR", "FUEL")],
    [category(1, "Car", [category(2, "Fuel")])],
    async (input) => {
      created.push(input);
      return { categoryKey: next++, name: input.name };
    },
  );
  assert.deepEqual(created, [
    { name: "Home" },
    { name: "Fuel", parentCategoryKey: "10" },
  ]);
  assert.deepEqual(mapping, {
    "Car: Fuel": 2,
    "Home: Fuel": 11,
    "CAR: FUEL": 2,
  });
});

test("refuses ambiguous existing categories instead of guessing", async () => {
  let writes = 0;
  await assert.rejects(
    prepareImportedCategories(
      [source("Car", "Fuel")],
      [category(1, "Car"), category(2, "CAR")],
      async (input) => {
        writes++;
        return { categoryKey: 3, name: input.name };
      },
    ),
    /ambiguous/i,
  );
  assert.equal(writes, 0);
});

test("does not reuse system categories or accept missing groups", async () => {
  await assert.rejects(
    prepareImportedCategories(
      [{ label: "Fuel", name: "Fuel", rowCount: 1 }],
      [],
      async (input) => ({ categoryKey: 1, name: input.name }),
    ),
    /group/i,
  );
  const created: string[] = [];
  await prepareImportedCategories(
    [source("Car", "Fuel")],
    [{ ...category(1, "Car"), isSystemCategory: true }],
    async (input) => {
      created.push(input.name);
      return { categoryKey: created.length + 1, name: input.name };
    },
  );
  assert.deepEqual(created, ["Car", "Fuel"]);
});

test("can resume after a failed creation without creating the parent twice", async () => {
  const created: Category[] = [];
  let next = 1;
  await assert.rejects(
    prepareImportedCategories([source("Car", "Fuel")], [], async (input) => {
      if (input.parentCategoryKey) throw new Error("network failure");
      const parent = category(next++, input.name);
      created.push(parent);
      return parent;
    }),
    /network failure/,
  );
  const calls: string[] = [];
  const mapping = await prepareImportedCategories(
    [source("Car", "Fuel")],
    created,
    async (input) => {
      calls.push(input.name);
      return category(next++, input.name);
    },
  );
  assert.deepEqual(calls, ["Fuel"]);
  assert.deepEqual(mapping, { "Car: Fuel": 2 });
});
