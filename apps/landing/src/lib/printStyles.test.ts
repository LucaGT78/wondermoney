import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), "utf8");
const css = read("styles/globals.css").replace(/\/\*[\s\S]*?\*\//g, "");

/** The body of the stylesheet's `@media print` block, by matching its braces. */
function printBlock(source: string): string {
  const start = source.indexOf("@media print");
  if (start < 0) throw new Error("no @media print block");
  const open = source.indexOf("{", start);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") depth -= 1;
    if (depth === 0) return source.slice(open + 1, index);
  }
  throw new Error("unclosed @media print block");
}

/** Every selector of the block mapped to its declarations, one entry per selector of a list. */
function rules(block: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const [, selectors, body] of block.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    for (const selector of selectors.split(",")) {
      const key = selector.trim().replace(/\s+/g, " ");
      map.set(key, `${map.get(key) ?? ""}${body.replace(/\s+/g, " ").trim()}`);
    }
  }
  return map;
}

const print = rules(printBlock(css));
const hides = (selector: string) => print.get(selector)?.includes("display: none !important") ?? false;

/** The regions a calculator page leaves off paper, and the component that marks each one. */
const HIDDEN_REGIONS = [
  ["[data-site-header]", "components/shared/Header.tsx", "data-site-header"],
  ["[data-site-footer]", "components/shared/Footer.tsx", "data-site-footer"],
  ["#guide", "components/pages/ToolDetailPage.astro", 'id="guide"'],
  ["[data-result-cta]", "components/shared/CTABanner.tsx", "data-result-cta"],
  ["[data-cta-banner]", "components/shared/CTABanner.tsx", "data-cta-banner"],
  ["[data-related-content]", "components/pages/ToolDetailPage.astro", "data-related-content"],
  ["[data-analytics-panel]", "components/shared/AnalyticsSettings.tsx", "data-analytics-panel"],
  // The block after the article (the CTA and the related cards), padding and all.
  ["[data-tool-after]", "components/pages/ToolDetailPage.astro", "data-tool-after"],
] as const;

describe("calculator print styles", () => {
  it("prints on A4 with the page margins set by @page", () => {
    const page = css.match(/@page\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(page).toMatch(/size:\s*A4/);
    expect(page).toMatch(/margin:\s*\d+mm/);
  });

  it.each(HIDDEN_REGIONS)("hides %s on a calculator page, a hook its component carries", (selector, file, hook) => {
    expect(hides(`body:has(.tool-calculator) ${selector}`)).toBe(true);
    expect(read(file)).toContain(hook);
  });

  it("drops the room kept for the sticky mobile bar, so a full page never spills onto a blank one", () => {
    expect(read("layouts/Layout.astro")).toContain("data-page-body");
    expect(print.get("[data-page-body]")).toContain("padding-bottom: 0 !important");
  });

  it("keeps the hero's title on a calculator page and hides the rest of the hero", () => {
    const hero = read("components/shared/ArticleHero.astro");
    expect(hero).toContain("data-article-hero");
    expect(hero).toMatch(/<h1\s+data-article-title/);
    // Everything in the hero that is neither the title nor holds it: breadcrumb, dek, chips, figure.
    expect(
      hides("body:has(.tool-calculator) [data-article-hero] :not([data-article-title]):not(:has([data-article-title]))"),
    ).toBe(true);
    expect(hides("body:has(.tool-calculator) [data-article-hero]")).toBe(false);
    expect(hides("body:has(.tool-calculator) [data-article-title]")).toBe(false);
    expect(print.get("body:has(.tool-calculator) [data-article-title]")).toContain("font-size");
  });

  it("prints a calculator's summary alone when it has one", () => {
    // The summary carries the title, so the hero goes whole.
    expect(hides("body:has(.print-summary) [data-article-hero]")).toBe(true);
    expect(hides(".calculator-layout:has(> .print-summary) > :not(.print-summary)")).toBe(true);
    // What a calculator renders after its panels, such as the mortgage's yearly schedule.
    expect(hides(".calculator-layout:has(> .print-summary) ~ *")).toBe(true);
    expect(hides("body:has(.print-summary) [data-tool-disclaimer]")).toBe(true);
    expect(read("components/pages/ToolDetailPage.astro")).toContain("data-tool-disclaimer");
    expect(print.get(".print-summary")).toContain("display: block !important");
    expect(print.get(".print-summary-row")).toContain("break-inside: avoid");
  });

  it("keeps the results and next steps of a calculator without a summary on paper", () => {
    expect(print.get(".calculator-result")).toContain("display: block !important");
    expect(print.get(".calculator-next-steps")).toContain("display: block !important");
    expect(print.get(".next-step-print-url")).toContain("display: block !important");
    expect(hides("body:has(.tool-calculator) .calculator-layout")).toBe(false);
    expect(hides("body:has(.tool-calculator) [data-tool-disclaimer]")).toBe(false);
  });
});
