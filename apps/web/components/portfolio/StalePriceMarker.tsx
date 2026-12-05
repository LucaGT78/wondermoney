"use client";

import { History, SearchX } from "lucide-react";
import { useTranslations } from "next-intl";

/**
 * Beside a holding's price when it is the last one stored, because the
 * market-data provider no longer knows the symbol (`priceStale`). A small
 * glyph in the quiet warning ink; the sentence is its hover title and what a
 * screen reader announces.
 */
export function StalePriceMarker() {
  const t = useTranslations();
  const description = t("holding-price-stale");
  return (
    <span
      title={description}
      className="text-warning-text inline-flex shrink-0 items-center"
    >
      <History aria-hidden="true" className="size-3.5" />
      <span className="sr-only">{description}</span>
    </span>
  );
}

/**
 * In place of a holding's price when there is none at all and the
 * market-data provider doesn't recognise the symbol (`symbolUnrecognised`),
 * so no price is on its way. A short visible label; the full sentence is its
 * hover title and what a screen reader announces.
 */
export function SymbolUnrecognisedMarker() {
  const t = useTranslations();
  const description = t("holding-symbol-unrecognised");
  return (
    <span
      title={description}
      className="text-warning-text inline-flex items-center gap-1 text-xs whitespace-nowrap"
    >
      <SearchX aria-hidden="true" className="size-3.5 shrink-0" />
      <span aria-hidden="true">{t("holding-symbol-unrecognised-label")}</span>
      <span className="sr-only">{description}</span>
    </span>
  );
}
