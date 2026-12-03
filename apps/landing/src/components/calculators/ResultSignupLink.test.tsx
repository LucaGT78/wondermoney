// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SUPPORTED_LANGS } from "@/lib/i18nLocale";
import { ReactTranslationsProvider } from "@/lib/reactTranslations";
import { getTranslations } from "@/lib/translations";

const pushGtmEvent = vi.fn();
vi.mock("@/lib/gtm", () => ({
  pushGtmEvent: (payload: unknown) => pushGtmEvent(payload),
  getPageType: () => "tools/dividend-income-calculator",
}));

const { default: ResultSignupLink, RESULT_SIGNUP_TOPICS } = await import("./ResultSignupLink");

afterEach(() => {
  cleanup();
  pushGtmEvent.mockClear();
  delete document.body.dataset.landingSource;
});

describe("ResultSignupLink", () => {
  it("links to the app's signup in the page's language and records the click with the landing source", () => {
    document.body.dataset.landingSource = "toolDividendIncome";
    render(
      <ReactTranslationsProvider locale="en">
        <ResultSignupLink topic="dividends" />
      </ReactTranslationsProvider>,
    );

    const link = screen.getByRole("link", { name: "Track your dividends in WonderMoney" });
    expect(link.getAttribute("href")).toBe("https://app.wonder.money/en/auth/signup");
    fireEvent.click(link);
    expect(pushGtmEvent).toHaveBeenCalledExactlyOnceWith({
      event: "cta_click",
      cta_position: "result",
      page_type: "tools/dividend-income-calculator",
      landing_source: "toolDividendIncome",
    });
  });

  it("sends French and German pages to the app in English", () => {
    render(
      <ReactTranslationsProvider locale="de">
        <ResultSignupLink />
      </ReactTranslationsProvider>,
    );
    expect(screen.getByRole("link").getAttribute("href")).toBe("https://app.wonder.money/en/auth/signup");
  });

  it("has every topic's wording in every language", () => {
    for (const locale of SUPPORTED_LANGS) {
      const t = getTranslations(locale);
      for (const topic of RESULT_SIGNUP_TOPICS) {
        const key = `tools.resultSignup.${topic}`;
        expect(t(key), `${locale} ${key}`).not.toBe(key);
        expect(t(key), `${locale} ${key}`).toMatch(/WonderMoney/);
      }
    }
  });
});
