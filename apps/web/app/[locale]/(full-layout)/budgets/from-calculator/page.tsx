import { cookies } from "next/headers";

import { CalculatorBudgetHandoffReview } from "@/components/budget/CalculatorBudgetHandoffReview";
import { CalculatorHandoffEmptyState } from "@/components/calculator-handoff/CalculatorHandoffEmptyState";
import { getServerApi } from "@/lib/api/api-server";
import { getBudgetsFull } from "@/lib/api/budget/useBudgetsFull";
import {
  CALCULATOR_HANDOFF_COOKIE_NAME,
  decodeCalculatorHandoffCookie,
} from "@/lib/calculator-handoff/schema";

export default async function BudgetFromCalculatorPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const api = await getServerApi(locale);

  const cookieStore = await cookies();
  const payload = decodeCalculatorHandoffCookie(
    cookieStore.get(CALCULATOR_HANDOFF_COOKIE_NAME)?.value,
  );

  if (!payload || payload.target !== "budget") {
    return <CalculatorHandoffEmptyState target="budget" />;
  }

  const { budgets } = await getBudgetsFull(api);

  return (
    <CalculatorBudgetHandoffReview
      handoff={payload}
      budgets={budgets ?? []}
    />
  );
}
