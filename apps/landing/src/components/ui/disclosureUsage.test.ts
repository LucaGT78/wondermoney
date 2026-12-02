import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../../", import.meta.url));
const COMPONENT = "components/ui/disclosure.tsx";

function reactSourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return reactSourceFiles(path);
    return /\.(tsx|jsx)$/.test(entry.name) && !/\.test\./.test(entry.name) ? [path] : [];
  });
}

describe("disclosures", () => {
  it("render through the shared Disclosure primitive, never a raw <details> in React components", () => {
    const files = reactSourceFiles(SRC).map((file) => relative(SRC, file).split(sep).join("/"));
    const offenders = files
      .filter((file) => file !== COMPONENT)
      .flatMap((file) => {
        const source = readFileSync(join(SRC, file), "utf8");
        return [...source.matchAll(/<details(?=[\s>])/g)].map(
          (match) => `${file}:${source.slice(0, match.index).split("\n").length}`,
        );
      });

    expect(files).toContain(COMPONENT);
    expect(offenders).toEqual([]);
  });
});
