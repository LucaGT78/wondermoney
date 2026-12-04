/**
 * A monthly edition as its page lays it out ("O essencial", the fixed sections, "Ainda por
 * publicar", "Próximas datas"), from the content entry `buildMonthlyItems` returns. Pure, so the
 * layout rules are tested without rendering; `MonthlyEdition.tsx` draws it.
 */
import type { LucideIcon } from "lucide-react";
import { MONTHLY_PENDING_STATUSES, MONTHLY_SECTIONS, type MonthlySection } from "@/content/schemas";
import { buildOutline, type OutlineEntry } from "./articleOutline";
import type { MonthlyContent, MonthlyItem, MonthlyUpcoming } from "./contentEntries";
import { toIntlLocale } from "./numberFormat";
import { resolveCalculatorRouteIdFromLegacy, toLocalizedPath, TOOL_ROUTE_IDS, type Lang } from "./routes";
import { getToolCatalogEntry, type CatalogRouteId } from "./toolsCatalog";
import type { Translate } from "./translations";

export type MonthlyToolLink = { href: string; title: string; icon: LucideIcon };

export type MonthlyItemView = MonthlyItem & {
  /** The effective date as the page prints it ("1 de janeiro de 2027"). */
  dateLabel: string;
  tool?: MonthlyToolLink;
};

export type MonthlyUpcomingView = MonthlyUpcoming & { dateLabel: string; tool?: MonthlyToolLink };

export type MonthlyEditionBlock =
  | { kind: "section"; section: MonthlySection; heading: OutlineEntry; items: MonthlyItemView[] }
  | { kind: "pending"; heading: OutlineEntry; items: MonthlyItemView[] }
  | { kind: "upcoming"; heading: OutlineEntry; dates: MonthlyUpcomingView[] };

export type MonthlyEditionView = {
  /** "O essencial", in the order the edition lists them. */
  essentials: MonthlyItemView[];
  /** The blocks with something in them, in page order: the sections, then pending, then dates. */
  blocks: MonthlyEditionBlock[];
};

const isCatalogRoute = (routeId: string | undefined): routeId is CatalogRouteId =>
  routeId === "pageFireCalculator" || (TOOL_ROUTE_IDS as readonly string[]).includes(routeId ?? "");

/** The tool a monthly item links to, by its short name; `buildMonthlyItems` has checked that it resolves. */
export function monthlyToolLink(value: string | undefined, locale: Lang, t: Translate): MonthlyToolLink | undefined {
  if (!value) return undefined;
  const routeId = resolveCalculatorRouteIdFromLegacy(value, locale);
  if (!isCatalogRoute(routeId)) throw new Error(`Monthly content names the calculator "${value}", which is no tool`);
  const { key, icon } = getToolCatalogEntry(routeId);
  return { href: toLocalizedPath(routeId, locale), title: t(`tools.${key}.shortName`), icon };
}

/** A `YYYY-MM-DD` day in the page's language, read in UTC so it never slips a day. */
export function formatMonthlyDay(day: string, locale: Lang): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString(toIntlLocale(locale), {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

const isPending = (item: MonthlyItem) => MONTHLY_PENDING_STATUSES.includes(item.status);

export function buildMonthlyEditionView(edition: MonthlyContent, locale: Lang, t: Translate): MonthlyEditionView {
  const itemView = (item: MonthlyItem): MonthlyItemView => ({
    ...item,
    dateLabel: formatMonthlyDay(item.effectiveDate, locale),
    tool: monthlyToolLink(item.relatedCalculator, locale, t),
  });
  const items = edition.items.map(itemView);
  const pending = items.filter(isPending);

  const drafts: Array<{ title: string; block: (heading: OutlineEntry) => MonthlyEditionBlock }> = [];
  for (const section of MONTHLY_SECTIONS) {
    const inSection = items.filter((item) => item.section === section && !isPending(item));
    if (inSection.length > 0) {
      drafts.push({ title: t(`learn.monthly.edition.sections.${section}`), block: (heading) => ({ kind: "section", section, heading, items: inSection }) });
    }
  }
  if (pending.length > 0) {
    drafts.push({ title: t("learn.monthly.edition.pending"), block: (heading) => ({ kind: "pending", heading, items: pending }) });
  }
  if (edition.upcoming.length > 0) {
    const dates = edition.upcoming.map((date) => ({
      ...date,
      dateLabel: formatMonthlyDay(date.date, locale),
      tool: monthlyToolLink(date.relatedCalculator, locale, t),
    }));
    drafts.push({ title: t("learn.monthly.edition.upcoming"), block: (heading) => ({ kind: "upcoming", heading, dates }) });
  }

  const outline = buildOutline(drafts.map((draft) => draft.title));
  // Item ids are the cards' anchors: one that matched a heading's would break both links.
  for (const item of items) {
    if (outline.some((heading) => heading.id === item.id)) {
      throw new Error(`monthly/${edition.id}: the item id "${item.id}" is also a heading's anchor; rename the item`);
    }
  }

  const byId = new Map(items.map((item) => [item.id, item]));
  return {
    essentials: (edition.essentials ?? []).flatMap((id) => byId.get(id) ?? []),
    blocks: drafts.map((draft, index) => draft.block(outline[index])),
  };
}

/** The headings the hero's quick-jump chips list, in page order. */
export const monthlyEditionOutline = (view: MonthlyEditionView): OutlineEntry[] => view.blocks.map((block) => block.heading);
