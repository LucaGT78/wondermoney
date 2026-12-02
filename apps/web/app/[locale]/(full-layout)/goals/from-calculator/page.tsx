import { cookies } from "next/headers";

import { CalculatorHandoffEmptyState } from "@/components/calculator-handoff/CalculatorHandoffEmptyState";
import { CalculatorGoalHandoffReview } from "@/components/goals/CalculatorGoalHandoffReview";
import { requireServerAuth } from "@/lib/auth/server-auth";
import {
  CALCULATOR_HANDOFF_COOKIE_NAME,
  decodeCalculatorHandoffCookie,
} from "@/lib/calculator-handoff/schema";

export default async function GoalFromCalculatorPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  await requireServerAuth(locale);

  const cookieStore = await cookies();
  const payload = decodeCalculatorHandoffCookie(
    cookieStore.get(CALCULATOR_HANDOFF_COOKIE_NAME)?.value,
  );

  if (!payload || payload.target !== "goal") {
    return <CalculatorHandoffEmptyState target="goal" />;
  }

  return <CalculatorGoalHandoffReview handoff={payload} />;
}
