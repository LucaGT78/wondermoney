import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseDocument } from "yaml";
import { getRelatedLearnGuides, TOOL_LEARN_GUIDES } from "@/lib/relatedContentTools";
import { computeIrsAnnual, IRS_ANNUAL_TABLES_2026 } from "@/lib/calculators/irsAnnual";
import { computeNetSalary, type NetSalaryInput } from "@/lib/calculators/payroll";
import { formatMoney } from "@/lib/numberFormat";
import { resolveCalculatorRouteIdFromLegacy, SUPPORTED_LANGS, type Lang } from "@/lib/routes";
import { guideSchema } from "./schemas";

/**
 * The payslip-to-IRS guide (src/content/guides) is prose, but every figure in it comes from the
 * engines the site's calculators run. This test recomputes the worked example and fails when a
 * number in the Markdown stops matching, so the guide can never contradict the calculators it
 * links to.
 */
const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (path: string) => readFileSync(`${root}${path}`, "utf8");

const GUIDES = {
  pt: "src/content/guides/pt/do-recibo-de-vencimento-ao-irs.md",
  en: "src/content/guides/en/from-payslip-to-irs-return.md",
} as const;

function guide(path: string) {
  const source = read(path);
  const match = /^---\n([\s\S]*?\n)---\n?([\s\S]*)$/.exec(source);
  if (!match) throw new Error(`${path} does not start with frontmatter`);
  const document = parseDocument(match[1], { customTags: ["timestamp"], merge: true, schema: "core" });
  if (document.errors.length > 0) throw new Error(`${path}: ${document.errors[0].message}`);
  const parsed = guideSchema.safeParse(document.toJS());
  if (!parsed.success) throw new Error(`${path}: ${String(parsed.error)}`);
  return { data: parsed.data, body: match[2].trim() };
}

const ptGuide = guide(GUIDES.pt);
const enGuide = guide(GUIDES.en);
const guides = { pt: ptGuide, en: enGuide } as const;

/** The example the guide describes, in the terms the salary calculator takes. */
const PAYSLIP: NetSalaryInput = {
  grossMonthly: 1500,
  region: "mainland",
  status: "single",
  dependants: 1,
  mealDaily: 6.15,
  mealDays: 22,
  mealKind: "cash",
  allowances: "fourteen",
};

const pay = computeNetSalary(PAYSLIP);
if (!pay.ok) throw new Error("The guide's payslip example is not a valid net salary input");
if (!pay.result.allowancePayment) throw new Error("The guide's example should pay the allowances in full");

const irs = computeIrsAnnual({
  grossAnnual: 21_000,
  withholding: pay.result.annual.withholdingCents / 100,
  socialSecurity: pay.result.annual.socialSecurityCents / 100,
  dependantAges: [9],
  singleParent: false,
  generalExpenses: 8_000,
  health: 800,
  education: 600,
  rent: 9_600,
  mortgageInterest: 0,
  careHomes: 0,
  alimony: 0,
  invoiceIva: 0,
});
if (!irs.ok) throw new Error("The guide's annual settlement example is not a valid IRS input");

const money = (locale: Lang, cents: number) => formatMoney(locale, cents / 100, { decimals: 2 });

/** Money as the guide writes it: the digits and separators, without the currency and spaces. */
const figuresOnly = (value: string) => value.replace(/[^\d.,]/g, "");

const FIGURE_CASES: ReadonlyArray<{ label: string; cents: number }> = [
  { label: "monthly gross", cents: pay.result.monthly.taxableCents },
  { label: "meal allowance month", cents: pay.result.monthly.mealAllowanceCents },
  { label: "meal allowance day", cents: 615 },
  { label: "monthly withholding", cents: pay.result.monthly.withholdingCents },
  { label: "monthly social security", cents: pay.result.monthly.socialSecurityCents },
  { label: "monthly net", cents: pay.result.monthly.netCents },
  { label: "allowance net", cents: pay.result.allowancePayment.netCents },
  { label: "annual gross subject to IRS", cents: irs.result.grossCents },
  { label: "meal allowance year", cents: 12 * pay.result.monthly.mealAllowanceCents },
  { label: "annual withholding", cents: pay.result.annual.withholdingCents },
  { label: "annual social security", cents: irs.result.socialSecurityCents },
  { label: "annual net received", cents: pay.result.annual.netCents },
  { label: "specific deduction", cents: irs.result.specificDeductionCents },
  { label: "minimum existence abatement", cents: irs.result.minimumExistenceAbatementCents },
  { label: "taxable income", cents: irs.result.taxableIncomeCents },
  { label: "tax before deductions", cents: irs.result.coletaCents },
  { label: "dependant deduction", cents: irs.result.deductions.dependantsCents },
  { label: "general expenses deduction", cents: irs.result.deductions.generalExpensesCents },
  { label: "health deduction", cents: irs.result.deductions.healthCents },
  { label: "education deduction", cents: irs.result.deductions.educationCents },
  { label: "rent deduction", cents: irs.result.deductions.rentCents },
  { label: "deductions applied", cents: irs.result.deductions.appliedCents },
  { label: "IRS due", cents: irs.result.taxCents },
  { label: "balance", cents: Math.abs(irs.result.balanceCents) },
  { label: "monthly balance", cents: Math.abs(irs.result.monthlyBalanceCents) },
  {
    label: "income ceiling for the minimum existence",
    cents: IRS_ANNUAL_TABLES_2026.minimumExistence.exclusionPerTaxpayerCents,
  },
];

describe("the payslip to IRS guide", () => {
  it("writes every worked example figure the engines produce", () => {
    for (const locale of ["pt", "en"] as const) {
      const body = figuresOnly(guides[locale].body);
      for (const { label, cents } of FIGURE_CASES) {
        expect(body, `${locale}: ${label} (${money(locale, cents)})`).toContain(figuresOnly(money(locale, cents)));
      }
    }
  });

  it("tells the same story as the calculators: a refund, not a bill", () => {
    expect(irs.result.balanceCents).toBeLessThan(0);
    expect(pay.result.annual.withholdingCents).toBe(14 * pay.result.monthly.withholdingCents);
    expect(ptGuide.body).toContain("Reembolso estimado");
    expect(enGuide.body).toContain("Estimated refund");
  });

  it("names the three tools it connects, in both locales", () => {
    const calculators = ["toolNetSalary", "toolWithholdingTables", "toolIrsAnnual"];
    for (const locale of ["pt", "en"] as const) {
      expect(guides[locale].data.relatedCalculators).toEqual(calculators);
      for (const value of guides[locale].data.relatedCalculators) {
        expect(resolveCalculatorRouteIdFromLegacy(value, locale), `${locale}: ${value}`).toBeDefined();
      }
    }
    // The locale parity check in content.test.ts matches guides by category and calculators.
    expect(enGuide.data.category).toBe(ptGuide.data.category);
  });

  it("links back from the three tool pages, and only where the guide exists", () => {
    const hrefs = {
      pt: "/pt/learn/do-recibo-de-vencimento-ao-irs",
      en: "/en/learn/from-payslip-to-irs-return",
    };
    for (const locale of ["pt", "en"] as const) {
      for (const routeId of ["toolNetSalary", "toolWithholdingTables", "toolIrsAnnual"] as const) {
        expect(getRelatedLearnGuides(routeId, locale).map((guide) => guide.href)).toEqual([hrefs[locale]]);
      }
      // A tool outside the registry gets no guide card, rather than a link to nothing.
      expect(getRelatedLearnGuides("toolMortgage", locale)).toEqual([]);
    }
    for (const locale of ["es", "fr", "de", "it"] as const) {
      expect(TOOL_LEARN_GUIDES.every((guide) => guide.slugs[locale] === undefined)).toBe(true);
      expect(getRelatedLearnGuides("toolNetSalary", locale)).toEqual([]);
    }
  });

  it("answers every locale with the card copy, matching the guide's own title and excerpt", () => {
    for (const locale of SUPPORTED_LANGS) {
      for (const base of ["src", "public"] as const) {
        const catalogue = JSON.parse(read(`${base}/locales/${locale}/common.json`));
        expect(catalogue.learnGuideCards.payslipToIrs.title.length, `${base}/${locale}`).toBeGreaterThan(0);
        expect(catalogue.learnGuideCards.payslipToIrs.description.length, `${base}/${locale}`).toBeGreaterThan(0);
      }
    }
    for (const locale of ["pt", "en"] as const) {
      const card = JSON.parse(read(`src/locales/${locale}/common.json`)).learnGuideCards.payslipToIrs;
      expect(card.title).toBe(guides[locale].data.title);
      expect(card.description).toBe(guides[locale].data.excerpt);
    }
  });

  it("addresses the Portuguese reader as tu", () => {
    expect(ptGuide.body).not.toMatch(/\bvoc[êe]s?\b/i);
  });
});
