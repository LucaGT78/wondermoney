// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { SUPPORTED_LANGS } from "@/lib/i18nLocale";
import { buildToolsHubSearchItems } from "@/lib/toolsSearch";
import { trackToolsHubClicks } from "@/lib/toolsHubTracking";
import { getTranslations } from "@/lib/translations";
import * as gtm from "@/lib/gtm";
import ContentSearch from "./ContentSearch";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const items = [{ title: "Emergency fund", href: "/en/learn/emergency-fund" }];

describe("ContentSearch", () => {
  it.each(SUPPORTED_LANGS)("names the field and search landmark in %s, apart from its placeholder", (locale) => {
    // Given
    const t = getTranslations(locale);
    render(<ContentSearch locale={locale} items={items} />);

    // When
    const landmark = screen.getByRole("search", { name: t("global.search.label") });
    const field = within(landmark).getByRole("searchbox", { name: t("global.search.label") });

    // Then the name is a translated string of its own, not the missing key or the placeholder
    expect(t("global.search.label")).not.toBe("global.search.label");
    expect(field.getAttribute("placeholder")).toBe(t("global.search.placeholder"));
    expect(screen.queryByRole("list")).toBeNull();
  });

  it.each(SUPPORTED_LANGS)("takes the hub's own name in %s, saying what the field searches", (locale) => {
    // Given the learn, glossary and tools hubs' labels
    const t = getTranslations(locale);
    for (const hub of ["learn", "glossary", "tools"] as const) {
      const label = t(`${hub}.hub.searchLabel`);
      expect(label).not.toBe(`${hub}.hub.searchLabel`);

      // When
      render(
        <ContentSearch
          locale={locale}
          items={items}
          label={label}
          placeholder={t(`${hub}.hub.searchPlaceholder`)}
        />,
      );

      // Then
      expect(screen.getByRole("searchbox", { name: label })).toBeTruthy();
      cleanup();
    }
  });

  it("is given its hub's name by the learn, glossary and tools hub pages", () => {
    for (const [page, hub] of [
      ["LearnHubPage", "learn"],
      ["GlossaryHubPage", "glossary"],
      ["ToolsHubPage", "tools"],
    ] as const) {
      const source = readFileSync(join(import.meta.dirname, `../pages/${page}.astro`), "utf8");
      expect(source).toContain(`label={t("${hub}.hub.searchLabel")}`);
    }
  });

  it("matches tools by title, description, group name and familiar aliases without accents, and announces result counts", () => {
    const t = getTranslations("pt");
    const toolItems = buildToolsHubSearchItems("pt", t);

    render(
      <ContentSearch
        locale="pt"
        items={toolItems}
        label={t("tools.hub.searchLabel")}
        placeholder={t("tools.hub.searchPlaceholder")}
      />,
    );

    const field = screen.getByRole("searchbox", { name: t("tools.hub.searchLabel") });
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("");

    // Familiar alias: IRS Jovem
    fireEvent.change(field, { target: { value: "IRS Jovem" } });
    const resultsList = screen.getByRole("list", { name: t("global.search.resultsLabel") });
    const links = within(resultsList).getAllByRole("link");
    expect(links).toHaveLength(3);
    expect(status.textContent).toBe(t("global.search.resultsCount", { count: 3 }));

    // Familiar alias: TAEG
    fireEvent.change(field, { target: { value: "TAEG" } });
    expect(within(screen.getByRole("list")).getAllByRole("link").length).toBeGreaterThanOrEqual(3);

    // Accent-insensitive title match -> single result announcement
    fireEvent.change(field, { target: { value: "Simulador de IMI" } });
    expect(within(screen.getByRole("list")).getAllByRole("link")).toHaveLength(1);
    expect(status.textContent).toBe(t("global.search.resultsCountOne"));

    // No results announcement
    fireEvent.change(field, { target: { value: "termo-inexistente-xyz" } });
    expect(screen.queryByRole("list")).toBeNull();
    expect(status.textContent).toBe(t("global.search.noResults"));
  });

  it("supports keyboard navigation across results and Escape / Clear button focus recovery", () => {
    const t = getTranslations("pt");
    const toolItems = buildToolsHubSearchItems("pt", t);

    render(
      <ContentSearch
        locale="pt"
        items={toolItems}
        label={t("tools.hub.searchLabel")}
        placeholder={t("tools.hub.searchPlaceholder")}
      />,
    );

    const field = screen.getByRole("searchbox", { name: t("tools.hub.searchLabel") });
    expect(screen.queryByRole("button", { name: t("global.search.clearLabel") })).toBeNull();

    // Type query
    fireEvent.change(field, { target: { value: "IRS Jovem" } });
    const links = within(screen.getByRole("list")).getAllByRole("link");
    expect(links).toHaveLength(3);

    // ArrowDown from searchbox moves focus to the first matching result
    fireEvent.keyDown(field, { key: "ArrowDown" });
    expect(document.activeElement).toBe(links[0]);

    // ArrowDown steps forward and wraps
    fireEvent.keyDown(links[0], { key: "ArrowDown" });
    expect(document.activeElement).toBe(links[1]);
    fireEvent.keyDown(links[1], { key: "End" });
    expect(document.activeElement).toBe(links[2]);
    fireEvent.keyDown(links[2], { key: "Home" });
    expect(document.activeElement).toBe(links[0]);

    // ArrowUp on first result returns focus to the searchbox
    fireEvent.keyDown(links[0], { key: "ArrowUp" });
    expect(document.activeElement).toBe(field);

    // Enter from searchbox focuses the top result
    fireEvent.keyDown(field, { key: "Enter" });
    expect(document.activeElement).toBe(links[0]);

    // Escape from a result clears the query and returns focus to the searchbox
    fireEvent.keyDown(links[0], { key: "Escape" });
    expect((field as HTMLInputElement).value).toBe("");
    expect(document.activeElement).toBe(field);
    expect(screen.queryByRole("list")).toBeNull();

    // Clear button clears the query and returns focus to the searchbox, with a 44px mobile tap target
    fireEvent.change(field, { target: { value: "TAEG" } });
    const clearButton = screen.getByRole("button", { name: t("global.search.clearLabel") });
    expect(clearButton.className).toContain("min-h-11");
    expect(clearButton.className).toContain("min-w-11");

    fireEvent.click(clearButton);
    expect((field as HTMLInputElement).value).toBe("");
    expect(document.activeElement).toBe(field);
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("wires hub click tracking on search result links without sending the raw query", () => {
    const pushSpy = vi.spyOn(gtm, "pushGtmEvent").mockImplementation(() => {});
    vi.spyOn(gtm, "getPageType").mockReturnValue("tools");

    const t = getTranslations("en");
    const toolItems = buildToolsHubSearchItems("en", t);

    const { container } = render(
      <div data-tools-hub>
        <ContentSearch
          locale="en"
          items={toolItems}
          label={t("tools.hub.searchLabel")}
          placeholder={t("tools.hub.searchPlaceholder")}
        />
      </div>,
    );

    const hub = container.querySelector<HTMLElement>("[data-tools-hub]")!;
    trackToolsHubClicks(hub);

    const field = screen.getByRole("searchbox", { name: t("tools.hub.searchLabel") });
    fireEvent.change(field, { target: { value: "IRS Jovem" } });

    const firstLink = within(screen.getByRole("list")).getAllByRole("link")[0];
    firstLink.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(firstLink);

    expect(pushSpy).toHaveBeenCalledWith({
      event: "tool_hub_click",
      tool: "withholding_tables",
      tool_group: "budgetAndSave",
      position: expect.any(Number),
      page_type: "tools",
    });
    expect(JSON.stringify(pushSpy.mock.calls)).not.toContain("IRS Jovem");
  });
});
