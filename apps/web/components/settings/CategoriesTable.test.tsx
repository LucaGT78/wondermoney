// @vitest-environment jsdom
import assert from "node:assert/strict";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, test, vi } from "vitest";

import enCommon from "../../messages/en/common.json";
import CategoriesTable from "./CategoriesTable";
import type { CategoryWithUI } from "./types";

vi.mock("next/navigation", () => ({
  usePathname: () => "/en/settings/categories",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

afterEach(() => {
  cleanup();
});

function category(
  categoryKey: number,
  name: string,
  subRows: CategoryWithUI[] = [],
): CategoryWithUI {
  return {
    categoryKey,
    name,
    bgColor: "#e2e8f0",
    textColor: "#0f172a",
    icon: "home",
    isSystemCategory: false,
    countsAsSpending: true,
    subRows,
  };
}

const categories = [
  category(1, "Household", [category(11, "Groceries"), category(12, "Rent")]),
  category(2, "Travel", [category(21, "Flights")]),
];

function renderTable() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="en" messages={enCommon}>
        <CategoriesTable categories={categories} onEditCategory={() => {}} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

const subcategories = ["Groceries", "Rent", "Flights"];

function visibleSubcategories() {
  return subcategories.filter((name) => screen.queryByText(name) !== null);
}

test("the header button collapses and expands every category group", async () => {
  const user = userEvent.setup();
  renderTable();

  // The table opens with every group expanded.
  assert.deepEqual(visibleSubcategories(), subcategories);

  await user.click(
    screen.getByRole("button", { name: enCommon["collapse-all-categories"] }),
  );
  assert.deepEqual(visibleSubcategories(), []);
  assert.ok(screen.getByText("Household"));
  assert.ok(screen.getByText("Travel"));

  await user.click(
    screen.getByRole("button", { name: enCommon["expand-all-categories"] }),
  );
  assert.deepEqual(visibleSubcategories(), subcategories);

  await user.click(
    screen.getByRole("button", { name: enCommon["collapse-all-categories"] }),
  );
  assert.deepEqual(visibleSubcategories(), []);
});
