// @vitest-environment jsdom
import assert from "node:assert/strict";

import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, test } from "vitest";

import enCommon from "../../messages/en/common.json";
import ptCommon from "../../messages/pt/common.json";
import { AccountBankUnavailable } from "./AccountBankUnavailable";

afterEach(cleanup);

function renderNotice(
  bankUnavailableSince: string | null | undefined,
  locale: "en" | "pt" = "en",
) {
  return render(
    <NextIntlClientProvider
      locale={locale}
      messages={locale === "en" ? enCommon : ptCommon}
      timeZone="UTC"
    >
      <AccountBankUnavailable bankUnavailableSince={bankUnavailableSince} />
    </NextIntlClientProvider>,
  );
}

test("says since when the bank no longer gives access to the account", () => {
  renderNotice("2026-12-01T06:00:00.000Z");

  assert.match(
    screen.getByTestId("account-bank-unavailable").textContent ?? "",
    /Dec 1, 2026/,
  );
});

test("speaks the reader's language", () => {
  renderNotice("2026-12-01T06:00:00.000Z", "pt");

  const text = screen.getByTestId("account-bank-unavailable").textContent ?? "";
  assert.match(text, /dez/i);
  assert.doesNotMatch(text, /has not been available/);
});

test("says nothing while the bank gives access, or without a date to give", () => {
  renderNotice(null);
  renderNotice(undefined);
  renderNotice("garbage");

  assert.equal(screen.queryByTestId("account-bank-unavailable"), null);
});
