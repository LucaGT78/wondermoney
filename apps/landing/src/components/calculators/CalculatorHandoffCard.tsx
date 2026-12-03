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
import {
  LANDING_SOURCE_PARAM,
  LANDING_VISITOR_PARAM,
  consentedSignupAttribution,
  getLandingSource,
} from "@/lib/landingSource";
import { getPostHogVisitorId } from "@/lib/posthog";
import { REFERRER_CLASS_PARAM } from "@/lib/referrerClass";
import { useTranslations } from "@/lib/reactTranslations";

interface CalculatorHandoffCardProps {
  readonly budget?: CalculatorBudgetHandoffPayload | null;
  readonly goal?: CalculatorGoalHandoffPayload | null;
  /** Which action is primary when both budget and goal are available. Defaults to `"budget"`. */
  readonly primaryTarget?: "budget" | "goal";
}

/**
 * The signup attribution fields the form sends beside its payload, filled as it is submitted while
 * the visitor has analytics on, as a signup link would be (`landingSource.ts`). The app passes them
 * to its signup page when the visitor is signed out.
 */
const ATTRIBUTION_FIELDS = [LANDING_SOURCE_PARAM, REFERRER_CLASS_PARAM, LANDING_VISITOR_PARAM] as const;

function fillAttribution(form: HTMLFormElement): void {
  const attribution = consentedSignupAttribution(document, { visitorId: getPostHogVisitorId });
  const values: Record<(typeof ATTRIBUTION_FIELDS)[number], string | undefined> = {
    [LANDING_SOURCE_PARAM]: attribution.landingSource,
    [REFERRER_CLASS_PARAM]: attribution.referrerClass,
    [LANDING_VISITOR_PARAM]: attribution.visitorId,
  };
  for (const name of ATTRIBUTION_FIELDS) {
    const field = form.elements.namedItem(name);
    if (field instanceof HTMLInputElement) {
      field.value = values[name] ?? "";
      // An empty field is left out of the request.
      field.disabled = !field.value;
    }
  }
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

  const handleSubmit = (form: HTMLFormElement, payload: CalculatorHandoffPayload) => {
    fillAttribution(form);
    // Metadata only: never amounts, tax figures, or personal details.
    pushGtmEvent(buildHandoffAnalyticsPayload(payload, getPageType(), getLandingSource()));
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
            onSubmit={(event) => handleSubmit(event.currentTarget, payload)}
          >
            <input
              type="hidden"
              name="payload"
              value={serializeCalculatorHandoff(payload)}
            />
            {ATTRIBUTION_FIELDS.map((name) => (
              <input key={name} type="hidden" name={name} defaultValue="" disabled />
            ))}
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
