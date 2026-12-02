// @vitest-environment jsdom
import assert from "node:assert/strict";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeAll, test, vi } from "vitest";

import type { CalculatorGoalHandoffPayload } from "@/lib/calculator-handoff/schema";

import calculatorHandoffMessages from "../../messages/en/calculator-handoff.json";
import commonMessages from "../../messages/en/common.json";
import { CalculatorGoalHandoffReview } from "./CalculatorGoalHandoffReview";

const mocks = vi.hoisted(() => ({
  clearCookie: vi.fn(async () => undefined),
  createGoal: vi.fn(async (_body: unknown) => ({
    data: { goal: { goalKey: 42 } },
  })),
  replace: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}));

vi.mock("@/lib/api/goals/useCreateGoal", () => ({
  default: () => ({ isPending: false, mutateAsync: mocks.createGoal }),
}));
vi.mock("@/lib/api/account/useAccounts", () => ({
  default: () => ({ data: { accounts: [] } }),
}));
vi.mock("@/lib/calculator-handoff/client", () => ({
  clearCalculatorHandoffCookie: mocks.clearCookie,
}));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace }),
}));
vi.mock("sonner", () => ({
  toast: { error: mocks.toastError, success: mocks.toastSuccess },
}));

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

afterEach(() => {
  cleanup();
  mocks.clearCookie.mockClear();
  mocks.createGoal.mockClear();
  mocks.replace.mockClear();
  mocks.toastError.mockClear();
  mocks.toastSuccess.mockClear();
});

const MESSAGES = {
  ...commonMessages,
  ...calculatorHandoffMessages,
};

const GOAL_HANDOFF: CalculatorGoalHandoffPayload = {
  currency: "EUR",
  goal: {
    monthlyContributionTarget: 120,
    presetKey: "irs_payable",
    targetAmount: 1440,
  },
  locale: "en",
  source: "toolIrsAnnual",
  target: "goal",
  version: 1,
};

function renderGoalReview() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="en" messages={MESSAGES}>
        <CalculatorGoalHandoffReview handoff={GOAL_HANDOFF} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

test("pre-fills goal proposal, lets user edit fields, saves only on confirm, and clears cookie", async () => {
  const user = userEvent.setup();
  renderGoalReview();

  assert.equal(mocks.createGoal.mock.calls.length, 0);

  const nameInput = screen.getByLabelText(
    commonMessages.goals.name,
  ) as HTMLInputElement;
  assert.equal(nameInput.value, "Annual IRS settlement");
  await user.clear(nameInput);
  await user.type(nameInput, "2026 IRS reserve");

  const targetInput = screen.getByLabelText("Target amount") as HTMLInputElement;
  assert.equal(targetInput.value, "1440");
  await user.clear(targetInput);
  await user.type(targetInput, "1600");

  await user.click(screen.getByRole("button", { name: "Save goal" }));

  assert.equal(mocks.createGoal.mock.calls.length, 1);
  assert.deepEqual(mocks.createGoal.mock.calls[0]?.[0], {
    description: undefined,
    monthlyContributionTarget: 120,
    name: "2026 IRS reserve",
    priority: 0,
    targetAmount: 1600,
    targetDate: undefined,
    type: "save_up",
  });
  assert.equal(mocks.clearCookie.mock.calls.length, 1);
  assert.deepEqual(mocks.replace.mock.calls[0], ["/goals/42"]);
});

test("discarding clears the handoff cookie without creating a goal", async () => {
  const user = userEvent.setup();
  renderGoalReview();

  await user.click(screen.getByRole("button", { name: "Discard" }));

  assert.equal(mocks.createGoal.mock.calls.length, 0);
  assert.equal(mocks.clearCookie.mock.calls.length, 1);
  assert.deepEqual(mocks.replace.mock.calls[0], ["/goals"]);
});
