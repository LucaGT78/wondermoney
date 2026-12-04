import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { MONTHLY_FIXTURE_PATH, readMonthlyFixture } from "../../tests/contentMarkdown";
import { CONTENT_DIRECTORIES, isOfficialSourceUrl, MONTHLY_SECTIONS, MONTHLY_STATUSES, monthlySchema } from "./schemas";

type Frontmatter = Record<string, unknown>;
type Item = Record<string, unknown>;

const fixture = () => structuredClone(readMonthlyFixture().frontmatter);
const items = (frontmatter: Frontmatter) => frontmatter.items as Item[];

/** The fixture with its first item changed by `edit`. */
function withFirstItem(edit: (item: Item) => void): Frontmatter {
  const frontmatter = fixture();
  edit(items(frontmatter)[0]);
  return frontmatter;
}

/** The paths of the issues a frontmatter fails with, as `items.0.source`. */
function failures(frontmatter: unknown): string[] {
  const result = monthlySchema.safeParse(frontmatter);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join("."));
}

describe("monthly edition schema", () => {
  it("accepts the fixture edition", () => {
    const result = monthlySchema.safeParse(fixture());
    expect(result.success ? [] : result.error.issues).toEqual([]);
    const data = monthlySchema.parse(fixture());
    expect(data.topicKey).toBe("2099-01");
    expect(data.essentials).toEqual(["escaloes-irs", "salario-minimo", "rendas"]);
    expect(data.items[0].effectiveDate).toEqual(new Date("2099-01-01T00:00:00Z"));
  });

  it("uses every section and status in the fixture, so the rendering test sees them all", () => {
    const data = monthlySchema.parse(fixture());
    expect(new Set(data.items.map((item) => item.section))).toEqual(new Set(MONTHLY_SECTIONS));
    expect(new Set(data.items.map((item) => item.status))).toEqual(new Set(MONTHLY_STATUSES));
  });

  it("still accepts an indicator edition with none of the new fields", () => {
    expect(failures({ title: "Euribor", year: 2026, month: 11, whoShouldCare: ["Quem tem crédito à habitação"] })).toEqual([]);
  });

  it("fails an item without an official source", () => {
    expect(failures(withFirstItem((item) => delete item.source))).toEqual(["items.0.source"]);
  });

  it("fails an item without an effective date", () => {
    expect(failures(withFirstItem((item) => delete item.effectiveDate))).toEqual(["items.0.effectiveDate"]);
  });

  it("fails an unknown status", () => {
    expect(failures(withFirstItem((item) => (item.status = "em-vigor")))).toEqual(["items.0.status"]);
  });

  it("fails an unknown section", () => {
    expect(failures(withFirstItem((item) => (item.section = "impostos")))).toEqual(["items.0.section"]);
  });

  it("fails a related calculator that names no tool", () => {
    expect(failures(withFirstItem((item) => (item.relatedCalculator = "simulador-de-nada")))).toEqual(["items.0.relatedCalculator"]);
    const upcoming = fixture();
    (upcoming.upcoming as Item[])[0].relatedCalculator = "simulador-de-nada";
    expect(failures(upcoming)).toEqual(["upcoming.0.relatedCalculator"]);
  });

  it("accepts a tool by route id or by its slug", () => {
    expect(failures(withFirstItem((item) => (item.relatedCalculator = "simulador-irs-anual")))).toEqual([]);
    expect(failures(withFirstItem((item) => (item.relatedCalculator = "fire")))).toEqual([]);
  });

  it("fails a source that is not on an official publisher, or not https", () => {
    const thirdParty = withFirstItem((item) => (item.source = { title: "Simulador", url: "https://example.com/irs" }));
    expect(failures(thirdParty)).toEqual(["items.0.source.url"]);
    const plain = withFirstItem((item) => (item.source = { title: "DR", url: "http://diariodarepublica.pt/dr/detalhe/lei/1-2027" }));
    expect(failures(plain)).toEqual(["items.0.source.url"]);
    const untitled = withFirstItem((item) => (item.source = { url: "https://diariodarepublica.pt/dr/detalhe/lei/1-2027" }));
    expect(failures(untitled)).toEqual(["items.0.source.title"]);
  });

  it("matches official hosts and their subdomains only", () => {
    expect(isOfficialSourceUrl("https://info.portaldasfinancas.gov.pt/pt/x")).toBe(true);
    expect(isOfficialSourceUrl("https://www.ecb.europa.eu/press")).toBe(true);
    expect(isOfficialSourceUrl("https://diariodarepublica.pt/dr/detalhe/lei/1-2027")).toBe(true);
    expect(isOfficialSourceUrl("https://notgov.pt/")).toBe(false);
    expect(isOfficialSourceUrl("https://diariodarepublica.pt.example.com/")).toBe(false);
    expect(isOfficialSourceUrl("not a url")).toBe(false);
  });

  it("fails a before value without an after value", () => {
    expect(failures(withFirstItem((item) => delete item.after))).toEqual(["items.0.after"]);
  });

  it("fails duplicate item ids", () => {
    const frontmatter = fixture();
    items(frontmatter)[1].id = items(frontmatter)[0].id;
    expect(failures(frontmatter)).toContain("items.1.id");
  });

  it("needs 3 to 5 essentials that name the edition's items", () => {
    const missing = fixture();
    delete missing.essentials;
    expect(failures(missing)).toEqual(["essentials"]);

    const tooFew = fixture();
    tooFew.essentials = ["escaloes-irs", "rendas"];
    expect(failures(tooFew)).toEqual(["essentials"]);

    const tooMany = fixture();
    tooMany.essentials = items(tooMany).slice(0, 6).map((item) => item.id);
    expect(failures(tooMany)).toEqual(["essentials"]);

    const unknown = fixture();
    unknown.essentials = ["escaloes-irs", "rendas", "nada"];
    expect(failures(unknown)).toEqual(["essentials.2"]);

    const repeated = fixture();
    repeated.essentials = ["escaloes-irs", "rendas", "rendas"];
    expect(failures(repeated)).toEqual(["essentials.2"]);
  });

  it("asks for every item as an essential when the edition has fewer than three", () => {
    const small = fixture();
    small.items = items(small).slice(0, 2);
    small.essentials = ["escaloes-irs", "salario-minimo"];
    expect(failures(small)).toEqual([]);
  });

  it("keeps the fixture out of the published collection", () => {
    const collection = fileURLToPath(new URL(`./${CONTENT_DIRECTORIES.monthly}/`, import.meta.url));
    const pages = fileURLToPath(new URL("../pages/", import.meta.url));
    const fixturePath = MONTHLY_FIXTURE_PATH;
    expect(relative(collection, fixturePath).startsWith("..")).toBe(true);
    expect(relative(pages, fixturePath).startsWith("..")).toBe(true);
  });
});
