import { resolveLearnGuide, type ToolLearnGuideCopyKey } from "./relatedContentTools";
import { toLocalizedPath, type Lang, type ToolRouteId } from "./routes";
import { getToolCatalogEntry } from "./toolsCatalog";
import type { Translate } from "./translations";

export const CANONICAL_ORIGIN = "https://wonder.money";

/** Resolve a site-relative path to its clean canonical URL for print and shared summaries. */
export function toCanonicalUrl(href: string): string {
  if (/^https?:\/\//i.test(href)) return href;
  return `${CANONICAL_ORIGIN}${href.startsWith("/") ? href : `/${href}`}`;
}

export type DecisionStepTarget =
  | { readonly kind: "tool"; readonly routeId: ToolRouteId; readonly labelKey: string }
  | { readonly kind: "page"; readonly routeId: "pageSavingsGuide" | "pageFireCalculator"; readonly labelKey: string }
  | { readonly kind: "guide"; readonly guideKey: ToolLearnGuideCopyKey; readonly labelKey: string };

export interface ResolvedDecisionStep {
  readonly href: string;
  readonly canonicalUrl: string;
  readonly label: string;
  readonly kind: "calculator" | "guide";
  readonly badge: string;
}

/**
 * Contextual next steps shown inside calculator results, ordered by the sequence people
 * actually make decisions:
 * - Salary / withholding / allowances -> Annual IRS (and guide) -> Household budget -> Savings
 * - Rent update / Porta 65 / Buy vs rent -> Household budget -> Purchase costs / Savings
 * - Purchase costs -> Mortgage / Borrowing capacity -> Savings goal -> Household budget
 * - Energy bills / Debt / Emergency fund -> Household budget / Savings guide
 *
 * Guide links resolve only in locales where the guide exists (`en`, `pt`) and are omitted
 * cleanly in `es`, `fr`, `de` and `it`.
 */
export const TOOL_DECISION_NEXT_STEPS: Readonly<Partial<Record<ToolRouteId, readonly DecisionStepTarget[]>>> = {
  // Salary -> IRS -> Budget path
  toolNetSalary: [
    { kind: "tool", routeId: "toolIrsAnnual", labelKey: "tools.nextSteps.items.netSalaryToIrs" },
    { kind: "tool", routeId: "toolHouseholdBudget", labelKey: "tools.nextSteps.items.netSalaryToBudget" },
    { kind: "guide", guideKey: "payslipToIrs", labelKey: "tools.nextSteps.items.payslipToIrsGuide" },
  ],
  toolWithholdingTables: [
    { kind: "tool", routeId: "toolNetSalary", labelKey: "tools.nextSteps.items.withholdingToNetSalary" },
    { kind: "tool", routeId: "toolIrsAnnual", labelKey: "tools.nextSteps.items.withholdingToIrs" },
    { kind: "guide", guideKey: "payslipToIrs", labelKey: "tools.nextSteps.items.payslipToIrsGuide" },
  ],
  toolIrsAnnual: [
    { kind: "tool", routeId: "toolHouseholdBudget", labelKey: "tools.nextSteps.items.irsToBudget" },
    { kind: "tool", routeId: "toolSavingsGoal", labelKey: "tools.nextSteps.items.irsToSavingsGoal" },
    { kind: "guide", guideKey: "payslipToIrs", labelKey: "tools.nextSteps.items.payslipToIrsGuide" },
  ],
  toolChristmasAllowance: [
    { kind: "tool", routeId: "toolNetSalary", labelKey: "tools.nextSteps.items.allowanceToNetSalary" },
    { kind: "tool", routeId: "toolIrsAnnual", labelKey: "tools.nextSteps.items.allowanceToIrs" },
    { kind: "tool", routeId: "toolHouseholdBudget", labelKey: "tools.nextSteps.items.allowanceToBudget" },
  ],
  toolHolidayAllowance: [
    { kind: "tool", routeId: "toolNetSalary", labelKey: "tools.nextSteps.items.allowanceToNetSalary" },
    { kind: "tool", routeId: "toolIrsAnnual", labelKey: "tools.nextSteps.items.allowanceToIrs" },
    { kind: "tool", routeId: "toolHouseholdBudget", labelKey: "tools.nextSteps.items.allowanceToBudget" },
  ],
  toolVatExemption: [
    { kind: "tool", routeId: "toolIrsAnnual", labelKey: "tools.nextSteps.items.vatExemptionToIrs" },
    { kind: "tool", routeId: "toolHouseholdBudget", labelKey: "tools.nextSteps.items.vatExemptionToBudget" },
    { kind: "tool", routeId: "toolRecibosVerdes", labelKey: "tools.nextSteps.items.vatExemptionToRecibosVerdes" },
  ],
  toolHouseholdBudget: [
    { kind: "tool", routeId: "toolEmergencyFund", labelKey: "tools.nextSteps.items.budgetToEmergencyFund" },
    { kind: "tool", routeId: "toolSavingsGoal", labelKey: "tools.nextSteps.items.budgetToSavingsGoal" },
    { kind: "guide", guideKey: "monthlyBudget", labelKey: "tools.nextSteps.items.monthlyBudgetGuide" },
  ],

  // Rent -> Household budget path
  toolRentUpdate: [
    { kind: "tool", routeId: "toolHouseholdBudget", labelKey: "tools.nextSteps.items.rentUpdateToBudget" },
    { kind: "tool", routeId: "toolPorta65", labelKey: "tools.nextSteps.items.rentUpdateToPorta65" },
    { kind: "tool", routeId: "toolBuyVsRent", labelKey: "tools.nextSteps.items.rentUpdateToBuyVsRent" },
  ],
  toolPorta65: [
    { kind: "tool", routeId: "toolHouseholdBudget", labelKey: "tools.nextSteps.items.porta65ToBudget" },
    { kind: "tool", routeId: "toolRentUpdate", labelKey: "tools.nextSteps.items.porta65ToRentUpdate" },
    { kind: "tool", routeId: "toolSavingsGoal", labelKey: "tools.nextSteps.items.porta65ToSavingsGoal" },
  ],
  toolBuyVsRent: [
    { kind: "tool", routeId: "toolHouseholdBudget", labelKey: "tools.nextSteps.items.buyVsRentToBudget" },
    { kind: "tool", routeId: "toolPurchaseTaxes", labelKey: "tools.nextSteps.items.buyVsRentToPurchaseTaxes" },
    { kind: "tool", routeId: "toolMortgage", labelKey: "tools.nextSteps.items.buyVsRentToMortgage" },
  ],

  // Purchase costs -> Mortgage -> Savings goal path
  toolPurchaseTaxes: [
    { kind: "tool", routeId: "toolMortgage", labelKey: "tools.nextSteps.items.purchaseTaxesToMortgage" },
    { kind: "tool", routeId: "toolYouthMortgage", labelKey: "tools.purchaseTaxes.result.nextStepYouth" },
    { kind: "tool", routeId: "toolSavingsGoal", labelKey: "tools.purchaseTaxes.result.nextStepSavingsGoal" },
    { kind: "guide", guideKey: "cashToBuyHome", labelKey: "tools.nextSteps.items.cashToBuyGuide" },
  ],
  toolBorrowingCapacity: [
    { kind: "tool", routeId: "toolMortgage", labelKey: "tools.borrowingCapacity.result.scheduleLink" },
    { kind: "tool", routeId: "toolPurchaseTaxes", labelKey: "tools.nextSteps.items.borrowingToPurchaseTaxes" },
    { kind: "tool", routeId: "toolSavingsGoal", labelKey: "tools.nextSteps.items.borrowingToSavingsGoal" },
  ],
  toolMortgage: [
    { kind: "tool", routeId: "toolPurchaseTaxes", labelKey: "tools.nextSteps.items.mortgageToPurchaseTaxes" },
    { kind: "tool", routeId: "toolSavingsGoal", labelKey: "tools.nextSteps.items.mortgageToSavingsGoal" },
    { kind: "tool", routeId: "toolHouseholdBudget", labelKey: "tools.nextSteps.items.mortgageToBudget" },
  ],
  toolYouthMortgage: [
    { kind: "tool", routeId: "toolPurchaseTaxes", labelKey: "tools.nextSteps.items.youthToPurchaseTaxes" },
    { kind: "tool", routeId: "toolMortgage", labelKey: "tools.nextSteps.items.youthToMortgage" },
    { kind: "tool", routeId: "toolSavingsGoal", labelKey: "tools.nextSteps.items.youthToSavingsGoal" },
  ],
  toolEuribor: [
    { kind: "tool", routeId: "toolRateRevision", labelKey: "tools.nextSteps.items.euriborToRateRevision" },
    { kind: "tool", routeId: "toolHouseholdBudget", labelKey: "tools.nextSteps.items.euriborToBudget" },
    { kind: "tool", routeId: "toolMortgage", labelKey: "tools.nextSteps.items.euriborToMortgage" },
  ],
  toolRateRevision: [
    { kind: "tool", routeId: "toolHouseholdBudget", labelKey: "tools.nextSteps.items.rateRevisionToBudget" },
    { kind: "tool", routeId: "toolDebtToIncome", labelKey: "tools.nextSteps.items.rateRevisionToDti" },
    { kind: "tool", routeId: "toolMortgageTransfer", labelKey: "tools.nextSteps.items.rateRevisionToTransfer" },
  ],
  toolSavingsGoal: [
    { kind: "tool", routeId: "toolHouseholdBudget", labelKey: "tools.nextSteps.items.savingsGoalToBudget" },
    { kind: "page", routeId: "pageSavingsGuide", labelKey: "tools.nextSteps.items.toSavingsGuide" },
    { kind: "tool", routeId: "toolSavingsCertificates", labelKey: "tools.nextSteps.items.savingsGoalToCertificates" },
  ],

  // Adjacent decision paths
  toolEmergencyFund: [
    { kind: "tool", routeId: "toolHouseholdBudget", labelKey: "tools.nextSteps.items.emergencyFundToBudget" },
    { kind: "page", routeId: "pageSavingsGuide", labelKey: "tools.nextSteps.items.toSavingsGuide" },
    { kind: "guide", guideKey: "emergencyFund", labelKey: "tools.nextSteps.items.emergencyFundGuide" },
  ],
  toolDebtToIncome: [
    { kind: "tool", routeId: "toolBorrowingCapacity", labelKey: "tools.nextSteps.items.dtiToBorrowingCapacity" },
    { kind: "tool", routeId: "toolHouseholdBudget", labelKey: "tools.nextSteps.items.dtiToBudget" },
    { kind: "guide", guideKey: "debtPayoff", labelKey: "tools.nextSteps.items.debtPayoffGuide" },
  ],
  toolElectricityTariffComparison: [
    { kind: "tool", routeId: "toolHouseholdBudget", labelKey: "tools.nextSteps.items.electricityToBudget" },
    { kind: "tool", routeId: "toolElectricityIndex", labelKey: "tools.nextSteps.items.electricityToIndex" },
    { kind: "tool", routeId: "toolEmergencyFund", labelKey: "tools.nextSteps.items.electricityToEmergencyFund" },
  ],
};

/** Resolve the contextual decision-order next steps for a calculator in one locale. */
export function getToolNextSteps(
  routeId: ToolRouteId,
  locale: Lang,
  t: Translate,
): ResolvedDecisionStep[] {
  const targets = TOOL_DECISION_NEXT_STEPS[routeId];
  if (!targets) return [];

  const calculatorBadge = t("global.relatedContent.calculator");
  const guideBadge = t("global.relatedContent.guide");
  const steps: ResolvedDecisionStep[] = [];

  for (const target of targets) {
    if (target.kind === "tool") {
      const href = toLocalizedPath(target.routeId, locale);
      steps.push({
        href,
        canonicalUrl: toCanonicalUrl(href),
        label: t(target.labelKey),
        kind: "calculator",
        badge: calculatorBadge,
      });
    } else if (target.kind === "page") {
      const href = toLocalizedPath(target.routeId, locale);
      const isGuide = target.routeId === "pageSavingsGuide";
      steps.push({
        href,
        canonicalUrl: toCanonicalUrl(href),
        label: t(target.labelKey),
        kind: isGuide ? "guide" : "calculator",
        badge: isGuide ? guideBadge : calculatorBadge,
      });
    } else {
      const resolved = resolveLearnGuide(target.guideKey, locale);
      if (!resolved) continue;
      steps.push({
        href: resolved.href,
        canonicalUrl: toCanonicalUrl(resolved.href),
        label: t(target.labelKey),
        kind: "guide",
        badge: guideBadge,
      });
    }
  }

  return steps;
}

/**
 * Plain-text share payload carrying the current calculator URL and its contextual next steps,
 * so links stay available when results are copied or shared to email, chat or notes.
 */
export function formatNextStepsShareText(input: {
  routeId: ToolRouteId;
  locale: Lang;
  t: Translate;
  currentUrl?: string;
}): string {
  const { routeId, locale, t, currentUrl } = input;
  const { key } = getToolCatalogEntry(routeId);
  const title = t(`tools.${key}.title`);
  const pageUrl = currentUrl || toCanonicalUrl(toLocalizedPath(routeId, locale));
  const steps = getToolNextSteps(routeId, locale, t);
  const lines = [title, pageUrl];

  if (steps.length > 0) {
    lines.push("", `${t("tools.nextSteps.title")}:`);
    for (const step of steps) {
      lines.push(`- ${step.label}: ${step.canonicalUrl}`);
    }
  }

  return lines.join("\n");
}

/** Additional tools that benefit from linking the Portugal savings guide in every locale. */
export const SAVINGS_GUIDE_EXTRA_TOOL_IDS: readonly ToolRouteId[] = [
  "toolSavingsGoal",
  "toolEmergencyFund",
];

interface GuideDecisionConfig {
  readonly copyKey: ToolLearnGuideCopyKey;
  readonly ctaRouteId: ToolRouteId;
  readonly nextGuideSlugs: readonly string[];
}

const GUIDE_DECISION_BY_SLUG: Readonly<Record<string, GuideDecisionConfig>> = {
  "from-payslip-to-irs-return": {
    copyKey: "payslipToIrs",
    ctaRouteId: "toolIrsAnnual",
    nextGuideSlugs: ["build-monthly-budget"],
  },
  "do-recibo-de-vencimento-ao-irs": {
    copyKey: "payslipToIrs",
    ctaRouteId: "toolIrsAnnual",
    nextGuideSlugs: ["como-criar-orcamento-mensal"],
  },
  "cash-needed-to-buy-a-home": {
    copyKey: "cashToBuyHome",
    ctaRouteId: "toolPurchaseTaxes",
    nextGuideSlugs: ["build-monthly-budget"],
  },
  "dinheiro-para-comprar-casa": {
    copyKey: "cashToBuyHome",
    ctaRouteId: "toolPurchaseTaxes",
    nextGuideSlugs: ["como-criar-orcamento-mensal"],
  },
  "build-monthly-budget": {
    copyKey: "monthlyBudget",
    ctaRouteId: "toolHouseholdBudget",
    nextGuideSlugs: ["emergency-fund-guide"],
  },
  "como-criar-orcamento-mensal": {
    copyKey: "monthlyBudget",
    ctaRouteId: "toolHouseholdBudget",
    nextGuideSlugs: ["fundo-de-emergencia"],
  },
  "emergency-fund-guide": {
    copyKey: "emergencyFund",
    ctaRouteId: "toolEmergencyFund",
    nextGuideSlugs: ["build-monthly-budget"],
  },
  "fundo-de-emergencia": {
    copyKey: "emergencyFund",
    ctaRouteId: "toolEmergencyFund",
    nextGuideSlugs: ["como-criar-orcamento-mensal"],
  },
  "debt-payoff-plan": {
    copyKey: "debtPayoff",
    ctaRouteId: "toolDebtToIncome",
    nextGuideSlugs: ["build-monthly-budget"],
  },
  "plano-para-pagar-dividas": {
    copyKey: "debtPayoff",
    ctaRouteId: "toolDebtToIncome",
    nextGuideSlugs: ["como-criar-orcamento-mensal"],
  },
  "freelancer-variable-income-budget": {
    copyKey: "freelancerBudget",
    ctaRouteId: "toolHouseholdBudget",
    nextGuideSlugs: ["emergency-fund-guide"],
  },
  "orcamento-com-recibos-verdes": {
    copyKey: "freelancerBudget",
    ctaRouteId: "toolHouseholdBudget",
    nextGuideSlugs: ["fundo-de-emergencia"],
  },
};

/** Contextual closing CTA props for a learn guide, pointing at the next tool in its decision path. */
export function getGuideNextStepCta(
  slug: string,
  locale: Lang,
  t: Translate,
): { headline: string; description: string; ctaText: string; ctaHref: string } | undefined {
  const config = GUIDE_DECISION_BY_SLUG[slug];
  if (!config) return undefined;

  return {
    headline: t(`learnGuideNextSteps.${config.copyKey}.headline`),
    description: t(`learnGuideNextSteps.${config.copyKey}.description`),
    ctaText: t(`learnGuideNextSteps.${config.copyKey}.ctaText`),
    ctaHref: toLocalizedPath(config.ctaRouteId, locale),
  };
}

/** Preferred next learn-guide slugs in decision order for a guide's Keep reading cards. */
export function getGuideNextSlugs(slug: string): readonly string[] {
  return GUIDE_DECISION_BY_SLUG[slug]?.nextGuideSlugs ?? [];
}
