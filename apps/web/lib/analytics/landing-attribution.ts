import {
  ANALYTICS_REFERRER_CLASSES,
  type AnalyticsReferrerClass,
} from "@wondermoney/shared/analytics";

/**
 * The shapes of the three values the wonder.money website adds to its signup links
 * (`landing-source.ts`), with no consent check: what a value must look like before the app
 * passes it on. Free of browser code, so the server (the calculator handoff route) checks them
 * too.
 */

// The API's `LANDING_SOURCE_PATTERN` (apps/api/src/validators/auth.ts): a camelCase route id.
const LANDING_SOURCE_PATTERN = /^[a-z][A-Za-z0-9]{1,63}$/u;

// The API's `LANDING_VISITOR_ID_PATTERN` (apps/api/src/services/analytics/analytics-ids.ts):
// posthog-js's anonymous id, a lowercase UUID version 7, which no account id can be.
const LANDING_VISITOR_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

/** Whether `value` is shaped like a landing source: a website page's route id. */
export function isLandingSource(
  value: null | string | undefined,
): value is string {
  return typeof value === "string" && LANDING_SOURCE_PATTERN.test(value);
}

/** Whether `value` is one of the catalogue's referrer classes. */
export function isReferrerClass(
  value: null | string | undefined,
): value is AnalyticsReferrerClass {
  return (
    ANALYTICS_REFERRER_CLASSES as readonly (null | string | undefined)[]
  ).includes(value);
}

/** Whether `value` is shaped like the website visitor's PostHog id. */
export function isLandingVisitorId(
  value: null | string | undefined,
): value is string {
  return typeof value === "string" && LANDING_VISITOR_PATTERN.test(value);
}
