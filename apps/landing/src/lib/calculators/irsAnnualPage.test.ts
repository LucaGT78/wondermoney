import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getToolStaticPaths } from "../pageStaticPaths";
import { getRelatedContentTools } from "../relatedContentTools";
import { SUPPORTED_LANGS, resolveToolRouteIdFromLegacy, toLocalizedPath, type Lang } from "../routes";
import { buildToolsHub, getToolCatalogEntry } from "../toolsCatalog";
import { getTranslations } from "../translations";

const slugs = {
  pt: "simulador-irs-anual",
  en: "portugal-annual-irs-calculator",
  es: "simulador-irs-anual-portugal",
  fr: "simulateur-irs-annuel-portugal",
  de: "irs-jahresausgleich-portugal",
  it: "simulatore-irs-annuale-portogallo",
} satisfies Record<Lang, string>;

function localeCopy(lang: Lang, base: "src" | "public") {
  const file = new URL(`../../../${base}/locales/${lang}/common.json`, import.meta.url);
  return JSON.parse(readFileSync(file, "utf8")).tools.irsAnnual;
}

function copyShape(value: unknown): unknown {
  if (typeof value === "string") return value.match(/\{\{\w+\}\}/g)?.sort() ?? [];
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, entry]) => [key, copyShape(entry)]),
  );
}

describe("localized annual IRS tool page", () => {
  it.each(SUPPORTED_LANGS)("prerenders and links to the calculator in %s", (lang) => {
    const href = `/${lang}/tools/${slugs[lang]}`;
    expect(toLocalizedPath("toolIrsAnnual", lang)).toBe(href);
    const paths = getToolStaticPaths(lang).filter((entry) => entry.props.routeId === "toolIrsAnnual");
    expect(paths).toHaveLength(1);
    expect(paths[0].params.tool).toBe(slugs[lang]);
    expect(resolveToolRouteIdFromLegacy(slugs[lang], lang)).toBe("toolIrsAnnual");
    expect(resolveToolRouteIdFromLegacy("irs-refund-calculator", lang)).toBe("toolIrsAnnual");
    expect(buildToolsHub(lang).flatMap((group) => group.tools)).toContainEqual(
      expect.objectContaining({ routeId: "toolIrsAnnual", href }),
    );
    const related = getRelatedContentTools(
      [{ href: toLocalizedPath("toolNetSalary", lang) }], lang, getTranslations(lang),
    );
    expect(related).toContainEqual(expect.objectContaining({ href }));
  });

  it.each(SUPPORTED_LANGS)("has the same translation keys, placeholders and public mirror in %s", (lang) => {
    const copy = localeCopy(lang, "src");
    expect(copyShape(copy)).toEqual(copyShape(localeCopy("en", "src")));
    expect(localeCopy(lang, "public")).toEqual(copy);
  });

  it("names the refund and the budgeting next step in every locale", () => {
    for (const lang of SUPPORTED_LANGS) {
      const copy = localeCopy(lang, "src");
      expect(copy.result.refund.length).toBeGreaterThan(0);
      expect(copy.result.payable.length).toBeGreaterThan(0);
      expect(copy.nextStepCta.length).toBeGreaterThan(0);
      // The page's own copy says which cases it covers and which it does not.
      expect(copy.guide.coverage.length).toBeGreaterThan(0);
      expect(copy.guide.unsupportedJoint.length).toBeGreaterThan(0);
      expect(copy.guide.unsupportedYouth.length).toBeGreaterThan(0);
    }
  });

  it("has distinct titles and descriptions", () => {
    const copies = SUPPORTED_LANGS.map((lang) => localeCopy(lang, "src"));
    expect(new Set(copies.map((copy) => copy.pageTitle)).size).toBe(SUPPORTED_LANGS.length);
    expect(new Set(copies.map((copy) => copy.pageDescription)).size).toBe(SUPPORTED_LANGS.length);
  });

  it("links to the tools that keep the money moving", () => {
    const entry = getToolCatalogEntry("toolIrsAnnual");
    expect(entry.key).toBe("irsAnnual");
    expect(entry.related).toEqual(
      expect.arrayContaining(["toolWithholdingTables", "toolNetSalary", "toolHouseholdBudget", "toolSavingsGoal"]),
    );
  });
});
