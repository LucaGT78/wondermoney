// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const pushGtmEvent = vi.fn();
vi.mock("@/lib/gtm", () => ({
  pushGtmEvent: (payload: unknown) => pushGtmEvent(payload),
  getPageType: () => "tools/property-purchase-taxes-calculator",
}));

const { default: PurchaseTaxesCalculatorComp } = await import("./PurchaseTaxesCalculatorComp");

afterEach(() => {
  cleanup();
  pushGtmEvent.mockClear();
});

it("adds the down payment, the taxes, the registration and the bank charges to the deed-day total", () => {
  render(<PurchaseTaxesCalculatorComp locale="en" />);
  expect(screen.getByText("€61,485.64", { selector: "#purchaseTaxes-total" })).toBeTruthy();
  expect(screen.getByText("€259,292.04", { selector: "#purchaseTaxes-cash-total" })).toBeTruthy();
  expect(screen.getByText("€11,485.64 of that is beyond the price: taxes, registration and bank charges.")).toBeTruthy();
  expect(screen.getByText("The mortgage is 80.0% of the lower of price and appraisal.")).toBeTruthy();
  expect(pushGtmEvent).not.toHaveBeenCalled();
});

it("keeps a bank charge editable and charges 4% of stamp duty on the commissions", () => {
  render(<PurchaseTaxesCalculatorComp locale="en" />);
  fireEvent.change(screen.getByRole("spinbutton", { name: /Dossier commission/ }), { target: { value: "0" } });
  // 230 € of appraisal plus 195 € of other charges, and 4 % of 425 € of stamp duty.
  expect(screen.getByText("€61,184.04", { selector: "#purchaseTaxes-total" })).toBeTruthy();
  expect(pushGtmEvent).toHaveBeenCalledExactlyOnceWith({
    event: "tool_used", tool: "purchase_taxes", page_type: "tools/property-purchase-taxes-calculator",
  });
});

it("drops the bank, the appraisal and the mortgage stamp duty on a cash purchase", () => {
  render(<PurchaseTaxesCalculatorComp locale="en" />);
  fireEvent.click(screen.getByRole("checkbox", { name: "Paying in cash, with no mortgage" }));
  // The down payment field goes away and the deed day is the price plus the taxes and the deed.
  expect(screen.queryByRole("spinbutton", { name: /Down payment/ })).toBeNull();
  expect(screen.queryByRole("spinbutton", { name: /Dossier commission/ })).toBeNull();
  expect(screen.getByText("€259,292.04", { selector: "#purchaseTaxes-total" })).toBeTruthy();
  expect(screen.getByText("€9,292.04 beyond the price: taxes and the registration of the purchase.")).toBeTruthy();
});

it("rejects a down payment above the price and a blank field, and links the next steps", () => {
  render(<PurchaseTaxesCalculatorComp locale="en" />);
  const price = screen.getByRole("spinbutton", { name: /Purchase price/ });
  fireEvent.change(price, { target: { value: "" } });
  expect(price.getAttribute("aria-invalid")).toBe("true");
  expect(screen.queryByText("€61,485.64")).toBeNull();
  expect(pushGtmEvent).not.toHaveBeenCalled();

  fireEvent.change(price, { target: { value: "100000" } });
  const down = screen.getByRole("spinbutton", { name: /Down payment/ });
  fireEvent.change(down, { target: { value: "120000" } });
  expect(down.getAttribute("aria-invalid")).toBe("true");
  expect(screen.getByText("The down payment cannot be more than the price.")).toBeTruthy();

  fireEvent.change(down, { target: { value: "20000" } });
  expect(screen.getByRole("link", { name: /youth mortgage calculator/ }).getAttribute("href"))
    .toBe("/en/tools/youth-mortgage-calculator-portugal");
  expect(screen.getByRole("link", { name: /savings goal/ }).getAttribute("href"))
    .toBe("/en/tools/savings-goal-calculator");
});

it("keeps the young-buyer exemption as a separate toggle", () => {
  render(<PurchaseTaxesCalculatorComp locale="pt" />);
  fireEvent.change(screen.getByRole("spinbutton", { name: /Preço de compra/ }), { target: { value: "200000" } });
  fireEvent.change(screen.getByRole("spinbutton", { name: /Entrada/ }), { target: { value: "0" } });
  const total = () => document.querySelector("#purchaseTaxes-total")?.textContent;
  const totalBefore = total();
  fireEvent.click(screen.getByRole("checkbox", { name: "Cumpro as condições para jovens" }));
  const totalAfter = total();
  expect(totalAfter).not.toBe(totalBefore);
  // The mortgage stamp duty survives the exemption.
  expect(screen.getByText(/Isenção para jovens aplicada/)).toBeTruthy();
  fireEvent.click(screen.getByRole("radio", { name: "Habitação secundária ou outra" }));
  expect(screen.queryByRole("checkbox", { name: "Cumpro as condições para jovens" })).toBeNull();
});
