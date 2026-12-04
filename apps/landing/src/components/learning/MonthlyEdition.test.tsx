// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MONTHLY_FIXTURE_ID, readMonthlyFixture } from "../../../tests/contentMarkdown";
import { isOfficialSourceUrl, monthlySchema } from "@/content/schemas";
import { buildMonthlyItems } from "@/lib/contentEntries";
import { buildMonthlyEditionView } from "@/lib/monthlyEdition";
import { toLocalizedPath } from "@/lib/routes";
import { getTranslations } from "@/lib/translations";
import { MonthlyEditionSections, MonthlyEssentials } from "./MonthlyEdition";

const t = getTranslations("pt");
const [edition] = buildMonthlyItems([{ id: MONTHLY_FIXTURE_ID, data: monthlySchema.parse(readMonthlyFixture().frontmatter) }]);
const view = buildMonthlyEditionView(edition, "pt", t);

/** Server-rendered markup, as Astro prints a React component without a `client:` directive. */
const render = (element: React.ReactElement) => new DOMParser().parseFromString(renderToStaticMarkup(element), "text/html");
const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, " ").trim() ?? "";

describe("monthly edition page parts (fixture edition)", () => {
  const page = render(<MonthlyEditionSections view={view} locale="pt" numbered />);
  const card = (id: string) => page.querySelector(`[data-monthly-item="${id}"]`);

  it("shows the fixed sections in order, then the pending block and the upcoming dates, numbered", () => {
    const headings = [...page.querySelectorAll("h2")];
    expect(headings.map((heading) => text(heading.querySelector('[aria-hidden="true"]')))).toEqual(["01", "02", "03", "04", "05", "06", "07", "08"]);
    expect(headings.map((heading) => `${text(heading.querySelector('[aria-hidden="true"]'))} ${text(heading.lastElementChild)}`)).toEqual([
      "01 Impostos",
      "02 Salários e pensões",
      "03 Casa e juros",
      "04 Poupança",
      "05 Energia",
      "06 Prazos",
      "07 Ainda por publicar",
      "08 Próximas datas",
    ]);
  });

  it("files approved changes and proposals under the pending block, not their section", () => {
    const blockItems = (kind: string) =>
      [...page.querySelectorAll(`[data-monthly-block="${kind}"]`)].flatMap((block) =>
        [...block.querySelectorAll("[data-monthly-item]")].map((item) => item.getAttribute("data-monthly-item")),
      );
    expect(blockItems("pending")).toEqual(["iuc", "deducao-rendas"]);
    expect(blockItems("section")).toEqual([
      "escaloes-irs",
      "salario-minimo",
      "pensoes",
      "rendas",
      "certificados",
      "tarifas-eletricidade",
      "agregado-familiar",
    ]);
    // A pending card names its section, since it sits outside it.
    expect(text(card("iuc"))).toContain("Impostos");
  });

  it("draws a card with the change, old and new values, effective date, status, source and tool", () => {
    const minimumWage = card("salario-minimo");
    expect(text(minimumWage?.querySelector("h3"))).toBe("O salário mínimo nacional sobe");
    expect(text(minimumWage?.querySelector("[data-monthly-values]"))).toBe("Antes: 1 000 € Depois: 1 050 €");
    expect(minimumWage?.querySelector("time")?.getAttribute("datetime")).toBe("2099-01-01");
    expect(text(minimumWage?.querySelector("time"))).toBe("1 de janeiro de 2099");
    expect(text(minimumWage?.querySelector("[data-status]"))).toBe("Em vigor");

    const source = minimumWage?.querySelector<HTMLAnchorElement>("a[data-monthly-source]");
    expect(source?.getAttribute("href")).toBe("https://diariodarepublica.pt/dr/detalhe/decreto-lei/99-2098-000001");
    expect(text(source)).toBe("Fonte: Decreto-Lei n.º 99/2098");
    expect(source?.getAttribute("target")).toBe("_blank");
    expect(source?.getAttribute("rel")).toBe("noopener noreferrer");

    const tool = minimumWage?.querySelector<HTMLAnchorElement>("a[data-monthly-tool]");
    expect(tool?.getAttribute("href")).toBe(toLocalizedPath("toolNetSalary", "pt"));
    expect(text(tool)).toBe(`Calculadora: ${t("tools.netSalary.shortName")}`);
  });

  it("labels each status with its chip", () => {
    const chip = (id: string) => text(card(id)?.querySelector("[data-status]"));
    expect(chip("tarifas-eletricidade")).toBe("Publicado");
    expect(chip("iuc")).toBe("Aprovado");
    expect(chip("deducao-rendas")).toBe("Proposta");
  });

  it("shows only the new value when there is no old one, and no tool link when none is named", () => {
    expect(text(card("pensoes")?.querySelector("[data-monthly-values]"))).toBe("+2,5 %");
    expect(card("agregado-familiar")?.querySelector("[data-monthly-values]")).toBeNull();
  });

  it("sets figures in the financial face and words in the body face", () => {
    const [before, after] = [...(card("iuc")?.querySelectorAll("[data-monthly-values] > span") ?? [])];
    expect(text(before)).toBe("Antes: Sem teto");
    expect(before.className).toContain("font-sans");
    expect(after.className).toContain("font-mono");
    expect(card("agregado-familiar")?.querySelector("a[data-monthly-tool]")).toBeNull();
  });

  it("lists the upcoming dates by date, each with its source", () => {
    const rows = [...page.querySelectorAll('[data-monthly-block="upcoming"] li')];
    expect(rows.map((row) => row.querySelector("time")?.getAttribute("datetime"))).toEqual(["2099-01-29", "2099-02-15"]);
    expect(rows.every((row) => row.querySelector("a[data-monthly-source]"))).toBe(true);
    expect(rows[0].querySelector("a[data-monthly-tool]")?.getAttribute("href")).toBe(toLocalizedPath("toolEuribor", "pt"));
  });

  it("links out to official publishers only", () => {
    const external = [...page.querySelectorAll("a")].map((link) => link.getAttribute("href") ?? "").filter((href) => !href.startsWith("/"));
    expect(external.length).toBeGreaterThan(0);
    expect(external.filter((href) => !isOfficialSourceUrl(href))).toEqual([]);
  });
});

describe("monthly essentials box", () => {
  it("lists the chosen changes in order, each linking its card", () => {
    const box = render(<MonthlyEssentials view={view} locale="pt" />);
    expect(text(box.querySelector("h2"))).toBe("O essencial");
    const rows = [...box.querySelectorAll("li")];
    expect(rows.map((row) => row.querySelector("a")?.getAttribute("href"))).toEqual(["#escaloes-irs", "#salario-minimo", "#rendas"]);
    expect(text(rows[1].querySelector("[data-status]"))).toBe("Em vigor");
    expect(text(rows[1].querySelector("[data-monthly-values]"))).toBe("1 050 €");
  });

  it("points at the edition's page from the hub", () => {
    const href = "/pt/learn/monthly/edicao-de-exemplo";
    const box = render(<MonthlyEssentials view={view} locale="pt" editionHref={href} headingLevel={3} />);
    expect(text(box.querySelector("h3"))).toBe("O essencial");
    expect(box.querySelector("li a")?.getAttribute("href")).toBe(`${href}#escaloes-irs`);
  });

  it("renders nothing for an edition without essentials", () => {
    const empty = buildMonthlyEditionView({ ...edition, essentials: undefined, items: [], upcoming: [] }, "pt", t);
    expect(renderToStaticMarkup(<MonthlyEssentials view={empty} locale="pt" />)).toBe("");
    expect(empty.blocks).toEqual([]);
  });
});
