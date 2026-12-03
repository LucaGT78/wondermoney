import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getToolStaticPaths } from "../pageStaticPaths";
import { getRelatedContentTools } from "../relatedContentTools";
import { SUPPORTED_LANGS, resolveToolRouteIdFromLegacy, toLocalizedPath } from "../routes";
import { buildToolsHub, getToolCatalogEntry, toolAnalyticsName } from "../toolsCatalog";

const slugs = {
  pt: "regime-simplificado-ou-contabilidade-organizada",
  en: "simplified-regime-vs-organised-accounting-portugal",
  es: "regimen-simplificado-o-contabilidad-organizada-portugal",
  fr: "regime-simplifie-ou-comptabilite-organisee-portugal",
  de: "vereinfachte-regelung-oder-buchfuehrung-portugal",
  it: "regime-semplificato-o-contabilita-organizzata-portogallo",
};
const copy = (locale: string, base = "src") =>
  JSON.parse(readFileSync(new URL(`../../../${base}/locales/${locale}/common.json`, import.meta.url), "utf8")).tools.categoryBRegime;
const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
function shape(value: unknown): unknown {
  if (typeof value === "string") return value.match(/\{\{\w+\}\}/g)?.sort() ?? [];
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, child]) => [key, shape(child)]));
}

describe("simplified regime against organised accounting tool page", () => {
  it.each(SUPPORTED_LANGS)("publishes the localized route, hub entry and complete copy in %s", (locale) => {
    const href = `/${locale}/tools/${slugs[locale]}`;
    expect(toLocalizedPath("toolCategoryBRegime", locale)).toBe(href);
    expect(getToolStaticPaths(locale)).toContainEqual(expect.objectContaining({
      params: { tool: slugs[locale] },
      props: expect.objectContaining({ routeId: "toolCategoryBRegime" }),
    }));
    expect(resolveToolRouteIdFromLegacy(slugs[locale], locale)).toBe("toolCategoryBRegime");
    expect(buildToolsHub(locale).flatMap((group) => group.tools)).toContainEqual(
      expect.objectContaining({ routeId: "toolCategoryBRegime", href }),
    );
    expect(shape(copy(locale))).toEqual(shape(copy("en")));
    expect(copy(locale, "public")).toEqual(copy(locale));
    expect(copy(locale).title.length).toBeLessThanOrEqual(60);
    expect(copy(locale).pageTitle.length).toBeLessThanOrEqual(60);
    expect(copy(locale).pageDescription.length).toBeLessThanOrEqual(160);
  });

  it("sits with the self-employed tools and links them both ways", () => {
    expect(getToolCatalogEntry("toolCategoryBRegime")).toEqual(
      expect.objectContaining({ group: "budgetAndSave", subgroup: "selfEmployed" }),
    );
    expect(getToolCatalogEntry("toolCategoryBRegime").related[0]).toBe("toolRecibosVerdes");
    expect(getToolCatalogEntry("toolRecibosVerdes").related).toContain("toolCategoryBRegime");
    expect(
      getRelatedContentTools([{ href: toLocalizedPath("toolRecibosVerdes", "en") }], "en", () => "x").map((item) => item.href),
    ).toContain(toLocalizedPath("toolCategoryBRegime", "en"));
    expect(toolAnalyticsName("categoryBRegime")).toBe("category_b_regime");
  });

  it("renders the calculator and its guide from the tool detail page", () => {
    const page = source("../../components/pages/ToolDetailPage.astro");
    expect(page).toContain('routeId === "toolCategoryBRegime" && <CategoryBRegimeCalculatorComp');
    expect(page).toContain('routeId === "toolCategoryBRegime" && <CategoryBRegimeGuide');
  });

  it("says in every locale that it is an estimate, not tax advice", () => {
    expect(copy("en").guide.scopeBody).toMatch(/estimate.*not tax advice/);
    expect(copy("pt").guide.scopeBody).toMatch(/estimativa.*não aconselhamento fiscal/);
    for (const locale of SUPPORTED_LANGS) expect(copy(locale).guide.scopeBody.length).toBeGreaterThan(100);
  });

  it("addresses the pt reader as tu", () => {
    expect(JSON.stringify(copy("pt"))).not.toMatch(/(?<!\p{L})(?:você|seu|sua|seus|suas)(?!\p{L})/iu);
  });
});
