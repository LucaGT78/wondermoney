/**
 * Frontmatter schemas of the learn content in `src/content/` (guides, glossary terms, monthly
 * indicators). `src/content.config.ts` binds them to the collections; they live in a plain
 * module so the tests can validate every file without Astro's virtual modules.
 *
 * Each document is one Markdown file per locale, `src/content/<collection>/<locale>/<slug>.md`:
 * the directory is the locale, the file name is the URL slug, and the Markdown body is the
 * article (a guide's text, a term's explanation, a monthly item's commentary).
 */
import { z } from "astro/zod";
import { SUPPORTED_LANGS } from "../lib/i18nLocale";
import { resolveCalculatorRouteIdFromLegacy } from "../lib/routes";

/** A URL slug: lowercase ASCII words joined by hyphens. Slugs are routes, so never rename one. */
export const contentSlug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "lowercase-words-with-hyphens");

const text = z.string().trim().min(1);

const referenceSchema = z
  .object({
    title: text.optional(),
    url: z.url().optional(),
    publisher: text.optional(),
  })
  .strict();

const seoFields = {
  /** The page title; defaults to the document's title followed by "— WonderMoney". */
  seoTitle: text.optional(),
  /** The meta description; defaults to the excerpt or definition. */
  seoDescription: text.optional(),
};

/**
 * Pairs the translations of one document across locales (hreflang alternates). Optional; a
 * document without one has no alternates, which is how every exported document arrived.
 */
const topicKey = text.optional();

export const guideSchema = z
  .object({
    title: text,
    excerpt: text,
    /** A `category.<key>` translation key, such as `budgeting` or `investing`. */
    category: text,
    publishedAt: z.coerce.date(),
    lastReviewedAt: z.coerce.date().optional(),
    /**
     * At most three calculator keys such as `net-worth-calculator` (`resolveCalculatorRouteIdFromLegacy` in routes.ts),
     * shown as "Keep reading" cards; the build fails on one that names no tool.
     */
    relatedCalculators: z.array(text).max(3).default([]),
    /** Slugs of glossary terms in the same locale. */
    relatedTerms: z.array(contentSlug).default([]),
    references: z.array(referenceSchema).default([]),
    /** An absolute image URL for social cards. */
    ogImage: z.url().optional(),
    topicKey,
    ...seoFields,
  })
  .strict();

const formulaSchema = z
  .object({
    title: text.optional(),
    expression: text.optional(),
    variables: z
      .array(
        z
          .object({
            label: text.optional(),
            name: text.optional(),
            symbol: text.optional(),
            meaning: text.optional(),
            value: z.union([z.string(), z.number()]).optional(),
          })
          .strict(),
      )
      .optional(),
    notes: text.optional(),
  })
  .strict();

const tableSchema = z
  .object({
    title: text.optional(),
    columns: z.array(z.string()),
    rows: z.array(z.array(z.string())),
  })
  .strict();

export const glossaryTermSchema = z
  .object({
    term: text,
    /** One sentence; the hub card and the meta description use it. */
    definition: text,
    category: text,
    example: text.optional(),
    /** Shown instead of `definition` on the term's page when set. */
    plainDefinition: text.optional(),
    /** When set, it replaces the Markdown explanation on the page. */
    technicalDefinition: text.optional(),
    whyItMatters: text.optional(),
    /** Shown instead of `example`, under the "Mini example" heading. */
    miniExample: text.optional(),
    formula: formulaSchema.optional(),
    miniTable: tableSchema.optional(),
    references: z.array(referenceSchema).default([]),
    /** A calculator key such as `net-worth-calculator` (`resolveCalculatorRouteIdFromLegacy` in routes.ts); the build fails on one that names no tool. */
    relatedCalculator: text.optional(),
    /** The slug of a guide in the same locale. */
    relatedGuide: contentSlug.optional(),
    /** Slugs of other glossary terms in the same locale. */
    relatedTerms: z.array(contentSlug).default([]),
    topicKey,
    ...seoFields,
  })
  .strict();

/**
 * The sections of a monthly edition, in the order the page shows them: taxes, pay and pensions,
 * housing and interest rates, savings, energy, deadlines. Titles in `learn.monthly.edition.sections`.
 */
export const MONTHLY_SECTIONS = ["taxes", "pay", "housing", "savings", "energy", "deadlines"] as const;

/**
 * Where a change stands on the edition's date: `in-force`, `published` (published in the
 * Diário da República, not yet in force), `approved` (approved, awaiting publication) or
 * `proposal`. The last two are listed under "Ainda por publicar" instead of in their section.
 * Chip labels in `learn.monthly.edition.status`.
 */
export const MONTHLY_STATUSES = ["in-force", "published", "approved", "proposal"] as const;
export const MONTHLY_PENDING_STATUSES: ReadonlyArray<MonthlyStatus> = ["approved", "proposal"];

export type MonthlySection = (typeof MONTHLY_SECTIONS)[number];
export type MonthlyStatus = (typeof MONTHLY_STATUSES)[number];

/**
 * The publishers a monthly item may cite, each with its subdomains: the Diário da República,
 * the government (`gov.pt`: Portal das Finanças, DGEG, the State Budget sites…), Parliament,
 * Social Security, the Banco de Portugal, IGCP, INE, ERSE, CMVM, ASF, IHRU's housing portal,
 * IMT, the EU institutions (ECB, EUR-Lex) and EMMI, Euribor's administrator. Add a publisher
 * only when it is the official one for what it publishes; never a calculator or a finance site.
 */
export const OFFICIAL_SOURCE_HOSTS = [
  "diariodarepublica.pt",
  "dre.pt",
  "gov.pt",
  "parlamento.pt",
  "seg-social.pt",
  "bportugal.pt",
  "igcp.pt",
  "ine.pt",
  "erse.pt",
  "cmvm.pt",
  "asf.com.pt",
  "portaldahabitacao.pt",
  "imt-ip.pt",
  "europa.eu",
  "emmi-benchmarks.eu",
] as const;

export function isOfficialSourceUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  const host = url.hostname.toLowerCase();
  return url.protocol === "https:" && OFFICIAL_SOURCE_HOSTS.some((official) => host === official || host.endsWith(`.${official}`));
}

/** The official instrument a monthly item rests on, with its number ("Decreto-Lei n.º 12/2027"). */
const officialSourceSchema = z
  .object({
    title: text,
    url: z.url().refine(isOfficialSourceUrl, `an https link on an official publisher: ${OFFICIAL_SOURCE_HOSTS.join(", ")}`),
  })
  .strict();

/**
 * A tool, by its route id (`toolNetSalary`, steady when a slug changes) or anything else
 * `resolveCalculatorRouteIdFromLegacy` knows; `buildMonthlyItems` checks it in the edition's own
 * locale too.
 */
const toolName = text.refine(
  (value) => SUPPORTED_LANGS.some((lang) => Boolean(resolveCalculatorRouteIdFromLegacy(value, lang))),
  "names no tool: use a route id from TOOL_ROUTE_IDS in src/lib/routes.ts, such as toolNetSalary",
);

/** One change in a monthly edition: a card in its section (or under "Ainda por publicar"). */
const monthlyItemSchema = z
  .object({
    /** Unique in the edition: the card's anchor and what `essentials` names. */
    id: contentSlug,
    section: z.enum(MONTHLY_SECTIONS),
    /** The change, in one line. */
    title: text,
    /** One or two sentences more, when the line is not enough. */
    detail: text.optional(),
    /** The value before and after, as printed ("870 €", "13,00 %"); `before` needs `after`. */
    before: text.optional(),
    after: text.optional(),
    /** When it takes effect (or took effect); for a proposal, the date it proposes. */
    effectiveDate: z.coerce.date(),
    status: z.enum(MONTHLY_STATUSES),
    source: officialSourceSchema,
    relatedCalculator: toolName.optional(),
  })
  .strict()
  .refine((item) => !item.before || item.after, { message: "before needs an after", path: ["after"] });

/** A date to remember in the coming weeks ("Próximas datas"). */
const monthlyUpcomingSchema = z
  .object({
    date: z.coerce.date(),
    title: text,
    source: officialSourceSchema,
    relatedCalculator: toolName.optional(),
  })
  .strict();

export const MONTHLY_ESSENTIALS_MIN = 3;
export const MONTHLY_ESSENTIALS_MAX = 5;

export const monthlySchema = z
  .object({
    title: text,
    excerpt: text.optional(),
    year: z.number().int().min(2000),
    month: z.number().int().min(1).max(12),
    publishedAt: z.coerce.date().optional(),
    topicKey,
    /**
     * "O essencial": the ids of the 3 to 5 items that matter most, in order (every item when the
     * edition has fewer than three). Required once the edition has items.
     */
    essentials: z.array(contentSlug).max(MONTHLY_ESSENTIALS_MAX).optional(),
    /** The edition's changes, each in its section; the page keeps their order within a section. */
    items: z.array(monthlyItemSchema).default([]),
    /** "Próximas datas", listed by date. */
    upcoming: z.array(monthlyUpcomingSchema).default([]),
    methodology: text.optional(),
    snapshotTable: tableSchema.optional(),
    trendChartConfig: z
      .object({
        title: text.optional(),
        chartType: z.enum(["line", "bar"]).optional(),
        series: z.array(z.object({ label: text, values: z.array(z.number()) }).strict()),
      })
      .strict()
      .optional(),
    changeVsPrevious: z
      .array(
        z
          .object({ metric: text, delta: z.number().optional(), unit: text.optional(), note: text.optional() })
          .strict(),
      )
      .default([]),
    whatChanged: z.array(z.object({ title: text.optional(), detail: text.optional() }).strict()).default([]),
    whoShouldCare: z.array(text).default([]),
    /** Listed under "References"; when absent, the data sources are listed there too. */
    references: z.array(referenceSchema).optional(),
    dataSources: z.array(referenceSchema).optional(),
    ogImage: z.url().optional(),
    ...seoFields,
  })
  .strict()
  .superRefine((edition, context) => {
    const ids = edition.items.map((item) => item.id);
    ids.forEach((id, index) => {
      if (ids.indexOf(id) !== index) context.addIssue({ code: "custom", path: ["items", index, "id"], message: `duplicate item id "${id}"` });
    });
    const essentials = edition.essentials ?? [];
    essentials.forEach((id, index) => {
      if (!ids.includes(id)) context.addIssue({ code: "custom", path: ["essentials", index], message: `names no item: "${id}"` });
      else if (essentials.indexOf(id) !== index) context.addIssue({ code: "custom", path: ["essentials", index], message: `"${id}" is listed twice` });
    });
    const least = Math.min(MONTHLY_ESSENTIALS_MIN, ids.length);
    if (essentials.length < least) {
      context.addIssue({ code: "custom", path: ["essentials"], message: `list ${least} to ${MONTHLY_ESSENTIALS_MAX} item ids` });
    }
  });

export type MonthlyItemData = z.output<typeof monthlyItemSchema>;
export type MonthlyUpcomingData = z.output<typeof monthlyUpcomingSchema>;

export type GuideData = z.output<typeof guideSchema>;
export type GlossaryTermData = z.output<typeof glossaryTermSchema>;
export type MonthlyData = z.output<typeof monthlySchema>;

/** The collections and the directory under `src/content/` each one reads. */
export const CONTENT_DIRECTORIES = {
  guides: "guides",
  glossary: "glossary",
  monthly: "monthly",
} as const;
