// @vitest-environment jsdom
import assert from "node:assert/strict";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeAll, test, vi } from "vitest";

import type { GoCardlessRequisition } from "@/lib/api/user/useRequisitions";

import enCommon from "../../../messages/en/common.json";
import ConnectionsTable from "./ConnectionsTable";

/*
 * Settings → Bank connections lists the accounts each bank connection brought in. An account
 * without a name (none stored, or only spaces) is listed as "Unknown", never as an empty bullet.
 */

vi.mock("@/lib/api/api", () => ({
  default: {
    delete: vi.fn(),
    get: vi.fn(() => Promise.reject(new Error("no request expected"))),
    post: vi.fn(),
  },
}));

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  window.matchMedia ??= ((query: string) => ({
    matches: true,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
});

afterEach(cleanup);

function requisition(accounts: GoCardlessRequisition["accounts"]): GoCardlessRequisition {
  return {
    accounts,
    createdAt: "2026-07-01T00:00:00.000Z",
    expiresAt: "2027-01-01T00:00:00.000Z",
    nordigenRequisitionKey: 1,
    provider: "GoCardless",
    requisitionId: "req-1",
    status: "LN",
    updatedAt: "2026-07-02T00:00:00.000Z",
  };
}

test("lists an account without a name as Unknown, not as an empty bullet", () => {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <NextIntlClientProvider locale="en" messages={enCommon} timeZone="UTC">
        <ConnectionsTable
          data={[
            requisition([
              { accountKey: 11, accountName: "Everyday checking" },
              { accountKey: 12, accountName: null },
              { accountKey: 13, accountName: "   " },
            ]),
          ]}
        />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );

  const row = screen.getAllByRole("row")[1]!;
  assert.deepEqual(
    within(row)
      .getAllByRole("listitem")
      .map((item) => item.textContent),
    ["Everyday checking", enCommon.unknown, enCommon.unknown],
  );
});
