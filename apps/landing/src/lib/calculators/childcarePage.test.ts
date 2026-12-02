import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getToolStaticPaths } from "../pageStaticPaths";
import { getRelatedContentTools } from "../relatedContentTools";
import { SUPPORTED_LANGS, resolveToolRouteIdFromLegacy, toLocalizedPath, type Lang } from "../routes";
import { buildToolsHub, getToolCatalogEntry } from "../toolsCatalog";
import { getTranslations } from "../translations";

const slugs = {
  pt: "simulador-custo-creche",
  en: "childcare-cost-calculator",
  es: "calculadora-coste-guarderia-portugal",
  fr: "calculateur-cout-creche-portugal",
  de: "kita-kosten-rechner-portugal",
  it: "calcolatore-costo-asilo-nido-portogallo",
} satisfies Record<Lang, string>;

function localeCopy(lang: Lang, base: "src" | "public") {
  const file = new URL(`../../../${base}/locales/${lang}/common.json`, import.meta.url);
  return JSON.parse(readFileSync(file, "utf8")).tools.childcare;
}

function copyShape(value: unknown): unknown {
  if (typeof value === "string") return value.match(/\{\{\w+\}\}/g)?.sort() ?? [];
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, entry]) => [key, copyShape(entry)]),
  );
}

describe("localized childcare tool page", () => {
  it.each(SUPPORTED_LANGS)("prerenders and links to the calculator in %s", (lang) => {
    const href = `/${lang}/tools/${slugs[lang]}`;
    expect(toLocalizedPath("toolChildcare", lang)).toBe(href);
    const paths = getToolStaticPaths(lang).filter((entry) => entry.props.routeId === "toolChildcare");
    expect(paths).toHaveLength(1);
    expect(paths[0].params.tool).toBe(slugs[lang]);
    expect(resolveToolRouteIdFromLegacy(slugs[lang], lang)).toBe("toolChildcare");
    expect(buildToolsHub(lang).flatMap((group) => group.tools)).toContainEqual(
      expect.objectContaining({ routeId: "toolChildcare", href }),
    );
    // The household budget is the tool's next step, and links back to it from its own page.
    const related = getRelatedContentTools(
      [{ href: toLocalizedPath("toolHouseholdBudget", lang) }], lang, getTranslations(lang),
    );
    expect(related).toContainEqual(expect.objectContaining({ href }));
  });

  it.each(SUPPORTED_LANGS)("links the result from the pages a family budget starts on in %s", (lang) => {
    const t = getTranslations(lang);
    const href = toLocalizedPath("toolChildcare", lang);

    for (const source of ["toolHouseholdBudget", "toolNetSalary", "toolSavingsGoal"] as const) {
      const related = getRelatedContentTools([{ href: toLocalizedPath(source, lang) }], lang, t);
      expect(related, source).toContainEqual(expect.objectContaining({ href }));
    }
  });

  it("suggests the household budget next, never the tools another worker is building", () => {
    const related = getToolCatalogEntry("toolChildcare").related;

    expect(related).toEqual(["toolHouseholdBudget", "toolNetSalary", "toolSavingsGoal"]);
    expect(related).not.toContain("toolFamilyAllowance");
    expect(related).not.toContain("toolParentalLeave");
  });

  it.each(SUPPORTED_LANGS)("has the same translation keys, placeholders and public mirror in %s", (lang) => {
    const copy = localeCopy(lang, "src");
    expect(copyShape(copy)).toEqual(copyShape(localeCopy("en", "src")));
    expect(localeCopy(lang, "public")).toEqual(copy);
  });

  it("has distinct titles and descriptions", () => {
    const copies = SUPPORTED_LANGS.map((lang) => localeCopy(lang, "src"));
    expect(new Set(copies.map((copy) => copy.pageTitle)).size).toBe(SUPPORTED_LANGS.length);
    expect(new Set(copies.map((copy) => copy.pageDescription)).size).toBe(SUPPORTED_LANGS.length);
  });

  it("addresses the pt reader as tu and the de reader as Sie", () => {
    const pt = JSON.stringify(localeCopy("pt", "src"));
    const de = JSON.stringify(localeCopy("de", "src"));

    expect(pt).not.toMatch(/\bvocê\b|\bseu\b|\bsua\b|\bseus\b|\bsuas\b/iu);
    expect(de).not.toMatch(/(?<![\p{L}])(?:du|dein|deine|deinen|deinem|deiner|deines|dir|dich|euch)(?![\p{L}])/iu);
  });

  it("says what the estimate covers and that it is not advice", () => {
    for (const lang of SUPPORTED_LANGS) {
      const copy = localeCopy(lang, "src");
      expect(copy.result.coverage, lang).toMatch(/\S/);
      expect(copy.guide.scopeSupportedBody, lang).toMatch(/\S/);
      expect(copy.guide.scopeUnsupportedBody, lang).toMatch(/\S/);
    }
    expect(localeCopy("pt", "src").result.coverage).toContain("Não é aconselhamento fiscal nem jurídico");
    expect(localeCopy("pt", "src").guide.scopeUnsupportedBody).toContain("despesas de educação");
  });

  it("explains the income test, its date and the age limit in every locale", () => {
    for (const lang of SUPPORTED_LANGS) {
      const copy = localeCopy(lang, "src");
      expect(copy.guide.incomeTest, lang).toMatch(/1 de setembro de 2021|1 September 2021|1 de septiembre de 2021|1er septembre 2021|1\. September 2021|1 settembre 2021/);
      expect(copy.help.birthDate, lang).toMatch(/2021/);
      expect(copy.errors.tooOld, lang).toContain("{{ageLimit}}");
      expect(copy.guide.method.ageLimit, lang).toContain("{{ageLimitMonth}}");
      expect(copy.result.assumptions, lang).toContain("{{ageLimitMonth}}");
    }
  });

  it("names the monthly fee, the support and the year's total in every locale", () => {
      expect(copy.result.assumptions, lang).toContain("{{ageLimit}}");
    }
  });

  it("names the monthly fee, the saving and the first year's total in every locale", () => {
    for (const lang of SUPPORTED_LANGS) {
      const copy = localeCopy(lang, "src");
      expect(copy.result.monthly, lang).toMatch(/\S/);
      expect(copy.result.support, lang).toMatch(/\S/);
      expect(copy.result.yearTotal, lang).toContain("{{year}}");
      expect(copy.result.inCoveredCreche, lang).toContain("{{covered}}");
      expect(copy.result.inCoveredCreche, lang).toContain("{{quoted}}");
      expect(copy.result.eligibility.incomeTooHigh, lang).toContain("{{cf}}");
      // The twelve months run from the start month, so the total names its window, never a year.
      expect(copy.result.yearTotal, lang).toContain("{{from}}");
      expect(copy.result.yearTotal, lang).toContain("{{to}}");
      expect(copy.result.inCoveredCreche, lang).toContain("{{covered}}");
      expect(copy.result.inCoveredCreche, lang).toContain("{{quoted}}");
      expect(copy.guide.example, lang).toContain("{{from}}");
      expect(copy.nextStepCta, lang).toMatch(/\S/);
    }
  });

  it("keeps only the two cases a creche today can be in", () => {
    for (const lang of SUPPORTED_LANGS) {
      const eligibility = localeCopy(lang, "src").result.eligibility;
      expect(Object.keys(eligibility).sort(), lang).toEqual(["bornFrom2021", "noAgreement"]);
      // No band label is passed to these sentences, so none may hold a placeholder the page cannot fill.
      expect(eligibility.bornFrom2021, lang).not.toContain("{{escalao}}");
      expect(eligibility.bornFrom2021, lang).not.toContain("{{cf}}");
      expect(eligibility.noAgreement, lang).not.toContain("{{escalao}}");
    }
  });

  it("keeps the short name short enough for the header menu", () => {
    for (const lang of SUPPORTED_LANGS) {
      expect(localeCopy(lang, "src").shortName.length, lang).toBeLessThanOrEqual(36);
    }
  });
});
