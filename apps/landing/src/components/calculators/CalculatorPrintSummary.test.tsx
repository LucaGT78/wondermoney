// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  IRS_ANNUAL_COUPLE_EXAMPLE,
  IRS_ANNUAL_EXAMPLE,
  IRS_ANNUAL_TABLES_2026,
  computeIrsAnnual,
  computeIrsAnnualCouple,
} from "@/lib/calculators/irsAnnual";
import { IRS_JOVEM_SOURCES } from "@/lib/calculators/irsJovem";
import {
  HOME_PURCHASE_COSTS,
  HOME_PURCHASE_EXAMPLE,
  PURCHASE_TAXES_TABLE,
  computeHomePurchaseCash,
} from "@/lib/calculators/purchaseTaxes";
import { toCanonicalUrl } from "@/lib/decisionPaths";
import type { Lang } from "@/lib/i18nLocale";
import { formatMoney } from "@/lib/numberFormat";
import { toLocalizedPath } from "@/lib/routes";
import { getTranslations } from "@/lib/translations";
import { formatSummaryDate } from "./CalculatorPrintSummary";
import { irsAnnualSources, purchaseTaxesSources } from "./calculatorSources";

vi.mock("@/lib/gtm", () => ({ pushGtmEvent: () => undefined, getPageType: () => "tools/test" }));

const { default: IrsAnnualCalculatorComp } = await import("./IrsAnnualCalculatorComp");
const { default: PurchaseTaxesCalculatorComp } = await import("./PurchaseTaxesCalculatorComp");

const GENERATED = new Date("2026-12-03T10:00:00Z");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(GENERATED);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const summary = (routeId: string) => {
  const node = document.querySelector<HTMLElement>(`[data-print-summary="${routeId}"]`);
  if (!node) throw new Error(`no print summary for ${routeId}`);
  return node;
};

/** Each row of the summary's tables as its cells' text, so a label is checked beside its value. */
const rows = (node: HTMLElement) =>
  Array.from(node.querySelectorAll("tr")).map((row) =>
    Array.from(row.children).map((cell) => cell.textContent?.trim() ?? ""),
  );

const expectRow = (node: HTMLElement, ...cells: string[]) => expect(rows(node)).toContainEqual(cells);

/** The parts every summary carries: hidden on screen, the dates, the page's URL and the sources. */
function expectFrame(node: HTMLElement, locale: Lang, routeId: "toolIrsAnnual" | "toolPurchaseTaxes", reviewed: string[]) {
  const t = getTranslations(locale);
  // Print only: hidden on screen, shown by the print rules.
  expect(node.classList.contains("print-summary")).toBe(true);
  expect(node.classList.contains("hidden")).toBe(true);
  expect(node.classList.contains("print:block")).toBe(true);
  expect(node.querySelector("[data-print-summary-generated]")?.textContent).toContain(
    t("tools.printSummary.generatedOn", { date: formatSummaryDate(locale, GENERATED) }),
  );
  const reviewedLine = node.querySelector("[data-print-summary-reviewed]")?.textContent ?? "";
  for (const date of reviewed) expect(reviewedLine).toContain(formatSummaryDate(locale, date));
  expect(node.querySelector("[data-print-summary-url]")?.textContent).toBe(
    t("tools.printSummary.pageUrl", { url: toCanonicalUrl(toLocalizedPath(routeId, locale)) }),
  );
  expect(node.textContent).toContain(t("tools.printSummary.disclaimer"));
  expect(node.textContent).not.toContain("{{");
}

const sourceRows = (node: HTMLElement) =>
  rows(node.querySelector<HTMLElement>("[data-print-summary-sources]") ?? document.createElement("table"));

describe("annual IRS print summary", () => {
  it("lists one holder's inputs, the settlement, the sources and both dates", () => {
    render(<IrsAnnualCalculatorComp locale="en" />);
    const t = getTranslations("en");
    const node = summary("toolIrsAnnual");
    const example = computeIrsAnnual(IRS_ANNUAL_EXAMPLE);
    if (!example.ok) throw new Error("example");
    const money = (cents: number) => formatMoney("en", cents / 100, { decimals: 2 });

    expectFrame(node, "en", "toolIrsAnnual", [IRS_ANNUAL_TABLES_2026.reviewed]);
    expect(node.textContent).toContain(t("tools.irsAnnual.title"));
    expect(node.textContent).toContain(t("tools.printSummary.assumptionsTitle"));
    expectRow(node, "Whose return this is", "One person");
    expectRow(node, "Gross annual income", formatMoney("en", IRS_ANNUAL_EXAMPLE.grossAnnual, { decimals: 2 }));
    expectRow(node, "Rent paid", formatMoney("en", IRS_ANNUAL_EXAMPLE.rent, { decimals: 2 }));
    expectRow(node, "Dependants' ages", "9");
    expectRow(node, "Single-parent household", "No");
    expectRow(node, "IRS Jovem", "No");
    expectRow(node, "Taxable income", money(example.result.taxableIncomeCents));
    expectRow(node, "Estimated refund", money(Math.abs(example.result.balanceCents)));
    expect(sourceRows(node)).toEqual(irsAnnualSources(t).map(({ label, url }) => [label, url]));
  });

  it("compares both holders filing jointly and separately, in Portuguese", () => {
    render(<IrsAnnualCalculatorComp locale="pt" />);
    const t = getTranslations("pt");
    const k = (key: string) => t(`tools.irsAnnual.${key}`);
    fireEvent.click(screen.getByRole("radio", { name: new RegExp(k("household.couple").slice(0, 12)) }));
    const node = summary("toolIrsAnnual");
    const couple = computeIrsAnnualCouple(IRS_ANNUAL_COUPLE_EXAMPLE);
    if (!couple.ok || !couple.comparison.joint) throw new Error("couple");
    const money = (cents: number) => formatMoney("pt", Math.abs(cents) / 100, { decimals: 2 });
    const [a, b] = IRS_ANNUAL_COUPLE_EXAMPLE.holders;

    expectFrame(node, "pt", "toolIrsAnnual", [IRS_ANNUAL_TABLES_2026.reviewed]);
    expectRow(node, "", k("couple.holderA"), k("couple.holderB"));
    expectRow(
      node,
      k("fields.grossAnnual"),
      formatMoney("pt", a.grossAnnual, { decimals: 2 }),
      formatMoney("pt", b.grossAnnual, { decimals: 2 }),
    );
    expectRow(node, k("couple.status"), k("couple.statuses.married"));
    expect(node.textContent).toContain(k("couple.separateTitle"));
    expect(node.textContent).toContain(k("couple.jointTitle"));
    expect(node.textContent).toContain(
      t("tools.irsAnnual.couple.cheaper.joint", { difference: money(couple.comparison.differenceCents ?? 0) }),
    );
    expectRow(node, k("result.totalTax"), money(couple.comparison.joint.taxCents));
    expectRow(node, k("result.totalTax"), money(couple.comparison.totals.separate.taxCents));
  });

  it("adds IRS Jovem's review date and sources when a holder elects it", () => {
    render(<IrsAnnualCalculatorComp locale="en" />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Compare IRS Jovem" }));
    fireEvent.click(screen.getByRole("checkbox", { name: /I meet the remaining eligibility conditions/ }));
    const node = summary("toolIrsAnnual");
    expectRow(node, "IRS Jovem", "Income year 1, age 25");
    const reviewedLine = node.querySelector("[data-print-summary-reviewed]")?.textContent ?? "";
    expect(reviewedLine).toContain("IRS rules");
    expect(reviewedLine).toContain(formatSummaryDate("en", "2026-12-02"));
    expect(sourceRows(node).map(([, url]) => url)).toContain(IRS_JOVEM_SOURCES.eligibility);
    // The IAS order is in both lists and prints once.
    const urls = sourceRows(node).map(([, url]) => url);
    expect(new Set(urls).size).toBe(urls.length);
  });

  it("leaves the summary out while the inputs are invalid, and never writes them to the URL", () => {
    render(<IrsAnnualCalculatorComp locale="en" />);
    fireEvent.change(screen.getByRole("spinbutton", { name: "Gross annual income" }), { target: { value: "" } });
    expect(document.querySelector("[data-print-summary]")).toBeNull();
    fireEvent.change(screen.getByRole("spinbutton", { name: "Gross annual income" }), { target: { value: "30000" } });
    expect(summary("toolIrsAnnual").textContent).toContain(formatMoney("en", 30_000, { decimals: 2 }));
    expect(window.location.search).toBe("");
    expect(window.location.hash).toBe("");
  });
});

describe("cash at closing print summary", () => {
  it.each(["en", "pt"] as const)("lists the inputs, both bills, the sources and both review dates in %s", (locale) => {
    render(<PurchaseTaxesCalculatorComp locale={locale} />);
    const t = getTranslations(locale);
    const k = (key: string) => t(`tools.purchaseTaxes.${key}`);
    const node = summary("toolPurchaseTaxes");
    const calculation = computeHomePurchaseCash(HOME_PURCHASE_EXAMPLE);
    if (!calculation.ok) throw new Error("example");
    const money = (value: number) => formatMoney(locale, value, { decimals: 2 });

    expectFrame(node, locale, "toolPurchaseTaxes", [PURCHASE_TAXES_TABLE.reviewedOn, HOME_PURCHASE_COSTS.reviewedOn]);
    expect(node.textContent).toContain(k("title"));
    expectRow(node, k("fields.price"), money(HOME_PURCHASE_EXAMPLE.price));
    expectRow(node, k("fields.downPayment"), money(HOME_PURCHASE_EXAMPLE.downPayment));
    expectRow(node, k("fields.region"), k("regions.mainland"));
    expectRow(node, k("fields.dossier"), money(HOME_PURCHASE_EXAMPLE.dossier));
    expect(node.textContent).toContain(k("result.financedTitle"));
    expectRow(node, k("result.total"), money(calculation.result.totalFinanced));
    expectRow(node, k("result.imt"), money(calculation.result.imt));
    expectRow(node, k("result.cashTotal"), money(calculation.result.totalCash));
    expect(sourceRows(node)).toEqual(purchaseTaxesSources(t).map(({ label, url }) => [label, url]));
  });

  it("drops the mortgage and the bank from a cash purchase", () => {
    render(<PurchaseTaxesCalculatorComp locale="en" />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Paying in cash, with no mortgage" }));
    const node = summary("toolPurchaseTaxes");
    expectRow(node, "Paying in cash, with no mortgage", "Yes");
    expect(node.textContent).not.toContain("With a mortgage: cash on the deed day");
    expect(node.textContent).not.toContain("Dossier commission");
    expect(node.textContent).toContain("Paying in cash");
  });
});
