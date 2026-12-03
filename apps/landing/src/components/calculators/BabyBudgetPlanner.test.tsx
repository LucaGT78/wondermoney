// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ReactTranslationsProvider } from "@/lib/reactTranslations";
import { SUPPORTED_LANGS, toLocalizedPath } from "@/lib/routes";
import { getTranslations } from "@/lib/translations";
import { formatMoney } from "@/lib/numberFormat";
import { appBudgetUrl } from "@/lib/appLinks";
import { BABY_BUDGET_EXAMPLE, computeBabyBudget } from "@/lib/calculators/babyBudget";
import BabyBudgetPlanner from "./BabyBudgetPlanner";

const pushGtmEvent = vi.fn();
vi.mock("@/lib/gtm", () => ({
  pushGtmEvent: (payload: unknown) => pushGtmEvent(payload),
  getPageType: () => "tools/household-budget-calculator",
}));
vi.mock("./BudgetSankey", () => ({ default: () => <div /> }));
const { default: HouseholdBudgetCalculator } = await import("./HouseholdBudgetCalculatorComp");

afterEach(() => { cleanup(); pushGtmEvent.mockClear(); });

it.each(SUPPORTED_LANGS)("shows the worked example, scope and localized routes in %s", (locale) => {
  const t = getTranslations(locale);
  const label = (key: string) => t(`tools.householdBudget.baby.${key}`);
  render(<ReactTranslationsProvider locale={locale}><BabyBudgetPlanner onUseMonth={vi.fn()} onEdit={vi.fn()} /></ReactTranslationsProvider>);
  expect(screen.getByRole("heading", { name: label("heading") })).toBeTruthy();
  expect(document.querySelectorAll("#baby-budget tbody tr")).toHaveLength(12);
  const result = computeBabyBudget(BABY_BUDGET_EXAMPLE);
  for (const [key, amount] of [["yearIncome", result.income], ["yearExpenses", result.expenses],
    ["yearBalance", result.balance], ["babyCosts", result.babyCosts], ["yearAllowance", result.allowance],
    ["openingBuffer", result.openingBuffer]] as const) {
    expect(document.getElementById(`baby-${key}`)?.textContent).toBe(formatMoney(locale, amount, { decimals: 2 }));
  }
  for (const [key, route] of [["leaveLink", "toolParentalLeave"], ["allowanceLink", "toolFamilyAllowance"], ["childcareLink", "toolChildcare"]] as const) {
    expect(screen.getByRole("link", { name: label(key) }).getAttribute("href")).toBe(toLocalizedPath(route, locale));
  }
  expect(screen.getByRole("link", { name: label("nextLink") }).getAttribute("href")).toBe(appBudgetUrl(locale));
  expect(screen.getByText(label("scope"))).toBeTruthy();
  expect(screen.getByRole("button", { name: t("tools.householdBudget.baby.useMonth", { month: 12 }) })).toBeTruthy();
  expect(document.querySelector("#baby-budget")?.textContent).not.toContain("tools.householdBudget.baby.");
  expect(document.querySelector("#baby-budget")?.textContent).not.toMatch(/\{[a-z]+\}/);
});

it("updates the first-year total and childcare rows when the start month changes, then resets", () => {
  const onUseMonth = vi.fn();
  render(<ReactTranslationsProvider locale="en"><BabyBudgetPlanner onUseMonth={onUseMonth} onEdit={vi.fn()} /></ReactTranslationsProvider>);
  fireEvent.change(screen.getByRole("combobox", { name: "First month of childcare" }), { target: { value: "12" } });
  expect(document.getElementById("baby-yearExpenses")?.textContent).toBe(formatMoney("en", 30230, { decimals: 2 }));
  fireEvent.click(screen.getByRole("button", { name: "Use month 12 in the monthly budget" }));
  expect(onUseMonth).toHaveBeenCalledWith(computeBabyBudget({ ...BABY_BUDGET_EXAMPLE, childcareStart: 12 }).months[11].budget);
  expect(screen.getByRole("status").textContent).toContain("Month 12 loaded");
  fireEvent.change(screen.getByRole("spinbutton", { name: "Baby essentials / month" }), { target: { value: "200" } });
  expect(screen.getByRole("status").textContent).not.toContain("loaded");
  expect(document.getElementById("baby-yearExpenses")?.textContent).toBe(formatMoney("en", 30470, { decimals: 2 }));
  fireEvent.click(screen.getByRole("button", { name: "Restore baby example" }));
  expect(document.getElementById("baby-yearExpenses")?.textContent).toBe(formatMoney("en", 31980, { decimals: 2 }));
});

it("replaces monthly entries with the selected baby month and tracks only one metadata event", () => {
  render(<HouseholdBudgetCalculator locale="en" />);
  expect(pushGtmEvent).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Use month 1 in the monthly budget" }));
  expect(screen.getByRole("spinbutton", { name: "Monthly amount for Total net household income during leave / month" })).toBeTruthy();
  // The main summary and breakdown both reconcile to month 1 after the replacement.
  const monthlyTable = screen.getAllByRole("table").find((table) => !table.closest("#baby-budget"));
  expect(monthlyTable).toBeTruthy();
  expect(within(monthlyTable!).getAllByText(/3[,.]590/).length).toBeGreaterThan(0);
  expect(screen.queryByDisplayValue("Salary")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Use month 12 in the monthly budget" }));
  expect(within(monthlyTable!).getAllByText(/2[,.]740/).length).toBeGreaterThan(0);
  expect(pushGtmEvent).toHaveBeenCalledExactlyOnceWith({
    event: "tool_used", tool: "household_budget", page_type: "tools/household-budget-calculator",
  });
});
