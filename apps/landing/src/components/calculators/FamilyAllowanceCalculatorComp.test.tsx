// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const pushGtmEvent = vi.fn();
vi.mock("@/lib/gtm", () => ({
  pushGtmEvent: (payload: unknown) => pushGtmEvent(payload),
  getPageType: () => "tools/portugal-family-allowance-calculator",
}));

const { default: FamilyAllowanceCalculatorComp } = await import("./FamilyAllowanceCalculatorComp");

afterEach(() => {
  cleanup();
  pushGtmEvent.mockClear();
});

it("shows the example's band, children and totals", () => {
  render(<FamilyAllowanceCalculatorComp locale="en" />);

  // 21 000 over two children plus one is 7 000, which is band 2: 75,13 for the eldest and
  // 161,65 + 57,64 for the younger one.
  expect(screen.getByText("€294.42")).toBeTruthy();
  expect(screen.getByText("Band 2")).toBeTruthy();
  expect(screen.getByText("€7,000.00")).toBeTruthy();
  expect(screen.getByText("€3,533.04")).toBeTruthy();
  expect(screen.getByText("€75.13")).toBeTruthy();
  expect(screen.getByText("€219.29")).toBeTruthy();
  expect(screen.getByText("Includes €57.64 for being the second child or a later one.")).toBeTruthy();
  expect(pushGtmEvent).not.toHaveBeenCalled();
});

it("asks for an income and hides the estimate while it is missing", () => {
  render(<FamilyAllowanceCalculatorComp locale="en" />);
  const income = screen.getByRole("spinbutton", { name: "Household income for 2025" });

  fireEvent.change(income, { target: { value: "" } });
  expect(income.getAttribute("aria-invalid")).toBe("true");
  expect(screen.queryByText("€294.42")).toBeNull();
  expect(pushGtmEvent).not.toHaveBeenCalled();

  // 24 000 over three is 8 000, band 3: the younger child takes 132,07 + 54,35 and the eldest 54,35.
  fireEvent.change(income, { target: { value: "24000" } });
  expect(screen.getByText("€240.77")).toBeTruthy();
  expect(pushGtmEvent).toHaveBeenCalledExactlyOnceWith({
    event: "tool_used",
    tool: "family_allowance",
    page_type: "tools/portugal-family-allowance-calculator",
  });
});

it("adds 50% for a single-parent household", () => {
  render(<FamilyAllowanceCalculatorComp locale="en" />);

  fireEvent.click(screen.getByLabelText("One adult is responsible for the children"));
  // 75,13 becomes 112,70 and 219,29 becomes 328,94, so the month is 441,64.
  expect(screen.getByText("€112.70")).toBeTruthy();
  expect(screen.getByText("€328.94")).toBeTruthy();
  expect(screen.getByText("€441.64")).toBeTruthy();
  expect(screen.getByText("Includes €109.65 of the single-parent increase.")).toBeTruthy();
});

it("moves the household to another band when the income changes", () => {
  render(<FamilyAllowanceCalculatorComp locale="en" />);
  const income = screen.getByRole("spinbutton", { name: "Household income for 2025" });

  // 40 000 over three is 13 333,33: band 4, where the eldest child (8) gets nothing and the
  // younger one takes 88,43 plus the 39,28 increase.
  fireEvent.change(income, { target: { value: "40000" } });
  expect(screen.getByText("Band 4")).toBeTruthy();
  // The younger child's row, and the month, which is the same figure while the eldest gets nothing.
  expect(screen.getAllByText("€127.71").length).toBeGreaterThan(1);
  expect(screen.getAllByText("€0.00").length).toBeGreaterThan(0);

  // Above the fourth band's 18 287,50 the household is in band 5 and gets nothing.
  fireEvent.change(income, { target: { value: "60000" } });
  expect(screen.getByText("Band 5, no allowance")).toBeTruthy();
  expect(screen.getAllByText("€0.00").length).toBeGreaterThan(0);
  expect(screen.getByText(/Above €18,287\.50 of reference income/)).toBeTruthy();
});

it("adds and removes a child, and refuses an age it cannot read", () => {
  render(<FamilyAllowanceCalculatorComp locale="en" />);

  fireEvent.click(screen.getByRole("button", { name: "Add a child" }));
  // Three children divide 21 000 by four, still band 2, and the two children up to 36 months
  // each take the three-children increase of 92,32 instead of 57,64.
  expect(screen.getByText("€583.07")).toBeTruthy();
  expect(screen.getByLabelText("Age: Child 3")).toBeTruthy();

  const third = screen.getByRole("spinbutton", { name: "Age: Child 3" });
  fireEvent.change(third, { target: { value: "400" } });
  expect(third.getAttribute("aria-invalid")).toBe("true");
  expect(screen.queryByText("€583.07")).toBeNull();

  fireEvent.change(third, { target: { value: "24" } });
  fireEvent.click(screen.getByRole("button", { name: "Remove Child 3" }));
  expect(screen.queryByLabelText("Age: Child 3")).toBeNull();
  expect(screen.getByText("€294.42")).toBeTruthy();
});

it("promises nothing to a household with no child", () => {
  render(<FamilyAllowanceCalculatorComp locale="en" />);

  fireEvent.click(screen.getByRole("button", { name: "Remove Child 2" }));
  // One child divides 21 000 by two, which is band 3, and the second child's increase is gone.
  expect(screen.getAllByText("€132.07").length).toBeGreaterThan(1);
  expect(screen.getByText("Band 3")).toBeTruthy();
  expect(screen.queryByText(/second child or a later one/)).toBeNull();
  // The last child cannot be removed: the estimate would have nothing to divide by.
  expect(screen.queryByRole("button", { name: "Remove Child 2" })).toBeNull();
});
