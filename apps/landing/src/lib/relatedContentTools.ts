import { toLocalizedPath, type Lang, type ToolRouteId } from "./routes";
import { getToolCatalogEntry } from "./toolsCatalog";
import type { Translate } from "./translations";

/** Link from Learn and Glossary entries that the CMS already associates with these tools. */
const CONTENT_TOOL_LINKS: ReadonlyArray<{
  sources: readonly ToolRouteId[];
  destination: ToolRouteId;
}> = [
  {
    sources: ["toolSavingsCertificates", "toolTermDeposit", "toolBrokerFees"],
    destination: "toolTreasuryBonds",
  },
  {
    sources: ["toolCompoundInterest"],
    destination: "toolInvestmentReturn",
  },
  {
    sources: ["toolHouseholdBudget", "toolCompoundInterest", "toolInvestmentReturn", "toolSavingsGoal"],
    destination: "toolInflation",
  },
  {
    sources: ["toolCompoundInterest", "toolInvestmentReturn"],
    destination: "toolInvestorProfile",
  },
  {
    sources: ["toolMortgage", "toolEarlyRepayment"],
    destination: "toolMortgageTransfer",
  },
  {
    sources: ["toolMortgage", "toolEarlyRepayment"],
    destination: "toolRateRevision",
  },
  {
    sources: ["toolMortgage", "toolEarlyRepayment", "toolDebtToIncome"],
    destination: "toolPersonalLoan",
  },
  {
    sources: ["toolPersonalLoan", "toolDebtToIncome", "toolHouseholdBudget"],
    destination: "toolCarLoan",
  },
  {
    sources: ["toolTermDeposit", "toolSavingsGoal", "toolCompoundInterest"],
    destination: "toolSavingsCertificates",
  },
  {
    sources: ["toolMortgage", "toolBuyVsRent", "toolHouseholdBudget"],
    destination: "toolPropertyTax",
  },
  {
    sources: ["toolMortgage", "toolBorrowingCapacity", "toolBuyVsRent"],
    destination: "toolPurchaseTaxes",
  },
  {
    sources: ["toolMortgage", "toolBorrowingCapacity", "toolBuyVsRent"],
    destination: "toolYouthMortgage",
  },
  {
    sources: ["toolHouseholdBudget", "toolSavingsRate", "toolDebtToIncome"],
    destination: "toolNetSalary",
  },
  {
    sources: ["toolNetSalary", "toolHouseholdBudget", "toolSavingsGoal"],
    destination: "toolChristmasAllowance",
  },
  {
    sources: ["toolNetSalary", "toolChristmasAllowance", "toolSavingsGoal"],
    destination: "toolHolidayAllowance",
  },
  {
    sources: ["toolNetSalary", "toolHouseholdBudget", "toolBorrowingCapacity"],
    destination: "toolWithholdingTables",
  },
  {
    sources: ["toolNetSalary", "toolWithholdingTables"],
    destination: "toolIrsAnnual",
  },
  {
    sources: ["toolNetSalary", "toolEmergencyFund", "toolHouseholdBudget"],
    destination: "toolUnemploymentBenefit",
  },
  {
    sources: ["toolUnemploymentBenefit", "toolEmergencyFund", "toolNetSalary"],
    destination: "toolSickPay",
  },
  {
    sources: ["toolHouseholdBudget", "toolNetSalary", "toolEmergencyFund"],
    destination: "toolParentalLeave",
  },
  {
    sources: ["toolUnemploymentBenefit", "toolNetSalary", "toolEmergencyFund"],
    destination: "toolDismissalCompensation",
  },
  {
    sources: ["toolCarLoan", "toolHouseholdBudget", "toolSavingsGoal"],
    destination: "toolVehicleTax",
  },
  {
    sources: ["toolVehicleTax", "toolCarLoan", "toolElectricVsFuel"],
    destination: "toolIsv",
  },
  {
    sources: ["toolPurchaseTaxes", "toolPropertyTax", "toolMortgage"],
    destination: "toolPropertyCapitalGains",
  },
  {
    sources: ["toolCompoundInterest", "toolInvestmentReturn", "toolNetSalary"],
    destination: "toolStatePension",
  },
  {
    sources: ["toolStatePension", "toolPprComparison"],
    destination: "toolRetirementDate",
  },
  {
    sources: ["toolCompoundInterest", "toolInvestmentReturn", "toolInvestorProfile"],
    destination: "toolSp500History",
  },
  {
    sources: ["toolMortgage", "toolRateRevision", "toolMortgageTransfer"],
    destination: "toolEuribor",
  },
  {
    sources: ["toolTermDeposit", "toolSavingsCertificates", "toolInflation"],
    destination: "toolDepositRateIndex",
  },
  {
    sources: ["toolTermDeposit", "toolDepositRateIndex", "toolSavingsCertificates"],
    destination: "toolTermDepositOffers",
  },
  {
    sources: ["toolDepositRateIndex", "toolSavingsCertificates", "toolTermDeposit", "toolHouseholdBudget"],
    destination: "toolRemuneratedAccounts",
  },
  {
    sources: ["toolPprComparison", "toolTermDepositOffers", "toolRemuneratedAccounts"],
    destination: "toolFinancialInsurance",
  },
  {
    sources: ["toolHouseholdBudget", "toolSavingsRate", "toolEmergencyFund"],
    destination: "toolFreeBankAccounts",
  },
  {
    sources: ["toolCompoundInterest", "toolInvestmentReturn", "toolInvestorProfile", "toolSp500History"],
    destination: "toolBrokerFees",
  },
  {
    sources: ["toolStatePension", "toolCompoundInterest", "toolInvestorProfile"],
    destination: "toolPprComparison",
  },
  {
    sources: ["toolHouseholdBudget", "toolEmergencyFund", "toolInflation"],
    destination: "toolElectricityIndex",
  },
  {
    sources: ["toolElectricityIndex", "toolHouseholdBudget"],
    destination: "toolElectricityTariffComparison",
  },
  {
    sources: ["toolElectricityTariffComparison", "toolElectricityIndex", "toolHouseholdBudget"],
    destination: "toolApplianceCost",
  },
  {
    sources: ["toolCarLoan", "toolVehicleTax", "toolHouseholdBudget"],
    destination: "toolFuelPrices",
  },
  {
    sources: ["toolFuelPrices", "toolElectricVsFuel", "toolCarLoan"],
    destination: "toolTripCost",
  },
  {
    sources: ["toolNetWorth", "toolInflation", "toolInvestmentReturn"],
    destination: "toolGoldPrice",
  },
  {
    sources: ["toolHouseholdBudget", "toolBuyVsRent", "toolPropertyTax", "toolPurchaseTaxes"],
    destination: "toolRentUpdate",
  },
  {
    sources: ["toolHouseholdBudget", "toolBuyVsRent", "toolRentUpdate"],
    destination: "toolPorta65",
  },
  {
    sources: ["toolBrokerFees", "toolInvestmentReturn", "toolSp500History", "toolPropertyCapitalGains"],
    destination: "toolInvestmentTax",
  },
  {
    sources: ["toolInvestmentTax"],
    destination: "toolCryptoTax",
  },
  {
    sources: ["toolIrsAnnual", "toolNetSalary"],
    destination: "toolVatExemption",
  },
  {
    sources: ["toolRecibosVerdes", "toolVatExemption", "toolIrsAnnual"],
    destination: "toolCategoryBRegime",
  },
  {
    sources: ["toolHouseholdBudget", "toolNetSalary", "toolSavingsGoal"],
    destination: "toolChildcare",
  },
  {
    sources: ["toolNetSalary", "toolHouseholdBudget", "toolChristmasAllowance", "toolHolidayAllowance"],
    destination: "toolFamilyAllowance",
  },
  {
    sources: ["toolPurchaseTaxes", "toolYouthMortgage"],
    destination: "toolSavingsGoal",
  },
];

export function getRelatedContentTools(
  items: readonly { href: string }[],
  locale: Lang,
  t: Translate,
) {
  const hrefs = new Set(items.map((item) => item.href));

  return CONTENT_TOOL_LINKS.flatMap(({ sources, destination }) => {
    const href = toLocalizedPath(destination, locale);
    if (hrefs.has(href) || !sources.some((source) => hrefs.has(toLocalizedPath(source, locale)))) {
      return [];
    }

    const { key } = getToolCatalogEntry(destination);
    return [{ href, title: t(`tools.${key}.title`), description: "", type: "calculator" as const }];
  });
}

/**
 * The way back: a Learn guide a tool page links to under "Related content", so a reader who
 * has just run the calculator meets the walkthrough that puts its result in context. A guide
 * exists in en and pt only, so a locale without its slug shows no card; `copyKey` names the
 * card's title and description in the catalogues (`learnGuideCards.<copyKey>`), which repeat
 * the guide's own frontmatter title and excerpt.
 */
export const TOOL_LEARN_GUIDES: ReadonlyArray<{
  sources: readonly ToolRouteId[];
  copyKey: string;
  slugs: Readonly<Partial<Record<Lang, string>>>;
}> = [
  {
    sources: ["toolNetSalary", "toolWithholdingTables", "toolIrsAnnual"],
    copyKey: "payslipToIrs",
    slugs: { pt: "do-recibo-de-vencimento-ao-irs", en: "from-payslip-to-irs-return" },
  },
  {
    sources: ["toolHouseholdBudget", "toolRentUpdate", "toolPorta65", "toolSavingsRate"],
    copyKey: "monthlyBudget",
    slugs: { pt: "como-criar-orcamento-mensal", en: "build-monthly-budget" },
  },
  {
    sources: ["toolPurchaseTaxes", "toolYouthMortgage", "toolBorrowingCapacity"],
    copyKey: "cashToBuyHome",
    slugs: { pt: "dinheiro-para-comprar-casa", en: "cash-needed-to-buy-a-home" },
  },
  {
    sources: ["toolEmergencyFund", "toolUnemploymentBenefit", "toolSickPay"],
    copyKey: "emergencyFund",
    slugs: { pt: "fundo-de-emergencia", en: "emergency-fund-guide" },
  },
  {
    sources: ["toolDebtToIncome", "toolEarlyRepayment", "toolPersonalLoan"],
    copyKey: "debtPayoff",
    slugs: { pt: "plano-para-pagar-dividas", en: "debt-payoff-plan" },
  },
  {
    sources: ["toolRecibosVerdes"],
    copyKey: "freelancerBudget",
    slugs: { pt: "orcamento-com-recibos-verdes", en: "freelancer-variable-income-budget" },
  },
];

export type ToolLearnGuideCopyKey =
  | "payslipToIrs"
  | "monthlyBudget"
  | "cashToBuyHome"
  | "emergencyFund"
  | "debtPayoff"
  | "freelancerBudget";

/** Resolve one learn guide by its registry key for a locale, or null when that locale has no guide. */
export function resolveLearnGuide(
  copyKey: ToolLearnGuideCopyKey,
  locale: Lang,
): { copyKey: ToolLearnGuideCopyKey; slug: string; href: string } | null {
  const guide = TOOL_LEARN_GUIDES.find((entry) => entry.copyKey === copyKey);
  const slug = guide?.slugs[locale];
  return slug ? { copyKey, slug, href: `/${locale}/learn/${slug}` } : null;
}

/** The learn guides a tool page shows, with the slug (for its figure) and its localized path. */
export function getRelatedLearnGuides(
  routeId: ToolRouteId,
  locale: Lang,
): ReadonlyArray<{ copyKey: string; slug: string; href: string }> {
  return TOOL_LEARN_GUIDES.filter((guide) => guide.sources.includes(routeId)).flatMap((guide) => {
    const slug = guide.slugs[locale];
    return slug ? [{ copyKey: guide.copyKey, slug, href: `/${locale}/learn/${slug}` }] : [];
  });
}
