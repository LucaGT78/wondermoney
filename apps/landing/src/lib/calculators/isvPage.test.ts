import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getToolStaticPaths } from "../pageStaticPaths";
import { getRelatedContentTools } from "../relatedContentTools";
import { SUPPORTED_LANGS, resolveToolRouteIdFromLegacy, toLocalizedPath, type Lang } from "../routes";
import { buildToolsHub, getToolCatalogEntry } from "../toolsCatalog";
import { getTranslations } from "../translations";

const slugs = {
  pt: "simulador-isv",
  en: "portugal-car-import-tax-isv-calculator",
  es: "calculadora-isv-portugal",
  fr: "calculateur-isv-portugal",
  de: "isv-zulassungssteuer-rechner-portugal",
  it: "calcolatore-isv-portogallo",
} satisfies Record<Lang, string>;
const copy = (locale: string, base = "src") =>
  JSON.parse(readFileSync(new URL(`../../../${base}/locales/${locale}/common.json`, import.meta.url), "utf8")).tools.isv;
function shape(value: unknown): unknown {
  if (typeof value === "string") return value.match(/\{\{\w+\}\}/g)?.sort() ?? [];
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, child]) => [key, shape(child)]));
}

describe("ISV tool page", () => {
  it.each(SUPPORTED_LANGS)("publishes the localized route, hub entry and complete copy in %s", (locale) => {
    const href = `/${locale}/tools/${slugs[locale]}`;
    expect(toLocalizedPath("toolIsv", locale)).toBe(href);
    expect(getToolStaticPaths(locale)).toContainEqual(expect.objectContaining({
      params: { tool: slugs[locale] },
      props: expect.objectContaining({ routeId: "toolIsv" }),
    }));
    expect(resolveToolRouteIdFromLegacy(slugs[locale], locale)).toBe("toolIsv");
    expect(buildToolsHub(locale).flatMap((group) => group.tools)).toContainEqual(expect.objectContaining({ routeId: "toolIsv", href }));
    expect(shape(copy(locale))).toEqual(shape(copy("en")));
    expect(copy(locale, "public")).toEqual(copy(locale));
    const related = getRelatedContentTools([{ href: toLocalizedPath("toolVehicleTax", locale) }], locale, getTranslations(locale));
    expect(related).toContainEqual(expect.objectContaining({ href }));
  });

  it("has distinct titles and descriptions", () => {
    const copies = SUPPORTED_LANGS.map((locale) => copy(locale));
    expect(new Set(copies.map((entry) => entry.pageTitle)).size).toBe(SUPPORTED_LANGS.length);
    expect(new Set(copies.map((entry) => entry.pageDescription)).size).toBe(SUPPORTED_LANGS.length);
  });

  it("sits with the car tools and links to the IUC and car loan calculators", () => {
    expect(getToolCatalogEntry("toolIsv")).toEqual(expect.objectContaining({ group: "borrowAndBuyHome", subgroup: "carAndPersonalLoans" }));
    expect(getToolCatalogEntry("toolIsv").related.slice(0, 2)).toEqual(["toolVehicleTax", "toolCarLoan"]);
    expect(getToolCatalogEntry("toolVehicleTax").related[0]).toBe("toolIsv");
    expect(getToolCatalogEntry("toolCarLoan").related).toContain("toolIsv");
    const source = readFileSync(new URL("../../components/calculators/IsvCalculatorComp.tsx", import.meta.url), "utf8");
    expect(source).toContain('toLocalizedPath("toolVehicleTax", locale)');
    expect(source).toContain('toLocalizedPath("toolCarLoan", locale)');
  });
});
