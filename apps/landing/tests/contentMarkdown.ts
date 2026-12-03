import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseDocument } from "yaml";

/** A Markdown file's frontmatter, parsed as Astro's loader parses it (@astrojs/internal-helpers/yaml), and its body. */
export function parseMarkdown(source: string, file: string): { frontmatter: unknown; body: string } {
  const match = /^---\n([\s\S]*?\n)---\n?([\s\S]*)$/.exec(source);
  if (!match) throw new Error(`${file} does not start with --- frontmatter ---`);
  const document = parseDocument(match[1], { customTags: ["timestamp"], merge: true, schema: "core" });
  if (document.errors.length > 0) throw new Error(`${file}: ${document.errors[0].message}`);
  return { frontmatter: document.toJS(), body: match[2].trim() };
}

/**
 * The fixture monthly edition, `tests/fixtures/monthly/pt/edicao-de-exemplo.md`. It lives outside
 * `src/content/monthly/`, so the collection never publishes it. A path, not a URL: under jsdom
 * the global URL is not one `fs` accepts.
 */
export const MONTHLY_FIXTURE_PATH = join(dirname(fileURLToPath(import.meta.url)), "fixtures/monthly/pt/edicao-de-exemplo.md");
export const MONTHLY_FIXTURE_ID = "pt/edicao-de-exemplo";

export function readMonthlyFixture(): { frontmatter: Record<string, unknown>; body: string } {
  const { frontmatter, body } = parseMarkdown(readFileSync(MONTHLY_FIXTURE_PATH, "utf8"), "edicao-de-exemplo.md");
  return { frontmatter: frontmatter as Record<string, unknown>, body };
}
