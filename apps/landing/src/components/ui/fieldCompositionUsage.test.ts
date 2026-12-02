import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../../", import.meta.url));
const DATE_FIELD_COMPONENT = "components/ui/dateField.tsx";

function reactSourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return reactSourceFiles(path);
    return /\.(tsx|jsx)$/.test(entry.name) && !/\.test\./.test(entry.name) ? [path] : [];
  });
}

function rawDateInputComponents(source: string): number[] {
  return [...source.matchAll(/<Input(?=[\s/>])/g)].flatMap((match) => {
    const rest = source.slice(match.index);
    const end = Math.min(...[rest.indexOf("/>"), rest.indexOf("<", 1)].filter((index) => index >= 0), rest.length);
    const tag = rest.slice(0, end);
    if (!/\stype=(?:"date"|'date'|\{\s*["']date["']\s*\})/i.test(tag)) return [];
    return [source.slice(0, match.index).split("\n").length];
  });
}

describe("composed form fields", () => {
  const files = reactSourceFiles(SRC).map((file) => relative(SRC, file).split(sep).join("/"));

  it("never re-declares local SelectField, DateField or ChoiceGroup helpers outside components/ui", () => {
    const offenders = files
      .filter((file) => !file.startsWith("components/ui/"))
      .flatMap((file) => {
        const source = readFileSync(join(SRC, file), "utf8");
        return [...source.matchAll(/\bfunction\s+(SelectField|DateField|ChoiceGroup)\b/g)].map(
          (match) => `${file}:${source.slice(0, match.index).split("\n").length} ${match[1]}`,
        );
      });

    expect(offenders).toEqual([]);
  });

  it("renders date fields through DateField rather than raw <Input type=\"date\">", () => {
    const offenders = files
      .filter((file) => file !== DATE_FIELD_COMPONENT)
      .flatMap((file) =>
        rawDateInputComponents(readFileSync(join(SRC, file), "utf8")).map((line) => `${file}:${line}`),
      );

    expect(files).toContain(DATE_FIELD_COMPONENT);
    expect(offenders).toEqual([]);
  });
});
