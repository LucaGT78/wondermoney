// @vitest-environment jsdom
import assert from "node:assert/strict";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, test, vi } from "vitest";

import enMessages from "../../messages/en/common.json";
import UserAccountDelete from "./UserAccountDelete";

type MockSession = {
  session?: { createdAt?: Date | string };
  user?: { id?: string; twoFactorEnabled?: boolean };
} | null;

const deps = vi.hoisted(() => ({
  deleteAccount: vi.fn(async (..._args: unknown[]) => ({})),
  signOut: vi.fn(async () => ({})),
  assign: vi.fn(),
  session: null as MockSession,
}));

vi.mock("@/lib/api/user/useDeleteUserAccount", () => ({
  default: () => ({ mutateAsync: deps.deleteAccount, isPending: false }),
}));
vi.mock("@/lib/auth/client", () => ({
  authClient: {
    signOut: deps.signOut,
    useSession: () => ({ data: deps.session }),
  },
}));
vi.mock("posthog-js/react", () => ({
  usePostHog: () => ({ reset: () => {} }),
}));
vi.mock("@/components/instance/InstanceNameProvider", () => ({
  useInstanceName: () => "WonderMoney",
}));

const originalLocation = window.location;

const apiError = (code: string, status = 403) => ({
  response: { status, data: { code } },
});

beforeEach(() => {
  deps.session = {
    session: { createdAt: new Date().toISOString() },
    user: { id: "user-1", twoFactorEnabled: false },
  };
  Object.defineProperty(window, "location", {
    configurable: true,
    value: {
      assign: deps.assign,
      origin: "http://localhost",
      pathname: "/en/settings",
      search: "?tab=privacy",
    },
  });
});

afterEach(() => {
  Object.defineProperty(window, "location", {
    configurable: true,
    value: originalLocation,
  });
  cleanup();
  vi.restoreAllMocks();
  deps.deleteAccount.mockReset();
  deps.deleteAccount.mockImplementation(async () => ({}));
  deps.signOut.mockClear();
  deps.assign.mockClear();
});

const t = createTranslator({ locale: "en", messages: enMessages });
const confirmLabel = t("delete-wondermoney-account-confirm", {
  instanceName: "WonderMoney",
});

function renderDialog(queryClient: QueryClient) {
  render(
    <QueryClientProvider client={queryClient}>
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <UserAccountDelete isOpen closeModal={() => {}} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

test("deleting the account signs out and leaves none of the user's data cached", async () => {
  const queryClient = new QueryClient();
  queryClient.setQueryData(["accounts"], { accounts: [{ accountKey: 1 }] });
  renderDialog(queryClient);

  await userEvent.click(screen.getByRole("button", { name: confirmLabel }));

  await vi.waitFor(() =>
    assert.deepEqual(deps.assign.mock.calls, [
      ["http://localhost/en/auth/login"],
    ]),
  );
  assert.deepEqual(
    deps.deleteAccount.mock.calls,
    [[{}]],
    "the current user is deleted, not one named by id",
  );
  assert.equal(deps.signOut.mock.calls.length, 1);
  assert.equal(queryClient.getQueryCache().getAll().length, 0);
});

test("with two-factor on, sends the authenticator code and clears it after a wrong one", async () => {
  deps.session = {
    session: { createdAt: new Date().toISOString() },
    user: { id: "user-1", twoFactorEnabled: true },
  };
  deps.deleteAccount.mockRejectedValueOnce(apiError("invalid_totp"));
  const user = userEvent.setup();
  renderDialog(new QueryClient());

  const input = screen.getByLabelText(t("delete-wondermoney-account-totp"));
  await user.type(input, "111111");
  await user.click(screen.getByRole("button", { name: confirmLabel }));

  await screen.findByText(t("delete-wondermoney-account-error-invalid-totp"));
  assert.deepEqual(deps.deleteAccount.mock.calls, [[{ totpCode: "111111" }]]);
  assert.equal((input as HTMLInputElement).value, "");
  assert.equal(deps.signOut.mock.calls.length, 0);
  assert.equal(deps.assign.mock.calls.length, 0);
});

test("totp_required from the server reveals the authenticator code field", async () => {
  deps.deleteAccount.mockRejectedValueOnce(apiError("totp_required"));
  const user = userEvent.setup();
  renderDialog(new QueryClient());

  await user.click(screen.getByRole("button", { name: confirmLabel }));

  await screen.findByText(t("delete-wondermoney-account-error-totp-required"));
  const input = screen.getByLabelText(t("delete-wondermoney-account-totp"));
  await user.type(input, "654321");
  await user.click(screen.getByRole("button", { name: confirmLabel }));

  await vi.waitFor(() =>
    assert.deepEqual(deps.assign.mock.calls, [
      ["http://localhost/en/auth/login"],
    ]),
  );
  assert.deepEqual(deps.deleteAccount.mock.calls, [
    [{}],
    [{ totpCode: "654321" }],
  ]);
});

test("a stale session offers to sign in again and returns to settings", async () => {
  deps.session = {
    session: {
      createdAt: new Date(Date.now() - 23.5 * 60 * 60 * 1000).toISOString(),
    },
    user: { id: "user-1", twoFactorEnabled: false },
  };
  const user = userEvent.setup();
  renderDialog(new QueryClient());

  screen.getByText(t("delete-wondermoney-account-sign-in-again"));
  assert.equal(screen.queryByRole("button", { name: confirmLabel }), null);

  await user.click(
    screen.getByRole("button", {
      name: t("delete-wondermoney-account-sign-in-again-action"),
    }),
  );

  await vi.waitFor(() => assert.equal(deps.assign.mock.calls.length, 1));
  assert.equal(deps.signOut.mock.calls.length, 1);
  assert.equal(deps.deleteAccount.mock.calls.length, 0);
  const login = new URL(String(deps.assign.mock.calls[0]?.[0]));
  assert.equal(login.pathname, "/en/auth/login");
  assert.equal(login.searchParams.get("next"), "/en/settings?tab=privacy");
});

test("session_not_fresh from the server switches the dialog to sign in again", async () => {
  deps.deleteAccount.mockRejectedValueOnce(apiError("session_not_fresh"));
  const user = userEvent.setup();
  renderDialog(new QueryClient());

  await user.click(screen.getByRole("button", { name: confirmLabel }));

  await screen.findByRole("button", {
    name: t("delete-wondermoney-account-sign-in-again-action"),
  });
  screen.getByText(t("delete-wondermoney-account-sign-in-again"));
  assert.equal(deps.signOut.mock.calls.length, 0);
});

test("a failed deletion keeps the user signed in and says it did not work", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  deps.deleteAccount.mockImplementation(async () => {
    throw new Error("server error");
  });
  renderDialog(new QueryClient());

  await userEvent.click(screen.getByRole("button", { name: confirmLabel }));

  await screen.findByText(
    t("delete-wondermoney-account-error", { instanceName: "WonderMoney" }),
  );
  assert.equal(deps.signOut.mock.calls.length, 0);
  assert.equal(deps.assign.mock.calls.length, 0);
});
