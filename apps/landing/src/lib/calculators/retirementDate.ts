/**
 * The date a person born on a given day reaches the normal age of access to the old-age
 * pension in Portugal's general regime, from the dated ages table (`data/retirementAges.ts`).
 *
 * The age that applies is the one in force in the year the pension starts (DL 187/2007,
 * art. 21.º, n.º 1), so the date is the earliest day D on which the person's age is at least
 * the normal age for D's year. The ages are not monotonic (2023 fell back to 66 years and
 * 4 months), so each year is tried in turn: the first year whose age the person reaches within
 * it, or already had on 1 January, gives the date.
 *
 * Years with a published portaria are certain. The year after the last one is projected from
 * INE's provisional life expectancy with the legal formula, and later years hold that projected
 * age; both are estimates and say so.
 */
import {
  BASE_LIFE_EXPECTANCY,
  BASE_RETIREMENT_AGE_MONTHS,
  LATEST_LIFE_EXPECTANCY,
  PUBLISHED_RETIREMENT_AGES,
  type PublishedRetirementAge,
} from "./data/retirementAges";

export type RetirementAgeStatus = "portaria" | "estimate";
/** Where a year's age comes from: its portaria, the formula on INE's latest figure, or that projection held. */
export type RetirementAgeBasis = "portaria" | "projection" | "held";

export interface NormalAge {
  year: number;
  /** The normal age, in months. */
  months: number;
  status: RetirementAgeStatus;
  basis: RetirementAgeBasis;
  /** The portaria's name, date and link, for a published year. */
  act?: string;
  published?: string;
  url?: string;
}

const FIRST_YEAR = PUBLISHED_RETIREMENT_AGES[0].year;
export const LAST_PUBLISHED_YEAR = PUBLISHED_RETIREMENT_AGES[PUBLISHED_RETIREMENT_AGES.length - 1].year;
/** The year INE's latest provisional figure sets the age for: published two years ahead. */
export const PROJECTED_YEAR = LATEST_LIFE_EXPECTANCY.year + 2;
/** The date of birth the page opens with and the guide's worked example: it misses 2026's age and reaches 2027's. */
export const RETIREMENT_DATE_EXAMPLE = "1960-04-15";
/** The guide's second example, on an estimated year. */
export const RETIREMENT_DATE_ESTIMATE_EXAMPLE = "1970-06-15";
/** The guide's third example: 2023's age fell, so it was already reached on 1 January. */
export const RETIREMENT_DATE_JANUARY_EXAMPLE = "1956-07-15";

/** Births before this day reached 66 before 2014, under the earlier rules the table does not cover. */
export const EARLIEST_BIRTH = "1948-01-01";

/**
 * The normal age the formula gives for a life expectancy at 65 (in years, two decimals):
 * the 2014 age plus 8 × (EMV(n−2) − EMV(2012)) months, rounded to the nearest month. Worked in
 * hundredths so 8 × 1.45 is exactly 11.6, never 11.599….
 */
export function monthsFromLifeExpectancy(lifeExpectancy: number): number {
  const hundredths = Math.round(lifeExpectancy * 100) - Math.round(BASE_LIFE_EXPECTANCY.value * 100);
  return BASE_RETIREMENT_AGE_MONTHS + Math.round((8 * hundredths) / 100);
}

const byYear = new Map<number, PublishedRetirementAge>(PUBLISHED_RETIREMENT_AGES.map((row) => [row.year, row]));

/** The ages table's row for a year; throws for a year without a portaria. */
export function publishedRetirementAge(year: number): PublishedRetirementAge {
  const row = byYear.get(year);
  if (!row) throw new Error(`No published normal retirement age for ${year}`);
  return row;
}

/** The published age for a year, in months; throws for a year without a portaria. */
export function publishedNormalAgeMonths(year: number): number {
  return publishedRetirementAge(year).months;
}

/** The normal age for the year a pension starts, with where it comes from; null before 2014. */
export function normalAgeFor(year: number): NormalAge | null {
  if (year < FIRST_YEAR) return null;
  const row = byYear.get(year);
  if (row) {
    return { year, months: row.months, status: "portaria", basis: "portaria", act: row.act, published: row.published, url: row.url };
  }
  const projected = PROJECTED_YEAR > LAST_PUBLISHED_YEAR;
  const months = projected
    ? monthsFromLifeExpectancy(LATEST_LIFE_EXPECTANCY.value)
    : publishedNormalAgeMonths(LAST_PUBLISHED_YEAR);
  return { year, months, status: "estimate", basis: projected && year === PROJECTED_YEAR ? "projection" : "held" };
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const pad = (value: number, width = 2) => String(value).padStart(width, "0");
const daysInMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

function parseIso(iso: string): { year: number; month: number; day: number } | null {
  const match = ISO_DATE.exec(iso);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

/**
 * The day a person born on `birthIso` reaches an age of `months` months: the same day of the
 * month, or the month's last day when it has none (Código Civil, art. 279.º, c)), so a
 * 29 February birth turns a year older on 28 February outside leap years.
 */
export function addMonthsToBirth(birthIso: string, months: number): string {
  const birth = parseIso(birthIso);
  if (!birth) throw new Error(`Invalid date: ${birthIso}`);
  const total = birth.month - 1 + months;
  const year = birth.year + Math.floor(total / 12);
  const month = (total % 12) + 1;
  return `${pad(year, 4)}-${pad(month)}-${pad(Math.min(birth.day, daysInMonth(year, month)))}`;
}

export type RetirementDateError = "required" | "invalid" | "tooEarly" | "future";

export interface RetirementDateResult extends NormalAge {
  /** The day the normal age is reached, YYYY-MM-DD. */
  date: string;
  /** The normal age that applies, in months (the same as `months`). */
  ageMonths: number;
}

/**
 * The normal retirement date for a date of birth. `today` (YYYY-MM-DD), when given, rejects a
 * birth after it; the page passes it once it runs in the browser.
 */
export function computeRetirementDate(
  birthIso: string,
  today?: string,
): { ok: true; result: RetirementDateResult } | { ok: false; error: RetirementDateError } {
  if (!birthIso) return { ok: false, error: "required" };
  const birth = parseIso(birthIso);
  if (!birth) return { ok: false, error: "invalid" };
  if (birthIso < EARLIEST_BIRTH) return { ok: false, error: "tooEarly" };
  if (today && birthIso > today) return { ok: false, error: "future" };

  // Every age in the table and its estimates is between 66 and 68, so the date falls within a
  // century of the birth; the bound only keeps the loop finite.
  for (let year = Math.max(FIRST_YEAR, birth.year); year <= birth.year + 100; year++) {
    const normal = normalAgeFor(year);
    if (!normal) continue;
    const reached = addMonthsToBirth(birthIso, normal.months);
    if (Number(reached.slice(0, 4)) > year) continue;
    const firstDay = `${pad(year, 4)}-01-01`;
    const date = reached < firstDay ? firstDay : reached;
    return { ok: true, result: { ...normal, date, ageMonths: normal.months } };
  }
  throw new Error(`No retirement date found for ${birthIso}`);
}

/**
 * Whole years, months and days from `fromIso` to `toIso`, by the calendar (months counted from
 * `fromIso` like an age); null when `toIso` is on or before `fromIso`.
 */
export function timeUntil(fromIso: string, toIso: string): { years: number; months: number; days: number } | null {
  if (toIso <= fromIso) return null;
  let months = 0;
  while (addMonthsToBirth(fromIso, months + 1) <= toIso) months++;
  const anchor = addMonthsToBirth(fromIso, months);
  const days = Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${anchor}T00:00:00Z`)) / 86_400_000);
  return { years: Math.floor(months / 12), months: months % 12, days };
}
