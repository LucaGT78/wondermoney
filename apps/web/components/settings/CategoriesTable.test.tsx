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

test("a category's chevron opens and closes only its own group", async () => {
  const user = userEvent.setup();
  renderTable();

  const collapseHousehold = screen.getByRole("button", {
    name: "Collapse Household",
  });
  assert.equal(collapseHousehold.getAttribute("aria-expanded"), "true");

  await user.click(collapseHousehold);
  assert.deepEqual(visibleSubcategories(), ["Flights"]);

  const expandHousehold = screen.getByRole("button", {
    name: "Expand Household",
  });
  assert.equal(expandHousehold.getAttribute("aria-expanded"), "false");
  // Travel keeps its own state.
  assert.ok(screen.getByRole("button", { name: "Collapse Travel" }));

  await user.click(screen.getByRole("button", { name: "Collapse Travel" }));
  assert.deepEqual(visibleSubcategories(), []);

  await user.click(expandHousehold);
  assert.deepEqual(visibleSubcategories(), ["Groceries", "Rent"]);
});

test("row and header chevrons point the same way", async () => {
  const user = userEvent.setup();
  renderTable();

  const chevron = (name: string) =>
    screen.getByRole("button", { name }).querySelector("svg");

  // Expanded: down, on the header and on a row.
  assert.ok(
    chevron(enCommon["collapse-all-categories"])?.classList.contains(
      "lucide-chevron-down",
    ),
  );
  assert.ok(
    chevron("Collapse Household")?.classList.contains("lucide-chevron-down"),
  );

  await user.click(
    screen.getByRole("button", { name: enCommon["collapse-all-categories"] }),
  );

  // Collapsed: right, on the header and on a row.
  assert.ok(
    chevron(enCommon["expand-all-categories"])?.classList.contains(
      "lucide-chevron-right",
    ),
  );
  assert.ok(
    chevron("Expand Household")?.classList.contains("lucide-chevron-right"),
  );
});

test("subcategory names are indented under their parent", () => {
  renderTable();

  const indent = (name: string) =>
    (screen.getByText(name).parentElement as HTMLElement).style.paddingLeft;

  assert.equal(indent("Groceries"), "2rem");
  assert.equal(indent("Household"), "");
});
