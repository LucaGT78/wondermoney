import { describe, expect, it } from "vitest";
import { appCalculatorHandoffUrl } from "./appLinks";
import {
  buildHandoffAnalyticsPayload,
  buildIrsAnnualHandoffs,
  buildMortgageBudgetHandoff,
  buildPropertyTaxHandoffs,
  buildPurchaseTaxesGoalHandoff,
  buildRentUpdateBudgetHandoff,
  serializeCalculatorHandoff,
} from "./calculatorHandoff";

describe("calculatorHandoff builders", () => {
  it("builds a mortgage budget handoff with payment and optional monthly fees", () => {
    const withFees = buildMortgageBudgetHandoff("pt", {
      monthlyPayment: 843.214,
      monthlyTotal: 898.214,
    });
    expect(withFees).toEqual({
      version: 1,
      source: "toolMortgage",
      locale: "pt",
      target: "budget",
      currency: "EUR",
      items: [
        {
          id: "mortgage_payment",
          suggestedCategory: "MORTGAGE",
          amount: 843.21,
          recurrency: "MONTHLY",
        },
        {
          id: "mortgage_fees",
          suggestedCategory: "INSURANCE",
          amount: 55,
          recurrency: "MONTHLY",
        },
      ],
    });

    const withoutFees = buildMortgageBudgetHandoff("fr", {
      monthlyPayment: 700,
      monthlyTotal: 700,
    });
    expect(withoutFees?.locale).toBe("en");
    expect(withoutFees?.items).toHaveLength(1);
    expect(withoutFees?.items[0]?.id).toBe("mortgage_payment");
  });

  it("builds a rent update budget handoff", () => {
    const handoff = buildRentUpdateBudgetHandoff("es", {
      monthlyRentCents: 102160,
    });
    expect(handoff).toEqual({
      version: 1,
      source: "toolRentUpdate",
      locale: "es",
      target: "budget",
      currency: "EUR",
      items: [
        {
          id: "monthly_rent",
          suggestedCategory: "RENT_AND_MAINTENANCE",
          amount: 1021.6,
          recurrency: "MONTHLY",
        },
      ],
    });
    expect(buildRentUpdateBudgetHandoff("pt", { monthlyRentCents: 0 })).toBeNull();
  });

  it("builds property tax (IMI) budget and goal handoffs, returning nulls for zero tax", () => {
    const { budget, goal } = buildPropertyTaxHandoffs("pt", {
      annualTax: 360,
      monthlyProvision: 30,
    });
    expect(budget?.items).toEqual([
      {
        id: "property_tax",
        suggestedCategory: "TAXES_AND_GOVERNMENT_FEES",
        amount: 360,
        recurrency: "ANNUALLY",
      },
    ]);
    expect(goal?.goal).toEqual({
      presetKey: "property_tax",
      targetAmount: 360,
      monthlyContributionTarget: 30,
    });
    expect(buildPropertyTaxHandoffs("pt", { annualTax: 0, monthlyProvision: 0 })).toEqual({
      budget: null,
      goal: null,
    });
  });

  it("builds purchase taxes goal handoff using financed total or cash total", () => {
    const financed = buildPurchaseTaxesGoalHandoff("pt", {
      cashPurchase: false,
      totalFinanced: 48250.45,
      totalCash: 268250.45,
    });
    expect(financed?.goal).toEqual({
      presetKey: "home_purchase_cash",
      targetAmount: 48250.45,
    });

    const cash = buildPurchaseTaxesGoalHandoff("de", {
      cashPurchase: true,
      totalFinanced: 48250.45,
      totalCash: 268250.45,
    });
    expect(cash?.locale).toBe("en");
    expect(cash?.goal.targetAmount).toBe(268250.45);
  });

  it("builds annual IRS handoffs for payable tax, refunds, and deductible expenses", () => {
    const payable = buildIrsAnnualHandoffs("pt", {
      balanceCents: 120000,
      monthlyBalanceCents: 10000,
      annualRent: 9600,
      annualHealth: 600,
      annualEducation: 1200,
    });
    expect(payable.budget?.items).toEqual([
      {
        id: "irs_payable",
        suggestedCategory: "TAXES_AND_GOVERNMENT_FEES",
        amount: 1200,
        recurrency: "ANNUALLY",
      },
      {
        id: "irs_rent",
        suggestedCategory: "RENT_AND_MAINTENANCE",
        amount: 800,
        recurrency: "MONTHLY",
      },
      {
        id: "irs_health",
        suggestedCategory: "HEALTH",
        amount: 50,
        recurrency: "MONTHLY",
      },
      {
        id: "irs_education",
        suggestedCategory: "EDUCATION",
        amount: 100,
        recurrency: "MONTHLY",
      },
    ]);
    expect(payable.goal?.goal).toEqual({
      presetKey: "irs_payable",
      targetAmount: 1200,
      monthlyContributionTarget: 100,
    });

    const refund = buildIrsAnnualHandoffs("en", {
      balanceCents: -45050,
      monthlyBalanceCents: -3754,
      annualRent: 0,
      annualHealth: 0,
      annualEducation: 0,
    });
    // A refund is never proposed as a budget expense line item.
    expect(refund.budget).toBeNull();
    expect(refund.goal?.goal).toEqual({
      presetKey: "irs_refund",
      targetAmount: 450.5,
    });

    const settled = buildIrsAnnualHandoffs("en", {
      balanceCents: 0,
      monthlyBalanceCents: 0,
      annualRent: 0,
      annualHealth: 0,
      annualEducation: 0,
    });
    expect(settled).toEqual({ budget: null, goal: null });
  });

  it("keeps personal amounts out of handoff URLs and analytics payloads", () => {
    const endpoint = new URL(appCalculatorHandoffUrl());
    expect(endpoint.origin).toBe("https://app.wonder.money");
    expect(endpoint.pathname).toBe("/api/calculator-handoff");
    expect(endpoint.search).toBe("");
    expect(endpoint.hash).toBe("");

    const { budget } = buildIrsAnnualHandoffs("pt", {
      balanceCents: 234567,
      monthlyBalanceCents: 19547,
      annualRent: 12000,
      annualHealth: 720,
      annualEducation: 0,
    });
    expect(budget).not.toBeNull();
    expect(serializeCalculatorHandoff(budget!)).toContain("2345.67");

    const analytics = buildHandoffAnalyticsPayload(budget!, "tools/irs-anual");
    expect(analytics).toEqual({
      event: "calculator_handoff_started",
      tool: "irs_annual",
      target: "budget",
      page_type: "tools/irs-anual",
    });
    const serializedAnalytics = JSON.stringify(analytics);
    expect(serializedAnalytics).not.toContain("2345");
    expect(serializedAnalytics).not.toContain("1000");
    expect(serializedAnalytics).not.toContain("60");
  });
});
