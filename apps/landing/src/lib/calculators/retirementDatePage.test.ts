import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getToolStaticPaths } from "../pageStaticPaths";
import { SUPPORTED_LANGS, resolveToolRouteIdFromLegacy, toLocalizedPath } from "../routes";
import { buildToolsHub, getToolCatalogEntry } from "../toolsCatalog";

const slugs = {
  pt: "calculadora-idade-reforma",
  en: "portugal-retirement-age-calculator",
  es: "calculadora-edad-jubilacion-portugal",
  fr: "calculateur-age-retraite-portugal",
  de: "renteneintrittsalter-portugal-rechner",
  it: "calcolatore-eta-pensionabile-portogallo",
};
const copy = (locale: string, base = "src") =>
  JSON.parse(readFileSync(new URL(`../../../${base}/locales/${locale}/common.json`, import.meta.url), "utf8")).tools.retirementDate;
function shape(value: unknown): unknown {
  if (typeof value === "string") return value.match(/\{\{\w+\}\}/g)?.sort() ?? [];
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, child]) => [key, shape(child)]));
}

describe("retirement date tool page", () => {
  it.each(SUPPORTED_LANGS)("publishes the localized route, hub entry and complete copy in %s", (locale) => {
    const href = `/${locale}/tools/${slugs[locale]}`;
    expect(toLocalizedPath("toolRetirementDate", locale)).toBe(href);
    expect(getToolStaticPaths(locale)).toContainEqual(expect.objectContaining({
      params: { tool: slugs[locale] },
      props: expect.objectContaining({ routeId: "toolRetirementDate" }),
    }));
    expect(resolveToolRouteIdFromLegacy(slugs[locale], locale)).toBe("toolRetirementDate");
    expect(buildToolsHub(locale).flatMap((group) => group.tools)).toContainEqual(expect.objectContaining({ routeId: "toolRetirementDate", href }));
    expect(shape(copy(locale))).toEqual(shape(copy("en")));
    expect(copy(locale, "public")).toEqual(copy(locale));
  });

  it("sits with the state pension estimate and links to it", () => {
    expect(getToolCatalogEntry("toolRetirementDate")).toEqual(expect.objectContaining({ group: "investAndGrow", subgroup: "retirement" }));
    expect(getToolCatalogEntry("toolRetirementDate").related[0]).toBe("toolStatePension");
    expect(getToolCatalogEntry("toolStatePension").related[0]).toBe("toolRetirementDate");
    const source = readFileSync(new URL("../../components/calculators/RetirementDateCalculatorComp.tsx", import.meta.url), "utf8");
    expect(source).toContain('toLocalizedPath("toolStatePension", locale)');
  });
});
