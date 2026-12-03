import { useMutation } from "@tanstack/react-query";
import type { AxiosInstance } from "axios";

import api from "../api";
import type { BudgetIncome } from "./useBudgetTemplateByYearAndMonth";

/** An income as a budget stores it: `amount` is its monthly equivalent, beside its frequency. */
export interface BudgetIncomeInput {
  name: string;
  amount: number;
  isRecurrent: boolean;
  recurrency?: string;
}

export interface BudgetAddIncomesRequest {
  budgetKey: number;
  incomes: BudgetIncomeInput[];
}

export interface BudgetAddIncomesResponse {
  incomes: (BudgetIncome & { budgetTemplateIncomeKey: number })[];
}

export type BudgetAddIncomesClient = Pick<AxiosInstance, "post">;

/**
 * Adds incomes to an existing budget. An income named like one the budget already has (case and
 * surrounding spaces aside) replaces that income's amount and frequency; the API answers with all
 * of the budget's incomes.
 */
export function addBudgetIncomes(
  { budgetKey, incomes }: BudgetAddIncomesRequest,
  apiClient: BudgetAddIncomesClient = api,
) {
  return apiClient.post<BudgetAddIncomesResponse>(
    `/v1/budget/${budgetKey}/incomes`,
    { incomes },
  );
}

/** The API's rule for "the same income": its name, without case or surrounding spaces. */
export function budgetIncomeNameKey(name: string) {
  return name.trim().toLocaleLowerCase();
}

const useAddBudgetIncomes = () => {
  return useMutation({
    mutationFn: (request: BudgetAddIncomesRequest) => addBudgetIncomes(request),
  });
};

export default useAddBudgetIncomes;
