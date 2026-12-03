import {
  computeCompoundInterest,
  MAX_AMOUNT,
  MAX_RATE,
  MAX_YEARS,
} from "./compoundInterest";

/** Official reference assumptions, checked 3 December 2026; never a future tax forecast. */
export const INDEX_PROJECTION_SOURCES = {
  reviewed: "2026-12-03",
  tax: "https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/codigos_tributarios/cirs_rep/Pages/irs72.aspx",
  relief: "https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/codigos_tributarios/cirs_rep/Pages/irs43.aspx",
  inflation: "https://www.ecb.europa.eu/mopo/strategy/pricestab/html/index.en.html",
} as const;

export const INDEX_PROJECTION_LIMITS = {
  principal: { min: 0, max: MAX_AMOUNT },
  monthlyContribution: { min: 0, max: MAX_AMOUNT },
  annualRate: { min: -MAX_RATE, max: MAX_RATE },
  annualFee: { min: 0, max: 10 },
  years: { min: 0, max: MAX_YEARS },
  inflationRate: { min: 0, max: MAX_RATE },
  withdrawalTaxRate: { min: 0, max: 100 },
};

type ProjectionField = keyof typeof INDEX_PROJECTION_LIMITS;
export type IndexProjectionInput = Record<ProjectionField, number>;

export const INDEX_PROJECTION_EXAMPLE: IndexProjectionInput = {
  principal: 10000,
  monthlyContribution: 200,
  annualRate: 6,
  annualFee: 0.25,
  years: 20,
  inflationRate: 2,
  withdrawalTaxRate: 28,
};

export function computeIndexProjection(input: IndexProjectionInput) {
  const fields = Object.keys(INDEX_PROJECTION_LIMITS) as ProjectionField[];
  if (fields.some((field) => Number.isNaN(input[field]))) {
    return { status: "incomplete" } as const;
  }
  if (fields.some((field) => {
    const { min, max } = INDEX_PROJECTION_LIMITS[field];
    return !Number.isFinite(input[field]) || input[field] < min || input[field] > max;
  }) || !Number.isInteger(input.years)) {
    return { status: "outOfRange" } as const;
  }

  // Convert an effective annual return to the nominal percentage the shared engine divides by 12.
  const nominalAnnualRate = (annualFactor: number) =>
    Math.expm1(Math.log(annualFactor) / 12) * 1200;
  const grossFactor = 1 + input.annualRate / 100;
  const netFactor = grossFactor * (1 - input.annualFee / 100);
  const project = (factor: number) => computeCompoundInterest(
    { ...input, annualRate: nominalAnnualRate(factor), inflationRate: input.inflationRate },
    { allowNegativeReturn: true },
  );

  const gross = project(grossFactor);
  const net = project(netFactor);
  if (!gross.nominal || !net.nominal || !net.real) return { status: "tooLarge" } as const;

  // Match the shared projection engine: displayed amounts are whole euros.
  const nominalGain = net.nominal.growth;
  const withdrawalTax = Math.round(Math.max(0, nominalGain) * input.withdrawalTaxRate / 100);
  const afterTax = net.nominal.finalValue - withdrawalTax;
  const inflationFactor = (1 + input.inflationRate / 100) ** input.years;
  const realAfterTax = Math.round(afterTax / inflationFactor);

  return {
    status: "ok",
    nominalGain,
    withdrawalTax,
    afterTax,
    afterTaxGain: afterTax - net.nominal.contributed,
    realAfterFees: Math.round(net.nominal.finalValue / inflationFactor),
    realAfterTax,
    realContributed: net.real.contributed,
    realAfterTaxGain: realAfterTax - net.real.contributed,
    contributed: net.nominal.contributed,
    beforeFees: gross.nominal.finalValue,
    afterFees: net.nominal.finalValue,
    feeImpact: gross.nominal.finalValue - net.nominal.finalValue,
  } as const;
}
