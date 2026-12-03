// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import PersonalLoanComparison from "./PersonalLoanComparison";
import { PERSONAL_LOAN_EXAMPLE, type PersonalLoanInput } from "@/lib/calculators/personalLoan";
import { ReactTranslationsProvider } from "@/lib/reactTranslations";

afterEach(cleanup);

const loan: PersonalLoanInput = { ...PERSONAL_LOAN_EXAMPLE };

function renderComparison(props: Partial<{ loan: PersonalLoanInput }> = {}) {
  const onEdit = vi.fn();
  render(
    <ReactTranslationsProvider locale="en">
      <PersonalLoanComparison loan={props.loan ?? loan} onEdit={onEdit} />
    </ReactTranslationsProvider>,
  );
  return { onEdit };
}

const table = () => screen.getByRole("table", { name: "Compare offers side by side" });
const headers = () => within(table()).getAllByRole("columnheader");
const cell = (rowLabel: string, column: number) => {
  const row = within(table()).getByRole("rowheader", { name: rowLabel }).closest("tr")!;
  return within(row).getAllByRole("cell")[column - 1].textContent;
};
const offer = (number: number) => screen.getByRole("group", { name: `Offer ${number}` });

async function enter(label: string, value: string, scope: HTMLElement = document.body) {
  const user = userEvent.setup();
  const field = within(scope).getByRole("spinbutton", { name: label });
  await user.clear(field);
  await user.type(field, value);
}

describe("personal loan comparison", () => {
  it("starts from the offer above and puts a second one beside it", () => {
    renderComparison();

    // The first offer is the loan the calculator above starts from; the second the example's.
    expect(within(offer(1)).getByRole("spinbutton", { name: "Offer rate" })).toHaveProperty("value", "8");
    expect(within(offer(2)).getByRole("spinbutton", { name: "Offer term" })).toHaveProperty("value", "48");
    expect(headers().map((header) => header.textContent)).toEqual([
      "Figure",
      expect.stringContaining("Offer 1"),
      expect.stringContaining("Offer 2"),
    ]);

    expect(cell("Monthly payment", 1)).toBe("€202.76");
    expect(cell("Monthly payment", 2)).toBe("€240.39");
    expect(cell("Estimated APR", 1)).toBe("8.30%");
    expect(cell("Total paid", 2)).toBe("€11,538.77");
  });

  it("names the cheapest offer and, when it is another, the lowest payment", () => {
    renderComparison();

    expect(within(headers()[2]).getByText("Cheapest in all")).toBeTruthy();
    expect(within(headers()[1]).getByText("Lowest payment")).toBeTruthy();
    expect(screen.getByText("Offer 2 costs the least in all: €11,538.77.")).toBeTruthy();
    expect(
      screen.getByText("Offer 1 has the lowest payment, €202.76 a month, and costs €627.09 more in all."),
    ).toBeTruthy();
  });

  it("keeps one line when the same offer wins both", async () => {
    renderComparison();
    await enter("Offer rate", "5", offer(1));

    const [cheapest, lowestPayment] = [within(headers()[1]), within(headers()[2])];
    expect(cheapest.getByText("Cheapest in all")).toBeTruthy();
    expect(cheapest.getByText("Lowest payment")).toBeTruthy();
    expect(within(headers()[2]).queryByText("Cheapest in all")).toBeNull();
    expect(lowestPayment.queryByText("Lowest payment")).toBeNull();
    expect(
      screen.getByText("Offer 1 has the lowest payment and the lowest total: €188.71 a month, €11,322.74 in all."),
    ).toBeTruthy();
  });

  it("takes a name for each offer and shows it in the table", async () => {
    const user = userEvent.setup();
    renderComparison();
    const first = offer(1);

    await user.type(within(first).getByRole("textbox", { name: "Lender or offer" }), "Banco Central");

    expect(within(headers()[1]).getByText("Banco Central")).toBeTruthy();
    expect(first.querySelector("legend")?.textContent).toBe("Banco Central");
    expect(screen.getByText("Offer 2 costs the least in all: €11,538.77.")).toBeTruthy();
  });

  it("adds offers up to four and removes them back down to two", async () => {
    const user = userEvent.setup();
    const { onEdit } = renderComparison();

    await user.click(screen.getByRole("button", { name: "Add offer" }));
    await user.click(screen.getByRole("button", { name: "Add offer" }));

    expect(headers()).toHaveLength(5);
    expect(screen.getByText("Up to 4 offers.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add offer" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Remove Offer 4" }));
    await user.click(screen.getByRole("button", { name: "Remove Offer 3" }));

    expect(headers()).toHaveLength(3);
    expect(screen.getByRole("button", { name: "Add offer" })).toBeTruthy();
    // Two offers are the smallest comparison: no offer can be removed from there.
    expect(screen.queryByRole("button", { name: /^Remove Offer/ })).toBeNull();
    expect(onEdit).toHaveBeenCalled();
  });

  it("gives an offer its own fees when it says they differ", async () => {
    const user = userEvent.setup();
    renderComparison();

    const first = offer(1);
    await user.click(within(first).getByRole("checkbox", { name: "This offer charges different fees" }));
    expect(within(first).getByRole("spinbutton", { name: "Upfront fees" })).toBeTruthy();

    await enter("Upfront fees", "500", first);

    expect(cell("Total fees", 1)).toBe("€500.00");
    expect(cell("Total fees", 2)).toBe("€0.00");
    expect(cell("Total paid", 1)).toBe("€12,665.86");
    expect(
      screen.getByText("Offer 1 has the lowest payment, €202.76 a month, and costs €1,127.09 more in all."),
    ).toBeTruthy();
  });

  it("follows the amount and the fees entered above", () => {
    renderComparison({ loan: { ...loan, upfrontFees: 250, monthlyFees: 5 } });

    // Both offers carry the shared fees, so both totals include them.
    expect(cell("Total fees", 1)).toBe("€550.00");
    expect(cell("Total fees", 2)).toBe("€490.00");
  });

  it("explains an offer that cannot be worked out and drops the ranking", async () => {
    renderComparison();
    await enter("Offer term", "121", offer(2));

    expect(screen.getByText("Enter a term of up to 120 months.")).toBeTruthy();
    expect(
      screen.getByText("The comparison appears once the amount and every offer have a valid value."),
    ).toBeTruthy();
    expect(screen.queryByText("Cheapest in all")).toBeNull();
    expect(cell("Total paid", 1)).toBe("€12,165.86");
    expect(cell("Total paid", 2)).toBe("—");
  });

  it("shows no figure for an offer while the amount above is missing", () => {
    renderComparison({ loan: { ...loan, amount: Number.NaN } });

    expect(
      screen.getByText("The comparison appears once the amount and every offer have a valid value."),
    ).toBeTruthy();
    expect(cell("Monthly payment", 1)).toBe("—");
    expect(document.body.textContent).not.toMatch(/NaN|Infinity/);
  });

  it("reports an edit, so the page counts the tool use once", async () => {
    const user = userEvent.setup();
    const { onEdit } = renderComparison();

    await user.click(within(offer(2)).getByRole("checkbox", { name: "This offer charges different fees" }));

    expect(onEdit).toHaveBeenCalled();
  });
});
