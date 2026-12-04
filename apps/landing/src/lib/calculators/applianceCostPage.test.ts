import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getToolStaticPaths } from "../pageStaticPaths";
import { getRelatedContentTools } from "../relatedContentTools";
import { SUPPORTED_LANGS, resolveToolRouteIdFromLegacy, toLocalizedPath, type Lang } from "../routes";
import { buildToolsHub, getToolCatalogEntry, toolAnalyticsName } from "../toolsCatalog";

const slugs = {
  pt: "calculadora-consumo-eletrodomesticos",
  en: "appliance-running-cost-calculator",
  es: "calculadora-consumo-electrodomesticos",
  fr: "calculateur-cout-electromenager",
  de: "stromkostenrechner-haushaltsgeraete",
  it: "calcolatore-consumo-elettrodomestici",
} satisfies Record<Lang, string>;
const copy = (locale: string, base = "src") =>
  JSON.parse(readFileSync(new URL(`../../../${base}/locales/${locale}/common.json`, import.meta.url), "utf8")).tools.applianceCost;
const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
function shape(value: unknown): unknown {
  if (typeof value === "string") return value.match(/\{\{\w+\}\}/g)?.sort() ?? [];
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, child]) => [key, shape(child)]));
}

describe("appliance cost tool page", () => {
  it.each(SUPPORTED_LANGS)("publishes the localized route, hub entry and complete copy in %s", (locale) => {
    const href = `/${locale}/tools/${slugs[locale]}`;
    expect(toLocalizedPath("toolApplianceCost", locale)).toBe(href);
    expect(getToolStaticPaths(locale)).toContainEqual(expect.objectContaining({
      params: { tool: slugs[locale] },
      props: expect.objectContaining({ routeId: "toolApplianceCost" }),
    }));
    expect(resolveToolRouteIdFromLegacy(slugs[locale], locale)).toBe("toolApplianceCost");
    expect(buildToolsHub(locale).flatMap((group) => group.tools)).toContainEqual(expect.objectContaining({ routeId: "toolApplianceCost", href }));
    expect(shape(copy(locale))).toEqual(shape(copy("en")));
    expect(copy(locale, "public")).toEqual(copy(locale));
    expect(copy(locale).pageTitle.length).toBeLessThanOrEqual(60);
    expect(copy(locale).pageDescription.length).toBeLessThanOrEqual(160);
  });

  it("has distinct titles and descriptions", () => {
    const copies = SUPPORTED_LANGS.map((locale) => copy(locale));
    expect(new Set(copies.map((entry) => entry.pageTitle)).size).toBe(SUPPORTED_LANGS.length);
    expect(new Set(copies.map((entry) => entry.pageDescription)).size).toBe(SUPPORTED_LANGS.length);
  });

  it("sits with the electricity tools and links the tariff comparison both ways", () => {
    expect(getToolCatalogEntry("toolApplianceCost")).toEqual(expect.objectContaining({ group: "budgetAndSave", subgroup: "pricesAndInflation" }));
    expect(getToolCatalogEntry("toolApplianceCost").related[0]).toBe("toolElectricityTariffComparison");
    expect(getToolCatalogEntry("toolElectricityTariffComparison").related[0]).toBe("toolApplianceCost");
    expect(source("../../components/calculators/ApplianceCostCalculatorComp.tsx")).toContain('toLocalizedPath("toolElectricityTariffComparison", locale)');
    expect(source("../../components/calculators/ApplianceCostGuide.astro")).toContain('toLocalizedPath("toolElectricityTariffComparison", locale)');
    expect(
      getRelatedContentTools([{ href: toLocalizedPath("toolElectricityTariffComparison", "en") }], "en", () => "x").map((item) => item.href),
    ).toContain(toLocalizedPath("toolApplianceCost", "en"));
    expect(toolAnalyticsName("applianceCost")).toBe("appliance_cost");
  });

  it("renders the calculator and its guide from the tool detail page", () => {
    const page = source("../../components/pages/ToolDetailPage.astro");
    expect(page).toContain('routeId === "toolApplianceCost" && <ApplianceCostCalculatorComp');
    expect(page).toContain('routeId === "toolApplianceCost" && <ApplianceCostGuide');
  });

  it("addresses the pt reader as tu", () => {
    expect(JSON.stringify(copy("pt"))).not.toMatch(/(?<!\p{L})(?:você|seu|sua|seus|suas)(?!\p{L})/iu);
  });
});
