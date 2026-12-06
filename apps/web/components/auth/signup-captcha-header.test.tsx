// @vitest-environment jsdom
import assert from "node:assert/strict";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { afterEach, beforeEach, test, vi } from "vitest";

import enMessages from "../../messages/en/common.json";
import SignupForm from "./SignupForm";

/*
 * With reCAPTCHA configured, the sign-up request carries a token of its own in
 * `x-captcha-response`, for the API to verify: the token the form's early check sent to
 * `/api/recaptcha` is spent there, since Google verifies each token once.
 */

const mocks = vi.hoisted(() => ({
  executeRecaptcha: vi.fn(),
  recaptchaConfigured: true,
  signUpEmail: vi.fn(async (..._args: unknown[]) => ({
    data: { user: { id: "user-1" } },
    error: null,
  })),
}));

vi.mock("next/navigation", () => ({
  useParams: () => ({ locale: "en" }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
}));
vi.mock("@/lib/auth/client", () => ({
  authClient: {
    signIn: { social: vi.fn() },
    signUp: { email: mocks.signUpEmail },
  },
}));
vi.mock("@/lib/auth/complete-auth", () => ({
  completeAuthAndRedirect: vi.fn(async () => ({ ok: true as const })),
}));
vi.mock("posthog-js/react", () => ({
  usePostHog: () => ({ capture: () => {} }),
}));
vi.mock("react-google-recaptcha-v3", () => ({
  useGoogleReCaptcha: () => ({ executeRecaptcha: mocks.executeRecaptcha }),
}));
vi.mock("./signup-form-contract", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  isRecaptchaConfigured: () => mocks.recaptchaConfigured,
}));

beforeEach(() => {
  let minted = 0;
  mocks.executeRecaptcha.mockImplementation(async () => {
    minted += 1;
    return `recaptcha-token-${minted}`;
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ success: true, score: 0.9 })),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  mocks.executeRecaptcha.mockReset();
  mocks.signUpEmail.mockClear();
  mocks.recaptchaConfigured = true;
});

function wrap(ui: ReactNode) {
  return (
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { enabled: false } } })
      }
    >
      <NextIntlClientProvider locale="en" messages={enMessages}>
        {ui}
      </NextIntlClientProvider>
    </QueryClientProvider>
  );
}

async function submit(ui: ReactNode = <SignupForm />) {
  const user = userEvent.setup();
  render(wrap(ui));
  if (!screen.getByLabelText(/email/i).hasAttribute("readonly")) {
    await user.type(screen.getByLabelText(/email/i), "new@example.com");
  }
  await user.type(
    screen.getByLabelText(/password/i, { selector: "input" }),
    "StrongPass123!",
  );
  await user.click(screen.getByRole("button", { name: /join now/i }));
}

const signUpHeaders = () =>
  (
    mocks.signUpEmail.mock.calls[0]?.[0] as
      { fetchOptions?: { headers?: Record<string, string> } } | undefined
  )?.fetchOptions?.headers;

test("sends a fresh reCAPTCHA token for the signup action in x-captcha-response", async () => {
  await submit();

  assert.equal(mocks.signUpEmail.mock.calls.length, 1);
  assert.deepEqual(signUpHeaders(), {
    "x-captcha-response": "recaptcha-token-2",
  });
  assert.deepEqual(
    mocks.executeRecaptcha.mock.calls.map(([action]) => action),
    ["signup", "signup"],
  );
});

test("sends the token beside a household invite's token", async () => {
  const inviteToken = "ab".repeat(32);

  await submit(
    <SignupForm inviteToken={inviteToken} lockedEmail="invited@example.com" />,
  );

  assert.deepEqual(signUpHeaders(), {
    "x-captcha-response": "recaptcha-token-2",
    "x-invite-token": inviteToken,
  });
});

test("sends no captcha header on a server without a site key", async () => {
  mocks.recaptchaConfigured = false;

  await submit();

  assert.equal(mocks.signUpEmail.mock.calls.length, 1);
  assert.equal(signUpHeaders(), undefined);
  assert.equal(mocks.executeRecaptcha.mock.calls.length, 0);
});
