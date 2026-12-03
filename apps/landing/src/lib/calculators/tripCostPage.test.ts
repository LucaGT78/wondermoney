import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getToolStaticPaths } from "../pageStaticPaths";
import { getRelatedContentTools } from "../relatedContentTools";
import { SUPPORTED_LANGS, resolveToolRouteIdFromLegacy, toLocalizedPath } from "../routes";
import { buildToolsHub, getToolCatalogEntry, toolAnalyticsName } from "../toolsCatalog";

const slugs = {
  pt: "calculadora-custo-viagem-carro",
  en: "car-trip-cost-calculator-portugal",
  es: "calculadora-coste-viaje-coche-portugal",
  fr: "calculateur-cout-trajet-voiture-portugal",
  de: "fahrtkostenrechner-auto-portugal",
  it: "calcolatore-costo-viaggio-auto-portogallo",
};
const locales = (locale: string, base = "src") =>
  JSON.parse(readFileSync(new URL(`../../../${base}/locales/${locale}/common.json`, import.meta.url), "utf8")).tools;
const copy = (locale: string, base = "src") => locales(locale, base).tripCost;
const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
function shape(value: unknown): unknown {
  if (typeof value === "string") return value.match(/\{\{\w+\}\}/g)?.sort() ?? [];
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, child]) => [key, shape(child)]));
}

describe("trip cost tool page", () => {
  it.each(SUPPORTED_LANGS)("publishes the localized route, hub entry and complete copy in %s", (locale) => {
    const href = `/${locale}/tools/${slugs[locale]}`;
    expect(toLocalizedPath("toolTripCost", locale)).toBe(href);
    expect(getToolStaticPaths(locale)).toContainEqual(expect.objectContaining({
      params: { tool: slugs[locale] },
      props: expect.objectContaining({ routeId: "toolTripCost" }),
    }));
    expect(resolveToolRouteIdFromLegacy(slugs[locale], locale)).toBe("toolTripCost");
    expect(buildToolsHub(locale).flatMap((group) => group.tools)).toContainEqual(expect.objectContaining({ routeId: "toolTripCost", href }));
    expect(shape(copy(locale))).toEqual(shape(copy("en")));
    expect(copy(locale, "public")).toEqual(copy(locale));
    expect(locales(locale).fuelPrices.result.tripCostLink).toBeTruthy();
    expect(copy(locale).pageDescription.length).toBeLessThanOrEqual(160);
  });

  it("links the fuel prices page to the tool and back", () => {
    expect(getToolCatalogEntry("toolTripCost")).toEqual(expect.objectContaining({ group: "budgetAndSave", subgroup: "planAndSave" }));
    expect(getToolCatalogEntry("toolTripCost").related[0]).toBe("toolFuelPrices");
    expect(getToolCatalogEntry("toolFuelPrices").related[0]).toBe("toolTripCost");
    expect(source("../../components/calculators/TripCostCalculatorComp.tsx")).toContain('toLocalizedPath("toolFuelPrices", locale)');
    expect(source("../../components/calculators/FuelPricesComp.tsx")).toContain('toLocalizedPath("toolTripCost", locale)');
    expect(
      getRelatedContentTools([{ href: toLocalizedPath("toolFuelPrices", "en") }], "en", () => "x").map((item) => item.href),
    ).toContain(toLocalizedPath("toolTripCost", "en"));
    expect(toolAnalyticsName("tripCost")).toBe("trip_cost");
  });

  it("renders the calculator and its guide from the tool detail page", () => {
    const page = source("../../components/pages/ToolDetailPage.astro");
    expect(page).toContain('routeId === "toolTripCost" && <TripCostCalculatorComp');
    expect(page).toContain('routeId === "toolTripCost" && <TripCostGuide');
  });

  it("addresses the pt reader as tu", () => {
    expect(JSON.stringify(copy("pt"))).not.toMatch(/(?<!\p{L})(?:você|seu|sua|seus|suas)(?!\p{L})/iu);
  });
});
