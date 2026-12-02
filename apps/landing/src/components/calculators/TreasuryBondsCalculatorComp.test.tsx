// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const pushGtmEvent = vi.fn();
vi.mock("@/lib/gtm", () => ({ pushGtmEvent: (payload: unknown) => pushGtmEvent(payload), getPageType: () => "tools/treasury-bond-yield-calculator" }));
const { default: TreasuryBondsCalculatorComp } = await import("./TreasuryBondsCalculatorComp");
afterEach(() => { cleanup(); pushGtmEvent.mockClear(); });

it("updates the yield and coupon schedule, hides invalid results and tracks metadata once", () => {
  render(<TreasuryBondsCalculatorComp locale="en" />);
  expect(document.querySelector("#treasury-yield")?.textContent).toBe("1.30%");
  expect(pushGtmEvent).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Clean price per €100"), { target: { value: "0" } });
  expect(screen.getByLabelText("Clean price per €100").getAttribute("aria-invalid")).toBe("true");
  expect(document.querySelector("#treasury-yield")).toBeNull();
  expect(pushGtmEvent).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Clean price per €100"), { target: { value: "110" } });
  expect(document.querySelector("#treasury-yield")?.textContent).toMatch(/^-/);
  fireEvent.change(screen.getByLabelText("Treasury issue"), { target: { value: "ot2035" } });
  expect(screen.getByText("2035-06-15")).toBeTruthy();
  expect(pushGtmEvent).toHaveBeenCalledExactlyOnceWith({ event: "tool_used", tool: "treasury_bonds", page_type: "tools/treasury-bond-yield-calculator" });
});
