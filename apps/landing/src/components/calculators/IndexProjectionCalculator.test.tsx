// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { pushGtmEvent } from "@/lib/gtm";
import IndexProjectionCalculator from "./IndexProjectionCalculator";
import InvestmentReturnCalculator from "./InvestmentReturnCalculatorComp";
import { formatMoney, formatPercent } from "@/lib/numberFormat";
import { SUPPORTED_LANGS } from "@/lib/routes";
import { getTranslations } from "@/lib/translations";

vi.mock("@/lib/gtm", () => ({
  getPageType: () => "tools/investment-return-calculator",
  pushGtmEvent: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("updates the projection and records only the first edited valid result", async () => {
  const user = userEvent.setup();
  render(<IndexProjectionCalculator locale="en" />);

  const result = () => screen.getByText("Projected value after fees").nextElementSibling?.textContent;
  const initial = result();
  const rate = screen.getByRole("spinbutton", { name: "Assumed annual return before fees" });
  const fee = screen.getByRole("spinbutton", { name: "Annual fund fee" });
  expect(pushGtmEvent).not.toHaveBeenCalled();

  await user.clear(rate);
  expect(screen.queryByText("Projected value after fees")).toBeNull();
  expect(pushGtmEvent).not.toHaveBeenCalled();

  await user.type(rate, "-5");
  expect(result()).toEqual(expect.any(String));
  expect(result()).not.toEqual(initial);
  expect(pushGtmEvent).toHaveBeenCalledExactlyOnceWith({
    event: "tool_used",
    tool: "investment_return",
    mode: "index_projection",
    page_type: "tools/investment-return-calculator",
  });

  const withFee = result();
  await user.clear(fee);
  await user.type(fee, "0");
  expect(result()).not.toEqual(withFee);
  expect(pushGtmEvent).toHaveBeenCalledTimes(1);
});

it("updates tax and inflation separately from returns and contributions", async () => {
  const user = userEvent.setup();
  render(<IndexProjectionCalculator locale="en" />);
  const value = (label: string) => screen.getByText(label).nextElementSibling?.textContent;
  const nominal = value("Projected value after fees");
  const afterTax = value("After-tax withdrawal (nominal)");
  const real = value("After-tax withdrawal in today’s money");
  await user.clear(screen.getByRole("spinbutton", { name: "Withdrawal tax on gains" }));
  expect(screen.queryByText("After-tax withdrawal (nominal)")).toBeNull();
  await user.type(screen.getByRole("spinbutton", { name: "Withdrawal tax on gains" }), "0");
  expect(value("Estimated tax on withdrawal")).toBe(formatMoney("en", 0));
  expect(value("After-tax withdrawal (nominal)")).toBe(nominal);
  expect(value("After-tax withdrawal (nominal)")).not.toBe(afterTax);
  await user.clear(screen.getByRole("spinbutton", { name: "Assumed annual inflation" }));
  await user.type(screen.getByRole("spinbutton", { name: "Assumed annual inflation" }), "0");
  expect(value("After-tax withdrawal in today’s money")).toBe(nominal);
  expect(value("After-tax withdrawal in today’s money")).not.toBe(real);
});

it.each(SUPPORTED_LANGS)("shows the assumptions and all result labels in %s", (locale) => {
  const t = getTranslations(locale);
  render(<IndexProjectionCalculator locale={locale} />);
  for (const field of ["inflationRate", "withdrawalTaxRate"]) {
    expect(screen.getByRole("spinbutton", { name: t(`tools.investmentReturn.projection.${field}`) })).toBeTruthy();
  }
  expect(document.body.textContent).not.toContain("tools.investmentReturn");
  expect(document.body.textContent).toContain(t("tools.investmentReturn.projection.taxAssumption"));
});

it("keeps historical returns independent of forward assumptions", async () => {
  const user = userEvent.setup();
  render(<><InvestmentReturnCalculator locale="en" /><IndexProjectionCalculator locale="en" /></>);
  const value = (label: string) => screen.getByText(label).nextElementSibling?.textContent;
  expect(value("Total return")).toBe(formatMoney("en", 5000));
  expect(value("Annualized return")).toBe(formatPercent("en", 8.45, { decimals: 2 }));
  await user.clear(screen.getByRole("spinbutton", { name: "Withdrawal tax on gains" }));
  await user.type(screen.getByRole("spinbutton", { name: "Withdrawal tax on gains" }), "50");
  expect(value("Total return")).toBe(formatMoney("en", 5000));
  await user.clear(screen.getByRole("spinbutton", { name: "Current value" }));
  await user.type(screen.getByRole("spinbutton", { name: "Current value" }), "20000");
  expect(value("Total return")).toBe(formatMoney("en", 10000));
  expect(value("Annualized return")).toBe(formatPercent("en", 14.87, { decimals: 2 }));
});
