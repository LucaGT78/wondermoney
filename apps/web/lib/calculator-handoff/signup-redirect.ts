import {
  isLandingSource,
  isLandingVisitorId,
  isReferrerClass,
} from "@/lib/analytics/landing-attribution";

import {
  calculatorHandoffDestinationPath,
  type CalculatorHandoffPayload,
} from "./schema";

/**
 * The website's signup attribution riding the handoff form beside the payload: the calculator
 * page's route id, where the visit came from, and the visitor's PostHog id. The website fills them
 * only while its analytics is on, as it does on its signup links
 * (`apps/landing/src/lib/landingSource.ts`).
 */
export const CALCULATOR_HANDOFF_ATTRIBUTION_FIELDS = {
  landingSource: "landing_source",
  landingVisitorId: "landing_visitor",
  referrerClass: "referrer_class",
} as const;

export type CalculatorHandoffAttribution = Readonly<{
  landingSource?: string;
  landingVisitorId?: string;
  referrerClass?: string;
}>;

/** The attribution fields of a handoff form, each dropped unless it has the expected shape. */
export function readCalculatorHandoffAttribution(fields: {
  get(name: string): null | string;
}): CalculatorHandoffAttribution {
  const landingSource = fields.get(
    CALCULATOR_HANDOFF_ATTRIBUTION_FIELDS.landingSource,
  );
  const referrerClass = fields.get(
    CALCULATOR_HANDOFF_ATTRIBUTION_FIELDS.referrerClass,
  );
  const landingVisitorId = fields.get(
    CALCULATOR_HANDOFF_ATTRIBUTION_FIELDS.landingVisitorId,
  );
  return {
    ...(isLandingSource(landingSource) ? { landingSource } : {}),
    ...(isReferrerClass(referrerClass) ? { referrerClass } : {}),
    ...(isLandingVisitorId(landingVisitorId) ? { landingVisitorId } : {}),
  };
}

/**
 * Where a signed-out visitor goes with a handoff: the signup page in the handoff's language,
 * returning to the review screen once the account exists (`next`), with the website's
 * attribution as the signup page reads it from a website signup link. The figures stay in the
 * cookie; the URL carries none.
 */
export function calculatorHandoffSignupPath(
  payload: Pick<CalculatorHandoffPayload, "locale" | "target">,
  attribution: CalculatorHandoffAttribution,
): string {
  const params = new URLSearchParams({
    next: calculatorHandoffDestinationPath(payload),
  });
  for (const [key, field] of Object.entries(
    CALCULATOR_HANDOFF_ATTRIBUTION_FIELDS,
  ) as [keyof CalculatorHandoffAttribution, string][]) {
    const value = attribution[key];
    if (value) params.set(field, value);
  }
  return `/${payload.locale}/auth/signup?${params.toString()}`;
}
