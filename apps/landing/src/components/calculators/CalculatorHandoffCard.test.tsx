// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReactTranslationsProvider } from "@/lib/reactTranslations";
import {
  buildIrsAnnualHandoffs,
  buildMortgageBudgetHandoff,
  buildNetSalaryBudgetHandoff,
} from "@/lib/calculatorHandoff";
import { createConsentDecision, writeConsentDecision } from "@/lib/consent";

const pushGtmEvent = vi.fn();
vi.mock("@/lib/gtm", () => ({
  pushGtmEvent: (payload: unknown) => pushGtmEvent(payload),
  getPageType: () => "tools/mortgage-calculator",
}));

const VISITOR_ID = "01938a6e-7c1f-7a3b-9d2e-4f5a6b7c8d9e";
const posthog = vi.hoisted(() => ({ visitorId: undefined as string | undefined }));
vi.mock("@/lib/posthog", () => ({ getPostHogVisitorId: () => posthog.visitorId }));

const { default: CalculatorHandoffCard } = await import("./CalculatorHandoffCard");

const allowAnalytics = (analytics: boolean) =>
  writeConsentDecision(window.localStorage, createConsentDecision({ analytics, ads: false }));

afterEach(() => {
  cleanup();
  pushGtmEvent.mockClear();
  window.localStorage.clear();
  window.sessionStorage.clear();
  delete document.body.dataset.landingSource;
  posthog.visitorId = undefined;
});

/** The fields the form would send, as the browser builds them on submit. */
function submittedFields(form: HTMLFormElement): Record<string, string> {
  form.addEventListener("submit", (event) => event.preventDefault());
  fireEvent.submit(form);
  return Object.fromEntries(
    [...form.querySelectorAll<HTMLInputElement>("input")]
      .filter((input) => !input.disabled && input.name !== "payload")
      .map((input) => [input.name, input.value]),
  );
}

describe("CalculatorHandoffCard", () => {
  it("submits via POST with amounts only in the hidden form field, never in the URL or analytics", () => {
    const budget = buildMortgageBudgetHandoff("en", {
      monthlyPayment: 1234.56,
      monthlyTotal: 1299.56,
    });

    const { container } = render(
      <ReactTranslationsProvider locale="en">
        <CalculatorHandoffCard budget={budget} />
      </ReactTranslationsProvider>,
    );

    const form = container.querySelector("form");
    expect(form).not.toBeNull();
    expect(form?.getAttribute("method")).toBe("POST");
    expect(form?.getAttribute("action")).toBe("https://app.wonder.money/api/calculator-handoff");
    expect(form?.getAttribute("action")).not.toContain("1234");
    expect(form?.getAttribute("action")).not.toContain("?");

    const hidden = form?.querySelector<HTMLInputElement>('input[type="hidden"][name="payload"]');
    expect(hidden).not.toBeNull();
    const parsed = JSON.parse(hidden!.value);
    expect(parsed.source).toBe("toolMortgage");
    expect(parsed.items[0].amount).toBe(1234.56);

    // Prevent jsdom navigation warning while still firing React's onSubmit.
    form?.addEventListener("submit", (event) => event.preventDefault());
    fireEvent.submit(form!);

    expect(pushGtmEvent).toHaveBeenCalledExactlyOnceWith({
      event: "calculator_handoff_started",
      tool: "mortgage",
      target: "budget",
      page_type: "tools/mortgage-calculator",
    });
    expect(JSON.stringify(pushGtmEvent.mock.calls)).not.toContain("1234");
    expect(JSON.stringify(pushGtmEvent.mock.calls)).not.toContain("1299");
  });

  it("renders both budget and goal forms when available and nothing when both are null", () => {
    const empty = render(
      <ReactTranslationsProvider locale="pt">
        <CalculatorHandoffCard budget={null} goal={null} />
      </ReactTranslationsProvider>,
    );
    expect(empty.container.firstChild).toBeNull();
    cleanup();

    const { budget, goal } = buildIrsAnnualHandoffs("pt", {
      balanceCents: 90000,
      monthlyBalanceCents: 7500,
      annualRent: 0,
      annualHealth: 0,
      annualEducation: 0,
    });

    render(
      <ReactTranslationsProvider locale="pt">
        <CalculatorHandoffCard budget={budget} goal={goal} />
      </ReactTranslationsProvider>,
    );

    expect(screen.getByRole("button", { name: "Levar para o orçamento" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Levar para um objetivo" })).toBeTruthy();
  });

  it("sends the page's signup attribution with the handoff while analytics is on", () => {
    allowAnalytics(true);
    document.body.dataset.landingSource = "toolNetSalary";
    posthog.visitorId = VISITOR_ID;
    const budget = buildNetSalaryBudgetHandoff("pt", { monthly: { netCents: 123456 }, allowancePayment: null });

    const { container } = render(
      <ReactTranslationsProvider locale="pt">
        <CalculatorHandoffCard budget={budget} />
      </ReactTranslationsProvider>,
    );
    const fields = submittedFields(container.querySelector("form")!);

    expect(fields).toEqual({
      landing_source: "toolNetSalary",
      referrer_class: "direct",
      landing_visitor: VISITOR_ID,
    });
    expect(pushGtmEvent).toHaveBeenCalledExactlyOnceWith({
      event: "calculator_handoff_started",
      tool: "net_salary",
      target: "budget",
      page_type: "tools/mortgage-calculator",
      landing_source: "toolNetSalary",
    });
  });

  it("sends no attribution while analytics is off", () => {
    allowAnalytics(false);
    document.body.dataset.landingSource = "toolNetSalary";
    posthog.visitorId = VISITOR_ID;
    const budget = buildNetSalaryBudgetHandoff("pt", { monthly: { netCents: 123456 }, allowancePayment: null });

    const { container } = render(
      <ReactTranslationsProvider locale="pt">
        <CalculatorHandoffCard budget={budget} />
      </ReactTranslationsProvider>,
    );

    expect(submittedFields(container.querySelector("form")!)).toEqual({});
  });
});
