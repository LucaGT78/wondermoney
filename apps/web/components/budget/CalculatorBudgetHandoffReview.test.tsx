// @vitest-environment jsdom
import assert from "node:assert/strict";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeAll, test, vi } from "vitest";

import type { BudgetFull } from "@/lib/api/budget/useBudgetsFull";
import type { Category } from "@/lib/api/category/useCategories";
import type { CalculatorBudgetHandoffPayload } from "@/lib/calculator-handoff/schema";

import budgetMessages from "../../messages/en/budget.json";
import calculatorHandoffMessages from "../../messages/en/calculator-handoff.json";
import categoriesMessages from "../../messages/en/categories.json";
import commonMessages from "../../messages/en/common.json";
import { CalculatorBudgetHandoffReview } from "./CalculatorBudgetHandoffReview";

const mocks = vi.hoisted(() => ({
  addCategory: vi.fn(async (_variables: unknown) => ({})),
  addIncomes: vi.fn(async (_variables: unknown) => ({})),
  clearCookie: vi.fn(async () => undefined),
  createBudget: vi.fn(async (_variables: unknown) => ({
    data: { budgetKey: 99 },
  })),
  editCategory: vi.fn(async (_variables: unknown) => ({})),
  getTemplate: vi.fn(async () => ({
    budget: { categories: [{ category_key: 11 }] },
  })),
  replace: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}));

const CATEGORIES: Category[] = [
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
        name: "INSURANCE",
        textColor: "#111",
      },
    ],
    isSystemCategory: true,
    name: "HOUSING",
    textColor: "#111",
  },
];

vi.mock("@/lib/api/category/useCategories", () => ({
  default: () => ({ data: { categories: CATEGORIES }, isLoading: false }),
}));
vi.mock("@/lib/api/budget/useCreateBudget", () => ({
  default: () => ({ mutateAsync: mocks.createBudget }),
}));
vi.mock("@/lib/api/budget/useAddBudgetCategory", () => ({
  default: () => ({ mutateAsync: mocks.addCategory }),
}));
vi.mock("@/lib/api/budget/useAddBudgetIncomes", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/lib/api/budget/useAddBudgetIncomes")
  >()),
  default: () => ({ mutateAsync: mocks.addIncomes }),
}));
vi.mock("@/lib/api/budget/useEditBudgetCategory", () => ({
  default: () => ({ mutateAsync: mocks.editCategory }),
}));
vi.mock("@/lib/api/budget/useBudgetTemplateByYearAndMonth", () => ({
  getBudgetTemplateByYearAndMonth: mocks.getTemplate,
}));
vi.mock("@/lib/calculator-handoff/client", () => ({
  clearCalculatorHandoffCookie: mocks.clearCookie,
}));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace }),
}));
vi.mock("sonner", () => ({
  toast: { error: mocks.toastError, success: mocks.toastSuccess },
}));

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
  Element.prototype.scrollIntoView ??= () => {};
});

afterEach(() => {
  cleanup();
  mocks.addCategory.mockClear();
  mocks.addIncomes.mockClear();
  mocks.clearCookie.mockClear();
  mocks.createBudget.mockClear();
  mocks.editCategory.mockClear();
  mocks.getTemplate.mockClear();
  mocks.replace.mockClear();
  mocks.toastError.mockClear();
  mocks.toastSuccess.mockClear();
});

const MESSAGES = {
  ...commonMessages,
  ...budgetMessages,
  ...categoriesMessages,
  ...calculatorHandoffMessages,
};

const HANDOFF: CalculatorBudgetHandoffPayload = {
  currency: "EUR",
  items: [
    {
      amount: 850,
      id: "mortgage_payment",
      recurrency: "MONTHLY",
      suggestedCategory: "MORTGAGE",
    },
    {
      amount: 45,
      id: "mortgage_fees",
      recurrency: "MONTHLY",
      suggestedCategory: "INSURANCE",
    },
  ],
  locale: "en",
  source: "toolMortgage",
  target: "budget",
  version: 1,
};

const EXISTING_BUDGET: BudgetFull = {
  accounts: [],
  budgetKey: 7,
  categories: [
    {
      category_amount: 0,
      category_bg_color: "#eee",
      category_budgeted_amount: 700,
      category_icon: "home",
      category_is_system_category: true,
      category_key: 11,
      category_recurrency: "MONTHLY",
      category_text_color: "#111",
      child_category_bg_color: "#eee",
      child_category_icon: "home",
      child_category_name: "MORTGAGE",
      child_category_text_color: "#111",
      parent_category_name: "HOUSING",
    },
  ],
  currencyCode: "EUR",
  incomes: [],
  month: 5,
  name: "Household budget",
  period: { firstDay: "2026-05-01", lastDay: "2026-05-31" },
  periodStartDay: 1,
  rolloverCarriesOverspend: false,
  rolloverComplete: true,
  year: 2026,
};

function renderReview(
  budgets: BudgetFull[] = [EXISTING_BUDGET],
  handoff: CalculatorBudgetHandoffPayload = HANDOFF,
) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="en" messages={MESSAGES}>
        <CalculatorBudgetHandoffReview handoff={handoff} budgets={budgets} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

test("edits proposed amount, unchecks an item, and saves only the checked item without auto-saving", async () => {
  const user = userEvent.setup();
  renderReview();

  // Never auto-saves on mount.
  assert.equal(mocks.editCategory.mock.calls.length, 0);
  assert.equal(mocks.addCategory.mock.calls.length, 0);

  // Uncheck the fees item so only the mortgage payment is saved.
  await user.click(
    screen.getByRole("checkbox", {
      name: "Monthly mortgage insurance & fees",
    }),
  );

  // Adjust the mortgage payment amount before saving.
  const amountInput = document.getElementById(
    "handoff-amount-mortgage_payment",
  ) as HTMLInputElement;
  await user.clear(amountInput);
  await user.type(amountInput, "910.50");

  await user.click(screen.getByRole("button", { name: "Save selected items" }));

  assert.equal(mocks.editCategory.mock.calls.length, 1);
  assert.deepEqual(mocks.editCategory.mock.calls[0]?.[0], {
    amount: 910.5,
    applyToFollowingMonths: true,
    budgetKey: 7,
    categoryKey: 11,
    month: 5,
    recurrency: "MONTHLY",
    year: 2026,
  });
  assert.equal(mocks.addCategory.mock.calls.length, 0);
  assert.equal(mocks.clearCookie.mock.calls.length, 1);
  assert.deepEqual(mocks.replace.mock.calls[0], ["/budgets/7/2026/5"]);
});

test("adds categories not yet on the budget and creates a new budget when none exist", async () => {
  const user = userEvent.setup();
  renderReview([]);

  await user.click(screen.getByRole("button", { name: "Save selected items" }));

  assert.equal(mocks.createBudget.mock.calls.length, 1);
  // Category 11 already exists on the newly created template -> PATCH; category 12 does not -> POST.
  assert.equal(mocks.editCategory.mock.calls.length, 1);
  assert.equal(mocks.addCategory.mock.calls.length, 1);
  assert.deepEqual(mocks.addCategory.mock.calls[0]?.[0], {
    amountBudgeted: 45,
    budgetKey: 99,
    categoryKey: 12,
    recurrency: "MONTHLY",
  });
  assert.equal(mocks.clearCookie.mock.calls.length, 1);
});

test("discarding clears the handoff cookie without saving anything", async () => {
  const user = userEvent.setup();
  renderReview();

  await user.click(screen.getByRole("button", { name: "Discard" }));

  assert.equal(mocks.editCategory.mock.calls.length, 0);
  assert.equal(mocks.addCategory.mock.calls.length, 0);
  assert.equal(mocks.createBudget.mock.calls.length, 0);
  assert.equal(mocks.clearCookie.mock.calls.length, 1);
  assert.deepEqual(mocks.replace.mock.calls[0], ["/budgets"]);
});

const NET_SALARY_HANDOFF: CalculatorBudgetHandoffPayload = {
  currency: "EUR",
  incomes: [
    { amount: 1234.56, id: "net_salary", recurrency: "MONTHLY" },
    { amount: 2200.02, id: "salary_allowances", recurrency: "ANNUALLY" },
  ],
  items: [],
  locale: "en",
  source: "toolNetSalary",
  target: "budget",
  version: 1,
};

test("adds a net salary to the existing budget it proposes, replacing the income of the same name", async () => {
  const user = userEvent.setup();
  renderReview(
    [
      {
        ...EXISTING_BUDGET,
        incomes: [{ amount: 1200, name: "net salary ", recurrency: "MONTHLY" }],
      },
    ],
    NET_SALARY_HANDOFF,
  );

  // The existing budget is proposed, not a second one.
  screen.getByLabelText("Budget to update");
  assert.equal(screen.queryByText(/Saving creates a new budget/), null);
  screen.getByText("Replaces this budget's current €1,200.00 a month");
  screen.getByText("Adds this income to the selected budget");
  // 1234.56 a month and 2200.02 a year.
  screen.getByText("Monthly income: €1,417.90");

  const amountInput = document.getElementById(
    "handoff-income-amount-net_salary",
  ) as HTMLInputElement;
  await user.clear(amountInput);
  await user.type(amountInput, "1300");
  await user.click(screen.getByRole("button", { name: "Save selected items" }));

  assert.equal(mocks.createBudget.mock.calls.length, 0);
  assert.equal(mocks.addIncomes.mock.calls.length, 1);
  assert.deepEqual(mocks.addIncomes.mock.calls[0]?.[0], {
    budgetKey: 7,
    incomes: [
      {
        amount: 1300,
        isRecurrent: true,
        name: "Net salary",
        recurrency: "MONTHLY",
      },
      // 2200.02 a year, stored as its monthly equivalent beside its frequency.
      {
        amount: 183.34,
        isRecurrent: true,
        name: "Holiday and Christmas allowances",
        recurrency: "ANNUALLY",
      },
    ],
  });
  assert.equal(mocks.editCategory.mock.calls.length, 0);
  assert.equal(mocks.addCategory.mock.calls.length, 0);
  assert.equal(mocks.clearCookie.mock.calls.length, 1);
  assert.deepEqual(mocks.replace.mock.calls[0], ["/budgets/7/2026/5"]);
});

test("creates a new budget with the incomes when the person chooses one over the existing budget", async () => {
  const user = userEvent.setup();
  renderReview([EXISTING_BUDGET], NET_SALARY_HANDOFF);

  await user.click(screen.getByLabelText("Budget to update"));
  await user.click(screen.getByRole("option", { name: "Create a new budget" }));
  screen.getByText(/Saving creates a new budget with these incomes/);
  assert.equal(
    screen.queryByText("Adds this income to the selected budget"),
    null,
  );
  await user.click(
    screen.getByRole("checkbox", { name: "Holiday and Christmas allowances" }),
  );
  await user.click(screen.getByRole("button", { name: "Create budget" }));

  assert.equal(mocks.addIncomes.mock.calls.length, 0);
  assert.equal(mocks.createBudget.mock.calls.length, 1);
  assert.deepEqual(mocks.createBudget.mock.calls[0]?.[0], {
    dependentsNum: 0,
    houseHoldSize: 1,
    incomes: [
      {
        amount: 1234.56,
        isRecurrent: true,
        name: "Net salary",
        recurrency: "MONTHLY",
      },
    ],
    // A salary budget starts personal.
    visibility: "personal",
  });
  assert.equal(mocks.clearCookie.mock.calls.length, 1);
  assert.match(String(mocks.replace.mock.calls[0]?.[0]), /^\/budgets\/99\//);
});

test("stores the allowances as their monthly equivalent beside their frequency, as the budget reads them", async () => {
  const user = userEvent.setup();
  renderReview([], NET_SALARY_HANDOFF);

  await user.click(screen.getByRole("radio", { name: "Household" }));
  await user.click(screen.getByRole("button", { name: "Create budget" }));

  const body = mocks.createBudget.mock.calls[0]?.[0] as {
    incomes: { amount: number; recurrency: string }[];
    visibility: string;
  };
  assert.deepEqual(
    body.incomes.map(({ amount, recurrency }) => [amount, recurrency]),
    [
      [1234.56, "MONTHLY"],
      // 2200.02 a year: what the budget adds up as monthly income.
      [183.34, "ANNUALLY"],
    ],
  );
  // Together the €1,417.90 a month the screen showed.
  assert.equal(
    Math.round(
      body.incomes.reduce((sum, income) => sum + income.amount, 0) * 100,
    ) / 100,
    1417.9,
  );
  assert.equal(body.visibility, "household");
});

test("says so when the chosen budget is in another currency than the calculator's figures", () => {
  renderReview([{ ...EXISTING_BUDGET, currencyCode: "USD" }]);
  screen.getByText(
    "The calculator's figures are in EUR, and this budget is in USD. Check the amounts before saving.",
  );
});
