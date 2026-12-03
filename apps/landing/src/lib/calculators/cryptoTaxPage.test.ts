import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getToolStaticPaths } from "../pageStaticPaths";
import { buildToolsHub } from "../toolsCatalog";
import { buildToolsHubSearchItems } from "../toolsSearch";
import { filterSearchItems } from "../contentSearch";
import { SUPPORTED_LANGS, toLocalizedPath, resolveToolRouteIdFromLegacy, type Lang } from "../routes";
import { getTranslations } from "../translations";

const slugs = {
  pt: "simulador-imposto-criptoativos", en: "portugal-crypto-capital-gains-calculator",
  es: "calculadora-impuestos-criptoactivos-portugal", fr: "calculateur-impot-cryptoactifs-portugal",
  de: "krypto-gewinnsteuer-rechner-portugal", it: "calcolatore-imposte-crypto-portogallo",
} satisfies Record<Lang, string>;
const copy = (locale: Lang, base = "src") => JSON.parse(readFileSync(new URL(`../../../${base}/locales/${locale}/common.json`, import.meta.url), "utf8")).tools.cryptoTax;
function shape(value: unknown): unknown {
  if (typeof value === "string") return value.match(/\{\{\w+\}\}/g)?.sort() ?? [];
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, entry]) => [key, shape(entry)]));
}

describe("standalone crypto tax page", () => {
  it.each(SUPPORTED_LANGS)("is discoverable and prerenders in %s", (locale) => {
    const href = `/${locale}/tools/${slugs[locale]}`;
    expect(toLocalizedPath("toolCryptoTax", locale)).toBe(href);
    expect(getToolStaticPaths(locale).filter((entry) => entry.props.routeId === "toolCryptoTax")).toEqual([
      expect.objectContaining({ params: { tool: slugs[locale] } }),
    ]);
    expect(resolveToolRouteIdFromLegacy(slugs[locale], locale)).toBe("toolCryptoTax");
    expect(buildToolsHub(locale).flatMap((group) => group.tools)).toContainEqual(expect.objectContaining({ routeId: "toolCryptoTax", href }));
    expect(filterSearchItems(buildToolsHubSearchItems(locale, getTranslations(locale)), "Bitcoin")?.map((entry) => entry.href)).toContain(href);
  });

  it.each(SUPPORTED_LANGS)("preserves all keys, placeholders and browser copy in %s", (locale) => {
    expect(shape(copy(locale))).toEqual(shape(copy("en")));
    expect(copy(locale, "public")).toEqual(copy(locale));
    const translation = getTranslations(locale);
    expect(translation("tools.cryptoTax.guide.example", { gain: "1450", loss: "300", excluded: "2000", balance: "1150", tax: "322" })).not.toContain("{{");
    expect(copy(locale).pageTitle).toContain("2026");
    expect(copy(locale).guide.reviewed).toContain("{{reviewed}}");
  });

  it("has localized metadata and pt-PT form of address", () => {
    expect(new Set(SUPPORTED_LANGS.map((locale) => copy(locale).pageTitle)).size).toBe(6);
    expect(new Set(SUPPORTED_LANGS.map((locale) => copy(locale).pageDescription)).size).toBe(6);
    expect(JSON.stringify(copy("pt"))).not.toMatch(/\bvocê\b|\bseu\b|\bsua\b|\bseus\b|\bsuas\b/iu);
  });
});
