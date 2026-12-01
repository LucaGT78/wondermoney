// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PARENTAL_LEAVE_EXAMPLE, computeParentalLeave } from "@/lib/calculators/parentalLeave";

const pushGtmEvent = vi.fn();
vi.mock("@/lib/gtm", () => ({
  pushGtmEvent: (payload: unknown) => pushGtmEvent(payload),
  getPageType: () => "tools/portugal-parental-leave-calculator",
}));

const { default: ParentalLeaveCalculatorComp } = await import("./ParentalLeaveCalculatorComp");

/** The headline figure: the household's total from Segurança Social. */
const headline = () => document.querySelector("#parentalLeave-household")?.textContent;

afterEach(() => {
  cleanup();
  pushGtmEvent.mockClear();
});

const euros = (cents: number) =>
  new Intl.NumberFormat("en", { style: "currency", currency: "EUR" }).format(cents / 100);

it("shows the example, its months and tracks one edit with metadata only", () => {
  const outcome = computeParentalLeave(PARENTAL_LEAVE_EXAMPLE);
  if (!outcome.ok) throw new Error("example must be valid");
  const { result } = outcome;

  render(<ParentalLeaveCalculatorComp locale="en" />);
  expect(headline()).toBe(euros(result.householdBenefitCents));
  expect(pushGtmEvent).not.toHaveBeenCalled();
  // One row per month of the leave, from the first day to the last.
  for (const row of result.months) expect(document.querySelector(`#parentalLeave-month-${row.month}`)).toBeTruthy();
  expect(document.querySelectorAll("tbody tr")).toHaveLength(result.months.length);

  const cheap = computeParentalLeave({ ...PARENTAL_LEAVE_EXAMPLE, motherReference: 1 });
  if (!cheap.ok) throw new Error("input must be valid");
  const reference = screen.getAllByRole("spinbutton", { name: "Reference remuneration a month" })[0];
  fireEvent.change(reference, { target: { value: "1" } });
  expect(headline()).toBe(euros(cheap.result.householdBenefitCents));
  expect(pushGtmEvent).toHaveBeenCalledExactlyOnceWith({
    event: "tool_used",
    tool: "parental_leave",
    page_type: "tools/portugal-parental-leave-calculator",
  });
});

it("changes the household total with the arrangement, and only offers part-time when there is a day 121", () => {
  const shared = computeParentalLeave(PARENTAL_LEAVE_EXAMPLE);
  const unshared = computeParentalLeave({ ...PARENTAL_LEAVE_EXAMPLE, arrangement: "days120" });
  const plain = computeParentalLeave({ ...PARENTAL_LEAVE_EXAMPLE, arrangement: "days150" });
  if (!shared.ok || !unshared.ok || !plain.ok) throw new Error("inputs must be valid");

  render(<ParentalLeaveCalculatorComp locale="en" />);
  const arrangement = screen.getByRole("combobox", { name: "Leave and sharing arrangement" });
  // The 150-day arrangement has days after day 120, so the part-time question is offered.
  expect(screen.getByRole("combobox", { name: "The 30 days after day 120" })).toBeTruthy();

  fireEvent.change(arrangement, { target: { value: "days150" } });
  expect(headline()).toBe(euros(plain.result.householdBenefitCents));

  fireEvent.change(arrangement, { target: { value: "days120" } });
  expect(headline()).toBe(euros(unshared.result.householdBenefitCents));
  // The 120-day arrangement ends on day 120: nothing to take with part-time work.
  expect(screen.queryByRole("combobox", { name: "The 30 days after day 120" })).toBeNull();
});

it("takes the social subsidy at the index and hides the pay it does not use", () => {
  render(<ParentalLeaveCalculatorComp locale="en" />);
  expect(screen.getAllByRole("spinbutton", { name: "Reference remuneration a month" })).toHaveLength(2);

  const regimes = screen.getAllByRole("combobox", { name: "Social protection" });
  fireEvent.change(regimes[0], { target: { value: "social" } });

  // One reference field left: the father's.
  expect(screen.getAllByRole("spinbutton", { name: "Reference remuneration a month" })).toHaveLength(1);
  expect(screen.getByText(/the day is a share of the social support index/)).toBeTruthy();
});

it("adds the days of a multiple birth and says so", () => {
  const twins = computeParentalLeave({ ...PARENTAL_LEAVE_EXAMPLE, children: 2 });
  if (!twins.ok) throw new Error("input must be valid");

  render(<ParentalLeaveCalculatorComp locale="en" />);
  const children = screen.getByRole("spinbutton", { name: "Children born at the same time" });
  fireEvent.change(children, { target: { value: "2" } });

  expect(headline()).toBe(euros(twins.result.householdBenefitCents));
  expect(screen.getByText(/30 days per child beyond the first, paid at 100%/)).toBeTruthy();
});

it("flags a reference remuneration above the ceiling of the contribution base", () => {
  render(<ParentalLeaveCalculatorComp locale="en" />);
  const father = screen.getAllByRole("spinbutton", { name: "Reference remuneration a month" })[1];
  fireEvent.change(father, { target: { value: "9000" } });

  expect(father.getAttribute("aria-invalid")).toBeNull();
  expect(screen.getByText(/not registered for Social Security, so the reference remuneration is capped/)).toBeTruthy();
});
