// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const pushGtmEvent = vi.fn();
vi.mock("@/lib/gtm", () => ({
  pushGtmEvent: (payload: unknown) => pushGtmEvent(payload),
  getPageType: () => "tools/car-loan-calculator",
}));

const { default: CarLoanCalculatorComp } = await import("./CarLoanCalculatorComp");

afterEach(() => {
  cleanup();
  pushGtmEvent.mockClear();
});

it("updates the monthly budget and tracks one valid edit with metadata only", () => {
  render(<CarLoanCalculatorComp locale="en" />);
  expect(screen.getByText("€544.99")).toBeTruthy();
  expect(pushGtmEvent).not.toHaveBeenCalled();

  const fuel = screen.getByRole("spinbutton", { name: "Monthly fuel" });
  fireEvent.change(fuel, { target: { value: "" } });
  expect(fuel.getAttribute("aria-invalid")).toBe("true");
  expect(screen.queryByText("€544.99")).toBeNull();
  expect(pushGtmEvent).not.toHaveBeenCalled();

  fireEvent.change(fuel, { target: { value: "9".repeat(400) } });
  expect(fuel.getAttribute("aria-invalid")).toBe("true");
  expect(pushGtmEvent).not.toHaveBeenCalled();

  fireEvent.change(fuel, { target: { value: "125" } });
  expect(screen.getByText("€569.99")).toBeTruthy();
  const deposit = screen.getByRole("spinbutton", { name: "Deposit" });
  fireEvent.change(deposit, { target: { value: "20000" } });
  expect(screen.queryByRole("spinbutton", { name: "Nominal annual rate" })).toBeNull();
  expect(screen.getByText("€275.00")).toBeTruthy();
  expect(pushGtmEvent).toHaveBeenCalledExactlyOnceWith({
    event: "tool_used", tool: "car_loan", page_type: "tools/car-loan-calculator",
  });
});

it("shows the total cost of ownership of the horizon and its monthly equivalent", () => {
  render(<CarLoanCalculatorComp locale="en" />);
  expect(screen.getByText("Cost of ownership per month")).toBeTruthy();
  expect(screen.getByText("Total cost of ownership in 5 years")).toBeTruthy();
  expect(screen.getByText("€482.49")).toBeTruthy();
  expect(screen.getByText("€28,949.57")).toBeTruthy();
  expect(screen.getByText("Depreciation in 5 years")).toBeTruthy();
  expect(screen.getByText("€11,000.00")).toBeTruthy();
  expect(screen.getByText("−€9,000.00")).toBeTruthy();

  // A shorter horizon spreads the same loss over fewer months.
  const years = screen.getByRole("spinbutton", { name: "How long you keep the car (years)" });
  fireEvent.change(years, { target: { value: "2" } });
  expect(screen.getByText("Total cost of ownership in 2 years")).toBeTruthy();
  expect(screen.getByText("€785.92")).toBeTruthy();

  // A car sold for more than it cost is rejected before the figures are shown.
  const resale = screen.getByRole("spinbutton", { name: "Resale value at the end" });
  fireEvent.change(resale, { target: { value: "25000" } });
  expect(resale.getAttribute("aria-invalid")).toBe("true");
  expect(screen.queryByText("Cost of ownership per month")).toBeNull();
});
