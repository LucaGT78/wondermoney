// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const pushGtmEvent = vi.fn();
vi.mock("@/lib/gtm", () => ({
  pushGtmEvent: (payload: unknown) => pushGtmEvent(payload),
  getPageType: () => "tools/electric-vs-fuel-car-costs",
}));
const { default: ElectricVsFuelCalculatorComp } = await import("./ElectricVsFuelCalculatorComp");

afterEach(() => { cleanup(); pushGtmEvent.mockClear(); });

it("updates the shared period and each vehicle independently, tracking only the first valid edit", () => {
  render(<ElectricVsFuelCalculatorComp locale="en" />);
  expect(screen.getByTestId("electric-totalOwnership").textContent).toBe("€23,966.80");
  expect(screen.getByTestId("fuel-totalOwnership").textContent).toBe("€26,850.20");
  expect(screen.getByText("75,000 km over 5 years for each car.")).toBeTruthy();
  expect(pushGtmEvent).not.toHaveBeenCalled();
  const period = screen.getByRole("spinbutton", { name: "Ownership period (years)" });
  fireEvent.change(period, { target: { value: "" } });
  expect(period.getAttribute("aria-invalid")).toBe("true");
  expect(screen.queryByTestId("electric-totalOwnership")).toBeNull();
  expect(screen.queryByTestId("fuel-totalOwnership")).toBeNull();
  expect(pushGtmEvent).not.toHaveBeenCalled();
  fireEvent.change(period, { target: { value: "1" } });
  expect(screen.getByText("15,000 km over 1 year for each car.")).toBeTruthy();
  const fuelTotal = screen.getByTestId("fuel-totalOwnership").textContent;
  const electric = within(screen.getByRole("group", { name: "Electric car" }));
  fireEvent.change(electric.getByRole("spinbutton", { name: "Home charging share" }), { target: { value: "0" } });
  expect(screen.getByTestId("fuel-totalOwnership").textContent).toBe(fuelTotal);
  expect(screen.getByTestId("electric-energyPer100").textContent).toBe("€8.89");
  expect(pushGtmEvent).toHaveBeenCalledExactlyOnceWith({
    event: "tool_used", tool: "electric_vs_fuel", page_type: "tools/electric-vs-fuel-car-costs",
  });
});

it("validates charging efficiency and handles zero distance without showing an infinite cost", () => {
  render(<ElectricVsFuelCalculatorComp locale="en" />);
  const efficiency = screen.getByRole("spinbutton", { name: "Charging efficiency" });
  fireEvent.change(efficiency, { target: { value: "0" } });
  expect(efficiency.getAttribute("aria-invalid")).toBe("true");
  expect(screen.getByText("Use an efficiency from 1% to 100%.")).toBeTruthy();
  expect(screen.queryByRole("table")).toBeNull();
  fireEvent.change(efficiency, { target: { value: "100" } });
  fireEvent.change(screen.getByRole("spinbutton", { name: "Annual distance" }), { target: { value: "0" } });
  expect(screen.getByTestId("electric-costPerKm").textContent).toBe("—");
  expect(screen.getByTestId("fuel-costPerKm").textContent).toBe("—");
  expect(screen.getByTestId("electric-totalEnergy").textContent).toBe("€0.00");
  const electric = within(screen.getByRole("group", { name: "Electric car" }));
  const resale = electric.getByRole("spinbutton", { name: "Resale value at the end" });
  fireEvent.change(resale, { target: { value: "32001" } });
  expect(resale.getAttribute("aria-invalid")).toBe("true");
  expect(screen.getByText("Resale value cannot exceed the purchase price.")).toBeTruthy();
  expect(screen.queryByRole("table")).toBeNull();
});

it("edits other running costs through the shared disclosure without changing the other car", () => {
  render(<ElectricVsFuelCalculatorComp locale="en" />);
  const electric = within(screen.getByRole("group", { name: "Electric car" }));
  fireEvent.click(electric.getByText("Insurance, tax and other running costs"));
  fireEvent.change(electric.getByRole("spinbutton", { name: "Annual insurance" }), { target: { value: "720" } });
  expect(screen.getByTestId("electric-totalOwnership").textContent).toBe("€24,566.80");
  expect(screen.getByTestId("fuel-totalOwnership").textContent).toBe("€26,850.20");
});

it.each(["pt", "es", "fr", "de", "it"] as const)("renders the complete calculator in %s", (locale) => {
  const { container } = render(<ElectricVsFuelCalculatorComp locale={locale} />);
  expect(screen.getByRole("table")).toBeTruthy();
  expect(container.textContent).not.toContain("tools.electricVsFuel.");
});
