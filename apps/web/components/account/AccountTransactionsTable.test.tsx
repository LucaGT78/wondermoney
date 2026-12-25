// @vitest-environment jsdom
import assert from "node:assert/strict";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { afterEach, beforeAll, describe, test, vi } from "vitest";

import type { Transaction } from "@/lib/api/account/useTransactions";
import type { Category } from "@/lib/api/category/useCategories";

import commonMessages from "../../messages/en/common.json";
import transactionsMessages from "../../messages/en/transactions.json";
import AccountTransactionsTable from "./AccountTransactionsTable";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
  useRouter: () => ({ push: () => {} }),
}));
// Desktop: the table with its actions column (the phone list renders beside it in jsdom).
vi.mock("@/lib/utils/useTailwindBreakpoints", () => ({
  useBreakpoint: () => true,
}));
// No network: a query the table or its inspector starts stays pending.
vi.mock("@/lib/api/api", () => {
  const pending = () => new Promise(() => {});
  return {
    default: {
      get: pending,
      post: pending,
      put: pending,
      patch: pending,
      delete: pending,
    },
    getApiUrl: () => "http://api.test",
  };
});
vi.mock("@/lib/api/tag/useTags", () => ({
  default: () => ({ data: { tags: [] } }),
}));
vi.mock("@/lib/api/configs/useConfigs", () => ({
  default: () => ({ data: { categories: [] }, isLoading: false }),
}));

beforeAll(() => {
  window.matchMedia ??= ((query: string) => ({
    matches: true,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
afterEach(cleanup);

const row = (
  transactionKey: number,
  accountKey: number,
  description: string,
): Transaction =>
  ({
    transactionKey,
    transactionDate: "2026-11-02T10:00:00.000Z",
    accountKey: {
      accountKey,
      accountName: `Account ${accountKey}`,
      currencyKey: { code: "EUR" },
    },
    settlementAmount: -12,
    settlementCurrencyKey: { code: "EUR" },
    appuserSettlementAmount: -12,
    appuserCurrencyKey: { code: "EUR" },
    balance: 0,
    appuserCurrencyBalance: 0,
    appuserTransactionCategories: [],
    description,
    descriptionDirty: description.toUpperCase(),
    reviewed: true,
    hidden: false,
    fxStatus: "exact",
  }) as Transaction;

function renderTable(
  readOnlyAccountKeys?: ReadonlySet<number>,
  options?: {
    categoryLedger: boolean;
    categories: Category[];
    transactions: Transaction[];
  },
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, enabled: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider
        locale="en"
        messages={{ ...commonMessages, ...transactionsMessages }}
      >
        <AccountTransactionsTable
          transactions={
            options?.transactions ?? [row(1, 3, "Groceries"), row(2, 4, "Rent")]
          }
          categories={options?.categories ?? []}
          categoryLedger={options?.categoryLedger}
          layout={options?.categoryLedger ? "ledger" : "default"}
          withFilters={false}
          withPagination={false}
          withSelectRow
          withMultiSelectRow
          readOnlyAccountKeys={readOnlyAccountKeys}
        />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

/** The desktop table's row for a description (the phone list renders the same rows too). */
const tableRow = (description: string): HTMLElement => {
  const tr = screen
    .getAllByText(description)
    .map((node) => node.closest("tr"))
    .find((node) => node !== null);
  assert.ok(tr, `no table row for ${description}`);
  return tr;
};

describe("rows of an account shared to view only", () => {
  test("every row keeps its actions when the person may change every account", () => {
    renderTable();

    for (const description of ["Groceries", "Rent"]) {
      const tr = tableRow(description);
      assert.ok(within(tr).getByRole("button", { name: "Open menu" }));
      assert.equal(
        within(tr).getByRole("checkbox").hasAttribute("disabled"),
        false,
      );
    }
  });

  describe("account category ledger", () => {
    const child = {
      categoryKey: 11,
      name: "Groceries",
      bgColor: "",
      textColor: "",
      isSystemCategory: false,
    };
    const parent = {
      categoryKey: 10,
      name: "Food",
      bgColor: "",
      textColor: "",
      isSystemCategory: false,
      childCategory: [child],
    };
    const root = {
      categoryKey: 12,
      name: "Salary",
      bgColor: "",
      textColor: "",
      isSystemCategory: false,
    };
    const transactions: Transaction[] = [
      {
        ...row(1, 3, "Shop"),
        appuserTransactionCategories: [child],
        notes: "Shop note",
        descriptionDirty: "Imported detail",
        transactionTypeKey: { name: "PAYMENT" },
      },
      {
        ...row(2, 3, "Pay"),
        appuserTransactionCategories: [root],
        notes: "Pay note",
        descriptionDirty: "",
        settlementAmount: 100,
        transactionTypeKey: { name: "DEPOSIT" },
      },
      {
        ...row(3, 3, "Send"),
        notes: "Out note",
        descriptionDirty: "",
        transactionTypeKey: { name: "TRANSFER_OUT" },
        transferCounterpartAccount: { accountKey: 4, accountName: "Savings" },
      },
      {
        ...row(4, 3, "Receive"),
        notes: "In note",
        descriptionDirty: "",
        settlementAmount: 25,
        transactionTypeKey: { name: "TRANSFER_IN" },
        transferCounterpartAccount: { accountKey: 5, accountName: "Current" },
      },
      {
        ...row(5, 3, "Unmatched"),
        notes: "Unmatched note",
        descriptionDirty: "",
        transactionTypeKey: { name: "TRANSFER_OUT" },
      },
    ];

    test("shows categories, transfer direction and visible counterpart, and both kinds of note", () => {
      renderTable(new Set([3]), {
        categoryLedger: true,
        categories: [parent, root],
        transactions,
      });
      const headers = screen
        .getAllByRole("columnheader")
        .map((header) => header.textContent);
      assert.ok(headers.indexOf("Category") < headers.indexOf("Subcategory"));
      assert.ok(
        headers.indexOf("Subcategory") < headers.indexOf("Transaction type"),
      );
      assert.ok(headers.indexOf("Balance") < headers.indexOf("Notes"));
      assert.equal(headers.includes("Merchant"), false);

      const shop = tableRow("Shop note");
      for (const value of ["Food", "Groceries", "Payment", "Imported detail"])
        assert.ok(within(shop).getByText(value));
      const salary = tableRow("Pay note");
      assert.ok(within(salary).getByText("Salary"));
      assert.ok(within(salary).getByText("Income"));
      const outgoing = tableRow("Out note");
      for (const value of ["Transfer to", "Savings", "Transfer OUT"])
        assert.ok(within(outgoing).getByText(value));
      const incoming = tableRow("In note");
      for (const value of ["Transfer from", "Current", "Transfer IN"])
        assert.ok(within(incoming).getByText(value));
      assert.ok(within(tableRow("Unmatched note")).getByText("Transfer OUT"));
      assert.equal(
        within(shop).queryByRole("button", { name: "Original description" }),
        null,
      );
    });

    test("does not offer a category picker for transfers", () => {
      renderTable(undefined, {
        categoryLedger: true,
        categories: [parent, root],
        transactions,
      });
      assert.equal(within(tableRow("Out note")).queryByRole("combobox"), null);
      assert.ok(within(tableRow("Shop note")).getByRole("combobox"));
      assert.ok(within(tableRow("Pay note")).getByRole("combobox"));
    });

    test("the narrow web layout also shows category, transfer details and notes", () => {
      renderTable(new Set([3]), {
        categoryLedger: true,
        categories: [parent, root],
        transactions,
      });
      const mobile = screen
        .getAllByText("Shop note")
        .map((node) => node.closest<HTMLElement>('[class~="md:hidden"]'))
        .find((node) => node !== null);
      assert.ok(mobile);
      for (const value of [
        "Food",
        "Groceries",
        "Transfer to",
        "Savings",
        "Transfer IN",
        "Imported detail",
      ]) {
        assert.ok(within(mobile).getAllByText(value).length > 0);
      }
    });
  });

  test("a view-only row has no menu, no category picker and cannot be selected", () => {
    renderTable(new Set([4]));

    const editable = tableRow("Groceries");
    assert.ok(within(editable).getByRole("button", { name: "Open menu" }));

    const viewOnly = tableRow("Rent");
    assert.equal(
      within(viewOnly).queryByRole("button", { name: "Open menu" }),
      null,
    );
    assert.equal(within(viewOnly).queryByRole("combobox"), null);
    assert.equal(
      within(viewOnly).getByRole("checkbox").hasAttribute("disabled"),
      true,
    );
  });

  test("the inspector of a view-only row offers no edit", () => {
    renderTable(new Set([4]));
    fireEvent.click(tableRow("Rent"));
    assert.equal(screen.queryByRole("button", { name: "Edit" }), null);
  });

  test("the inspector of an editable row still offers edit", () => {
    renderTable(new Set([4]));
    fireEvent.click(tableRow("Groceries"));
    assert.ok(screen.getByRole("button", { name: "Edit" }));
  });
});

describe("selecting a row", () => {
  /** The bulk actions bar: its count, and whether it is open (closed, it is inert). */
  const bulkBar = () => {
    const count = screen.getByText(/^\d+$/, { selector: "strong" });
    const panel = count.closest("[inert], .fixed");
    assert.ok(panel, "no bulk actions bar");
    return {
      count: Number(count.textContent),
      open: !panel.hasAttribute("inert"),
    };
  };

  test("ticking a row's checkbox selects it and opens the bulk actions, ticking again clears it", () => {
    const errors: unknown[] = [];
    const onError = (event: ErrorEvent) => errors.push(event.error);
    window.addEventListener("error", onError);
    try {
      renderTable();
      assert.deepEqual(bulkBar(), { count: 0, open: false });

      const checkbox = within(tableRow("Groceries")).getByRole("checkbox", {
        name: "Select this transaction",
      });
      fireEvent.click(checkbox);

      assert.equal(checkbox.getAttribute("aria-checked"), "true");
      assert.equal(
        within(tableRow("Rent"))
          .getByRole("checkbox", { name: "Select this transaction" })
          .getAttribute("aria-checked"),
        "false",
      );
      assert.deepEqual(bulkBar(), { count: 1, open: true });

      fireEvent.click(checkbox);

      assert.equal(checkbox.getAttribute("aria-checked"), "false");
      assert.deepEqual(bulkBar(), { count: 0, open: false });
      assert.deepEqual(errors, []);
    } finally {
      window.removeEventListener("error", onError);
    }
  });
});
