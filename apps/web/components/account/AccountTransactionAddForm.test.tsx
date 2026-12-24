// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import type { Account } from "@/lib/api/account/useAccounts";
import type { Category } from "@/lib/api/category/useCategories";

import messages from "../../messages/en/common.json";
import transactionMessages from "../../messages/en/transactions.json";
import AccountTransactionAddForm from "./AccountTransactionAddForm";

const state = vi.hoisted(() => ({
  categories: [] as Category[],
  hideSystem: false,
  templateCategory: 1,
}));

vi.mock("@/lib/api/configs/useConfigs", () => ({
  default: () => ({
    data: {
      categories: state.categories,
      currencies: [{ currencyKey: 151, code: "EUR", description: "Euro" }],
      transactionTypes: [
        { transactionTypeKey: 3, name: "PAYMENT" },
        { transactionTypeKey: 4, name: "DEPOSIT" },
        { transactionTypeKey: 5, name: "TRANSFER_OUT" },
        { transactionTypeKey: 6, name: "CARD_PAYMENT" },
      ],
    },
  }),
}));
vi.mock("@/lib/api/account/useAccounts", () => ({ default: () => ({}) }));
vi.mock("@/lib/api/user-preferences/useHideSystemCategories", () => ({
  default: () => state.hideSystem,
}));
vi.mock("@/components/ui/combobox", () => ({
  ComboBox: () => null,
  ComboBoxForm: ({
    field,
    onSelect,
    options = [],
    placeholder,
  }: {
    field: { value?: string };
    onSelect: (option: { value: string; label: string } | null) => void;
    options?: { value: string; label: string }[];
    placeholder?: string;
  }) => (
    <select
      aria-label={placeholder}
      value={field.value ?? ""}
      onChange={(event) =>
        onSelect(
          options.find((option) => option.value === event.target.value) ?? null,
        )
      }
    >
      <option value="">{placeholder}</option>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  ),
}));
vi.mock("@/components/ui/DatePicker", () => ({ default: () => null }));
vi.mock("../tags/TagPicker", () => ({ TagPicker: () => null }));
vi.mock("./TransactionTemplateDialog", () => ({
  TransactionTemplateDialog: () => null,
}));
vi.mock("./TransactionTemplatesMenu", () => ({
  TransactionTemplatesMenu: ({
    onSelect,
  }: {
    onSelect: (template: object) => void;
  }) => (
    <button
      type="button"
      onClick={() =>
        onSelect({
          direction: "out",
          amount: 12,
          description: "",
          notes: "",
          category: { categoryKey: state.templateCategory },
          account: null,
          transactionMerchant: null,
        })
      }
    >
      Use template
    </button>
  ),
}));

const category = (
  categoryKey: number,
  name: string,
  isSystemCategory = false,
): Category => ({
  categoryKey,
  name,
  isSystemCategory,
  bgColor: "",
  textColor: "",
  childCategory: [],
});
const accounts = [{ accountKey: 7, accountName: "Everyday" }] as Account[];

beforeEach(() => {
  state.categories = [
    { ...category(1, "Car"), childCategory: [category(2, "Fuel")] },
    category(3, "Food"),
  ];
  state.hideSystem = false;
  state.templateCategory = 1;
});
afterEach(cleanup);

function showForm(formAccounts = accounts, submit = vi.fn()) {
  render(
    <NextIntlClientProvider
      locale="en"
      messages={{ ...messages, ...transactionMessages }}
    >
      <AccountTransactionAddForm accounts={formAccounts} onSubmit={submit} />
    </NextIntlClientProvider>,
  );
  return submit;
}

test("ignores a second submit until the first request finishes", async () => {
  state.templateCategory = 3;
  let release = () => {};
  const submit = vi.fn().mockImplementationOnce(
    () => new Promise<void>((resolve) => { release = resolve; }),
  );
  showForm(accounts, submit);
  fireEvent.click(screen.getByText("Use template"));
  const form = document.getElementById("add-account-transaction-form")!;

  await act(async () => {
    fireEvent.submit(form);
    fireEvent.submit(form);
  });
  expect(submit).toHaveBeenCalledTimes(1);
  await act(async () => release());
  fireEvent.submit(form);
  await waitFor(() => expect(submit).toHaveBeenCalledTimes(2));
});

test("requires a child for a parent template and clears it when the parent changes", async () => {
  const submit = showForm();
  fireEvent.click(screen.getByText("Use template"));
  const form = document.getElementById("add-account-transaction-form")!;
  fireEvent.submit(form);
  await screen.findByText(messages["invalid-category"]);
  expect(submit).not.toHaveBeenCalled();
  const subcategory = screen.getByRole("combobox", {
    name: messages["select-subcategory"],
  });
  fireEvent.change(subcategory, { target: { value: "2" } });
  fireEvent.change(
    screen.getByRole("combobox", { name: messages["select-category"] }),
    { target: { value: "3" } },
  );
  expect(
    screen.queryByRole("combobox", { name: messages["select-subcategory"] }),
  ).toBeNull();
  fireEvent.submit(form);
  await waitFor(() =>
    expect(submit).toHaveBeenCalledWith(
      expect.objectContaining({ categoryId: "3" }),
    ),
  );
  expect(submit.mock.calls[0]![0]).not.toHaveProperty("transactionMerchantId");
  expect(submit.mock.calls[0]![0]).not.toHaveProperty("transactionMerchantName");
});

test("promotes a personal child of a hidden system category without changing its id", async () => {
  state.categories = [
    { ...category(1, "System", true), childCategory: [category(2, "Fuel")] },
  ];
  state.hideSystem = true;
  state.templateCategory = 2;
  const submit = showForm();
  fireEvent.click(screen.getByText("Use template"));
  expect(
    (
      screen.getByRole("combobox", {
        name: messages["select-category"],
      }) as HTMLSelectElement
    ).value,
  ).toBe("2");
  fireEvent.submit(document.getElementById("add-account-transaction-form")!);
  await waitFor(() =>
    expect(submit).toHaveBeenCalledWith(
      expect.objectContaining({ categoryId: "2" }),
    ),
  );
});

test("offers three types and sends a paired transfer with the selected destination", async () => {
  const formAccounts = [
    {
      accountKey: 7,
      accountName: "Everyday",
      currencyKey: { code: "EUR" },
      myAccess: "owner",
    },
    {
      accountKey: 8,
      accountName: "Savings",
      currencyKey: { code: "EUR" },
      myAccess: "owner",
    },
    {
      accountKey: 9,
      accountName: "Other",
      currencyKey: { code: "USD" },
      myAccess: "owner",
    },
  ] as Account[];
  state.templateCategory = 3;
  const submit = showForm(formAccounts);
  fireEvent.click(screen.getByText("Use template"));
  expect(screen.queryByText(messages["transaction-merchant"])).toBeNull();
  fireEvent.change(
    screen.getByRole("combobox", {
      name: messages["transaction-account-placeholder"],
    }),
    { target: { value: "7" } },
  );
  const type = screen.getByRole("combobox", {
    name: messages["transaction-type-placeholder"],
  });
  expect(
    Array.from((type as HTMLSelectElement).options).map(
      (option) => option.value,
    ),
  ).toEqual(["", "3", "4", "5"]);
  fireEvent.change(type, { target: { value: "5" } });
  expect(
    screen.queryByRole("combobox", { name: messages["select-category"] }),
  ).toBeNull();
  expect(
    screen.queryByRole("combobox", { name: messages["select-subcategory"] }),
  ).toBeNull();
  const destination = screen.getByRole("combobox", {
    name: messages["transfer-destination-placeholder"],
  });
  expect(
    Array.from((destination as HTMLSelectElement).options).map(
      (option) => option.value,
    ),
  ).toEqual(["", "8"]);
  const form = document.getElementById("add-account-transaction-form")!;
  fireEvent.submit(form);
  await screen.findByText(messages["transfer-destination-required"]);
  expect(submit).not.toHaveBeenCalled();
  fireEvent.change(destination, { target: { value: "8" } });
  fireEvent.submit(form);
  await waitFor(() => {
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit.mock.calls[0]![0]).toMatchObject({
      destinationAccountId: "8",
      outgoingDescription: "Transferred to account Savings",
      incomingDescription: "Transferred from account Everyday",
    });
    expect(submit.mock.calls[0]![0]).not.toHaveProperty("categoryId");
    expect(submit.mock.calls[0]![0]).not.toHaveProperty("transactionMerchantId");
    expect(submit.mock.calls[0]![0]).not.toHaveProperty("transactionMerchantName");
  });
});
