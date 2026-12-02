/**
 * Parental leave in Portugal in 2026: the initial leave's durations and sharing arrangements, the
 * benefit each parent receives while on it, and the change against the household's normal income,
 * in integer cents. Educational estimate only.
 *
 * Rules, all read on 2026-12-01 from the Segurança Social's Guia Prático – Subsídio Parental
 * Inicial (ISS 3010, v1.43, published 20 May 2026),
 * https://www.seg-social.pt/ptss/pssd/documento/cmc1ynbn400fskl2y5g278wvp, and from the
 * consolidated Decreto-Lei n.º 91/2009 in the Diário da República,
 * https://diariodarepublica.pt/dr/legislacao-consolidada/decreto-lei/2009-70157403:
 *
 * - The initial leave lasts 120 or 150 consecutive days (DL 91/2009 art. 12 n.º 1), and the
 *   parents may share it after the birth. The mother takes 42 consecutive days after the birth,
 *   compulsory and inside the same period (art. 13); the father takes 28 compulsory days — 7
 *   consecutive counted from the day of the birth and the other 21 in the following 42 days, in
 *   periods of at least 7 consecutive days — plus 7 optional days while the mother is on leave
 *   (art. 15 n.º 1). His exclusive period pays 100% of his reference remuneration whatever the
 *   arrangement (art. 31).
 * - Sharing the leave — each parent taking, in exclusive, 30 consecutive days or two periods of
 *   15 consecutive days after the mother's 42 — adds 30 consecutive days (art. 12 n.º 2), so
 *   120 becomes 150 and 150 becomes 180.
 * - Each child beyond the first in a multiple birth adds 30 days (art. 12 n.º 3), always at 100%
 *   of the reference remuneration (art. 32), and adds 2 days to each of the father's two
 *   periods (art. 15 n.º 2).
 *   of the reference remuneration (art. 32), and adds 2 working days to each of the father's two
 *   periods (art. 15 n.º 2; the Segurança Social guide words them "dois dias úteis", and the model
 *   counts them as consecutive days). Here the mother takes the whole 30-day increase.
 * - The rates of the initial benefit (art. 30): the 120 days at 100%; the 150 days at 80%; the
 *   150 days shared by both parents at 100%; the 180 days (150 + 30) shared at 30 days each at
 *   83%; and the 180 days in which the father takes 60 consecutive days, or two of 30, beyond his
 *   exclusive period at 90% (alínea e), added by Decreto-Lei n.º 53/2023, art. 5.º,
 *   https://files.diariodarepublica.pt/1s/2023/07/12900/0000600029.pdf).
 * - The reference remuneration (RR) is the pay registered in the 6 oldest of the 8 months before
 *   the leave over 180 days, without the holiday and Christmas allowances (art. 28), so a steady
 *   month's pay is a 30th of it a day. It cannot go above the ceiling of the contribution base,
 *   12 times the social support index (IAS) — Código dos Regimes Contributivos, aprovado pela Lei
 *   n.º 110/2009, art. 66 n.º 1,
 *   https://diariodarepublica.pt/dr/legislacao-consolidada/lei/2009-34514575 — which in 2026 is
 *   6 445,56 euros a month.
 *   month's pay is a 30th of it a day. The article sets no ceiling on it: art. 38 gives only a
 *   minimum, and the contribution base's 12 IAS ceiling (Lei n.º 110/2009, art. 66) caps what is
 *   contributed on, not the remunerations art. 28 averages, so the model applies none.
 * - No daily amount of the general regime is below 80% of a 30th of the IAS (art. 38 n.º 1),
 *   14,32 euros in 2026 with the IAS of 537,13 euros (Portaria n.º 480-A/2025/1, de 30 de
 *   dezembro).
 * - After day 120 the remaining days may be taken with part-time work, half of each day as leave
 *   and half worked; each of those days pays half the daily amount (art. 30 n.º 2).
 *   and half worked; each of those days pays half the daily amount (art. 30 n.º 2), so the window
 *   is every day of the leave after day 120 — the days a multiple birth adds included — and the
 *   leave lasts 30 days longer for every 30 of them.
 * - The social parental subsidy (subsídio social parental inicial, the solidarity subsystem) is
 *   paid to whoever has no contributory entitlement and passes the means test, and its amounts are
 *   fractions of a 30th of the IAS instead of the RR (art. 57): 80% for the 120 days, 64% for the
 *   150, 80% for the 150 shared and 66% for the 180 shared; 80% of the father's exclusive period
 *   (art. 58) and 80% of the days of a multiple birth (art. 59).
 *   (art. 58) and 80% of the days of a multiple birth (art. 59). Art. 57 has no alínea for the
 *   180 days of the 90% arrangement, so the model reads that case by analogy from alínea d).
 *   Decreto-Lei n.º 166/2026 replaces the social parental subsidy by the prestação social única
 *   from 31 December 2026, so the tier is the 2026 rule only.
 *
 * Not modelled: the employer's top-ups (some collective agreements pay the difference up to the
 * full salary), the tax treatment, the 2% increase for residents of the autonomous regions (Lei
 * n.º 7/2016), the increase for a premature birth or a hospital stay (art. 12 n.ºs 5 and 6), the
 * complementary and extended leaves, adoption and civil godparenthood, the parental subsidy when
 * one parent cannot take the leave, the means test of the social subsidy and the days of leave
 * taken before the birth. The 2026 Parliament change that widens the leave to 180 days paid at
 * 100% applies to leave starting on or after 1 January 2027, so it is not the 2026 rule modelled
 * here.
 * taken before the birth. The change approved in 2026 — 150 days at 100% without sharing, 180 days
 * when the parents share the leave and 210 days for a single parent — applies to leave starting on
 * or after 1 January 2027, so it is not the 2026 rule modelled here, and neither is the prestação
 * social única that replaces the social parental subsidy on 31 December 2026.
 */

/** One of the two parents the initial leave belongs to. */
export type ParentalLeaveParent = "mother" | "father";

/**
 * The five arrangements the law pays (DL 91/2009 art. 30, alíneas a) to e)), each with the days it
 * lasts, the rate it pays and the days each parent takes.
 */
export type ParentalLeaveArrangementId = "days120" | "days150" | "shared150" | "shared180" | "shared180Long";

export interface ParentalLeaveArrangement {
	readonly id: ParentalLeaveArrangementId;
	/** Days of the leave, before the days a multiple birth adds. */
	readonly days: number;
	/** The rate of the benefit, in basis points of the reference remuneration. */
	readonly rateBp: number;
	/** The same day of the social parental subsidy, in basis points of a 30th of the IAS (art. 57). */
	readonly socialRateBp: number;
	/** Days the mother takes from day 1, her 42 compulsory ones included. */
	readonly motherDays: number;
	/** The block after the mother's, when the father takes days of the leave as well. */
	readonly tail: { readonly parent: ParentalLeaveParent; readonly days: number } | null;
	/** Each parent takes the 30 exclusive days the sharing needs (art. 12 n.º 2). */
	readonly shared: boolean;
}

export const PARENTAL_LEAVE_ARRANGEMENTS: ReadonlyArray<ParentalLeaveArrangement> = [
	{ id: "days120", days: 120, rateBp: 10_000, socialRateBp: 8_000, motherDays: 120, tail: null, shared: false },
	{ id: "days150", days: 150, rateBp: 8_000, socialRateBp: 6_400, motherDays: 150, tail: null, shared: false },
	{
		id: "shared150",
		days: 150,
		rateBp: 10_000,
		socialRateBp: 8_000,
		motherDays: 120,
		tail: { parent: "father", days: 30 },
		shared: true,
	},
	{
		id: "shared180",
		days: 180,
		rateBp: 8_300,
		socialRateBp: 6_600,
		motherDays: 150,
		tail: { parent: "father", days: 30 },
		shared: true,
	},
	{
		id: "shared180Long",
		days: 180,
		rateBp: 9_000,
		socialRateBp: 6_600,
		motherDays: 120,
		tail: { parent: "father", days: 60 },
		shared: true,
	},
];

export const PARENTAL_LEAVE_ARRANGEMENT_IDS: ReadonlyArray<ParentalLeaveArrangementId> =
	PARENTAL_LEAVE_ARRANGEMENTS.map((entry) => entry.id);

export function findParentalLeaveArrangement(id: ParentalLeaveArrangementId): ParentalLeaveArrangement {
	const entry = PARENTAL_LEAVE_ARRANGEMENTS.find((candidate) => candidate.id === id);
	if (!entry) throw new Error(`Unknown parental leave arrangement: ${id}`);
	return entry;
}

/** The dated figures the result quotes, all read on 2026-12-01. */
export const PARENTAL_LEAVE_RULES_2026 = {
	year: 2026,
	/** Indexante dos apoios sociais, in cents (Portaria n.º 480-A/2025/1, de 30 de dezembro). */
	iasCents: 53_713,
	/** DL 91/2009 art. 38 n.º 1: no day of the general regime pays less than 80% of a 30th of the IAS. */
	minimumDailyIasBp: 8_000,
	/** Lei n.º 110/2009 art. 66 n.º 1: the contribution base stops at 12 times the IAS. */
	referenceCeilingIas: 12,
	/** DL 91/2009 art. 13: 42 consecutive days for the mother, after the birth. */
	motherCompulsoryDays: 42,
	/** DL 91/2009 art. 15 n.º 1, alínea a): 28 compulsory days for the father. */
	fatherCompulsoryDays: 28,
	/** DL 91/2009 art. 15 n.º 1, alínea b): 7 optional days for the father. */
	fatherOptionalDays: 7,
	/** DL 91/2009 art. 15 n.º 2: 2 days more for each child beyond the first, on each period. */
	fatherExtraDaysPerChild: 2,
	/** DL 91/2009 art. 12 n.º 3: 30 days more for each child beyond the first. */
	multipleDaysPerChild: 30,
	/** DL 91/2009 art. 30 n.º 2: a day of leave taken with part-time work pays half. */
	partTimeShareBp: 5_000,
	/** Days of a licence month, the unit of the result's table. */
	daysPerMonth: 30,
	/** The first day whose leave may be taken with part-time work (art. 30 n.º 2 counts the first 120). */
	partTimeFromDay: 121,
	/** Days the part-time window covers: the 30 days from day 121 to day 150. */
	partTimeWindowDays: 30,
	/**
	 * The first day whose leave may be taken with part-time work: art. 30 n.º 2 counts the first 120
	 * days, so every day from here to the end of the leave may be half a day of leave and half work.
	 */
	partTimeFromDay: 121,
	reviewed: "2026-12-01",
} as const;

/** Every figure of the module comes from these pages. */
export const PARENTAL_LEAVE_SOURCES = {
	/** Segurança Social, Guia Prático – Subsídio Parental Inicial (ISS 3010, v1.43, 20 May 2026). */
	guide: "https://www.seg-social.pt/ptss/pssd/documento/cmc1ynbn400fskl2y5g278wvp",
	/** gov.pt, "Ter uma criança: Licença e subsídio parental em Portugal", updated 4 September 2026. */
	citizenGuide: "https://www.gov.pt/guias/ter-uma-crianca/licenca-parental",
	/** Decreto-Lei n.º 91/2009, consolidated in the Diário da República. */
	law: "https://diariodarepublica.pt/dr/legislacao-consolidada/decreto-lei/2009-70157403",
	/** Decreto-Lei n.º 53/2023, which added the 90% arrangement (art. 5.º). */
	amendment: "https://files.diariodarepublica.pt/1s/2023/07/12900/0000600029.pdf",
	/** Código dos Regimes Contributivos (Lei n.º 110/2009), art. 66: the 12 IAS ceiling. */
	contributionBase: "https://diariodarepublica.pt/dr/legislacao-consolidada/lei/2009-34514575",
	/** Decreto-Lei n.º 166/2026, which replaces the social parental subsidy from 31 December 2026. */
	socialReplacement: "https://diariodarepublica.pt/dr/detalhe/decreto-lei/166-2026-1156670556",
} as const;

/** The social protection tier each parent is in, because it decides what the benefit pays on. */
export const PARENTAL_LEAVE_REGIMES = ["general", "social"] as const;
export type ParentalLeaveRegime = (typeof PARENTAL_LEAVE_REGIMES)[number];

/** Whether the days after day 120 are taken full-time or with part-time work. */
export const PARENTAL_LEAVE_FLEXIBILITIES = ["fullTime", "partTime"] as const;
export type ParentalLeaveFlexibility = (typeof PARENTAL_LEAVE_FLEXIBILITIES)[number];

export const PARENTAL_LEAVE_INPUT_LIMITS = {
	reference: 100_000,
	net: 100_000,
	childrenMin: 1,
	childrenMax: 4,
} as const;

export type ParentalLeaveField = "motherReference" | "fatherReference" | "motherNet" | "fatherNet" | "children";
export type ParentalLeaveFieldError = "required" | "tooSmall" | "tooLarge" | "whole";

export interface ParentalLeaveInput {
	/** The arrangement the household is considering. */
	arrangement: ParentalLeaveArrangementId;
	/** Children born at the same time: 1, or 2 and more for a multiple birth. */
	children: number;
	flexibility: ParentalLeaveFlexibility;
	/** The mother's reference remuneration a month, in euros: her pay without the two allowances. */
	motherReference: number;
	/** What she takes home in a normal month, in euros, which the table compares with. */
	motherNet: number;
	motherRegime: ParentalLeaveRegime;
	fatherReference: number;
	fatherNet: number;
	fatherRegime: ParentalLeaveRegime;
}

export const PARENTAL_LEAVE_EXAMPLE: ParentalLeaveInput = {
	arrangement: "shared150",
	children: 1,
	flexibility: "fullTime",
	motherReference: 1_800,
	motherNet: 1_400,
	motherRegime: "general",
	fatherReference: 1_500,
	fatherNet: 1_200,
	fatherRegime: "general",
};

export function validateParentalLeave(
	input: ParentalLeaveInput,
): Partial<Record<ParentalLeaveField, ParentalLeaveFieldError>> {
	const errors: Partial<Record<ParentalLeaveField, ParentalLeaveFieldError>> = {};
	const limits = PARENTAL_LEAVE_INPUT_LIMITS;

	const check = (field: ParentalLeaveField, value: number, min: number, max: number, whole = false) => {
		if (Number.isNaN(value)) errors[field] = "required";
		else if (value < min) errors[field] = "tooSmall";
		else if (value > max) errors[field] = "tooLarge";
		else if (whole && !Number.isInteger(value)) errors[field] = "whole";
	};

	// The social subsidy is not a fraction of the pay, so only a general-regime parent needs it.
	const referenceMin = (regime: ParentalLeaveRegime) => (regime === "general" ? 0.01 : 0);
	check("motherReference", input.motherReference, referenceMin(input.motherRegime), limits.reference);
	check("fatherReference", input.fatherReference, referenceMin(input.fatherRegime), limits.reference);
	check("motherNet", input.motherNet, 0.01, limits.net);
	check("fatherNet", input.fatherNet, 0.01, limits.net);
	check("children", input.children, limits.childrenMin, limits.childrenMax, true);

	return errors;
}

/**
 * One day of the leave: the rate of its arrangement on each tier, and whether it is a half-day
 * taken with part-time work.
 */
interface LeaveDay {
	/** Basis points of the reference remuneration, on the general regime. */
	readonly rateBp: number;
	/** Basis points of a 30th of the IAS, on the social tier (arts. 57 to 59). */
	readonly socialRateBp: number;
	readonly half: boolean;
}

/** One parent's days of one month of the leave. */
export interface ParentalLeaveMonthParent {
	/** Days of full leave in this month. */
	readonly leaveDays: number;
	/** Half-days of the part-time window in this month: two per day of leave. */
	readonly partTimeDays: number;
	/** The benefit for those days. */
	readonly benefitCents: number;
	/** The pay for the days not on leave, at the parent's normal monthly net income. */
	readonly payCents: number;
}

/** One month of the leave: which parent is paid what, and what the household lives on. */
export interface ParentalLeaveMonth {
	/** 1 for the leave's first 30 days, 2 for the next, and so on. */
	readonly month: number;
	readonly fromDay: number;
	readonly toDay: number;
	readonly days: number;
	readonly mother: ParentalLeaveMonthParent;
	readonly father: ParentalLeaveMonthParent;
	/** What Segurança Social pays the household this month. */
	readonly benefitCents: number;
	/** The benefits plus the pay of whoever is working, full or part time. */
	readonly incomeCents: number;
	/** `incomeCents` minus the household's normal monthly income: negative while on leave. */
	readonly changeCents: number;
}

/** One parent's side of the estimate. */
export interface ParentalLeaveParentResult {
	readonly regime: ParentalLeaveRegime;
	/** The pay the reference remuneration is computed from, in cents, capped at 12 IAS. */
	readonly referenceCents: number;
	/** What was entered, in cents, so the page can say when the ceiling applied. */
	readonly enteredReferenceCents: number;
	readonly capped: boolean;
	/**
	 * The day of the arrangement's rate for the mother, and of 100% for the father's exclusive
	 * period, which the page shows beside the parent's total.
	 */
	readonly dailyCents: number;
	readonly leaveDays: number;
	readonly partTimeDays: number;
	readonly benefitCents: number;
	/** The monthly pay the 12 IAS ceiling allows, in cents. */
	readonly ceilingCents: number;
	/** The reference remuneration the days are paid on, in cents: the 6/180 average of art. 28. */
	readonly referenceCents: number;
	/**
	 * The parent's day at 100% of the reference remuneration: the father's exclusive days, which
	 * pay it whatever the arrangement (art. 31), and the days a multiple birth adds (art. 32).
	 */
	readonly fullDailyCents: number;
	/**
	 * The parent's day at the arrangement's rate: the mother's days, and the father's shared days
	 * when the arrangement gives him some.
	 */
	readonly arrangementDailyCents: number;
	readonly leaveDays: number;
	readonly partTimeDays: number;
	readonly benefitCents: number;
}

export interface ParentalLeaveResult {
	readonly arrangement: ParentalLeaveArrangement;
	readonly flexibility: ParentalLeaveFlexibility;
	/** Whether the arrangement has days after day 120 to take with part-time work. */
	readonly partTimeAvailable: boolean;
	/** Whether the leave runs past day 120, so part of it may be taken with part-time work. */
	readonly partTimeAvailable: boolean;
	/** The leave's days after day 120: every one of them may be halved (art. 30 n.º 2). */
	readonly partTimeWindowDays: number;
	/** Whether those days were taken with part-time work. */
	readonly partTime: boolean;
	readonly children: number;
	/** Days the multiple birth adds, at 100% of the reference remuneration. */
	readonly multipleDays: number;
	/** The leave's length in days, the half-days of the part-time window counted as calendar days. */
	readonly totalDays: number;
	/** The household's normal monthly net income, which the change is measured against. */
	readonly normalMonthlyCents: number;
	readonly mother: ParentalLeaveParentResult;
	readonly father: ParentalLeaveParentResult;
	readonly months: ReadonlyArray<ParentalLeaveMonth>;
	readonly householdBenefitCents: number;
	/** The month whose income changes least against the normal one, and the change itself. */
	readonly lowestChangeMonth: number;
	readonly lowestChangeCents: number;
	/** The minimum daily amount of the general regime (art. 38), in cents. */
	readonly minimumDailyCents: number;
	/** The social subsidy's daily amount for one day of each arrangement's rate, in cents. */
	readonly socialDailyCents: number;
}

const toCents = (euros: number) => Math.round(euros * 100);

/**
 * Whether an arrangement leaves days after day 120 that may be taken with part-time work
 * (DL 91/2009 art. 30 n.º 2): the sharing days, and the days a multiple birth adds.
 */
export function partTimeAvailableFor(
	arrangement: ParentalLeaveArrangement,
	children: number,
): boolean {
	const multipleDays = PARENTAL_LEAVE_RULES_2026.multipleDaysPerChild * (children - 1);
	const dayCount = arrangement.motherDays + (arrangement.tail?.days ?? 0) + Math.max(multipleDays, 0);
	return dayCount > PARENTAL_LEAVE_RULES_2026.partTimeFromDay - 1;
}

export function computeParentalLeave(
	input: ParentalLeaveInput,
):
	| { ok: true; result: ParentalLeaveResult }
	| { ok: false; errors: Partial<Record<ParentalLeaveField, ParentalLeaveFieldError>> } {
	const errors = validateParentalLeave(input);
	if (Object.keys(errors).length > 0) return { ok: false, errors };

	const arrangement = findParentalLeaveArrangement(input.arrangement);
	const rules = PARENTAL_LEAVE_RULES_2026;
	const perMonth = rules.daysPerMonth;

	const ceilingCents = rules.referenceCeilingIas * rules.iasCents;
	const minimumDailyCents = Math.round((rules.iasCents * rules.minimumDailyIasBp) / 10_000 / perMonth);
	const iasDaily = rules.iasCents / perMonth;

	const regimeOf = (parent: ParentalLeaveParent) =>
		parent === "mother" ? input.motherRegime : input.fatherRegime;
	const netOf = (parent: ParentalLeaveParent) => toCents(parent === "mother" ? input.motherNet : input.fatherNet);
	const referenceOf = (parent: ParentalLeaveParent) =>
		Math.min(toCents(parent === "mother" ? input.motherReference : input.fatherReference), ceilingCents);
		toCents(parent === "mother" ? input.motherReference : input.fatherReference);

	/** One day of a parent, in cents: the social tier's fraction of the IAS, or the RR's. */
	const dailyFor = (parent: ParentalLeaveParent, day: { rateBp: number; socialRateBp: number }) => {
		if (regimeOf(parent) === "social") return Math.round((iasDaily * day.socialRateBp) / 10_000);
		const daily = Math.round((referenceOf(parent) * day.rateBp) / 10_000 / perMonth);
		return Math.max(daily, minimumDailyCents);
	};

	const extraChildren = input.children - 1;
	const fatherOwnDays =
		rules.fatherCompulsoryDays + rules.fatherOptionalDays + 2 * rules.fatherExtraDaysPerChild * extraChildren;
	const multipleDays = rules.multipleDaysPerChild * extraChildren;

	// The leave day by day: his exclusive period runs beside the mother's first 42 days, the shared
	// days follow her block, and the days a multiple birth adds close the leave.
	const timeline: Array<Array<{ parent: ParentalLeaveParent; day: LeaveDay }>> = [];
	const place = (from: number, count: number, parent: ParentalLeaveParent, day: LeaveDay) => {
		for (let index = from; index < from + count; index += 1) {
			timeline[index] = [...(timeline[index] ?? []), { parent, day }];
		}
	};

	// His exclusive days pay 100% whatever the arrangement (art. 31), and 80% of a 30th of the IAS
	// on the social tier (art. 58).
	const ownDay: LeaveDay = { rateBp: 10_000, socialRateBp: 8_000, half: false };
	const arrangementDay: LeaveDay = {
		rateBp: arrangement.rateBp,
		socialRateBp: arrangement.socialRateBp,
		half: false,
	};
	place(0, fatherOwnDays, "father", ownDay);
	place(0, arrangement.motherDays, "mother", arrangementDay);
	let dayCount = arrangement.motherDays;
	if (arrangement.tail) {
		place(dayCount, arrangement.tail.days, arrangement.tail.parent, arrangementDay);
		dayCount += arrangement.tail.days;
	}
	if (multipleDays > 0) {
		// The days of a multiple birth pay 100% (art. 32) and 80% of a 30th of the IAS on the social
		// tier (art. 59), and here the mother takes them.
		place(dayCount, multipleDays, "mother", ownDay);
		dayCount += multipleDays;
	}

	const fullLeave = Math.min(arrangement.days, dayCount);
	const partTimeAvailable = fullLeave > rules.partTimeFromDay - 1;
	const partTime = partTimeAvailable && input.flexibility === "partTime";
	let days = timeline;
	if (partTime) {
		// The 30 days from day 121 become 60 half-days, so the leave grows by 30 calendar days.
		const from = rules.partTimeFromDay - 1;
		const to = Math.min(from + rules.partTimeWindowDays, dayCount);
	const partTimeWindowDays = Math.max(dayCount - (rules.partTimeFromDay - 1), 0);
	const partTimeAvailable = partTimeWindowDays > 0;
	const partTime = partTimeAvailable && input.flexibility === "partTime";
	let days = timeline;
	if (partTime) {
		// Every remaining day of the leave, from day 121 on, becomes two half-days: half of it paid
		// as leave and half worked, so the leave lasts a day longer for each of them.
		const from = rules.partTimeFromDay - 1;
		const to = dayCount;
		const halved: typeof timeline = [];
		for (let index = from; index < to; index += 1) {
			const window = timeline[index].map((entry) => ({ parent: entry.parent, day: { ...entry.day, half: true } }));
			halved.push(window, window);
		}
		days = [...timeline.slice(0, from), ...halved, ...timeline.slice(to)];
	}

	const totalDays = days.length;
	const normalMonthlyCents = netOf("mother") + netOf("father");
	const totals = {
		mother: { leaveDays: 0, partTimeDays: 0, benefitCents: 0 },
		father: { leaveDays: 0, partTimeDays: 0, benefitCents: 0 },
	};

	const months: ParentalLeaveMonth[] = [];
	for (let start = 0; start < totalDays; start += perMonth) {
		const end = Math.min(start + perMonth, totalDays);
		const daysInMonth = end - start;
		const mother: ParentalLeaveMonthParent = { leaveDays: 0, partTimeDays: 0, benefitCents: 0, payCents: 0 };
		const father: ParentalLeaveMonthParent = { leaveDays: 0, partTimeDays: 0, benefitCents: 0, payCents: 0 };
		const row = { mother, father };

		for (let index = start; index < end; index += 1) {
			for (const entry of days[index]) {
				const daily = dailyFor(entry.parent, entry.day);
				const amount = entry.day.half ? Math.round((daily * rules.partTimeShareBp) / 10_000) : daily;
				const bucket = row[entry.parent];
				const counted = entry.day.half ? "partTimeDays" : "leaveDays";
				const updated = { ...bucket, [counted]: bucket[counted] + 1, benefitCents: bucket.benefitCents + amount };
				row[entry.parent] = updated;
				totals[entry.parent][counted] += 1;
				totals[entry.parent].benefitCents += amount;
			}
		}

		for (const parent of ["mother", "father"] as const) {
			const bucket = row[parent];
			const workedDays = daysInMonth - bucket.leaveDays - bucket.partTimeDays / 2;
			row[parent] = { ...bucket, payCents: Math.round((netOf(parent) * workedDays) / daysInMonth) };
		}

		const benefitCents = row.mother.benefitCents + row.father.benefitCents;
		const incomeCents = benefitCents + row.mother.payCents + row.father.payCents;

		months.push({
			month: months.length + 1,
			fromDay: start + 1,
			toDay: end,
			days: daysInMonth,
			mother: row.mother,
			father: row.father,
			benefitCents,
			incomeCents,
			changeCents: incomeCents - normalMonthlyCents,
		});
	}

	const parentResult = (parent: ParentalLeaveParent): ParentalLeaveParentResult => ({
		regime: regimeOf(parent),
		referenceCents: referenceOf(parent),
		enteredReferenceCents:
			regimeOf(parent) === "general"
				? toCents(parent === "mother" ? input.motherReference : input.fatherReference)
				: 0,
		capped: regimeOf(parent) === "general" && toCents(parent === "mother" ? input.motherReference : input.fatherReference) > ceilingCents,
		// The mother's day of the arrangement, or the father's day of his exclusive period.
		dailyCents: dailyFor(parent, parent === "mother" ? arrangementDay : ownDay),
		leaveDays: totals[parent].leaveDays,
		partTimeDays: totals[parent].partTimeDays,
		benefitCents: totals[parent].benefitCents,
		ceilingCents,
		arrangementDailyCents: dailyFor(parent, arrangementDay),
		fullDailyCents: dailyFor(parent, ownDay),
		leaveDays: totals[parent].leaveDays,
		partTimeDays: totals[parent].partTimeDays,
		benefitCents: totals[parent].benefitCents,
	});

	const mother = parentResult("mother");
	const father = parentResult("father");
	const worst = months.reduce((worst, row) => (row.changeCents < worst.changeCents ? row : worst), months[0]);

	return {
		ok: true,
		result: {
			arrangement,
			flexibility: partTime ? "partTime" : "fullTime",
			partTimeAvailable,
			partTimeWindowDays,
			partTime,
			children: input.children,
			multipleDays,
			totalDays,
			normalMonthlyCents,
			mother,
			father,
			months,
			householdBenefitCents: mother.benefitCents + father.benefitCents,
			lowestChangeMonth: worst.month,
			lowestChangeCents: worst.changeCents,
			minimumDailyCents,
			socialDailyCents: Math.round((iasDaily * arrangement.socialRateBp) / 10_000),
		},
	};
}
