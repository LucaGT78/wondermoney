import { useMutation } from "@tanstack/react-query";

import api from "../api";

type TransactionAmount = number | string;

export interface CreateTransactionRequest {
  transactionDate: Date;
  transactionTypeId: string;
  accountId: string;
  description?: string;
  destinationAccountId?: string;
  incomingDescription?: string;
  outgoingDescription?: string;
  notes?: string;
  originalAmount?: TransactionAmount;
  originalCurrencyId?: string;
  exchangeRate?: TransactionAmount;
  settlementAmount: TransactionAmount;
  settlementCurrencyId: string;
  transactionMerchantId?: number;
  transactionMerchantName?: string;
  categoryId?: string;
  /** Household tag keys to put on the new transaction. */
  tagIds?: number[];
}

const stringifyAmount = (value: TransactionAmount | undefined) =>
  value === undefined ? undefined : String(value);

/**
 * The body of POST /v1/account/:accountId/transaction. The API validates
 * `originalAmount` and `exchangeRate` as strings (a JSON number is a 400), so
 * every amount is sent as a string; the original-currency fields are sent only
 * together with an original amount.
 */
export const buildCreateTransactionPayload = ({
  categoryId,
  description,
  destinationAccountId,
  exchangeRate,
  notes,
  incomingDescription,
  originalAmount,
  originalCurrencyId,
  outgoingDescription,
  settlementAmount,
  settlementCurrencyId,
  tagIds,
  transactionDate,
  transactionMerchantId,
  transactionMerchantName,
  transactionTypeId,
}: Omit<CreateTransactionRequest, "accountId">) => {
  const hasOriginalAmount = originalAmount !== undefined;

  return {
    ...(destinationAccountId === undefined ? { categoryId } : {}),
    description,
    destinationAccountId,
    exchangeRate: hasOriginalAmount ? stringifyAmount(exchangeRate) : undefined,
    notes,
    incomingDescription,
    originalAmount: stringifyAmount(originalAmount),
    originalCurrencyId: hasOriginalAmount ? originalCurrencyId : undefined,
    outgoingDescription,
    settlementAmount: stringifyAmount(settlementAmount),
    settlementCurrencyId,
    // Sent only when there are tags, so an API without tag support never sees the field.
    ...(tagIds && tagIds.length > 0 ? { tagIds } : {}),
    transactionDate,
    ...(transactionMerchantId !== undefined ? { transactionMerchantId } : {}),
    ...(transactionMerchantName !== undefined ? { transactionMerchantName } : {}),
    transactionTypeId,
  };
};

const useCreateTransaction = () => {
  return useMutation({
    mutationFn: ({ accountId, ...request }: CreateTransactionRequest) =>
      api.post(
        `/v1/account/${accountId}/transaction`,
        buildCreateTransactionPayload(request),
      ),
  });
};

export default useCreateTransaction;
