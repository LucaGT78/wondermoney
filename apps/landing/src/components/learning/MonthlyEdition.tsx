/**
 * A monthly edition's own parts, rendered on the server with no JavaScript (no `client:`
 * directive): "O essencial", one section per area with a card per change, "Ainda por publicar"
 * and "Próximas datas". The layout comes from `buildMonthlyEditionView` (`lib/monthlyEdition.ts`);
 * the frontmatter is documented in `content/schemas.ts` and the landing AGENTS.md.
 */
import {
  ArrowRight,
  CalendarClock,
  CalendarDays,
  CircleCheck,
  ExternalLink,
  FilePen,
  FileText,
  Hourglass,
  House,
  Landmark,
  ListChecks,
  PiggyBank,
  Stamp,
  Wallet,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { MonthlySection, MonthlyStatus } from "@/content/schemas";
import { sectionNumber } from "@/lib/articleOutline";
import type { MonthlyEditionBlock, MonthlyEditionView, MonthlyItemView, MonthlyToolLink } from "@/lib/monthlyEdition";
import type { Lang } from "@/lib/routes";
import { getTranslations, type Translate } from "@/lib/translations";
import { cn } from "@/lib/utils";

export const MONTHLY_SECTION_ICONS: Record<MonthlySection, LucideIcon> = {
  taxes: Landmark,
  pay: Wallet,
  housing: House,
  savings: PiggyBank,
  energy: Zap,
  deadlines: CalendarClock,
};

const STATUS_STYLE: Record<MonthlyStatus, { icon: LucideIcon; className: string }> = {
  "in-force": { icon: CircleCheck, className: "bg-success/10 text-success-text" },
  published: { icon: Stamp, className: "bg-info/10 text-info-text" },
  approved: { icon: Hourglass, className: "bg-warning/10 text-warning-text" },
  proposal: { icon: FilePen, className: "bg-muted text-muted-foreground" },
};

const iconProps = { "aria-hidden": true, strokeWidth: 1.5 } as const;

/** A value in the financial face when it holds a figure ("870 €"), in the body face when it is words ("Sem teto"). */
const valueFace = (value: string) => (/\d/.test(value) ? "font-mono" : "font-sans");

export function MonthlyStatusChip({ status, t }: { status: MonthlyStatus; t: Translate }) {
  const { icon: Icon, className } = STATUS_STYLE[status];
  return (
    <span
      data-status={status}
      className={cn("inline-flex shrink-0 items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs font-medium", className)}
    >
      <Icon {...iconProps} className="size-3.5" />
      {t(`learn.monthly.edition.status.${status}`)}
    </span>
  );
}

function EffectiveDate({ item, t }: { item: MonthlyItemView; t: Translate }) {
  return (
    <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
      <CalendarDays {...iconProps} className="size-4" />
      <span className="sr-only">{t("learn.monthly.edition.effectiveDate")}: </span>
      <time dateTime={item.effectiveDate}>{item.dateLabel}</time>
    </span>
  );
}

function BeforeAfter({ item, t }: { item: MonthlyItemView; t: Translate }) {
  if (!item.after) return null;
  return (
    <p data-monthly-values className="flex flex-wrap items-baseline gap-x-2 text-lg">
      {item.before && (
        <>
          <span className={cn("whitespace-nowrap text-muted-foreground", valueFace(item.before))}>
            <span className="sr-only">{t("learn.monthly.edition.before")}: </span>
            {item.before}
          </span>{" "}
          <ArrowRight {...iconProps} className="size-4 self-center text-muted-foreground" />
        </>
      )}
      <span className={cn("whitespace-nowrap font-semibold text-foreground", valueFace(item.after))}>
        {item.before && <span className="sr-only">{t("learn.monthly.edition.after")}: </span>}
        {item.after}
      </span>
    </p>
  );
}

function SourceLink({ source, t }: { source: { title: string; url: string }; t: Translate }) {
  return (
    <a
      href={source.url}
      target="_blank"
      rel="noopener noreferrer"
      data-monthly-source
      className="inline-flex min-w-0 items-start gap-1.5 text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
    >
      <FileText {...iconProps} className="mt-0.5 size-4 shrink-0" />
      <span className="sr-only">{t("learn.monthly.edition.source")}: </span>
      <span>
        {source.title}
        <ExternalLink {...iconProps} className="ml-1 inline size-3 align-[-0.05em]" />
      </span>
    </a>
  );
}

function ToolLink({ tool, t }: { tool: MonthlyToolLink; t: Translate }) {
  const Icon = tool.icon;
  return (
    <a
      href={tool.href}
      data-monthly-tool
      className="inline-flex shrink-0 items-center gap-1.5 font-medium text-primary underline-offset-2 hover:underline"
    >
      <Icon {...iconProps} className="size-4" />
      <span className="sr-only">{t("global.relatedContent.calculator")}: </span>
      {tool.title}
    </a>
  );
}

export function MonthlyItemCard({ item, t, showSection = false }: { item: MonthlyItemView; t: Translate; showSection?: boolean }) {
  const SectionIcon = MONTHLY_SECTION_ICONS[item.section];
  return (
    <article id={item.id} data-monthly-item={item.id} className="scroll-mt-24 rounded-card border border-border bg-card p-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <MonthlyStatusChip status={item.status} t={t} />
        <EffectiveDate item={item} t={t} />
        {showSection && (
          <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
            <SectionIcon {...iconProps} className="size-4" />
            {t(`learn.monthly.edition.sections.${item.section}`)}
          </span>
        )}
      </div>
      <h3 className="mt-3 text-lg font-semibold leading-snug text-foreground">{item.title}</h3>
      {item.detail && <p className="mt-1.5 text-base leading-relaxed text-ink-2">{item.detail}</p>}
      {item.after && (
        <div className="mt-3">
          <BeforeAfter item={item} t={t} />
        </div>
      )}
      <div className="mt-4 flex flex-col gap-2 border-t border-border-2 pt-3 text-sm sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <SourceLink source={item.source} t={t} />
        {item.tool && <ToolLink tool={item.tool} t={t} />}
      </div>
    </article>
  );
}

/**
 * "O essencial": one line per chosen change, linking its card. On the hub, `editionHref` points
 * the lines at the edition's page.
 */
export function MonthlyEssentials({
  view,
  locale,
  editionHref = "",
  headingLevel = 2,
}: {
  view: MonthlyEditionView;
  locale: Lang;
  editionHref?: string;
  headingLevel?: 2 | 3;
}) {
  if (view.essentials.length === 0) return null;
  const t = getTranslations(locale);
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <section aria-labelledby="monthly-essentials" data-monthly-essentials className="rounded-card border border-border bg-card p-5 sm:p-6">
      <Heading id="monthly-essentials" className="flex items-center gap-2 text-lg font-semibold text-foreground">
        <ListChecks {...iconProps} className="size-5 text-primary" />
        {t("learn.monthly.edition.essentials")}
      </Heading>
      <ul className="mt-3 divide-y divide-border-2">
        {view.essentials.map((item) => {
          const Icon = MONTHLY_SECTION_ICONS[item.section];
          return (
            <li key={item.id} className="flex items-start gap-3 py-3 last:pb-0">
              <Icon {...iconProps} className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <a href={`${editionHref}#${item.id}`} className="font-medium text-foreground underline-offset-2 hover:underline">
                  {item.title}
                </a>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <MonthlyStatusChip status={item.status} t={t} />
                  <EffectiveDate item={item} t={t} />
                </div>
              </div>
              {item.after && (
                <span data-monthly-values className={cn("shrink-0 whitespace-nowrap text-base font-semibold text-foreground", valueFace(item.after))}>
                  {item.after}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function BlockHeading({ block, index, numbered }: { block: MonthlyEditionBlock; index: number; numbered: boolean }) {
  const Icon =
    block.kind === "section" ? MONTHLY_SECTION_ICONS[block.section] : block.kind === "pending" ? Hourglass : CalendarDays;
  return (
    <h2 id={block.heading.id}>
      {numbered && (
        <span aria-hidden="true" className="mb-2 block font-mono text-sm font-medium tracking-normal text-primary">
          {sectionNumber(index)}
        </span>
      )}
      <span className="inline-flex items-center gap-2.5">
        <Icon {...iconProps} className="size-6 shrink-0 text-muted-foreground" />
        {block.heading.title}
      </span>
    </h2>
  );
}

/** The sections, "Ainda por publicar" and "Próximas datas", numbered like the page's other sections. */
export function MonthlyEditionSections({
  view,
  locale,
  numbered,
}: {
  view: MonthlyEditionView;
  locale: Lang;
  /** Whether the page numbers its headings (two or more sections in all). */
  numbered: boolean;
}) {
  const t = getTranslations(locale);
  return (
    <>
      {view.blocks.map((block, index) => (
        <section key={block.heading.id} data-monthly-block={block.kind} className="prose prose-lg article-prose">
          <BlockHeading block={block} index={index} numbered={numbered} />
          {block.kind === "upcoming" ? (
            <ol className="not-prose divide-y divide-border-2 border-y border-border-2">
              {block.dates.map((date) => (
                <li key={`${date.date}-${date.title}`} className="flex flex-col gap-1.5 py-3 sm:flex-row sm:gap-4">
                  <time dateTime={date.date} className="text-sm font-medium text-foreground sm:w-44 sm:shrink-0">
                    {date.dateLabel}
                  </time>
                  <div className="min-w-0 flex-1">
                    <p className="text-base text-foreground">{date.title}</p>
                    <div className="mt-1 flex flex-col gap-1.5 text-sm sm:flex-row sm:flex-wrap sm:gap-x-4">
                      <SourceLink source={date.source} t={t} />
                      {date.tool && <ToolLink tool={date.tool} t={t} />}
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <div className="not-prose space-y-4">
              {block.items.map((item) => (
                <MonthlyItemCard key={item.id} item={item} t={t} showSection={block.kind === "pending"} />
              ))}
            </div>
          )}
        </section>
      ))}
    </>
  );
}
