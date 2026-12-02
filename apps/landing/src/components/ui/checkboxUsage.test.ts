import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../../", import.meta.url));
const COMPONENT = "components/ui/checkbox.tsx";

function reactSourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return reactSourceFiles(path);
    return /\.(tsx|jsx)$/.test(entry.name) && !/\.test\./.test(entry.name) ? [path] : [];
  });
}

function rawCheckboxes(source: string): number[] {
  return [...source.matchAll(/<input(?=[\s/>])/g)].flatMap((match) => {
    const rest = source.slice(match.index);
    const end = Math.min(...[rest.indexOf("/>"), rest.indexOf("<", 1)].filter((index) => index >= 0), rest.length);
    const tag = rest.slice(0, end);
    if (!/\stype=(?:"checkbox"|'checkbox'|\{\s*["']checkbox["']\s*\})/i.test(tag)) return [];
    return [source.slice(0, match.index).split("\n").length];
  });
}

describe("checkboxes", () => {
  it("render through the shared Checkbox primitives, never a raw <input type=\"checkbox\"> in React components", () => {
    const files = reactSourceFiles(SRC).map((file) => relative(SRC, file).split(sep).join("/"));
    const offenders = files
      .filter((file) => file !== COMPONENT)
      .flatMap((file) => rawCheckboxes(readFileSync(join(SRC, file), "utf8")).map((line) => `${file}:${line}`));

    expect(files).toContain(COMPONENT);
    expect(offenders).toEqual([]);
  });
});
