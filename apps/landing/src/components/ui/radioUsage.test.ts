import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../../", import.meta.url));
const COMPONENT = "components/ui/radioGroup.tsx";

function reactSourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return reactSourceFiles(path);
    return /\.(tsx|jsx)$/.test(entry.name) && !/\.test\./.test(entry.name) ? [path] : [];
  });
}

function rawRadios(source: string): number[] {
  return [...source.matchAll(/<input(?=[\s/>])/g)].flatMap((match) => {
    const rest = source.slice(match.index);
    const end = Math.min(...[rest.indexOf("/>"), rest.indexOf("<", 1)].filter((index) => index >= 0), rest.length);
    const tag = rest.slice(0, end);
    if (!/\stype=(?:"radio"|'radio'|\{\s*["']radio["']\s*\})/i.test(tag)) return [];
    return [source.slice(0, match.index).split("\n").length];
  });
}

describe("radio groups", () => {
  it("render through the shared RadioGroup / RadioInput primitives, never a raw <input type=\"radio\"> in React components", () => {
    const files = reactSourceFiles(SRC).map((file) => relative(SRC, file).split(sep).join("/"));
    const offenders = files
      .filter((file) => file !== COMPONENT)
      .flatMap((file) => rawRadios(readFileSync(join(SRC, file), "utf8")).map((line) => `${file}:${line}`));

    expect(files).toContain(COMPONENT);
    expect(offenders).toEqual([]);
  });
});
