import { Button } from "@/components/ui/button";
import { appCalculatorHandoffUrl } from "@/lib/appLinks";
import {
  buildHandoffAnalyticsPayload,
  serializeCalculatorHandoff,
  type CalculatorBudgetHandoffPayload,
  type CalculatorGoalHandoffPayload,
  type CalculatorHandoffPayload,
} from "@/lib/calculatorHandoff";
import { getPageType, pushGtmEvent } from "@/lib/gtm";
import { useTranslations } from "@/lib/reactTranslations";

interface CalculatorHandoffCardProps {
  readonly budget?: CalculatorBudgetHandoffPayload | null;
  readonly goal?: CalculatorGoalHandoffPayload | null;
  /** Which action is primary when both budget and goal are available. Defaults to `"budget"`. */
  readonly primaryTarget?: "budget" | "goal";
}

/**
 * User-initiated handoff panel placed inside a calculator's result card (separated by a hairline
 * divider, never a nested bordered card). Submits via HTTP POST to `app.wonder.money` so personal
 * tax and housing amounts never appear in URLs, query strings, browser history, or analytics.
 */
export default function CalculatorHandoffCard({
  budget = null,
  goal = null,
  primaryTarget = "budget",
}: CalculatorHandoffCardProps) {
  const { t } = useTranslations();

  if (!budget && !goal) return null;

  const actionUrl = appCalculatorHandoffUrl();

  const handleSubmit = (payload: CalculatorHandoffPayload) => {
    // Metadata only: never amounts, tax figures, or personal details.
    pushGtmEvent(buildHandoffAnalyticsPayload(payload, getPageType()));
  };

  const actions: Array<{
    readonly payload: CalculatorHandoffPayload;
    readonly label: string;
    readonly variant: "default" | "secondary";
  }> = [];

  if (budget && goal) {
    const budgetFirst = primaryTarget === "budget";
    const ordered: ReadonlyArray<CalculatorHandoffPayload> = budgetFirst
      ? [budget, goal]
      : [goal, budget];
    ordered.forEach((payload, index) => {
      actions.push({
        payload,
        label:
          payload.target === "budget"
            ? t("tools.handoff.carryToBudget")
            : t("tools.handoff.carryToGoal"),
        variant: index === 0 ? "default" : "secondary",
      });
    });
  } else if (budget) {
    actions.push({
      payload: budget,
      label: t("tools.handoff.carryToBudget"),
      variant: "default",
    });
  } else if (goal) {
    actions.push({
      payload: goal,
      label: t("tools.handoff.carryToGoal"),
      variant: "default",
    });
  }

  return (
    <div
      className="space-y-3 border-t border-border pt-4"
      data-calculator-handoff="true"
    >
      <div className="space-y-1">
        <p className="text-sm font-semibold text-foreground">
          {t("tools.handoff.title")}
        </p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {t("tools.handoff.description")}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {actions.map(({ payload, label, variant }) => (
          <form
            key={payload.target}
            method="POST"
            action={actionUrl}
            onSubmit={() => handleSubmit(payload)}
          >
            <input
              type="hidden"
              name="payload"
              value={serializeCalculatorHandoff(payload)}
            />
            <Button type="submit" variant={variant} size="sm">
              {label}
            </Button>
          </form>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        {t("tools.handoff.privacyNote")}
      </p>
    </div>
  );
}
