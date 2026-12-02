/**
 * Quarterly regime only. ISS guide 1009 v1.09 (12 January 2026), pp. 8–10,
 * 14–19; contributory code arts. 145, 155, 157, 162–164 and 168.
 * Review each January and after a legal amendment. Amounts below are integer cents;
 * coefficients/rates are basis points. This estimates three full contribution months,
 * never a mid-quarter start, cessation, exemption transition or annual reconciliation.
 */
export const RECIBOS_VERDES_2026 = {
  year: 2026,
  effectiveFrom: "2026-01-01",
  effectiveTo: "2026-12-31",
  reviewed: "2026-12-02",
  iasCents: 53713,
  serviceBp: 7000,
  goodsBp: 2000,
  rates: { independent: 2140, soleTrader: 2520 },
  minimumCents: 2000,
  employmentDisregardCents: 500,
  guideUrl: "https://www.seg-social.pt/storage1/files/1009---Novo-Regime-dos-Trabalhadores-Independentes-v1-09-8TvHiLaPC6okosI9oUn9_A.pdf",
  officialUrl: "https://www.seg-social.pt/ptss/pssd/menu/trabalho/relacoes-trabalho/trabalhadores/trabalhadores-independentes",
  iasUrl: "https://diariodarepublica.pt/dr/detalhe/portaria/480-a-2025-993056222",
} as const;

export const RECIBOS_VERDES_SITUATIONS = ["ordinary", "employment", "initial", "pension", "lowIncome"] as const;
export type RecibosVerdesSituation = (typeof RECIBOS_VERDES_SITUATIONS)[number];
export interface RecibosVerdesInput {
  year: number;
  declarationMonth: number;
  /** Three-month totals received, before IRS withholding, excluding VAT, in euros. */
  services: number;
  /** Sales/production and hotel, restaurant and beverage services declared as such for IRS. */
  goods: number;
  category: keyof typeof RECIBOS_VERDES_2026.rates;
  situation: RecibosVerdesSituation;
  adjustment: number;
}
export const RECIBOS_VERDES_EXAMPLE: RecibosVerdesInput = {
  year: 2026, declarationMonth: 4, services: 6000, goods: 0,
  category: "independent", situation: "ordinary", adjustment: 0,
};

/** January declares October–December; its contributions are January–March, paid February–April. */
export function recibosVerdesSchedule(year: number, declarationMonth: number) {
  const incomeYear = declarationMonth === 1 ? year - 1 : year;
  return {
    incomeYear,
    incomeFromMonth: declarationMonth === 1 ? 10 : declarationMonth - 3,
    incomeToMonth: declarationMonth === 1 ? 12 : declarationMonth - 1,
    payments: Array.from({ length: 3 }, (_, index) => {
      const contributionMonth = declarationMonth + index;
      return {
        contributionYear: year, contributionMonth,
        paymentYear: contributionMonth === 12 ? year + 1 : year,
        paymentMonth: contributionMonth === 12 ? 1 : contributionMonth + 1,
        fromDay: 10, toDay: 20,
      };
    }),
  };
}

export function computeRecibosVerdes(input: RecibosVerdesInput) {
  const errors: Partial<Record<keyof RecibosVerdesInput, "amount" | "unsupported">> = {};
  for (const field of ["services", "goods"] as const) {
    if (!Number.isFinite(input[field]) || input[field] < 0 || input[field] > 1000000) errors[field] = "amount";
  }
  if (input.year !== 2026) errors.year = "unsupported";
  if (![1, 4, 7, 10].includes(input.declarationMonth)) errors.declarationMonth = "unsupported";
  if (!Object.hasOwn(RECIBOS_VERDES_2026.rates, input.category)) errors.category = "unsupported";
  if (!RECIBOS_VERDES_SITUATIONS.includes(input.situation)) errors.situation = "unsupported";
  if (!Number.isInteger(input.adjustment) || input.adjustment % 5 !== 0 || Math.abs(input.adjustment) > 25 || (input.situation === "employment" && input.adjustment !== 0)) errors.adjustment = "unsupported";
  if (Object.keys(errors).length) return { ok: false as const, errors };

  const rules = RECIBOS_VERDES_2026;
  const servicesCents = Math.round(input.services * 100);
  const goodsCents = Math.round(input.goods * 100);
  const relevantCents = Math.round((servicesCents * rules.serviceBp + goodsCents * rules.goodsBp) / 10000);
  const monthlyRelevantCents = Math.round(relevantCents / 3);
  const capCents = rules.iasCents * 12;
  const adjustedBaseCents = Math.min(capCents, Math.round(monthlyRelevantCents * (100 + input.adjustment) / 100));
  const rateBp = rules.rates[input.category];
  const ordinaryCents = Math.max(rules.minimumCents, Math.round(adjustedBaseCents * rateBp / 10000));
  let baseCents = adjustedBaseCents;
  let monthlyCents = ordinaryCents;
  if (input.situation === "employment") {
    // Eligible concurrent employment: no optional adjustment, no €20 minimum.
    baseCents = Math.min(capCents, Math.max(0, monthlyRelevantCents - rules.iasCents * 4));
    const contribution = baseCents * rateBp / 10000;
    monthlyCents = contribution < rules.employmentDisregardCents ? 0 : Math.round(contribution);
  } else if (input.situation !== "ordinary") {
    monthlyCents = 0;
  }
  return {
    ok: true as const,
    result: {
      relevantCents, monthlyRelevantCents, baseCents, rateBp, ordinaryCents,
      monthlyCents, totalCents: monthlyCents * 3, reserveCents: monthlyCents,
      schedule: recibosVerdesSchedule(input.year, input.declarationMonth),
    },
  };
}
