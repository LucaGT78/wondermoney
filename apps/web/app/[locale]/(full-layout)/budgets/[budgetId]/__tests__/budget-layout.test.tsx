// @vitest-environment jsdom
import assert from "node:assert/strict";

import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, test, vi } from "vitest";

import commonMessages from "../../../../../../messages/en/common.json";
import BudgetLayout from "../layout";

/*
 * A budget's account picker offers adding an account by hand. That account opens on its own
 * page, which offers its first transactions; when the account list cannot tell which account is
 * new, the person stays on the budget with the dialog's toast.
 */

type Created = { accountKey: number } | null;

const h = vi.hoisted(() => ({
  push: vi.fn(),
  offline: null as null | {
    isOpen: boolean;
    onSuccess?: (account: Created) => void | Promise<void>;
  },
}));

vi.mock("next/navigation", () => ({
  useParams: () => ({ budgetId: "4", year: "2026", month: "1" }),
}));
vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/budgets/4/2026/1",
  useRouter: () => ({ push: h.push, refresh: vi.fn(), replace: vi.fn() }),
}));
vi.mock("@tanstack/react-query", async (original) => ({
  ...(await original<typeof import("@tanstack/react-query")>()),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock("@/lib/account/useBankConnectionResult", () => ({
  useBankConnectionResult: () => null,
}));
vi.mock("@/lib/api/budget/useBudget", () => ({
  default: () => ({
    data: { budget: { name: "Household budget", isPrivate: false } },
    isLoading: false,
  }),
}));
vi.mock("@/lib/api/account/useAccounts", () => ({
  default: () => ({ data: { accounts: [] }, isLoading: false }),
}));
vi.mock("@/lib/api/budget/useBudgetAccounts", () => ({
  default: () => ({ data: { accounts: [] }, isLoading: false }),
}));
vi.mock("@/lib/api/budget/useEditBudgetTemplateAccounts", () => ({
  default: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("@/components/budget/PersonalBudgetLabel", () => ({
  PersonalBudgetLabel: () => null,
}));
vi.mock("@/components/onboarding/BudgetsMonthlyViewOnboarding", () => ({
  BudgetsMonthlyViewOnboarding: () => null,
}));
vi.mock("@/components/onboarding/BudgetsYearlyViewOnboarding", () => ({
  BudgetsYearlyViewOnboarding: () => null,
}));
// The picker's own "add an account by hand" action.
vi.mock("@/components/budget/BudgetAccountSelectModal", () => ({
  default: ({
    onAddOfflineAccountClick,
  }: {
    onAddOfflineAccountClick: () => void;
  }) => (
    <button type="button" onClick={onAddOfflineAccountClick}>
      Manual account
    </button>
  ),
}));
vi.mock("@/components/account/AccountCreateSyncModal", () => ({
  default: () => null,
}));
vi.mock("@/components/account/AccountCreateOfflineModal", () => ({
  default: (props: {
    isOpen: boolean;
    onSuccess?: (account: Created) => void | Promise<void>;
  }) => {
    h.offline = props;
    return null;
  },
}));

afterEach(() => {
  cleanup();
  h.push.mockReset();
  h.offline = null;
});

async function addManualAccount() {
  render(
    <NextIntlClientProvider locale="en" messages={commonMessages}>
      <BudgetLayout>
        <div />
      </BudgetLayout>
    </NextIntlClientProvider>,
  );
  await userEvent.click(screen.getByRole("button", { name: "Manual account" }));
  assert.equal(h.offline?.isOpen, true);
}

test("budget account picker: an account added by hand opens on its own page", async () => {
  await addManualAccount();

  await act(() => h.offline!.onSuccess!({ accountKey: 13 }));
  assert.deepEqual(h.push.mock.calls, [["/accounts/13"]]);
});

test("budget account picker: an account the list cannot single out leaves the budget as it is", async () => {
  await addManualAccount();

  await act(() => h.offline!.onSuccess!(null));
  assert.deepEqual(h.push.mock.calls, []);
});
