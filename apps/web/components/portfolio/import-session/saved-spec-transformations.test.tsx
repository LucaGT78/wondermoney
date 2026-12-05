// @vitest-environment jsdom
import assert from "node:assert/strict";

import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { afterEach, beforeAll, test, vi } from "vitest";

import type { PortfolioColumnMappingTransformations } from "@/lib/api/portfolio/importSessionTypes";

import enMessages from "../../../messages/en/common.json";
import { PortfolioImportColumnMappingStep } from "./PortfolioImportColumnMappingStep";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
  window.matchMedia ??= ((query: string) => ({
    matches: true,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
});

afterEach(cleanup);

const m = enMessages as unknown as Record<string, string>;

/** The import modal wraps every step in its own form; the mapping fields read it. */
function ModalForm({ children }: { children: ReactNode }) {
  const methods = useForm();
  return <FormProvider {...methods}>{children}</FormProvider>;
}

const COLUMNS = ["Trade Date", "Symbol", "Quantity", "Price", "Currency", "Action"];
const MAPPING = {
  currency: "Currency",
  quantity: "Quantity",
  ticker: "Symbol",
  transactionDate: "Trade Date",
  transactionType: "Action",
  unitPrice: "Price",
};

async function submitSuggestion(initialTransformations: PortfolioColumnMappingTransformations) {
  const onSubmit = vi.fn();
  const user = userEvent.setup();
  render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      <ModalForm>
        <PortfolioImportColumnMappingStep
          availableColumns={COLUMNS}
          initialMapping={MAPPING}
          initialLayout={{ dataStartRowIndex: 1, headerRowIndex: 0 }}
          initialTransformations={initialTransformations}
          hasWarning={false}
          isSubmitting={false}
          onSubmit={onSubmit}
        />
      </ModalForm>
    </NextIntlClientProvider>,
  );
  await user.click(screen.getByRole("button", { name: m["portfolio-import-column-mapping-save"] }));
  await waitFor(() => assert.equal(onSubmit.mock.calls.length, 1));
  return onSubmit.mock.calls[0][0];
}

test("confirms a suggestion that carries columns only, leaving separators and date format to the server", async () => {
  const submitted = await submitSuggestion({});

  assert.deepEqual(submitted.columnMapping, MAPPING);
  assert.deepEqual(submitted.transformations, {});
});

test("confirms a household's own saved mapping with the number and date rules it was saved with", async () => {
  const own = { dateFormat: "dd/MM/yyyy", decimalSeparator: ",", thousandsSeparator: "." } as const;

  const submitted = await submitSuggestion(own);

  assert.deepEqual(submitted.transformations, own);
});
