import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getToolStaticPaths } from "../pageStaticPaths";
import { SUPPORTED_LANGS, resolveToolRouteIdFromLegacy, toLocalizedPath, type Lang } from "../routes";
import { buildToolsHub } from "../toolsCatalog";
import { filterSearchItems } from "../contentSearch";
import { buildToolsHubSearchItems } from "../toolsSearch";
import { getTranslations } from "../translations";

const slugs = {
  pt: "carro-eletrico-ou-combustivel",
  en: "electric-vs-fuel-car-costs",
  es: "coche-electrico-o-combustible",
  fr: "voiture-electrique-ou-thermique",
  de: "elektroauto-oder-verbrenner-kosten",
  it: "auto-elettrica-o-carburante",
} satisfies Record<Lang, string>;

function localeCopy(lang: Lang, base: "src" | "public") {
  const file = new URL(`../../../${base}/locales/${lang}/common.json`, import.meta.url);
  return JSON.parse(readFileSync(file, "utf8")).tools.electricVsFuel;
}

function copyShape(value: unknown): unknown {
  if (typeof value === "string") return value.match(/\{\{\w+\}\}/g)?.sort() ?? [];
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, entry]) => [key, copyShape(entry)]),
  );
}

describe("localized electric versus fuel tool page", () => {
  it.each(SUPPORTED_LANGS)("prerenders and links to the calculator in %s", (lang) => {
    const href = `/${lang}/tools/${slugs[lang]}`;
    expect(toLocalizedPath("toolElectricVsFuel", lang)).toBe(href);
    const paths = getToolStaticPaths(lang).filter((entry) => entry.props.routeId === "toolElectricVsFuel");
    expect(paths).toHaveLength(1);
    expect(paths[0].params.tool).toBe(slugs[lang]);
    expect(resolveToolRouteIdFromLegacy(slugs[lang], lang)).toBe("toolElectricVsFuel");
    expect(buildToolsHub(lang).flatMap((group) => group.tools)).toContainEqual(
      expect.objectContaining({ routeId: "toolElectricVsFuel", href }),
    );
  });

  it.each(SUPPORTED_LANGS)("has the same translation keys, placeholders and public mirror in %s", (lang) => {
    const copy = localeCopy(lang, "src");
    expect(copyShape(copy)).toEqual(copyShape(localeCopy("en", "src")));
    expect(localeCopy(lang, "public")).toEqual(copy);
  });

  it.each([
    ["pt", "carregamento em casa"], ["en", "home charging"], ["es", "carga domestica"],
    ["fr", "recharge a domicile"], ["de", "Ladeverluste"], ["it", "ricarica domestica"],
  ] as const)("finds the comparison by a familiar charging term in %s", (lang, query) => {
    const matches = filterSearchItems(buildToolsHubSearchItems(lang, getTranslations(lang)), query);
    expect(matches).toContainEqual(expect.objectContaining({ href: toLocalizedPath("toolElectricVsFuel", lang) }));
  });

  it("has distinct titles and descriptions", () => {
    const copies = SUPPORTED_LANGS.map((lang) => localeCopy(lang, "src"));
    expect(new Set(copies.map((copy) => copy.pageTitle)).size).toBe(SUPPORTED_LANGS.length);
    expect(new Set(copies.map((copy) => copy.pageDescription)).size).toBe(SUPPORTED_LANGS.length);
  });
});
