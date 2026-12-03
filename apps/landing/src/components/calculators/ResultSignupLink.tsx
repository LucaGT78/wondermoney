import { ArrowRight } from "lucide-react";
import { appSignupUrl } from "@/lib/appLinks";
import { getPageType, pushGtmEvent } from "@/lib/gtm";
import { getLandingSource } from "@/lib/landingSource";
import { useTranslations } from "@/lib/reactTranslations";
import { cn } from "@/lib/utils";

/** What the line offers to track, worded for the tool it sits under (`tools.resultSignup.*`). */
export const RESULT_SIGNUP_TOPICS = [
  "default",
  "budget",
  "dividends",
  "electricity",
  "investments",
  "loans",
  "netWorth",
  "savings",
] as const;

export type ResultSignupTopic = (typeof RESULT_SIGNUP_TOPICS)[number];

interface Props {
  topic?: ResultSignupTopic;
  className?: string;
}

/**
 * Records a followed link from a calculator's result into the app's signup: `cta_click` at
 * `cta_position: "result"`, with the page's landing source, so signups can be read per tool.
 */
export function trackResultSignupClick(): void {
  pushGtmEvent({
    event: "cta_click",
    cta_position: "result",
    page_type: getPageType(),
    landing_source: getLandingSource(),
  });
}

/**
 * The one line under a calculator's result that leads into the app: a link to signup, not a
 * second primary button. Render it only while the result is valid. Following it records
 * `cta_click` at `cta_position: "result"` with the page's landing source, and the layout adds the
 * signup attribution to the link (`landingSource.ts`). Tools that carry their figures into the app
 * show `CalculatorHandoffCard` instead.
 */
export default function ResultSignupLink({ topic = "default", className }: Props) {
  const { t, locale } = useTranslations();
  return (
    <p data-result-signup className={cn("text-sm print:hidden", className)}>
      <a
        href={appSignupUrl(locale)}
        onClick={trackResultSignupClick}
        className="inline-flex items-center gap-1.5 font-medium text-primary underline decoration-primary/40 underline-offset-4 hover:opacity-80"
      >
        {t(`tools.resultSignup.${topic}`)}
        <ArrowRight aria-hidden="true" className="size-3.5 shrink-0" />
      </a>
    </p>
  );
}
