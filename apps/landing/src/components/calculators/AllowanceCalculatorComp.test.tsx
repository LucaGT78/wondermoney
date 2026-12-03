// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { computeAllowance, computeAllowancePair, ALLOWANCE_EXAMPLE } from "@/lib/calculators/allowance";

const pushGtmEvent = vi.fn();
vi.mock("@/lib/gtm", () => ({
  pushGtmEvent: (payload: unknown) => pushGtmEvent(payload),
  getPageType: () => "tools/portugal-christmas-allowance-calculator",
}));

const { default: AllowanceCalculatorComp } = await import("./AllowanceCalculatorComp");

afterEach(() => {
  cleanup();
  pushGtmEvent.mockClear();
});

const euros = (cents: number) =>
  new Intl.NumberFormat("en", { style: "currency", currency: "EUR" }).format(cents / 100);

it("shows the example net, validates edge cases, and tracks one edit with metadata only", () => {
  const example = computeAllowance(ALLOWANCE_EXAMPLE);
  if (!example.ok) throw new Error("example");
  render(<AllowanceCalculatorComp locale="en" kind="christmas" />);
  // The allowance's own net, then the same figure twice more in the annual view: on a full year
  // the holiday and Christmas allowances are equal, and the total is their sum.
  expect(screen.getAllByText(euros(example.result.total.netCents))).toHaveLength(3);
  expect(pushGtmEvent).not.toHaveBeenCalled();

  const gross = screen.getByRole("spinbutton", { name: "Gross monthly salary" });
  fireEvent.change(gross, { target: { value: "" } });
  expect(gross.getAttribute("aria-invalid")).toBe("true");
  expect(screen.queryByText(euros(example.result.total.netCents))).toBeNull();
  fireEvent.change(gross, { target: { value: "0" } });
  expect(screen.getByText("Enter a positive number.")).toBeTruthy();
  fireEvent.change(gross, { target: { value: "1000000" } });
  expect(screen.getByText(/Enter a value up to/)).toBeTruthy();
  expect(pushGtmEvent).not.toHaveBeenCalled();

  fireEvent.change(gross, { target: { value: "1500" } });
  const start = screen.getByLabelText("Start date (optional)");
  fireEvent.change(start, { target: { value: "2027-03-01" } });
  expect(screen.getByText(/covers 2026/)).toBeTruthy();
  fireEvent.change(start, { target: { value: "2026-07-01" } });
  fireEvent.change(screen.getByLabelText("How the allowance is paid"), { target: { value: "twelfths" } });
  // The headline and the annual view's monthly equivalent share the label.
  expect(screen.getAllByText("Extra net amount in each monthly salary")).toHaveLength(2);
  expect(pushGtmEvent).toHaveBeenCalledExactlyOnceWith({
    event: "tool_used", tool: "christmas_allowance", page_type: "tools/portugal-christmas-allowance-calculator",
  });
});

it("explains the hiring-year holiday rule and a start date with no complete month", () => {
  render(<AllowanceCalculatorComp locale="en" kind="holiday" />);
  fireEvent.change(screen.getByLabelText("Start date (optional)"), { target: { value: "2026-12-10" } });
  expect(screen.getByText(/no holiday allowance to pay/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Start date (optional)"), { target: { value: "2026-03-15" } });
  expect(screen.getByText(/Holiday days counted: 18 of 22/)).toBeTruthy();
});

const annualValue = (id: string) => document.getElementById(id)?.textContent;

it("shows both allowances together and adds them up to the cent", () => {
  const pair = computeAllowancePair(ALLOWANCE_EXAMPLE);
  if (!pair.ok) throw new Error("pair");
  const { christmas, holiday, combined, monthlyCents } = pair.result;
  render(<AllowanceCalculatorComp locale="en" kind="christmas" />);

  expect(screen.getByText("Both allowances in a year")).toBeTruthy();
  // In the order they fall in the year, then the total and its regular monthly equivalent.
  expect(annualValue("christmasAllowance-annual-holiday")).toBe(euros(holiday.total.netCents));
  expect(annualValue("christmasAllowance-annual-christmas")).toBe(euros(christmas.total.netCents));
  expect(annualValue("christmasAllowance-annual-total")).toBe(euros(combined.netCents));
  expect(annualValue("christmasAllowance-annual-monthly")).toBe(euros(monthlyCents));
  expect(combined.netCents).toBe(christmas.total.netCents + holiday.total.netCents);
  // A lump sum has no twelfth: the monthly figure is the annual total over the twelve months.
  expect(screen.getByText("The same total for each month")).toBeTruthy();
});

it("shows the same pair on the holiday page, and the monthly equivalent of the twelfths", () => {
  const pair = computeAllowancePair({ ...ALLOWANCE_EXAMPLE, mode: "twelfths" });
  if (!pair.ok) throw new Error("pair");
  render(<AllowanceCalculatorComp locale="en" kind="holiday" />);
  fireEvent.change(screen.getByLabelText("How the allowance is paid"), { target: { value: "twelfths" } });

  expect(annualValue("holidayAllowance-annual-total")).toBe(euros(pair.result.combined.netCents));
  expect(annualValue("holidayAllowance-annual-monthly")).toBe(euros(pair.result.monthlyCents));
  expect(pair.result.monthlyCents).toBe(
    pair.result.christmas.twelfth!.netCents + pair.result.holiday.twelfth!.netCents,
  );
});

it("keeps the year of admission's two different pro-ratings in the pair", () => {
  render(<AllowanceCalculatorComp locale="en" kind="holiday" />);
  fireEvent.change(screen.getByLabelText("Start date (optional)"), { target: { value: "2026-03-15" } });
  const pair = computeAllowancePair({ ...ALLOWANCE_EXAMPLE, startDate: "2026-03-15" });
  if (!pair.ok) throw new Error("pair");

  // The Christmas side counts calendar days worked, the holiday side 18 of the 22 reference days.
  expect(pair.result.holiday.holidayDays).toBe(18);
  expect(annualValue("holidayAllowance-annual-christmas")).toBe(euros(pair.result.christmas.total.netCents));
  expect(annualValue("holidayAllowance-annual-holiday")).toBe(euros(pair.result.holiday.total.netCents));
  expect(annualValue("holidayAllowance-annual-total")).toBe(euros(pair.result.combined.netCents));
});
