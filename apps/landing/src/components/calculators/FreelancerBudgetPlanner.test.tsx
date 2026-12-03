// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ReactTranslationsProvider } from "@/lib/reactTranslations";
import { SUPPORTED_LANGS, toLocalizedPath } from "@/lib/routes";
import { getTranslations } from "@/lib/translations";
import { formatMoney } from "@/lib/numberFormat";
import { resolveLearnGuide } from "@/lib/relatedContentTools";
import { computeFreelancerBudget, FREELANCER_BUDGET_EXAMPLE } from "@/lib/calculators/freelancerBudget";
import FreelancerBudgetPlanner from "./FreelancerBudgetPlanner";

const pushGtmEvent = vi.fn();
vi.mock("@/lib/gtm", () => ({
  pushGtmEvent: (payload: unknown) => pushGtmEvent(payload),
  getPageType: () => "tools/household-budget-calculator",
}));
vi.mock("./BudgetSankey", () => ({ default: () => <div /> }));
const { default: HouseholdBudgetCalculator } = await import("./HouseholdBudgetCalculatorComp");

afterEach(() => { cleanup(); pushGtmEvent.mockClear(); });

const text = (id: string) => document.getElementById(id)?.textContent;

it.each(SUPPORTED_LANGS)("leads with the monthly set-aside and shows the year in %s", (locale) => {
  const t = getTranslations(locale);
  const label = (key: string) => t(`tools.householdBudget.freelancer.${key}`);
  render(<ReactTranslationsProvider locale={locale}><FreelancerBudgetPlanner onUseMonth={vi.fn()} onEdit={vi.fn()} /></ReactTranslationsProvider>);
  expect(screen.getByRole("heading", { name: label("heading") })).toBeTruthy();
  const result = computeFreelancerBudget(FREELANCER_BUDGET_EXAMPLE);
  const money = (value: number) => formatMoney(locale, value, { decimals: 2 });
  expect(text("freelancer-setAside")).toBe(money(531.95));
  expect(text("freelancer-socialSecurity")).toBe(money(result.socialSecurity));
  expect(text("freelancer-irs")).toBe(money(result.irs));
  expect(text("freelancer-openingBuffer")).toBe(money(931.95));
  expect(text("freelancer-balance")).toBe(money(result.balance));
  // The headline is the first figure in the section.
  expect(document.querySelector("#freelancer-budget dd")?.id).toBe("freelancer-setAside");
  expect(document.querySelectorAll("#freelancer-budget tbody tr")).toHaveLength(12);
  expect(screen.getByRole("link", { name: label("recibosLink") }).getAttribute("href")).toBe(toLocalizedPath("toolRecibosVerdes", locale));
  const guide = resolveLearnGuide("freelancerBudget", locale);
  expect(screen.queryByRole("link", { name: label("guideLink") })?.getAttribute("href") ?? null).toBe(guide?.href ?? null);
  const section = document.querySelector("#freelancer-budget")?.textContent ?? "";
  expect(section).not.toContain("tools.householdBudget.freelancer.");
  expect(section).not.toMatch(/\{\{?[a-z]+\}?\}/);
});

it("recomputes on the exemption, the coefficient and the quarterly prefill, then resets", () => {
  render(<ReactTranslationsProvider locale="en"><FreelancerBudgetPlanner onUseMonth={vi.fn()} onEdit={vi.fn()} /></ReactTranslationsProvider>);
  const money = (value: number) => formatMoney("en", value, { decimals: 2 });
  fireEvent.click(screen.getByRole("checkbox", { name: "First 12 months of activity (no Social Security)" }));
  expect(text("freelancer-setAside")).toBe(money(232.35));
  expect(text("freelancer-socialSecurity")).toBe(money(0));
  fireEvent.click(screen.getByRole("radio", { name: "Other services (0.35)" }));
  expect(text("freelancer-irs")).toBe(money(1026.54));
  fireEvent.click(screen.getByRole("button", { name: "Restore freelancer example" }));
  expect(text("freelancer-setAside")).toBe(money(531.95));
  // One quarterly figure fills all twelve months and the quarter before the year.
  fireEvent.change(screen.getByRole("spinbutton", { name: "Receipts per quarter" }), { target: { value: "9000" } });
  fireEvent.click(screen.getByRole("button", { name: "Fill the 12 months" }));
  expect((screen.getByRole("spinbutton", { name: "Jan" }) as HTMLInputElement).value).toMatch(/^3,?000$/);
  expect((screen.getByRole("spinbutton", { name: "Oct–Dec 2025" }) as HTMLInputElement).value).toMatch(/^9,?000$/);
  expect(within(document.getElementById("freelancer-row-1")!).getAllByText(money(449.4)).length).toBe(1);
  expect(text("freelancer-openingBuffer")).toBe(money(0));
});

it("loads a month into the household budget with its contributions as expenses and tracks one event", () => {
  render(<HouseholdBudgetCalculator locale="en" />);
  expect(screen.getByRole("link", { name: "Freelancer budget" }).getAttribute("href")).toBe("#freelancer-budget");
  fireEvent.click(screen.getByRole("button", { name: "Use January in the monthly budget" }));
  expect(screen.getByDisplayValue("Freelance receipts")).toBeTruthy();
  expect(screen.getByDisplayValue("Social Security")).toBeTruthy();
  expect(screen.getByDisplayValue("IRS reserve")).toBeTruthy();
  expect(screen.getByText("The monthly budget above now holds January.")).toBeTruthy();
  const monthlyTable = screen.getAllByRole("table").find((table) => !table.closest("#freelancer-budget") && !table.closest("#baby-budget"));
  // January: €1,000 in, €299.60 + €232.35 + €1,400 out, a €931.95 deficit.
  expect(within(monthlyTable!).getAllByText(/931[.,]95/).length).toBeGreaterThan(0);
  expect(pushGtmEvent).toHaveBeenCalledExactlyOnceWith({
    event: "tool_used", tool: "household_budget", page_type: "tools/household-budget-calculator",
  });
});
