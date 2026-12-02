import { useEffect, useId, useState } from "react";
import { Copy, Printer } from "lucide-react";
import { formatNextStepsShareText, getToolNextSteps, toCanonicalUrl } from "@/lib/decisionPaths";
import { useTranslations } from "@/lib/reactTranslations";
import { toLocalizedPath, type ToolRouteId } from "@/lib/routes";
import { cn } from "@/lib/utils";

interface Props {
  routeId: ToolRouteId;
  /** Optional shared result URL (such as a fragment link) included when copying or sharing next steps. */
  shareUrl?: string;
  className?: string;
}

/**
 * Contextual decision-order next steps inside a calculator result panel.
 * Reuses the calm hairline-divided link list pattern, keeps links visible with
 * their canonical URLs when printed, and lets visitors copy or share the result
 * URL together with its next-step links.
 */
export default function CalculatorNextSteps({ routeId, shareUrl, className }: Props) {
  const { t, locale } = useTranslations();
  const headingId = useId();
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const steps = getToolNextSteps(routeId, locale, t);

  useEffect(() => {
    if (copyState === "idle") return;
    const timer = window.setTimeout(() => setCopyState("idle"), 3000);
    return () => window.clearTimeout(timer);
  }, [copyState]);

  if (steps.length === 0) return null;

  const handleCopy = async () => {
    const fallbackUrl = toCanonicalUrl(toLocalizedPath(routeId, locale));
    const currentUrl =
      shareUrl ??
      (typeof window !== "undefined" && window.location.origin.startsWith("http")
        ? window.location.href
        : fallbackUrl);
    const text = formatNextStepsShareText({ routeId, locale, t, currentUrl });

    try {
      if (
        typeof navigator !== "undefined" &&
        typeof navigator.share === "function" &&
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(pointer: coarse)").matches
      ) {
        await navigator.share({ title: document.title, text, url: currentUrl });
        return;
      }
      await navigator.clipboard.writeText(text);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  };

  const handlePrint = () => {
    if (typeof window !== "undefined" && typeof window.print === "function") {
      window.print();
    }
  };

  return (
    <nav
      aria-labelledby={headingId}
      data-next-steps={routeId}
      className={cn("calculator-next-steps border-t border-border pt-4", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={headingId} className="text-sm font-semibold text-foreground">
          {t("tools.nextSteps.title")}
        </h2>
        <div className="flex items-center gap-3 print:hidden">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded-sm text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <Copy aria-hidden="true" className="size-3.5" />
            {t("tools.nextSteps.copy")}
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1 rounded-sm text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <Printer aria-hidden="true" className="size-3.5" />
            {t("tools.nextSteps.print")}
          </button>
          <span role="status" className="text-xs text-muted-foreground">
            {copyState === "copied"
              ? t("tools.nextSteps.copied")
              : copyState === "failed"
                ? t("tools.nextSteps.copyFailed")
                : ""}
          </span>
        </div>
      </div>

      <div className="mt-2 space-y-2">
        {steps.map((step) => (
          <p key={step.href} className="text-sm leading-5">
            <a
              href={step.href}
              data-next-step-href={step.canonicalUrl}
              className="font-medium text-primary underline decoration-primary/40 underline-offset-4 hover:opacity-80"
            >
              {step.label}
            </a>
            <span
              aria-hidden="true"
              className="next-step-print-url mt-0.5 hidden break-all text-xs text-muted-foreground print:block"
            >
              {step.canonicalUrl}
            </span>
          </p>
        ))}
      </div>
    </nav>
  );
}
