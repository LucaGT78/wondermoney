import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PARENTAL_LEAVE_ARRANGEMENTS, PARENTAL_LEAVE_RULES_2026, PARENTAL_LEAVE_SOURCES } from "./parentalLeave";
import { getToolStaticPaths } from "../pageStaticPaths";
import { getRelatedContentTools } from "../relatedContentTools";
import { SUPPORTED_LANGS, resolveToolRouteIdFromLegacy, toLocalizedPath, type Lang } from "../routes";
import { buildToolsHub, getToolCatalogEntry } from "../toolsCatalog";
import { getTranslations } from "../translations";

const slugs = {
  pt: "simulador-licenca-parental",
  en: "portugal-parental-leave-calculator",
  es: "calculadora-permiso-parental-portugal",
  fr: "calculateur-conge-parental-portugal",
  de: "elternzeit-rechner-portugal",
  it: "calcolatore-congedo-parentale-portogallo",
} satisfies Record<Lang, string>;

function localeCopy(lang: Lang, base: "src" | "public") {
  const file = new URL(`../../../${base}/locales/${lang}/common.json`, import.meta.url);
  return JSON.parse(readFileSync(file, "utf8")).tools.parentalLeave;
}

function copyShape(value: unknown): unknown {
  if (typeof value === "string") return value.match(/\{\{\w+\}\}/g)?.sort() ?? [];
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, entry]) => [key, copyShape(entry)]),
  );
}

describe("localized parental leave tool page", () => {
  it.each(SUPPORTED_LANGS)("prerenders and links to the calculator in %s", (lang) => {
    const href = `/${lang}/tools/${slugs[lang]}`;
    expect(toLocalizedPath("toolParentalLeave", lang)).toBe(href);
    const paths = getToolStaticPaths(lang).filter((entry) => entry.props.routeId === "toolParentalLeave");
    expect(paths).toHaveLength(1);
    expect(paths[0].params.tool).toBe(slugs[lang]);
    expect(resolveToolRouteIdFromLegacy(slugs[lang], lang)).toBe("toolParentalLeave");
    expect(buildToolsHub(lang).flatMap((group) => group.tools)).toContainEqual(
      expect.objectContaining({ routeId: "toolParentalLeave", href }),
    );
    // The household budget is the tool's next step, and links back to it from its own page.
    const related = getRelatedContentTools(
      [{ href: toLocalizedPath("toolHouseholdBudget", lang) }], lang, getTranslations(lang),
    );
    expect(related).toContainEqual(expect.objectContaining({ href }));
  });

  it("suggests the household budget first, then the salary pages", () => {
    expect(getToolCatalogEntry("toolParentalLeave").related).toEqual([
      "toolHouseholdBudget",
      "toolNetSalary",
      "toolEmergencyFund",
    ]);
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
    expect(de).not.toMatch(/(?<!\p{L})(?:du|dein|deine|deinen|deinem|deiner|deines|dir|dich|euch)(?!\p{L})/iu);
  });

  it("names one option per arrangement the law pays, and the year", () => {
    for (const lang of SUPPORTED_LANGS) {
      const copy = localeCopy(lang, "src");
      expect(Object.keys(copy.arrangementOptions)).toEqual(
        PARENTAL_LEAVE_ARRANGEMENTS.map((entry) => entry.id),
      );
      for (const option of Object.values(copy.arrangementOptions)) {
        expect(option, lang).toContain("{{days}}");
        expect(option, lang).toContain("{{rate}}");
      }
      expect(copy.title, lang).toContain(String(PARENTAL_LEAVE_RULES_2026.year));
    }
  });

  it.each(SUPPORTED_LANGS)("names its sources and review date in %s", (lang) => {
    const { guide } = localeCopy(lang, "src");
    expect(guide.reviewed).toContain("{{reviewed}}");
    expect(guide.sourceGuide).toContain("3010");
    for (const key of ["sourceCitizen", "sourceLaw", "sourceAmendment", "sourceContribution"]) {
    for (const key of ["sourceCitizen", "sourceLaw", "sourceAmendment", "sourceReplacement"]) {
      expect(guide[key], `${lang} guide.${key}`).toBeTruthy();
    }
    expect(PARENTAL_LEAVE_SOURCES.guide).toContain("seg-social.pt");
    expect(PARENTAL_LEAVE_SOURCES.law).toContain("diariodarepublica.pt");
  });

  it("says what the estimate leaves out in every locale", () => {
    for (const lang of SUPPORTED_LANGS) {
      const copy = localeCopy(lang, "src");
      expect(copy.guide.scopeSupportedBody, lang).toMatch(/\S/);
      expect(copy.guide.scopeUnsupportedBody, lang).toMatch(/\S/);
      expect(copy.guide.scopeUnsupportedBody, lang).toContain("2027");
      expect(copy.result.estimate, lang).toMatch(/\S/);
    }
  });

  it("explains the ceiling of the general regime and the social tier in every locale", () => {
    for (const lang of SUPPORTED_LANGS) {
      const copy = localeCopy(lang, "src");
      expect(copy.result.capped, lang).toContain("{{ceiling}}");
      expect(copy.result.floor, lang).toContain("{{minimum}}");
      expect(copy.result.social, lang).toContain("{{amount}}");
      expect(copy.result.multiple, lang).toContain("{{days}}");
      expect(copy.regimeOptions.social, lang).toMatch(/\S/);
      expect(copy.result.partTime, lang).toMatch(/\S/);
  it("names the rate of every kind of day, and says what its months are, in every locale", () => {
    for (const lang of SUPPORTED_LANGS) {
      const copy = localeCopy(lang, "src");
      // The note beside the result: her arrangement day, her 100% day, his exclusive day.
      expect(copy.result.benefitNote, lang).toContain("{{motherDaily}}");
      expect(copy.result.benefitNote, lang).toContain("{{motherFullDaily}}");
      expect(copy.result.benefitNote, lang).toContain("{{fatherDaily}}");
      // No ceiling on the reference remuneration, so nothing to warn about.
      expect(copy.result.capped, lang).toBeUndefined();
      expect(copy.result.floor, lang).toContain("{{minimum}}");
      expect(copy.result.social, lang).toContain("{{amount}}");
      expect(copy.result.multiple, lang).toContain("{{days}}");
      expect(copy.result.partTime, lang).toContain("{{days}}");
      expect(copy.result.partTime, lang).toContain("{{halfDays}}");
      expect(copy.result.daysOverlap, lang).toMatch(/\S/);
      expect(copy.regimeOptions.social, lang).toMatch(/\S/);
      // The table's months are the leave's own 30-day periods, and 2026 is the year priced.
      expect(copy.result.tableNote, lang).toContain(String(PARENTAL_LEAVE_RULES_2026.year));
    }
  });
});
