import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseDocument } from "yaml";
import { getRelatedLearnGuides } from "@/lib/relatedContentTools";
import { getGuideNextStepCta } from "@/lib/decisionPaths";
import { computeFreelancerBudget, FREELANCER_BUDGET_EXAMPLE } from "@/lib/calculators/freelancerBudget";
import { ANNUAL_IRS_BRACKETS_2026, specificDeductionCents } from "@/lib/calculators/payroll";
import { computeRecibosVerdes, RECIBOS_VERDES_2026, RECIBOS_VERDES_EXAMPLE } from "@/lib/calculators/recibosVerdes";
import { VAT_EXEMPTION } from "@/lib/calculators/vatExemption";
import { formatMoney } from "@/lib/numberFormat";
import { resolveCalculatorRouteIdFromLegacy, SUPPORTED_LANGS, toLocalizedPath, type Lang } from "@/lib/routes";
import { getTranslations } from "@/lib/translations";
import { guideSchema } from "./schemas";

/**
 * The freelancer budget guide (src/content/guides) walks through the planner's worked example.
 * Every figure in it is recomputed here from the engines the planner and the Recibos Verdes tool
 * run, so the guide fails the build the day it stops matching them.
 */
const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (path: string) => readFileSync(`${root}${path}`, "utf8");

const GUIDES = {
  pt: "src/content/guides/pt/orcamento-com-recibos-verdes.md",
  en: "src/content/guides/en/freelancer-variable-income-budget.md",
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

const guides = { pt: guide(GUIDES.pt), en: guide(GUIDES.en) } as const;

const plan = computeFreelancerBudget(FREELANCER_BUDGET_EXAMPLE);
const quarter = computeRecibosVerdes(RECIBOS_VERDES_EXAMPLE);
if (!quarter.ok) throw new Error("The guide's quarter is not a valid Recibos Verdes input");

/** The bracket table: each slice of the taxable income and its tax, as the guide lists them. */
const taxableCents = Math.round(plan.taxableIncome * 100);
let lower = 0;
const bracketRows: Array<{ partCents: number; taxCents: number }> = [];
for (const bracket of ANNUAL_IRS_BRACKETS_2026) {
  if (taxableCents <= lower) break;
  const partCents = Math.min(taxableCents, bracket.upToCents ?? Infinity) - lower;
  bracketRows.push({ partCents, taxCents: Math.round((partCents * bracket.rateBp) / 10_000) });
  lower = bracket.upToCents ?? Infinity;
}

const money = (locale: Lang, cents: number, decimals = 2) => formatMoney(locale, cents / 100, { decimals });
/** Money as the guide writes it: the digits and separators, without the currency and spaces. */
const figuresOnly = (value: string) => value.replace(/[^\d.,]/g, "");
const c = (euros: number) => Math.round(euros * 100);

const FIGURE_CASES: ReadonlyArray<{ label: string; cents: number; decimals?: number }> = [
  { label: "quarterly services", cents: c(FREELANCER_BUDGET_EXAMPLE.previousQuarter) },
  { label: "relevant income", cents: quarter.result.relevantCents },
  { label: "monthly base", cents: quarter.result.baseCents },
  { label: "monthly contribution", cents: quarter.result.monthlyCents },
  { label: "quarter's contributions", cents: quarter.result.totalCents },
  { label: "base cap", cents: RECIBOS_VERDES_2026.iasCents * 12 },
  { label: "minimum contribution", cents: RECIBOS_VERDES_2026.minimumCents },
  { label: "year's contributions", cents: c(plan.socialSecurity) },
  { label: "baseline", cents: c(FREELANCER_BUDGET_EXAMPLE.expenses) },
  { label: "year's receipts", cents: c(plan.receipts) },
  { label: "taxable income", cents: c(plan.taxableIncome) },
  ...bracketRows.flatMap((row, index) => [
    { label: `bracket ${index + 1} part`, cents: row.partCents },
    { label: `bracket ${index + 1} tax`, cents: row.taxCents },
  ]),
  { label: "IRS reserve", cents: c(plan.irs) },
  { label: "IRS a month", cents: Math.round(c(plan.irs) / 12) },
  { label: "year's set-aside", cents: c(plan.socialSecurity) + c(plan.irs) },
  { label: "monthly set-aside", cents: c(plan.setAside) },
  { label: "January shortfall", cents: -c(plan.months[0].balance) },
  { label: "opening buffer", cents: c(plan.openingBuffer) },
  { label: "year's balance", cents: c(plan.balance) },
  { label: "specific deduction", cents: specificDeductionCents(RECIBOS_VERDES_2026.iasCents, 0) },
  { label: "15% of receipts", cents: Math.round(c(plan.receipts) * 0.15) },
  { label: "VAT threshold", cents: VAT_EXEMPTION.thresholdCents, decimals: 0 },
];

describe("the freelancer budget guide", () => {
  it("writes every worked example figure the engines produce", () => {
    for (const locale of ["pt", "en"] as const) {
      const body = figuresOnly(guides[locale].body);
      for (const { label, cents, decimals } of FIGURE_CASES) {
        expect(body, `${locale}: ${label} (${money(locale, cents, decimals)})`).toContain(figuresOnly(money(locale, cents, decimals)));
      }
    }
  });

  it("tells the planner's story: every quarter at €6,000, January the lowest point", () => {
    expect(plan.months.every((row) => row.socialSecurity === quarter.result.monthlyCents / 100)).toBe(true);
    expect(plan.openingBuffer).toBe(-plan.months[0].balance);
    expect(Math.min(...plan.months.map((row) => row.cumulative))).toBe(plan.months[0].cumulative);
    // The art. 31(13) expenses rule does not bite: the specific deduction covers 15% of receipts.
    expect(specificDeductionCents(RECIBOS_VERDES_2026.iasCents, 0)).toBeGreaterThan(Math.round(c(plan.receipts) * 0.15));
  });

  it("links the Recibos Verdes tool and the freelancer planner in the guide's own language", () => {
    for (const locale of ["pt", "en"] as const) {
      const links = [...guides[locale].body.matchAll(/\]\(([^)]+)\)/g)].map((match) => match[1]);
      expect(links).toContain(toLocalizedPath("toolRecibosVerdes", locale));
      expect(links).toContain(`${toLocalizedPath("toolHouseholdBudget", locale)}#freelancer-budget`);
      expect(links.every((href) => href.startsWith(`/${locale}/tools/`))).toBe(true);
      expect(guides[locale].data.relatedCalculators).toEqual(["toolRecibosVerdes", "toolHouseholdBudget"]);
      for (const value of guides[locale].data.relatedCalculators) {
        expect(resolveCalculatorRouteIdFromLegacy(value, locale), `${locale}: ${value}`).toBeDefined();
      }
    }
    expect(guides.en.data.category).toBe(guides.pt.data.category);
  });

  it("is linked back from the Recibos Verdes tool and closes on the household budget", () => {
    const hrefs = { pt: "/pt/learn/orcamento-com-recibos-verdes", en: "/en/learn/freelancer-variable-income-budget" };
    for (const locale of ["pt", "en"] as const) {
      expect(getRelatedLearnGuides("toolRecibosVerdes", locale).map((entry) => entry.href)).toEqual([hrefs[locale]]);
      const slug = hrefs[locale].split("/").pop()!;
      expect(getGuideNextStepCta(slug, locale, getTranslations(locale))?.ctaHref).toBe(toLocalizedPath("toolHouseholdBudget", locale));
    }
    for (const locale of ["es", "fr", "de", "it"] as const) {
      expect(getRelatedLearnGuides("toolRecibosVerdes", locale)).toEqual([]);
    }
  });

  it("answers every locale with the card copy, matching the guide's own title and excerpt", () => {
    for (const locale of SUPPORTED_LANGS) {
      for (const base of ["src", "public"] as const) {
        const catalogue = JSON.parse(read(`${base}/locales/${locale}/common.json`));
        expect(catalogue.learnGuideCards.freelancerBudget.title.length, `${base}/${locale}`).toBeGreaterThan(0);
        expect(catalogue.learnGuideNextSteps.freelancerBudget.ctaText.length, `${base}/${locale}`).toBeGreaterThan(0);
      }
    }
    for (const locale of ["pt", "en"] as const) {
      const card = JSON.parse(read(`src/locales/${locale}/common.json`)).learnGuideCards.freelancerBudget;
      expect(card.title).toBe(guides[locale].data.title);
      expect(card.description).toBe(guides[locale].data.excerpt);
    }
  });

  it("addresses the Portuguese reader as tu", () => {
    expect(guides.pt.body).not.toMatch(/\bvoc[êe]s?\b/i);
    expect(guides.pt.body).not.toMatch(/\b(seu|sua|seus|suas)\b/i);
  });
});
