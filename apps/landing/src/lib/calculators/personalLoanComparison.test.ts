import { describe, expect, it } from "vitest";
import {
  PERSONAL_LOAN_COMPARISON_EXAMPLE,
  PERSONAL_LOAN_COMPARISON_LIMITS,
  computeLoanComparison,
  nextOffer,
  offerFees,
  type LoanComparisonInput,
  type LoanOfferInput,
} from "./personalLoanComparison";
import { computePersonalLoan } from "./personalLoan";

const offers: LoanOfferInput[] = PERSONAL_LOAN_COMPARISON_EXAMPLE.offers.map((offer) => ({ ...offer }));

const base: LoanComparisonInput = {
  amount: 10_000,
  upfrontFees: 0,
  monthlyFees: 0,
  offers,
};

function compare(overrides: Partial<LoanComparisonInput> = {}) {
  return computeLoanComparison({ ...base, ...overrides });
}

const cents = (value: number) => Math.round(value * 100);

describe("personal loan comparison", () => {
  it("works out every offer with the amount and the shared fees", () => {
    const comparison = compare({ upfrontFees: 250, monthlyFees: 5 });

    expect(comparison.amountError).toBeNull();
    expect(comparison.offers).toHaveLength(2);
    for (const offer of comparison.offers) {
      const single = computePersonalLoan({
        amount: 10_000,
        termMonths: offer.input.termMonths,
        annualRate: offer.input.annualRate,
        upfrontFees: 250,
        monthlyFees: 5,
      });
      expect(single.ok).toBe(true);
      expect(offer.upfrontFees).toBe(250);
      expect(offer.monthlyFees).toBe(5);
      expect(offer.errors).toEqual({});
      expect(offer.result).toEqual(single.ok ? single.result : null);
    }
  });

  it("gives an offer with its own fees those, not the shared ones", () => {
    const comparison = compare({
      upfrontFees: 250,
      offers: [{ ...offers[0], ownFees: true, upfrontFees: 0, monthlyFees: 12 }, offers[1]],
    });

    expect(comparison.offers[0].upfrontFees).toBe(0);
    expect(comparison.offers[0].monthlyFees).toBe(12);
    expect(comparison.offers[0].result?.totalFees).toBe(12 * 60);
    expect(comparison.offers[1].upfrontFees).toBe(250);
    expect(comparison.offers[1].result?.totalFees).toBe(250);
    // The shared assumptions still reach the offer that keeps them.
    expect(offerFees({ upfrontFees: 250, monthlyFees: 5 }, offers[1])).toEqual({
      upfrontFees: 250,
      monthlyFees: 5,
    });
  });

  it("ranks by total repaid and names the lowest payment on its own", () => {
    const ranking = compare().ranking;

    // The shorter term at the lower rate costs less in all and more each month.
    expect(ranking?.cheapestId).toBe(2);
    expect(ranking?.lowestPaymentId).toBe(1);
    expect(ranking?.extraOverCheapest[2]).toBe(0);
    expect(ranking?.extraOverCheapest[1]).toBeGreaterThan(0);
    expect(ranking?.spread).toBe(ranking?.extraOverCheapest[1]);
  });

  it("finds the same offer for both when every offer has the same term", () => {
    const ranking = compare({ offers: [offers[0], { ...offers[1], termMonths: 60 }] }).ranking;

    expect(ranking?.cheapestId).toBe(2);
    expect(ranking?.lowestPaymentId).toBe(2);
    // A lower rate over the same term: less each month and less in all.
    expect(ranking?.extraOverCheapest[1]).toBeGreaterThan(0);
  });

  it("keeps a tie with the offer entered first", () => {
    const ranking = compare({ offers: [offers[0], { ...offers[0], id: 3 }] }).ranking;

    expect(ranking?.cheapestId).toBe(1);
    expect(ranking?.lowestPaymentId).toBe(1);
    expect(ranking?.extraOverCheapest).toEqual({ 1: 0, 3: 0 });
    expect(ranking?.spread).toBe(0);
  });

  it("works out the extra over the cheapest to the cent", () => {
    const comparison = compare({ upfrontFees: 250, monthlyFees: 5 });
    const [first, second] = comparison.offers.map((offer) => offer.result!);

    expect(cents(comparison.ranking!.extraOverCheapest[1])).toBe(
      cents(first.totalRepaid) - cents(second.totalRepaid),
    );
    expect(cents(comparison.ranking!.spread)).toBe(cents(first.totalRepaid) - cents(second.totalRepaid));
  });

  it("reports the shared amount's error without blaming an offer", () => {
    const comparison = compare({ amount: Number.NaN });

    expect(comparison.amountError).toBe("required");
    expect(comparison.offers.map((offer) => offer.errors)).toEqual([{}, {}]);
    // No offer borrows anything, so none of them computes.
    expect(comparison.offers.every((offer) => offer.result === null)).toBe(true);
    expect(comparison.ranking).toBeNull();
  });

  it("keeps each offer's own errors apart and drops the ranking", () => {
    const comparison = compare({
      offers: [offers[0], { ...offers[1], annualRate: Number.NaN, termMonths: 121 }],
    });

    expect(comparison.amountError).toBeNull();
    expect(comparison.offers[0].errors).toEqual({});
    expect(comparison.offers[1].errors).toEqual({ annualRate: "required", termMonths: "tooLarge" });
    expect(comparison.offers[1].result).toBeNull();
    expect(comparison.ranking).toBeNull();
  });

  it("checks an offer's own fees against the shared amount", () => {
    const comparison = compare({ offers: [{ ...offers[0], ownFees: true, upfrontFees: 6_000 }, offers[1]] });

    expect(comparison.offers[0].errors).toEqual({ upfrontFees: "tooLarge" });
    expect(comparison.offers[1].errors).toEqual({});
  });

  it("needs a second offer to rank anything", () => {
    const comparison = compare({ offers: [offers[0]] });

    expect(comparison.offers[0].result).not.toBeNull();
    expect(comparison.ranking).toBeNull();
  });

  it("adds an offer with the next id, up to the limit", () => {
    const added = nextOffer([offers[0]], { annualRate: 6.5, termMonths: 36 });

    expect(added).toMatchObject({ id: 2, label: "", annualRate: 6.5, termMonths: 36, ownFees: false });
    expect(nextOffer([offers[0]], { annualRate: 6.5, termMonths: 36 })?.id).toBe(2);

    const full = Array.from({ length: PERSONAL_LOAN_COMPARISON_LIMITS.maxOffers }, (_value, index) => ({
      ...offers[0],
      id: index + 1,
    }));
    expect(nextOffer(full, offers[0])).toBeNull();
  });
});
