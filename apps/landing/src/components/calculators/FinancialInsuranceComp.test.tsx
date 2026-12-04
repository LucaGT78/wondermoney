// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SUPPORTED_LANGS } from "@/lib/i18nLocale";
import { getTranslations } from "@/lib/translations";
import { toLocalizedPath } from "@/lib/routes";

const pushGtmEvent = vi.fn();
vi.mock("@/lib/gtm", () => ({
  pushGtmEvent: (payload: unknown) => pushGtmEvent(payload),
  getPageType: () => "tools/x",
}));

const { default: FinancialInsuranceComp } = await import("./FinancialInsuranceComp");

afterEach(() => {
  cleanup();
  pushGtmEvent.mockClear();
});

// The component renders a phone card list and a desktop table: read the table.
const rows = () => [...document.querySelectorAll("table tbody tr")];

it("lists every product, highest first-year rate first, with the first-year interest", () => {
  render(<FinancialInsuranceComp locale="en" />);
  expect(rows()).toHaveLength(11);
  const first = rows()[0];
  expect(first.textContent).toContain("Generali Tranquilidade");
  expect(first.textContent).toContain("3.00%");
  // 10,000 at 3%, no subscription fee.
  expect(first.textContent).toContain("€300.00");
  // Prévoir Capital: 0.60% subscription off 10,000, then 2.60%.
  const capital = rows().find((row) => row.textContent?.includes("Prévoir") && row.textContent.includes("Capital"));
  expect(capital?.textContent).toContain("€258.44");
  // The source's own wording, in Portuguese.
  expect(document.body.textContent).toContain("75% da Euribor 12m em março");
  expect(document.body.textContent).toContain("0,25% nos anos 4 e 5");
  expect(document.body.textContent).toContain("Original conditions in Portuguese");
  expect(document.querySelector(`a[href="${toLocalizedPath("toolPprComparison", "en")}"]`)).toBeTruthy();
  expect(pushGtmEvent).not.toHaveBeenCalled();
});

it("filters by premium, PPR and conditions and reports one use without inputs", () => {
  render(<FinancialInsuranceComp locale="en" />);

  fireEvent.change(screen.getByLabelText("Single premium"), { target: { value: "400" } });
  expect(rows().map((row) => row.querySelector("th")?.textContent)).toEqual([
    expect.stringContaining("Prévoir"),
    expect.stringContaining("GamaLife"),
    expect.stringContaining("Prévoir"),
    expect.stringContaining("Fidelidade"),
  ]);

  fireEvent.change(screen.getByLabelText("Single premium"), { target: { value: "10000" } });
  fireEvent.click(within(screen.getByRole("group", { name: "Product" })).getByRole("button", { name: "PPR" }));
  expect(rows()).toHaveLength(5);
  fireEvent.click(screen.getByLabelText("No subscription fee"));
  expect(rows()).toHaveLength(3);
  fireEvent.click(screen.getByLabelText("Accepts top-ups"));
  expect(rows().map((row) => row.querySelector("th")?.textContent)).toEqual([
    expect.stringContaining("GamaLife"),
    expect.stringContaining("Lusitania Vida"),
  ]);

  expect(pushGtmEvent).toHaveBeenCalledTimes(1);
  expect(pushGtmEvent).toHaveBeenCalledWith({ event: "tool_used", tool: "financial_insurance", page_type: "tools/x" });
});

it("shows no interest without a valid premium and says so", () => {
  render(<FinancialInsuranceComp locale="en" />);
  fireEvent.change(screen.getByLabelText("Single premium"), { target: { value: "" } });
  expect(screen.getAllByText("Enter a premium above zero to see the interest.").length).toBeGreaterThan(0);
  expect(rows()).toHaveLength(11);
  expect(document.querySelectorAll("table tbody .text-success-text")).toHaveLength(0);
});

it.each(SUPPORTED_LANGS)("renders every label in %s", (locale) => {
  const t = getTranslations(locale);
  render(<FinancialInsuranceComp locale={locale} />);
  expect(screen.getByLabelText(t("tools.financialInsurance.filters.amount"))).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/tools\.financialInsurance|\{\{/);
});
