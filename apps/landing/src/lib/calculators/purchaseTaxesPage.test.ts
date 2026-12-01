import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getToolStaticPaths } from "../pageStaticPaths";
import { getRelatedContentTools } from "../relatedContentTools";
import { SUPPORTED_LANGS, resolveToolRouteIdFromLegacy, toLocalizedPath, type Lang } from "../routes";
import { buildToolsHub, getToolCatalogEntry } from "../toolsCatalog";
import { getTranslations } from "../translations";

const slugs = {
  pt: "simulador-imt-imposto-selo",
  en: "property-purchase-taxes-calculator",
  es: "calculadora-impuestos-compra-vivienda-portugal",
  fr: "simulateur-taxes-achat-immobilier-portugal",
  de: "immobilienkaufsteuern-portugal-rechner",
  it: "calcolo-imposte-acquisto-casa-portogallo",
} satisfies Record<Lang, string>;

function localeCopy(lang: Lang, base: "src" | "public") {
  const file = new URL(`../../../${base}/locales/${lang}/common.json`, import.meta.url);
  return JSON.parse(readFileSync(file, "utf8")).tools.purchaseTaxes;
}

function copyShape(value: unknown): unknown {
  if (typeof value === "string") return value.match(/\{\{\w+\}\}/g)?.sort() ?? [];
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, entry]) => [key, copyShape(entry)]),
  );
}

describe("localized car loan tool page", () => {
  it.each(SUPPORTED_LANGS)("prerenders and links to the calculator in %s", (lang) => {
    const href = `/${lang}/tools/${slugs[lang]}`;
    expect(toLocalizedPath("toolPurchaseTaxes", lang)).toBe(href);
    const paths = getToolStaticPaths(lang).filter((entry) => entry.props.routeId === "toolPurchaseTaxes");
    expect(paths).toHaveLength(1);
    expect(paths[0].params.tool).toBe(slugs[lang]);
    expect(resolveToolRouteIdFromLegacy(slugs[lang], lang)).toBe("toolPurchaseTaxes");
    expect(buildToolsHub(lang).flatMap((group) => group.tools)).toContainEqual(
      expect.objectContaining({ routeId: "toolPurchaseTaxes", href }),
    );
    const related = getRelatedContentTools(
      [{ href: toLocalizedPath("toolMortgage", lang) }], lang, getTranslations(lang),
    );
    expect(related).toContainEqual(expect.objectContaining({ href }));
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

  it.each(SUPPORTED_LANGS)("shows the whole closing bill, not only the taxes, in %s", (lang) => {
    const copy = localeCopy(lang, "src");
    // Every line of the deed day has a label, and the page says where each figure comes from.
    for (const key of ["downPayment", "registration", "mortgageRegistration", "dossier", "appraisalFee", "otherCharges", "stampOnCommissions"]) {
      expect(copy.result[key].trim()).not.toBe("");
    }
    expect(copy.result.financedTitle.trim()).not.toBe("");
    expect(copy.result.cashTitle.trim()).not.toBe("");
    expect(copy.result.nextStepYouth).toMatch(/\{\{|youth|jovem|joven|jeune|jugend|giovani/i);
    expect(copy.guide.assumptionNotIncludedBody.trim()).not.toBe("");
    for (const source of ["sourceImt", "sourceCircular", "sourceStamp", "sourceRegistration", "sourceCgd", "sourceMillennium", "sourceLtv"]) {
      expect(copy.guide[source].trim()).not.toBe("");
    }
  });

  it.each(SUPPORTED_LANGS)("offers the youth mortgage tool and the savings goal as related tools in %s", (lang) => {
    const { related } = getToolCatalogEntry("toolPurchaseTaxes");
    expect(related).toContain("toolYouthMortgage");
    expect(related).toContain("toolSavingsGoal");
    // Each one is a real page of the locale, not the tools hub.
    expect(toLocalizedPath("toolYouthMortgage", lang)).toMatch(new RegExp(`^/${lang}/tools/[a-z-]+$`));
    expect(toLocalizedPath("toolSavingsGoal", lang)).toMatch(new RegExp(`^/${lang}/tools/[a-z-]+$`));
    expect(localeCopy(lang, "src").result.nextStepSavingsGoal.trim()).not.toBe("");
  });
});
