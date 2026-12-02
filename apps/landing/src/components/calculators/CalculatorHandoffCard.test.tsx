// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReactTranslationsProvider } from "@/lib/reactTranslations";
import {
  buildIrsAnnualHandoffs,
  buildMortgageBudgetHandoff,
} from "@/lib/calculatorHandoff";

const pushGtmEvent = vi.fn();
vi.mock("@/lib/gtm", () => ({
  pushGtmEvent: (payload: unknown) => pushGtmEvent(payload),
  getPageType: () => "tools/mortgage-calculator",
}));

const { default: CalculatorHandoffCard } = await import("./CalculatorHandoffCard");

afterEach(() => {
  cleanup();
  pushGtmEvent.mockClear();
});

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
});
