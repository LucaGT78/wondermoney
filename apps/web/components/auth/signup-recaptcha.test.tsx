// @vitest-environment jsdom
import assert from "node:assert/strict";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { afterEach, test, vi } from "vitest";

import enMessages from "../../messages/en/common.json";
import SignupForm from "./SignupForm";

const EMAIL = "new@example.com";

const mocks = vi.hoisted(() => ({
  capture: vi.fn(),
  execute: undefined as undefined | ((action: string) => Promise<string>),
  reload: vi.fn(),
  signUpEmail: vi.fn(async (..._args: unknown[]) => ({
    data: null,
    error: { code: "USER_ALREADY_EXISTS", status: 422 },
  })),
}));

vi.mock("next/navigation", () => ({
  useParams: () => ({ locale: "en" }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
}));
vi.mock("@/lib/auth/client", () => ({
  authClient: { signIn: { social: vi.fn() }, signUp: { email: mocks.signUpEmail } },
}));
vi.mock("posthog-js/react", () => ({ usePostHog: () => ({ capture: () => {} }) }));
vi.mock("react-google-recaptcha-v3", () => ({
  useGoogleReCaptcha: () => ({ executeRecaptcha: mocks.execute }),
}));
vi.mock("./ReCaptchaProvider", () => ({ useRecaptchaReload: () => mocks.reload }));
// An instance with a site key, as in production, where a client failure is never bypassed.
vi.mock("./signup-form-contract", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./signup-form-contract")>()),
  canBypassRecaptchaClientFailure: () => false,
  isRecaptchaConfigured: () => true,
  // Long enough for a retry to see a script that loaded meanwhile, short for one that never does.
  RECAPTCHA_SCRIPT_WAIT_MS: 300,
}));
vi.mock("@/lib/utils/sentry-enabled", () => ({ SENTRY_CLIENT_ENABLED: true }));
vi.mock("@/lib/utils/sentry-client", () => ({ captureClientMessage: mocks.capture }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  mocks.capture.mockReset();
  mocks.reload.mockReset();
  mocks.signUpEmail.mockClear();
  mocks.execute = undefined;
});

function renderForm() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { enabled: false } } })}>
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <SignupForm />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

async function submit() {
  const user = userEvent.setup();
  renderForm();
  await user.type(screen.getByLabelText(/email/i), EMAIL);
  await user.type(screen.getByLabelText(/password/i, { selector: "input" }), "StrongPass123!");
  await user.click(screen.getByRole("button", { name: /join now/i }));
  return user;
}

type Report = { extra: Record<string, unknown>; tags: Record<string, string> };

async function reported(): Promise<Report> {
  await waitFor(() => assert.equal(mocks.capture.mock.calls.length, 1));
  const [message, report] = mocks.capture.mock.calls[0] as [string, Report];
  assert.equal(message, "reCAPTCHA verification failed on signup");
  return report;
}

test("a script that did not load says so in the form, with a retry, and reports where it failed", async () => {
  await submit();

  const alert = await screen.findByRole("alert");
  assert.equal(alert.textContent?.includes(enMessages["signup-recaptcha-blocked"]), true);
  assert.ok(screen.getByRole("button", { name: enMessages["try-again"] }));
  assert.equal(mocks.signUpEmail.mock.calls.length, 0);

  const report = await reported();
  assert.equal(report.tags.recaptcha_stage, "client_script");
  assert.equal(report.extra.scriptElementPresent, false);
  assert.doesNotMatch(JSON.stringify(report), /@/u);
});

test("the retry loads the script again and, once it runs, the sign-up goes ahead", async () => {
  const user = await submit();
  await screen.findByRole("alert");

  // The blocker is turned off: the script loads and the server accepts the token.
  mocks.execute = async () => "token-from-google";
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ action: "signup", score: 0.9, success: true })));
  await user.click(screen.getByRole("button", { name: enMessages["try-again"] }));

  await waitFor(() => assert.equal(mocks.signUpEmail.mock.calls.length, 1));
  assert.equal(mocks.reload.mock.calls.length, 1);
  assert.equal(screen.queryByRole("alert"), null);
});

test("Join now after a script that did not load loads it again too", async () => {
  const user = await submit();
  await screen.findByRole("alert");
  assert.equal(mocks.reload.mock.calls.length, 0);

  await user.click(screen.getByRole("button", { name: /join now/i }));

  await waitFor(() => assert.equal(mocks.reload.mock.calls.length, 1));
  // Still blocked: the failure is shown again, and the next attempt reloads again.
  await screen.findByRole("alert");
  await waitFor(() => assert.equal(mocks.capture.mock.calls.length, 2));
  await user.click(screen.getByRole("button", { name: /join now/i }));
  await waitFor(() => assert.equal(mocks.reload.mock.calls.length, 2));
  // Let that attempt finish here, so its report does not land in the next test.
  await waitFor(() => assert.equal(mocks.capture.mock.calls.length, 3));
});

test("our server unable to reach Google asks to try again in a moment, not to check the connection", async () => {
  mocks.execute = async () => "token-from-google";
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ reason: "siteverify_unreachable", success: false }, { status: 502 })),
  );

  await submit();

  const alert = await screen.findByRole("alert");
  assert.equal(alert.textContent?.includes(enMessages["signup-recaptcha-unavailable"]), true);
  assert.equal(alert.textContent?.includes(enMessages["signup-recaptcha-network"]), false);
  const report = await reported();
  assert.equal(report.extra.httpStatus, 502);
  assert.equal(report.extra.reason, "siteverify_unreachable");
});

test("a refusal from the server shows the refusal, and the report carries the status and score", async () => {
  mocks.execute = async () => "token-from-google";
  const fetchMock = vi.fn(async () =>
    Response.json(
      { action: "signup", error: "Low reCAPTCHA score", reason: "low_score", score: 0.1, success: false },
      { status: 400 },
    ),
  );
  vi.stubGlobal("fetch", fetchMock);

  const user = await submit();

  const alert = await screen.findByRole("alert");
  assert.equal(alert.textContent?.includes(enMessages["signup-recaptcha-rejected"]), true);
  const report = await reported();
  assert.equal(report.tags.recaptcha_stage, "score");
  assert.equal(report.extra.httpStatus, 400);
  assert.equal(report.extra.recaptchaScore, 0.1);
  assert.equal(report.extra.reason, "low_score");
  assert.ok(!JSON.stringify(report).includes("token-from-google"));

  // Try again runs the check again; a script that loaded is not loaded twice.
  fetchMock.mockImplementation(async () => Response.json({ action: "signup", score: 0.9, success: true }));
  await user.click(screen.getByRole("button", { name: enMessages["try-again"] }));
  await waitFor(() => assert.equal(mocks.signUpEmail.mock.calls.length, 1));
  assert.equal(mocks.reload.mock.calls.length, 0);
  assert.equal(screen.queryByText(enMessages["signup-recaptcha-rejected"]), null);
});

test.each([
  ["VERIFICATION_FAILED", 403, "signup-recaptcha-rejected", "server_verify"],
  ["MISSING_RESPONSE", 400, "signup-recaptcha-blocked", "client_token"],
] as const)(
  "the API refusing the sign-up's own token (%s) shows the form's explanation in place, with a retry, not a toast",
  async (code, status, message, stage) => {
    mocks.execute = async () => "token-from-google";
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ action: "signup", score: 0.9, success: true })));
    mocks.signUpEmail.mockImplementationOnce(async () => ({ data: null, error: { code, status } }));

    const user = await submit();

    const alert = await screen.findByRole("alert");
    assert.equal(alert.textContent?.includes(enMessages[message]), true);
    const report = await reported();
    assert.equal(report.tags.recaptcha_stage, stage);
    assert.equal(report.extra.httpStatus, status);

    // Try again runs the sign-up again, and a pass clears the explanation.
    mocks.signUpEmail.mockImplementationOnce(async () => ({ data: null, error: { code: "USER_ALREADY_EXISTS", status: 422 } }));
    await user.click(screen.getByRole("button", { name: enMessages["try-again"] }));
    await waitFor(() => assert.equal(mocks.signUpEmail.mock.calls.length, 2));
    await waitFor(() => assert.equal(screen.queryByText(enMessages[message]), null));
  },
);

test("a request that does not reach the server asks to check the connection", async () => {
  mocks.execute = async () => "token-from-google";
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }),
  );

  await submit();

  const alert = await screen.findByRole("alert");
  assert.equal(alert.textContent?.includes(enMessages["signup-recaptcha-network"]), true);
  const report = await reported();
  assert.equal(report.tags.recaptcha_stage, "client_network");
  assert.equal(report.extra.errorName, "TypeError");
});
