import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  CANONICAL_ORIGIN,
  TOOL_DECISION_NEXT_STEPS,
  formatNextStepsShareText,
  getGuideNextSlugs,
  getGuideNextStepCta,
  getToolNextSteps,
  toCanonicalUrl,
} from "./decisionPaths";
import { guideKeepReading, toolRelatedCards } from "./figureCards";
import { figureForGuide } from "./hairline/articleFigures";
import { getToolStaticPaths } from "./pageStaticPaths";
import { TOOL_LEARN_GUIDES, getRelatedLearnGuides } from "./relatedContentTools";
import { SUPPORTED_LANGS, toLocalizedPath, type Lang, type ToolRouteId } from "./routes";
import { getTranslations } from "./translations";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (relativePath: string) => readFileSync(`${root}${relativePath}`, "utf8");

function readLocale(base: "src" | "public", locale: Lang) {
  return JSON.parse(read(`${base}/locales/${locale}/common.json`));
}

function keyPaths(value: unknown, prefix = ""): string[] {
  if (typeof value !== "object" || value === null) return [prefix];
  return Object.entries(value).flatMap(([key, child]) =>
    keyPaths(child, prefix ? `${prefix}.${key}` : key),
  );
}

describe("decision-order next steps across priority paths", () => {
  it("follows salary -> IRS -> household budget on the pay and tax path", () => {
    const t = getTranslations("en");

    expect(getToolNextSteps("toolNetSalary", "en", t).map((step) => step.href)).toEqual([
      toLocalizedPath("toolIrsAnnual", "en"),
      toLocalizedPath("toolHouseholdBudget", "en"),
      "/en/learn/from-payslip-to-irs-return",
    ]);

    expect(getToolNextSteps("toolWithholdingTables", "en", t).map((step) => step.href)).toEqual([
      toLocalizedPath("toolNetSalary", "en"),
      toLocalizedPath("toolIrsAnnual", "en"),
      "/en/learn/from-payslip-to-irs-return",
    ]);

    expect(getToolNextSteps("toolIrsAnnual", "en", t).map((step) => step.href)).toEqual([
      toLocalizedPath("toolHouseholdBudget", "en"),
      toLocalizedPath("toolSavingsGoal", "en"),
      "/en/learn/from-payslip-to-irs-return",
    ]);

    expect(getToolNextSteps("toolHouseholdBudget", "en", t).map((step) => step.href)).toEqual([
      toLocalizedPath("toolEmergencyFund", "en"),
      toLocalizedPath("toolSavingsGoal", "en"),
      "/en/learn/build-monthly-budget",
    ]);
  });

  it("follows rent -> household budget on the rent path", () => {
    const t = getTranslations("pt");

    expect(getToolNextSteps("toolRentUpdate", "pt", t).map((step) => step.href)).toEqual([
      toLocalizedPath("toolHouseholdBudget", "pt"),
      toLocalizedPath("toolPorta65", "pt"),
      toLocalizedPath("toolBuyVsRent", "pt"),
    ]);

    expect(getToolNextSteps("toolPorta65", "pt", t).map((step) => step.href)).toEqual([
      toLocalizedPath("toolHouseholdBudget", "pt"),
      toLocalizedPath("toolRentUpdate", "pt"),
      toLocalizedPath("toolSavingsGoal", "pt"),
    ]);

    expect(getToolNextSteps("toolBuyVsRent", "pt", t).map((step) => step.href)).toEqual([
      toLocalizedPath("toolHouseholdBudget", "pt"),
      toLocalizedPath("toolPurchaseTaxes", "pt"),
      toLocalizedPath("toolMortgage", "pt"),
    ]);
  });

  it("follows purchase costs -> mortgage -> savings goal on the home-buying path", () => {
    const t = getTranslations("pt");

    expect(getToolNextSteps("toolPurchaseTaxes", "pt", t).map((step) => step.href)).toEqual([
      toLocalizedPath("toolMortgage", "pt"),
      toLocalizedPath("toolYouthMortgage", "pt"),
      toLocalizedPath("toolSavingsGoal", "pt"),
      "/pt/learn/dinheiro-para-comprar-casa",
    ]);

    expect(getToolNextSteps("toolBorrowingCapacity", "pt", t).map((step) => step.href)).toEqual([
      toLocalizedPath("toolMortgage", "pt"),
      toLocalizedPath("toolPurchaseTaxes", "pt"),
      toLocalizedPath("toolSavingsGoal", "pt"),
    ]);

    expect(getToolNextSteps("toolMortgage", "pt", t).map((step) => step.href)).toEqual([
      toLocalizedPath("toolPurchaseTaxes", "pt"),
      toLocalizedPath("toolSavingsGoal", "pt"),
      toLocalizedPath("toolHouseholdBudget", "pt"),
    ]);

    expect(getToolNextSteps("toolSavingsGoal", "pt", t).map((step) => step.href)).toEqual([
      toLocalizedPath("toolHouseholdBudget", "pt"),
      toLocalizedPath("pageSavingsGuide", "pt"),
      toLocalizedPath("toolSavingsCertificates", "pt"),
    ]);
  });

  it.each(SUPPORTED_LANGS)("resolves every configured next-step link to a real page in %s", (locale) => {
    const t = getTranslations(locale);
    const validToolHrefs = new Set(
      getToolStaticPaths(locale).map((entry) => `/${locale}/tools/${entry.params.tool}`),
    );
    const savingsGuideHref = toLocalizedPath("pageSavingsGuide", locale);

    for (const routeId of Object.keys(TOOL_DECISION_NEXT_STEPS) as ToolRouteId[]) {
      const steps = getToolNextSteps(routeId, locale, t);
      expect(steps.length, `${locale} ${routeId}`).toBeGreaterThan(0);

      for (const step of steps) {
        expect(step.label, `${locale} ${routeId} label`).toMatch(/\S/);
        expect(step.label).not.toContain("{{");
        expect(step.canonicalUrl).toBe(`${CANONICAL_ORIGIN}${step.href}`);

        if (step.href.startsWith(`/${locale}/learn/`)) {
          expect(["en", "pt"]).toContain(locale);
          const slug = step.href.replace(`/${locale}/learn/`, "");
          expect(existsSync(`${root}src/content/guides/${locale}/${slug}.md`), `${locale} guide ${slug}`).toBe(true);
        } else if (step.href === savingsGuideHref) {
          expect(existsSync(`${root}src/pages${savingsGuideHref}.astro`)).toBe(true);
        } else {
          expect(validToolHrefs.has(step.href), `${locale} ${routeId} -> ${step.href}`).toBe(true);
        }
      }
    }
  });

  it("omits en/pt learn guides in es, fr, de and it while keeping calculator and savings-guide links", () => {
    for (const locale of ["es", "fr", "de", "it"] as const) {
      const t = getTranslations(locale);
      for (const routeId of Object.keys(TOOL_DECISION_NEXT_STEPS) as ToolRouteId[]) {
        const steps = getToolNextSteps(routeId, locale, t);
        expect(steps.some((step) => step.href.includes("/learn/")), `${locale} ${routeId}`).toBe(false);
        expect(steps.length, `${locale} ${routeId}`).toBeGreaterThanOrEqual(2);
      }
      expect(getToolNextSteps("toolSavingsGoal", locale, t).map((step) => step.href)).toContain(
        toLocalizedPath("pageSavingsGuide", locale),
      );
    }
  });
});

describe("tool and guide related cards", () => {
  it("wires learn guides into toolRelatedCards in en and pt, and omits them in other locales", () => {
    const enSalaryCards = toolRelatedCards("toolNetSalary", "en", getTranslations("en"));
    expect(enSalaryCards[0]?.href).toBe(toLocalizedPath("toolIrsAnnual", "en"));
    expect(enSalaryCards[1]?.href).toBe(toLocalizedPath("toolHouseholdBudget", "en"));
    expect(enSalaryCards).toContainEqual(
      expect.objectContaining({
        href: "/en/learn/from-payslip-to-irs-return",
        figure: "payslip",
        kind: "Guide",
      }),
    );

    const ptPurchaseCards = toolRelatedCards("toolPurchaseTaxes", "pt", getTranslations("pt"));
    expect(ptPurchaseCards[0]?.href).toBe(toLocalizedPath("toolMortgage", "pt"));
    expect(ptPurchaseCards).toContainEqual(
      expect.objectContaining({
        href: "/pt/learn/dinheiro-para-comprar-casa",
        figure: "deed",
        kind: "Guia",
      }),
    );

    const deSalaryCards = toolRelatedCards("toolNetSalary", "de", getTranslations("de"));
    expect(deSalaryCards.some((card) => card.href.includes("/learn/"))).toBe(false);
  });

  it("adds the Portugal savings guide card on savings goal and emergency fund in every locale", () => {
    for (const locale of SUPPORTED_LANGS) {
      const t = getTranslations(locale);
      for (const routeId of ["toolSavingsGoal", "toolEmergencyFund"] as const) {
        expect(toolRelatedCards(routeId, locale, t).map((card) => card.href)).toContain(
          toLocalizedPath("pageSavingsGuide", locale),
        );
      }
    }
  });

  it("maps every guide in TOOL_LEARN_GUIDES to a real markdown file and figure in en and pt", () => {
    for (const guide of TOOL_LEARN_GUIDES) {
      for (const locale of ["en", "pt"] as const) {
        const slug = guide.slugs[locale];
        expect(slug, `${guide.copyKey} ${locale}`).toBeTruthy();
        expect(existsSync(`${root}src/content/guides/${locale}/${slug}.md`), `${locale}/${slug}`).toBe(true);
        expect(figureForGuide(slug!), `${slug} figure`).toBeTruthy();
      }
    }
    expect(getRelatedLearnGuides("toolPurchaseTaxes", "en").map((g) => g.slug)).toEqual(["cash-needed-to-buy-a-home"]);
    expect(getRelatedLearnGuides("toolHouseholdBudget", "pt").map((g) => g.slug)).toEqual(["como-criar-orcamento-mensal"]);
  });

  it("prioritizes decision-order next guides in guideKeepReading and builds contextual guide CTAs", () => {
    const t = getTranslations("en");
    const siblings = [
      { title: "Cash to buy", slug: "cash-needed-to-buy-a-home", category: "tax", publishedAt: "2026-12-01" },
      { title: "Monthly budget", slug: "build-monthly-budget", category: "budgeting", publishedAt: "2026-03-01" },
      { title: "Emergency fund", slug: "emergency-fund-guide", category: "budgeting", publishedAt: "2026-03-02" },
    ];

    const keepReading = guideKeepReading({
      locale: "en",
      t,
      relatedCalculators: ["toolNetSalary", "toolIrsAnnual"],
      category: "tax",
      siblings,
      nextGuideSlugs: getGuideNextSlugs("from-payslip-to-irs-return"),
    });
    // Follows salary -> IRS -> monthly budget instead of jumping to another tax guide.
    expect(keepReading[2]?.href).toBe("/en/learn/build-monthly-budget");

    const cta = getGuideNextStepCta("do-recibo-de-vencimento-ao-irs", "pt", getTranslations("pt"));
    expect(cta?.ctaHref).toBe(toLocalizedPath("toolIrsAnnual", "pt"));
    expect(cta?.headline).toMatch(/\S/);
    expect(cta?.ctaText).toMatch(/\S/);
  });
});

describe("shared and printed next-step links", () => {
  it("formats a shared summary containing the current URL and every localized next-step URL", () => {
    const t = getTranslations("pt");
    const sharedFragmentUrl = "https://wonder.money/pt/tools/comparador-tarifas-eletricidade#v=c1&kva=6.9&bill=85";
    const text = formatNextStepsShareText({
      routeId: "toolElectricityTariffComparison",
      locale: "pt",
      t,
      currentUrl: sharedFragmentUrl,
    });

    expect(text).toContain(t("tools.electricityTariffComparison.title"));
    expect(text).toContain(sharedFragmentUrl);
    expect(text).toContain(toCanonicalUrl(toLocalizedPath("toolHouseholdBudget", "pt")));
    expect(text).toContain(toCanonicalUrl(toLocalizedPath("toolElectricityIndex", "pt")));
    expect(text).toContain(toCanonicalUrl(toLocalizedPath("toolEmergencyFund", "pt")));
  });

  it("keeps print rules visible for calculator results, next steps, CTAs and related content", () => {
    const css = read("src/styles/globals.css");
    expect(css).toContain("@media print");
    expect(css).toContain(".calculator-layout > *");
    expect(css).toContain(".calculator-next-steps");
    expect(css).toContain("[data-next-steps]");
    expect(css).toContain("[data-result-cta]");
    expect(css).toContain("[data-related-content]");
    expect(css).toContain(".next-step-print-url");
  });
});

describe("next-step translations across all six locales", () => {
  const enLocale = readLocale("src", "en");
  const expectedNextStepPaths = keyPaths(enLocale.tools.nextSteps).sort();
  const expectedGuideCardPaths = keyPaths(enLocale.learnGuideCards).sort();
  const expectedGuideNextPaths = keyPaths(enLocale.learnGuideNextSteps).sort();

  it.each(SUPPORTED_LANGS)("keeps identical keys and public mirror in %s", (locale) => {
    const src = readLocale("src", locale);
    const pub = readLocale("public", locale);

    expect(keyPaths(src.tools.nextSteps).sort()).toEqual(expectedNextStepPaths);
    expect(keyPaths(src.learnGuideCards).sort()).toEqual(expectedGuideCardPaths);
    expect(keyPaths(src.learnGuideNextSteps).sort()).toEqual(expectedGuideNextPaths);
    expect(pub.tools.nextSteps).toEqual(src.tools.nextSteps);
    expect(pub.learnGuideCards).toEqual(src.learnGuideCards);
    expect(pub.learnGuideNextSteps).toEqual(src.learnGuideNextSteps);
  });

  it("uses pt-PT tu and French no-break spaces before double punctuation", () => {
    const pt = JSON.stringify([
      readLocale("src", "pt").tools.nextSteps,
      readLocale("src", "pt").learnGuideCards,
      readLocale("src", "pt").learnGuideNextSteps,
    ]);
    expect(pt).not.toMatch(/\bvocê\b|\bseu\b|\bsua\b|\bseus\b|\bsuas\b/iu);

    const frValues = [
      ...Object.values(readLocale("src", "fr").tools.nextSteps.items as Record<string, string>),
      ...Object.values(readLocale("src", "fr").learnGuideCards as Record<string, { title: string; description: string }>)
        .flatMap((entry) => [entry.title, entry.description]),
      ...Object.values(readLocale("src", "fr").learnGuideNextSteps as Record<string, { headline: string; description: string; ctaText: string }>)
        .flatMap((entry) => [entry.headline, entry.description, entry.ctaText]),
    ];
    for (const value of frValues) {
      expect(value, value).not.toMatch(/[^\u00a0][:;?!»]|[ \t\n][:;?!%€»]|\d%/u);
    }
  });
});
