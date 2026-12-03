/**
 * Two fixed-rate Portuguese OT issues, held to maturity. IGCP terms: annual June 15
 * coupons, Actual/Actual accrual, par redemption; next TARGET business day without
 * extra interest. June 15 can only encounter a weekend among TARGET closing days.
 * Sources and review date are printed in TreasuryBondsGuide.astro.
 *
 * Money is rounded into integer cents at each payment. Coupon withholding applies
 * to the full coupon, without a credit for purchased accrued interest. A separate
 * user-entered redemption tax reserve is deducted at maturity: this is not an IRS
 * assessment and does not infer a tax exemption for secondary-market discounts.
 */
export const TREASURY_RULES = {
  reviewed: "2026-12-02",
  instructionDate: "2024-02-08",
  instruction: "https://www.igcp.pt/sites/default/files/2024-11/3_2024_Inst_OT.pdf",
  taxSource: "https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/codigos_tributarios/cirs_rep/Pages/irs71.aspx",
} as const;

export const TREASURY_ISSUES = {
  ot2029: {
    label: "OT 1.95% · 2029-06-15 · PTOTEXOE0024",
    coupon: 1.95,
    maturity: "2029-06-15",
    effective: "2019-02-06",
    source: "https://diariodarepublica.pt/dr/detalhe/aviso/2074-2019-119236220",
  },
  ot2035: {
    label: "OT 3% · 2035-06-15 · PTOTEAOE0005",
    coupon: 3,
    maturity: "2035-06-15",
    effective: "2025-01-31",
    source: "https://diariodarepublica.pt/dr/detalhe/aviso/2933-2025-905659937",
  },
} as const;

export interface TreasuryInput {
  issue: keyof typeof TREASURY_ISSUES;
  settlement: string;
  nominal: number;
  /** Clean price per EUR 100 nominal; accrued interest is added separately. */
  price: number;
  purchaseFee: number;
  /** All-in charge taken on each coupon date, including custody allocated to that payment. */
  couponFee: number;
  redemptionFee: number;
  couponTaxRate: number;
  /** Additional tax to set aside at maturity, supplied by the visitor, not calculated IRS. */
  redemptionTax: number;
}
export const TREASURY_EXAMPLE: TreasuryInput = {
  issue: "ot2029", settlement: "2026-06-15", nominal: 10_000, price: 100,
  purchaseFee: 20, couponFee: 2, redemptionFee: 5, couponTaxRate: 28, redemptionTax: 0,
};
export type TreasuryField = keyof TreasuryInput;
type TreasuryError = "amount" | "rate" | "date" | "issue" | "fee";
const DAY = 86_400_000;
const timestamp = (date: string) => Date.parse(`${date}T00:00:00Z`);
const iso = (date: Date) => date.toISOString().slice(0, 10);
const cents = (euros: number) => Math.round(euros * 100);

function paymentDate(year: number) {
  const date = new Date(Date.UTC(year, 5, 15));
  if (date.getUTCDay() === 6) date.setUTCDate(17);
  if (date.getUTCDay() === 0) date.setUTCDate(16);
  return iso(date);
}

export function computeTreasuryBonds(input: TreasuryInput) {
  const errors: Partial<Record<TreasuryField, TreasuryError>> = {};
  const issue = Object.hasOwn(TREASURY_ISSUES, input.issue) ? TREASURY_ISSUES[input.issue] : undefined;
  if (!issue) errors.issue = "issue";
  for (const field of ["nominal", "price"] as const) {
    if (!Number.isFinite(input[field]) || input[field] <= 0 || input[field] > 1_000_000) errors[field] = "amount";
  }
  for (const field of ["purchaseFee", "couponFee", "redemptionFee", "redemptionTax"] as const) {
    if (!Number.isFinite(input[field]) || input[field] < 0 || input[field] > 1_000_000) errors[field] = "amount";
  }
  if (!Number.isFinite(input.couponTaxRate) || input.couponTaxRate < 0 || input.couponTaxRate > 100) errors.couponTaxRate = "rate";
  const settlement = timestamp(input.settlement);
  const year = new Date(settlement).getUTCFullYear();
  // Avoid the issues' irregular first coupons and reject settlement inside a delayed coupon's
  // entitlement/payment gap. The settlement date is otherwise an assumed trade value date.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.settlement) || !Number.isFinite(settlement)
    || iso(new Date(settlement)) !== input.settlement || input.settlement < "2026-06-15"
    || (issue && input.settlement >= issue.maturity)
    || (input.settlement >= `${year}-06-15` && input.settlement < paymentDate(year))) errors.settlement = "date";
  if (Object.keys(errors).length || !issue) return { ok: false as const, errors };

  const nominal = cents(input.nominal);
  if (nominal === 0) return { ok: false as const, errors: { nominal: "amount" as const } };
  const purchase = Math.round(nominal * input.price / 100);
  if (purchase === 0) return { ok: false as const, errors: { price: "amount" as const } };
  const coupon = Math.round(nominal * issue.coupon / 100);
  const nextYear = input.settlement >= `${year}-06-15` ? year + 1 : year;
  const previous = timestamp(`${nextYear - 1}-06-15`);
  const next = timestamp(`${nextYear}-06-15`);
  const accrued = Math.round(nominal * issue.coupon / 100 * (settlement - previous) / (next - previous));
  const initialOutlay = purchase + accrued + cents(input.purchaseFee);
  const couponTax = Math.round(coupon * input.couponTaxRate / 100);
  const couponFee = cents(input.couponFee);
  const redemptionFee = cents(input.redemptionFee);
  const redemptionTax = cents(input.redemptionTax);
  // A single initial outflow followed by nonnegative inflows gives a unique cash-flow yield.
  if (couponFee > coupon - couponTax) errors.couponFee = "fee";
  if (redemptionFee + redemptionTax >= nominal + coupon - couponTax - couponFee) errors.redemptionFee = "fee";
  if (Object.keys(errors).length) return { ok: false as const, errors };

  const flows: { date: string; grossCoupon: number; tax: number; fees: number; principal: number; net: number }[] = [];
  const maturityYear = Number(issue.maturity.slice(0, 4));
  for (let paymentYear = nextYear; paymentYear <= maturityYear; paymentYear++) {
    const last = paymentYear === maturityYear;
    const principal = last ? nominal : 0;
    const tax = couponTax + (last ? redemptionTax : 0);
    const fees = couponFee + (last ? redemptionFee : 0);
    flows.push({ date: paymentDate(paymentYear), grossCoupon: coupon / 100, tax: tax / 100,
      fees: fees / 100, principal: principal / 100, net: (coupon + principal - tax - fees) / 100 });
  }
  // XIRR: solve outlay = sum(net cash / (1 + r)^(actual days / 365)).
  // Solve in log(1+r) space so negative and very large yields are both bracketed safely.
  const presentValue = (logRate: number) => flows.reduce((total, flow) =>
    // Skip empty payments so a zero coupon cannot multiply an overflowing discount factor.
    flow.net === 0 ? total : total + cents(flow.net) * Math.exp(-logRate * (timestamp(flow.date) - settlement) / DAY / 365), 0);
  let low = -1024;
  let high = 1024;
  for (let i = 0; i < 160; i++) {
    const mid = (low + high) / 2;
    if (presentValue(mid) > initialOutlay) low = mid;
    else high = mid;
  }
  const yieldPercent = Math.expm1((low + high) / 2) * 100;
  const totalTax = couponTax * flows.length + redemptionTax;
  const totalFees = cents(input.purchaseFee) + couponFee * flows.length + redemptionFee;
  const profit = nominal + coupon * flows.length - totalTax - totalFees - purchase - accrued;
  return { ok: true as const, result: {
    purchase: purchase / 100, accrued: accrued / 100, initialOutlay: initialOutlay / 100,
    grossCoupons: coupon * flows.length / 100, totalTax: totalTax / 100, totalFees: totalFees / 100,
    maturityCash: flows[flows.length - 1].net, profit: profit / 100,
    netAnnualYield: Number.isFinite(yieldPercent) ? yieldPercent : null, flows,
  } };
}
