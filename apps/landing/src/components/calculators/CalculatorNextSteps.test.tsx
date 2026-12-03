// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ReactTranslationsProvider } from "@/lib/reactTranslations";
import { toLocalizedPath } from "@/lib/routes";
import CalculatorNextSteps from "./CalculatorNextSteps";
import NetSalaryCalculatorComp from "./NetSalaryCalculatorComp";
import IrsAnnualCalculatorComp from "./IrsAnnualCalculatorComp";
import RentUpdateCalculatorComp from "./RentUpdateCalculatorComp";
import PurchaseTaxesCalculatorComp from "./PurchaseTaxesCalculatorComp";
import MortgageCalculatorComp from "./MortgageCalculatorComp";
import SavingsGoalCalculatorComp from "./SavingsGoalCalculatorComp";
import CTABanner from "@/components/shared/CTABanner";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("CalculatorNextSteps component", () => {
  it("renders contextual decision-order links with canonical print URLs in en and pt", () => {
    render(
      <ReactTranslationsProvider locale="pt">
        <CalculatorNextSteps routeId="toolNetSalary" />
      </ReactTranslationsProvider>,
    );

    const nav = screen.getByRole("navigation", { name: "Próximos passos" });
    expect(nav.className).not.toContain("print:hidden");

    const links = Array.from(nav.querySelectorAll("a"));
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      toLocalizedPath("toolIrsAnnual", "pt"),
      toLocalizedPath("toolHouseholdBudget", "pt"),
      "/pt/learn/do-recibo-de-vencimento-ao-irs",
    ]);

    const printUrls = Array.from(nav.querySelectorAll(".next-step-print-url")).map((node) => node.textContent);
    expect(printUrls).toEqual([
      `https://wonder.money${toLocalizedPath("toolIrsAnnual", "pt")}`,
      `https://wonder.money${toLocalizedPath("toolHouseholdBudget", "pt")}`,
      "https://wonder.money/pt/learn/do-recibo-de-vencimento-ao-irs",
    ]);
  });

  it("omits en/pt-only guides in other locales while keeping calculator links", () => {
    render(
      <ReactTranslationsProvider locale="es">
        <CalculatorNextSteps routeId="toolNetSalary" />
      </ReactTranslationsProvider>,
    );

    const links = Array.from(document.querySelectorAll("[data-next-steps='toolNetSalary'] a"));
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      toLocalizedPath("toolIrsAnnual", "es"),
      toLocalizedPath("toolHouseholdBudget", "es"),
    ]);
  });

  it("copies the shared URL together with all contextual next-step links", async () => {
    const writeText = vi.fn(async (_text: string) => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    Object.defineProperty(navigator, "share", { value: undefined, configurable: true });

    const sharedUrl = "https://wonder.money/en/tools/portugal-net-salary-calculator#sample";
    render(
      <ReactTranslationsProvider locale="en">
        <CalculatorNextSteps routeId="toolNetSalary" shareUrl={sharedUrl} />
      </ReactTranslationsProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Copy next steps" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledOnce());

    const copied = writeText.mock.calls[0][0];
    expect(copied).toContain(sharedUrl);
    expect(copied).toContain(`https://wonder.money${toLocalizedPath("toolIrsAnnual", "en")}`);
    expect(copied).toContain(`https://wonder.money${toLocalizedPath("toolHouseholdBudget", "en")}`);
    expect(copied).toContain("https://wonder.money/en/learn/from-payslip-to-irs-return");
    expect(await screen.findByText("Copied")).toBeTruthy();
  });

  it("triggers window.print when clicking Print", () => {
    const printSpy = vi.fn();
    Object.defineProperty(window, "print", { value: printSpy, configurable: true });

    render(
      <ReactTranslationsProvider locale="en">
        <CalculatorNextSteps routeId="toolRentUpdate" />
      </ReactTranslationsProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Print" }));
    expect(printSpy).toHaveBeenCalledOnce();
  });
});

describe("priority calculators surface contextual next steps inside results", () => {
  it("links salary -> IRS -> household budget across calculator components", () => {
    render(<NetSalaryCalculatorComp locale="en" />);
    expect(
      Array.from(document.querySelectorAll("[data-next-steps='toolNetSalary'] a")).map((a) => a.getAttribute("href")),
    ).toEqual([
      toLocalizedPath("toolIrsAnnual", "en"),
      toLocalizedPath("toolHouseholdBudget", "en"),
      "/en/learn/from-payslip-to-irs-return",
    ]);
    cleanup();

    render(<IrsAnnualCalculatorComp locale="en" />);
    expect(
      Array.from(document.querySelectorAll("[data-next-steps='toolIrsAnnual'] a")).map((a) => a.getAttribute("href")),
    ).toEqual([
      toLocalizedPath("toolHouseholdBudget", "en"),
      toLocalizedPath("toolSavingsGoal", "en"),
      "/en/learn/from-payslip-to-irs-return",
    ]);
  });

  it("links rent update -> household budget -> Porta 65 / buy vs rent", () => {
    render(<RentUpdateCalculatorComp locale="pt" />);
    expect(
      Array.from(document.querySelectorAll("[data-next-steps='toolRentUpdate'] a")).map((a) => a.getAttribute("href")),
    ).toEqual([
      toLocalizedPath("toolHouseholdBudget", "pt"),
      toLocalizedPath("toolPorta65", "pt"),
      toLocalizedPath("toolBuyVsRent", "pt"),
    ]);
  });

  it("links purchase costs -> mortgage -> savings goal -> household budget & savings guide", () => {
    render(<PurchaseTaxesCalculatorComp locale="en" />);
    expect(
      Array.from(document.querySelectorAll("[data-next-steps='toolPurchaseTaxes'] a")).map((a) => a.getAttribute("href")),
    ).toEqual([
      toLocalizedPath("toolMortgage", "en"),
      toLocalizedPath("toolYouthMortgage", "en"),
      toLocalizedPath("toolSavingsGoal", "en"),
      "/en/learn/cash-needed-to-buy-a-home",
    ]);
    cleanup();

    render(<MortgageCalculatorComp locale="en" />);
    expect(
      Array.from(document.querySelectorAll("[data-next-steps='toolMortgage'] a")).map((a) => a.getAttribute("href")),
    ).toEqual([
      toLocalizedPath("toolPurchaseTaxes", "en"),
      toLocalizedPath("toolSavingsGoal", "en"),
      toLocalizedPath("toolHouseholdBudget", "en"),
    ]);
    cleanup();

    render(<SavingsGoalCalculatorComp locale="en" />);
    expect(
      Array.from(document.querySelectorAll("[data-next-steps='toolSavingsGoal'] a")).map((a) => a.getAttribute("href")),
    ).toEqual([
      toLocalizedPath("toolHouseholdBudget", "en"),
      toLocalizedPath("pageSavingsGuide", "en"),
      toLocalizedPath("toolSavingsCertificates", "en"),
    ]);
  });

  it("keeps CTABanner card variant destination URL available for print", () => {
    render(
      <CTABanner
        locale="pt"
        variant="card"
        headline="Organiza o teu orçamento"
        description="Leva o resultado para o orçamento familiar."
        ctaText="Abrir o orçamento familiar"
        ctaHref={toLocalizedPath("toolHouseholdBudget", "pt")}
      />,
    );

    const card = document.querySelector("[data-result-cta]");
    expect(card).toBeTruthy();
    expect(card?.querySelector(".next-step-print-url")?.textContent).toBe(
      `https://wonder.money${toLocalizedPath("toolHouseholdBudget", "pt")}`,
    );
  });
});
