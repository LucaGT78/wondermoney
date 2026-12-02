// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
  INVESTMENT_TAX_EXAMPLE,
  computeInvestmentTax,
  type InvestmentTaxInput,
} from "@/lib/calculators/investmentTax";
import { formatMoney } from "@/lib/numberFormat";

const pushGtmEvent = vi.fn();
vi.mock("@/lib/gtm", () => ({
  pushGtmEvent: (payload: unknown) => pushGtmEvent(payload),
  getPageType: () => "tools/portugal-shares-etf-capital-gains-calculator",
}));

const { default: InvestmentTaxCalculatorComp } = await import("./InvestmentTaxCalculatorComp");

afterEach(() => {
  cleanup();
  pushGtmEvent.mockClear();
});

const calculation = (patch: Partial<InvestmentTaxInput> = {}) => {
  const result = computeInvestmentTax({ ...INVESTMENT_TAX_EXAMPLE, ...patch });
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.result;
};

const example = calculation();
const money = (value: number) => formatMoney("en", value, { decimals: 2 });

it("shows the example sale by sale and tracks one edit with metadata only", () => {
  render(<InvestmentTaxCalculatorComp locale="en" />);
  expect(screen.getByText(money(example.setAside), { selector: "#investmentTax-setAside" })).toBeTruthy();
  expect(pushGtmEvent).not.toHaveBeenCalled();

  // The example has four sales, each with its own holding period.
  const first = screen.getByRole("group", { name: "Sale 1" });
  expect(screen.getByRole("group", { name: "Sale 4" })).toBeTruthy();
  expect(within(first).getByRole("combobox", { name: "Asset" })).toBeTruthy();

  // Raising the first sale's value raises the tax to set aside.
  fireEvent.change(within(first).getByRole("spinbutton", { name: "Sale value" }), {
    target: { value: "8000" },
  });
  const raised = calculation({
    operations: INVESTMENT_TAX_EXAMPLE.operations.map((operation, index) =>
      index === 0 ? { ...operation, realisation: 8_000 } : operation,
    ),
  });
  expect(screen.getByText(money(raised.setAside), { selector: "#investmentTax-setAside" })).toBeTruthy();

  expect(pushGtmEvent).toHaveBeenCalledExactlyOnceWith({
    event: "tool_used",
    tool: "investment_tax",
    page_type: "tools/portugal-shares-etf-capital-gains-calculator",
  });
});

it("removes a sale and adds an empty one", () => {
  render(<InvestmentTaxCalculatorComp locale="en" />);
  fireEvent.click(within(screen.getByRole("group", { name: "Sale 4" })).getByRole("button", { name: "Remove" }));
  expect(screen.queryByRole("group", { name: "Sale 4" })).toBeNull();

  const removed = calculation({
    operations: INVESTMENT_TAX_EXAMPLE.operations.slice(0, 3),
  });
  expect(screen.getByText(money(removed.setAside), { selector: "#investmentTax-setAside" })).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Add a sale" }));
  expect(screen.getByRole("group", { name: "Sale 4" })).toBeTruthy();
});

it("marks the amount to set aside and says nothing is withheld", () => {
  render(<InvestmentTaxCalculatorComp locale="en" />);
  expect(screen.getAllByText(/Tax to set aside/).length).toBeGreaterThan(0);
  expect(screen.getByText(/Nothing is withheld on these sales/)).toBeTruthy();
  expect(screen.getByText(/Anexo G, quadro 9/)).toBeTruthy();
});

it("sends the sale to Anexo J when the broker is abroad", () => {
  render(<InvestmentTaxCalculatorComp locale="en" />);
  fireEvent.click(screen.getByRole("radio", { name: "Foreign broker" }));
  expect(screen.getByText(/Anexo J, quadro 9.2A/)).toBeTruthy();
});

it("warns that the law makes the short-held balance compulsory", () => {
  render(<InvestmentTaxCalculatorComp locale="en" />);
  expect(screen.queryByText(/compulsorily aggregated/)).toBeNull();

  fireEvent.change(screen.getByRole("spinbutton", { name: "Other annual taxable income" }), {
    target: { value: "90000" },
  });
  // The example already sells one lot held under 365 days, so only the income has to change.
  const compulsory = calculation({ otherIncome: 90_000 });
  expect(compulsory.compulsory.applies).toBe(true);
  expect(screen.getByText(/compulsorily aggregated/)).toBeTruthy();
  expect(
    screen.getByText(money(compulsory.setAside), { selector: "#investmentTax-setAside" }),
  ).toBeTruthy();
});

it("refuses a negative amount and an empty year", () => {
  render(<InvestmentTaxCalculatorComp locale="en" />);
  const first = screen.getByRole("group", { name: "Sale 1" });
  const expenses = within(first).getByRole("spinbutton", { name: "Sale costs" });
  fireEvent.change(expenses, { target: { value: "-10" } });
  expect(expenses.getAttribute("aria-invalid")).toBe("true");
  expect(screen.getByText("Enter a positive amount.")).toBeTruthy();
  expect(screen.queryByText(money(example.setAside), { selector: "#investmentTax-setAside" })).toBeNull();

  for (const number of [4, 3, 2, 1]) {
    const sale = screen.queryByRole("group", { name: `Sale ${number}` });
    if (sale) fireEvent.click(within(sale).getByRole("button", { name: "Remove" }));
  }
  expect(screen.getByText("Add at least one sale to see the estimate.")).toBeTruthy();
});
