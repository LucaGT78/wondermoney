// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const pushGtmEvent = vi.fn();
vi.mock("@/lib/gtm", () => ({
  pushGtmEvent: (payload: unknown) => pushGtmEvent(payload),
  getPageType: () => "tools/portugal-rent-update-calculator",
}));

const { default: RentUpdateCalculatorComp } = await import("./RentUpdateCalculatorComp");

afterEach(() => {
  cleanup();
  pushGtmEvent.mockClear();
});

it("shows the example, validates, and tracks one edit with metadata only", () => {
  render(<RentUpdateCalculatorComp locale="en" />);
  // 800 × 1.0224 = 817.92, and the year's coefficient is shown beside it.
  expect(screen.getByText("€817.92")).toBeTruthy();
  expect(screen.getByText("1.0224")).toBeTruthy();
  expect(screen.getByText("+2.24%")).toBeTruthy();
  expect(screen.getByText("+€215.04")).toBeTruthy();
  expect(screen.getByText("€9,815.04")).toBeTruthy();
  expect(pushGtmEvent).not.toHaveBeenCalled();

  const rent = screen.getByRole("spinbutton", { name: "Rent paid each month" });
  fireEvent.change(rent, { target: { value: "" } });
  expect(rent.getAttribute("aria-invalid")).toBe("true");
  expect(screen.queryByText("€817.92")).toBeNull();
  expect(pushGtmEvent).not.toHaveBeenCalled();

  fireEvent.change(rent, { target: { value: "800" } });
  fireEvent.change(screen.getByLabelText("Year of the update"), { target: { value: "2024" } });
  // 800 × 1.0694 = 855.52.
  expect(screen.getByText("€855.52")).toBeTruthy();
  expect(pushGtmEvent).toHaveBeenCalledExactlyOnceWith({
    event: "tool_used", tool: "rent_update", page_type: "tools/portugal-rent-update-calculator",
  });
});

it("shows the NRAU limits only for the figures it is given", () => {
  render(<RentUpdateCalculatorComp locale="en" />);
  expect(screen.getByText(/1\/15 of the VPT comes to €833.34 a month/)).toBeTruthy();
  expect(screen.getByText(/below it: the lease does not move to the NRAU/)).toBeTruthy();

  fireEvent.change(screen.getByRole("spinbutton", { name: "Property tax value (VPT)" }), {
    target: { value: "0" },
  });
  fireEvent.change(screen.getByRole("spinbutton", { name: "Household yearly income (RABC)" }), {
    target: { value: "0" },
  });
  expect(screen.queryByText(/1\/15 of the VPT/)).toBeNull();
  expect(screen.queryByText(/the lease does not move to the NRAU/)).toBeNull();
  expect(screen.getByText(/Not legal advice/)).toBeTruthy();
});

it("says which years it covers when the year is not one of them", () => {
  render(<RentUpdateCalculatorComp locale="en" />);
  fireEvent.change(screen.getByRole("spinbutton", { name: "Rent paid each month" }), {
    target: { value: "0" },
  });
  expect(screen.getByText("Enter a positive number.")).toBeTruthy();
  expect(screen.getByText("Check the fields marked to see the estimate.")).toBeTruthy();
});
