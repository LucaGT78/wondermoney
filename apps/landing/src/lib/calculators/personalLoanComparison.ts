/**
 * Several personal loan offers for one amount, worked out by `computePersonalLoan` under one
 * set of assumptions: the same amount borrowed, and the same fees and insurance for every
 * offer that doesn't charge its own.
 *
 * Comparing offers only says something when nothing else differs. The amount is the one the
 * reader entered in the calculator above the comparison, and so are the upfront fees and the
 * monthly fees and insurance; an offer whose fees differ turns on `ownFees` and brings its
 * own. What is left between the offers on screen is the rate and the term, and the figures
 * then show what that difference costs: the payment each month, the APR and the total.
 *
 * The totals are whole cents, so two offers can be ranked exactly. The cheapest offer is the
 * one with the lowest total repaid: with the same amount borrowed that is also the lowest
 * cost of credit, since the difference is only interest and fees. The offer with the lowest
 * monthly payment is named separately, because it is often a different one: a longer term
 * lowers the payment and raises the total.
 */

import {
  computePersonalLoan,
  type PersonalLoanInputError,
  type PersonalLoanResult,
} from "./personalLoan";

export const PERSONAL_LOAN_COMPARISON_LIMITS = {
  /** Two offers is the smallest comparison; four is as many as a table can line up. */
  minOffers: 2,
  maxOffers: 4,
  /** Room for a bank's name ("Caixa Geral de Depósitos") in the offer's field. */
  maxLabelLength: 40,
} as const;

/**
 * The offers the comparison starts from, and the ones the guide compares: the example loan
 * above at its own rate and term, then a lower rate over a shorter term, which costs less in
 * all and more each month.
 */
export const PERSONAL_LOAN_COMPARISON_EXAMPLE = {
  offers: [
    { id: 1, label: "", annualRate: 8, termMonths: 60, ownFees: false, upfrontFees: 0, monthlyFees: 0 },
    { id: 2, label: "", annualRate: 7.2, termMonths: 48, ownFees: false, upfrontFees: 0, monthlyFees: 0 },
  ],
} as const satisfies { offers: readonly LoanOfferInput[] };

export type LoanOfferInput = {
  /** Stable 1-based id: it follows the offer as others are added and removed. */
  id: number;
  /** What the reader calls the offer, such as the lender's name. Empty reads as "Offer N". */
  label: string;
  /** Fixed nominal annual rate in percent. Empty (NaN) is `required`. */
  annualRate: number;
  /** Term in months, rounded to the nearest whole month. Empty (NaN) is `required`. */
  termMonths: number;
  /** This offer charges its own fees and insurance, instead of the shared ones. */
  ownFees: boolean;
  /** Its own upfront fees, in euros; used only while `ownFees` is true. */
  upfrontFees: number;
  /** Its own monthly fees and insurance, in euros; used only while `ownFees` is true. */
  monthlyFees: number;
};

/** What an offer may get wrong: the amount is the comparison's, not the offer's. */
export type LoanOfferField = "annualRate" | "termMonths" | "upfrontFees" | "monthlyFees";
export type LoanOfferErrors = Partial<Record<LoanOfferField, PersonalLoanInputError>>;

export type LoanComparisonInput = {
  /** Amount borrowed, in euros: the same for every offer. Empty (NaN) is `required`. */
  amount: number;
  /** One-off fees paid at signing, in euros: the shared assumption. */
  upfrontFees: number;
  /** Flat fees and insurance paid with each payment, in euros: the shared assumption. */
  monthlyFees: number;
  offers: readonly LoanOfferInput[];
};

export type LoanOfferCompared = {
  input: LoanOfferInput;
  /** The fees and insurance this offer was worked out with, shared or its own. */
  upfrontFees: number;
  monthlyFees: number;
  errors: LoanOfferErrors;
  /** Null while the offer, or the amount it borrows, does not compute. */
  result: PersonalLoanResult | null;
};

export type LoanComparisonRanking = {
  /** The id of the offer with the lowest total repaid. */
  cheapestId: number;
  /** The id of the offer with the lowest monthly payment, which can be another one. */
  lowestPaymentId: number;
  /** For each offer id, what it costs over the cheapest one, in euros: 0 for that one. */
  extraOverCheapest: Readonly<Record<number, number>>;
  /** Between the cheapest and the dearest offer, in euros. */
  spread: number;
};

export type LoanComparison = {
  /** Why the shared amount is not a loan yet, or null once it is. */
  amountError: PersonalLoanInputError | null;
  /** One entry per offer, in the order they are shown. */
  offers: LoanOfferCompared[];
  /** Present only when the amount and every offer compute. */
  ranking: LoanComparisonRanking | null;
};

const LIMITS = PERSONAL_LOAN_COMPARISON_LIMITS;
const cents = (value: number) => Math.round(value * 100);
const fromCents = (value: number) => value / 100;

/** The rate and term the calculator reads first, as a valid loan: for checking the amount. */
const AMOUNT_PROBE = { termMonths: 12, annualRate: 0, upfrontFees: 0, monthlyFees: 0 };

/** The fees and insurance an offer is worked out with: its own, or the comparison's. */
export function offerFees(
  input: Pick<LoanComparisonInput, "upfrontFees" | "monthlyFees">,
  offer: Pick<LoanOfferInput, "ownFees" | "upfrontFees" | "monthlyFees">,
): { upfrontFees: number; monthlyFees: number } {
  return offer.ownFees
    ? { upfrontFees: offer.upfrontFees, monthlyFees: offer.monthlyFees }
    : { upfrontFees: input.upfrontFees, monthlyFees: input.monthlyFees };
}

export function computeLoanComparison(input: LoanComparisonInput): LoanComparison {
  const amountProbe = computePersonalLoan({ amount: input.amount, ...AMOUNT_PROBE });
  const amountError = amountProbe.ok ? null : (amountProbe.errors.amount ?? null);

  const offers = input.offers.map((offer): LoanOfferCompared => {
    const fees = offerFees(input, offer);
    const calculation = computePersonalLoan({
      amount: input.amount,
      termMonths: offer.termMonths,
      annualRate: offer.annualRate,
      ...fees,
    });

    return {
      input: offer,
      ...fees,
      errors: calculation.ok
        ? {}
        : {
            annualRate: calculation.errors.annualRate,
            termMonths: calculation.errors.termMonths,
            upfrontFees: calculation.errors.upfrontFees,
            monthlyFees: calculation.errors.monthlyFees,
          },
      result: calculation.ok ? calculation.result : null,
    };
  });

  return { amountError, offers, ranking: rank(offers) };
}

/**
 * Ranks the offers by total repaid and by monthly payment, on whole cents so a tie is a tie.
 * A tie keeps the offer that comes first, which is the one the reader entered first.
 */
function rank(offers: readonly LoanOfferCompared[]): LoanComparisonRanking | null {
  const computed = offers.filter(
    (offer): offer is LoanOfferCompared & { result: PersonalLoanResult } => offer.result !== null,
  );
  if (computed.length !== offers.length || computed.length < LIMITS.minOffers) return null;

  let cheapest = computed[0];
  let lowestPayment = computed[0];
  let dearestCents = cents(computed[0].result.totalRepaid);

  for (const offer of computed) {
    if (cents(offer.result.totalRepaid) < cents(cheapest.result.totalRepaid)) cheapest = offer;
    if (cents(offer.result.monthlyPayment) < cents(lowestPayment.result.monthlyPayment)) {
      lowestPayment = offer;
    }
    dearestCents = Math.max(dearestCents, cents(offer.result.totalRepaid));
  }

  const cheapestCents = cents(cheapest.result.totalRepaid);
  const extraOverCheapest: Record<number, number> = {};
  for (const offer of computed) {
    extraOverCheapest[offer.input.id] = fromCents(cents(offer.result.totalRepaid) - cheapestCents);
  }

  return {
    cheapestId: cheapest.input.id,
    lowestPaymentId: lowestPayment.input.id,
    extraOverCheapest,
    spread: fromCents(dearestCents - cheapestCents),
  };
}

/** A fresh offer to append: as many as the table takes, numbered after the last one. */
export function nextOffer(
  offers: readonly LoanOfferInput[],
  from: Pick<LoanOfferInput, "annualRate" | "termMonths">,
): LoanOfferInput | null {
  if (offers.length >= LIMITS.maxOffers) return null;

  return {
    id: Math.max(0, ...offers.map((offer) => offer.id)) + 1,
    label: "",
    annualRate: from.annualRate,
    termMonths: from.termMonths,
    ownFees: false,
    upfrontFees: 0,
    monthlyFees: 0,
  };
}
