import { describe, expect, it } from "vitest";
import { MONTHLY_FIXTURE_ID, readMonthlyFixture } from "../../tests/contentMarkdown";
import { monthlySchema, type MonthlyData } from "@/content/schemas";
import { buildMonthlyItems } from "./contentEntries";
import { buildMonthlyEditionView, formatMonthlyDay, monthlyEditionOutline } from "./monthlyEdition";
import { getTranslations } from "./translations";

const t = getTranslations("pt");
const data = (): MonthlyData => monthlySchema.parse(readMonthlyFixture().frontmatter);
const build = (value: MonthlyData, id = MONTHLY_FIXTURE_ID) => buildMonthlyItems([{ id, data: value }])[0];

describe("buildMonthlyItems on an edition", () => {
  it("prints the dates as days and lists the upcoming ones by date", () => {
    const edition = build(data());
    expect(edition.items[0].effectiveDate).toBe("2099-01-01");
    expect(edition.upcoming.map((date) => date.date)).toEqual(["2099-01-29", "2099-02-15"]);
    expect(edition.topicKey).toBe("2099-01");
  });

  it("fails on a tool named by another locale's slug", () => {
    const value = data();
    value.items[0].relatedCalculator = "portugal-net-salary-calculator";
    expect(() => build(value)).toThrow('monthly/pt/edicao-de-exemplo names the calculator "portugal-net-salary-calculator"');
    expect(() => build(value, "en/sample-edition")).not.toThrow();
  });
});

describe("buildMonthlyEditionView", () => {
  it("leaves out empty sections and blocks", () => {
    const value = data();
    value.items = value.items.filter((item) => item.section === "pay");
    value.essentials = value.items.map((item) => item.id);
    value.upcoming = [];
    const view = buildMonthlyEditionView(build(value), "pt", t);
    expect(monthlyEditionOutline(view)).toEqual([{ id: "salarios-e-pensoes", title: "Salários e pensões" }]);
  });

  it("fails on an item id that is also a heading's anchor", () => {
    const value = data();
    value.items[0].id = "impostos";
    value.essentials = ["impostos", "salario-minimo", "rendas"];
    expect(() => buildMonthlyEditionView(build(value), "pt", t)).toThrow('the item id "impostos" is also a heading');
  });

  it("formats a day in the page's language without slipping a day", () => {
    expect(formatMonthlyDay("2027-01-01", "pt")).toBe("1 de janeiro de 2027");
    expect(formatMonthlyDay("2027-12-31", "en")).toBe("31 December 2027");
  });
});
