// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, expect, test, vi } from "vitest";

import common from "../../messages/en/common.json";
import messages from "../../messages/en/transactions.json";
import { TransactionsLead } from "./TransactionsLead";

vi.mock("@/lib/api/account/useTransactions", () => ({
  default: (filters: { excludeTransfers?: boolean; unreviewedOnly?: boolean }) => ({
    isPending: false,
    isError: false,
    data: filters.unreviewedOnly
      ? { total: 0 }
      : { moneyIn: filters.excludeTransfers ? 10 : 110, moneyOut: filters.excludeTransfers ? 20 : 120 },
  }),
}));

afterEach(cleanup);

test("the summary excludes transfers but keeps the transaction count", () => {
  render(
    <NextIntlClientProvider locale="en" messages={{ ...common, ...messages }}>
      <TransactionsLead accounts={[]} viewTotal={4} />
    </NextIntlClientProvider>,
  );
  expect(screen.getByText("4")).toBeTruthy();
  expect(screen.getByText("Money in").nextElementSibling?.textContent).toContain("10.00");
  expect(screen.getByText("Money out").nextElementSibling?.textContent).toContain("20.00");
});
