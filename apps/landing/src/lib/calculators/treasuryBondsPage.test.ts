import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getToolStaticPaths } from "../pageStaticPaths";
import { SUPPORTED_LANGS, toLocalizedPath } from "../routes";
import { buildToolsHub } from "../toolsCatalog";

const slugs = {
  en: "treasury-bond-yield-calculator", pt: "simulador-obrigacoes-tesouro",
  es: "calculadora-bonos-tesoro-portugal", fr: "calculateur-obligations-tresor-portugal",
  de: "staatsanleihen-portugal-rechner", it: "calcolatore-titoli-stato-portogallo",
};
const copy = (locale: string, base = "src") => JSON.parse(readFileSync(new URL(`../../../${base}/locales/${locale}/common.json`, import.meta.url), "utf8")).tools.treasuryBonds;
function shape(value: unknown): unknown {
  if (typeof value === "string") return value.match(/\{\{\w+\}\}/g)?.sort() ?? [];
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, child]) => [key, shape(child)]));
}
describe("Treasury tool discovery", () => {
  it.each(SUPPORTED_LANGS)("publishes the localized route and complete copy in %s", (locale) => {
    const href = `/${locale}/tools/${slugs[locale]}`;
    expect(toLocalizedPath("toolTreasuryBonds", locale)).toBe(href);
    expect(getToolStaticPaths(locale)).toContainEqual(expect.objectContaining({ params: { tool: slugs[locale] }, props: expect.objectContaining({ routeId: "toolTreasuryBonds" }) }));
    expect(buildToolsHub(locale).flatMap((group) => group.tools)).toContainEqual(expect.objectContaining({ routeId: "toolTreasuryBonds", href }));
    expect(shape(copy(locale))).toEqual(shape(copy("en")));
    expect(copy(locale, "public")).toEqual(copy(locale));
    expect(copy(locale).guide.example).toContain("{{yield}}");
  });
});
