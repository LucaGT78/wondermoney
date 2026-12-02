/**
 * Portuguese family allowance (abono de família para crianças e jovens) for a household, in
 * integer cents: the reference income, the income band it puts the household in, and the
 * monthly amount of each child with the increases the law adds to it.
 *
 * Amounts are the 2026 ones: Portaria n.º 60/2026/1, de 5 de fevereiro (Diário da República,
 * 1.ª série, n.º 25), which produces effects from 1 January 2026 and revokes Portaria
 * n.º 112/2025/1. Article 2.º n.º 1 fixes the monthly amount of a child by band and age
 * group, article 3.º the increase for the second child and the following ones, and article
 * 4.º the single-parent increase. The same table, with the same figures, is on page 4 of the
 * Instituto da Segurança Social's "Guia Prático – Abono de Família para Crianças e Jovens"
 * (4001, version 4.81, published 14 July 2026), https://www.seg-social.pt/ptss/pssd/documento/cmc1z3qdt00j1kl2ya2677byz,
 * which is also where the reference income's four steps are (section D2).
 *
 * The escalation of the bands is indexed to the IAS: 0,5, 1, 1,7 and 2,5 times the IAS times
 * the fourteen monthly payments of a year, as the Segurança Social's "Guia Prático – Abono de
 * família pré-natal" tabulates, https://www.seg-social.pt/ptss/pssd/documento/cmc20h6d800pqkl2y3q3ur06i.
 * The IAS that counts is the one of the year the incomes refer to, not the year of the
 * request: a first request made during 2026 is assessed on the 2025 incomes and the 2025 IAS
 * of 522,50 euros, which is the table this module carries (the same guide prints the 2024
 * column, for a household already receiving, at 509,26 euros). The 2026 amounts are indexed
 * separately by the Portaria, so they are 2026's figures whatever year's IAS sets the band.
 *
 * Two increases are modelled, both from the Portaria and the Instituto's "Guia Prático –
 * Majorações do Abono de Família para Crianças e Jovens, do Abono de Família Pré-Natal e da
 * Bonificação por Deficiência" (N08, version 40, published 3 July 2026),
 * https://www.seg-social.pt/ptss/pssd/documento/cmc20n3ls00rakl2y86kfmthu:
 *
 * - the second child and the following ones, while they are 36 months old or younger, at the
 *   article 3.º amount for a household with two children or with more than two (its heading is
 *   "majorações … do segundo titular e seguintes", so the household's eldest child is the
 *   first titular and takes none of it);
 * - 50% for a single-parent household (article 4.º n.º 1), on the child's amount and on the
 *   increase that comes with it, in the fourth band only while the child is under 72 months.
 *
 * Not modelled, and said on the page: the abono de família pré-natal (a pregnancy's allowance,
 * still in force in 2026 at article 2.º n.º 2's amounts), the Garantia para a Infância, the
 * bonificação por deficiência, the doubled payment of September for children between 6 and 16
 * in the first band, arrears, the interaction with the rendimento social de inserção, the
 * household's património mobiliário test, and an income that changes during the year. Not
 * legal or Social Security advice.
 */

/** The law's three age groups, as the Portaria's article 2.º names them. */
export const AGE_GROUPS = ["upTo36", "from36To72", "over72"] as const;
export type AgeGroup = (typeof AGE_GROUPS)[number];

/** The band of reference income a household falls in; the fifth one pays nothing. */
export const BANDS = [1, 2, 3, 4, 5] as const;
export type Band = (typeof BANDS)[number];

/**
 * The dated figures: the year the amounts and the rules belong to, the income year a request
 * made in that year is assessed on, the two IAS values the arithmetic uses, and the sources
 * the page links, each read on `reviewed`.
 */
export const FAMILY_ALLOWANCE_TABLE = {
	year: 2026,
	/** The year of the incomes a first request made during `year` is assessed on. */
	incomeYear: 2025,
	/** The IAS the 2026 bands are built from: 522,50 euros, the 2025 IAS. */
	iasCents: 52_250,
	/** The 2026 IAS, 537,13 euros (Portaria n.º 480-A/2025/1, de 30 de dezembro), which the page quotes. */
	iasOfYearCents: 53_713,
	/** Monthly payments of the allowance in a year. */
	paymentsPerYear: 12,
	reviewed: "2026-12-01",
	sources: {
		/** Portaria n.º 60/2026/1, de 5 de fevereiro: the 2026 amounts, in the Diário da República. */
		amounts: "https://files.diariodarepublica.pt/1s/2026/02/02500/0001600019.pdf",
		/** Guia Prático 4001 (v4.81, 14 July 2026): the amounts and the reference income's four steps. */
		guide: "https://www.seg-social.pt/ptss/pssd/documento/cmc1z3qdt00j1kl2ya2677byz",
		/** Guia Prático N08 (v40, 3 July 2026): the increases for larger and single-parent households. */
		increases: "https://www.seg-social.pt/ptss/pssd/documento/cmc20n3ls00rakl2y86kfmthu",
		/** Guia Prático do abono pré-natal: the five bands as multiples of the IAS, with both income years. */
		bands: "https://www.seg-social.pt/ptss/pssd/documento/cmc20h6d800pqkl2y3q3ur06i",
		/** Portaria n.º 480-A/2025/1, de 30 de dezembro: the 2026 IAS, 537,13 euros. */
		ias: "https://files.diariodarepublica.pt/1s/2025/12/25001/0000200002.pdf",
		/** Decreto-Lei n.º 176/2003, de 2 de agosto, the regime the Portaria updates. */
		law: "https://diariodarepublica.pt/dr/detalhe/decreto-lei/176-2003-652702",
	},
} as const;

/**
 * The upper limit of each of the first four bands, in basis points of the IAS times fourteen
 * monthly payments: 0,5, 1, 1,7 and 2,5. Above the last one the household is in the fifth
 * band. The fourteen is the law's own multiplier for the bands (the year's fourteen monthly
 * payments), and not the twelve payments the allowance is paid in, which are separate.
 */
export const BAND_LIMIT_RATIO_BP = [5_000, 10_000, 17_000, 25_000] as const;

/** The months of a year the bands are indexed over: fourteen, as the Segurança Social tabulates them. */
export const BAND_MONTHS = 14;

/** The monthly amount of one child, in cents, per band: Portaria n.º 60/2026/1, article 2.º n.º 1. */
export const MONTHLY_AMOUNTS_CENTS = [
	{ band: 1, upTo36: 19_098, from36To72: 7_513, over72: 7_513 },
	{ band: 2, upTo36: 16_165, from36To72: 7_513, over72: 7_513 },
	{ band: 3, upTo36: 13_207, from36To72: 5_933, over72: 5_435 },
	// The fourth band pays nothing for a child over 72 months: article 2.º n.º 1 d) has no line for it.
	{ band: 4, upTo36: 8_843, from36To72: 4_477, over72: 0 },
	// The fifth band pays no family allowance at all.
	{ band: 5, upTo36: 0, from36To72: 0, over72: 0 },
] as const satisfies ReadonlyArray<{ band: Band } & Record<AgeGroup, number>>;

/**
 * The monthly increase of the second child and the following ones, in cents, for each of the
 * first four bands: Portaria n.º 60/2026/1, article 3.º, alíneas a) (a household with two
 * children) and b) (a household with more than two). It goes to a child of 36 months or less.
 * The Instituto's guide prints 9,28 euros for the fourth band of a two-children household;
 * the Portaria, which is the act that fixes the amounts, has 39,28, and that is the figure here.
 */
export const SECOND_CHILD_INCREASE_CENTS = {
	twoChildren: [6_496, 5_764, 5_435, 3_928],
	moreThanTwo: [10_696, 9_232, 8_576, 5_570],
} as const;

/** Article 4.º n.º 1: one adult responsible for the children adds 50% to the child's amount. */
export const SINGLE_PARENT_BP = 5_000;

/**
 * The household's movable property may not exceed 240 times the IAS on the day of the request
 * (guide 4001, section C): 128 911,20 euros with the 2026 IAS.
 */
export const PATRIMONY_IAS_MULTIPLE = 240;

/**
 * The Garantia para a Infância's reference value for the year, in cents: 1 528,00 euros
 * (Portaria n.º 60/2026/1, article 5.º). Its condition and its payment are not modelled.
 */
export const GUARANTEE_REFERENCE_CENTS = 152_800;

/** The field and array limits the calculator's inputs use. */
export const FAMILY_ALLOWANCE_LIMITS = {
	income: 1_000_000,
	children: 8,
	/** 27 years: the age an allowance can still reach for a young person in higher education. */
	ageMonths: 324,
} as const;

/** A child's age group, from its age in whole months. */
export function ageGroupOf(ageMonths: number): AgeGroup {
	if (ageMonths <= 36) return "upTo36";
	if (ageMonths <= 72) return "from36To72";
	return "over72";
}

/** The upper limit of each band, in whole cents, for the IAS in `FAMILY_ALLOWANCE_TABLE`. */
export function bandLimitsCents(
	iasCents: number = FAMILY_ALLOWANCE_TABLE.iasCents,
): ReadonlyArray<number> {
	return BAND_LIMIT_RATIO_BP.map((ratioBp) => Math.round((ratioBp * iasCents * BAND_MONTHS) / 10_000));
}

/** The band a reference income in cents falls in, from the limits above. */
export function bandOf(referenceIncomeCents: number): Band {
	const limits = bandLimitsCents();
	const index = limits.findIndex((limit) => referenceIncomeCents <= limit);
	return index === -1 ? 5 : ((index + 1) as Band);
}

export interface FamilyAllowanceInput {
	/**
	 * The household's annual gross income, in euros: every member's income for the year the
	 * Social Security looks at, which for a request made in 2026 is 2025's.
	 */
	income: number;
	/** Each child's or young person's age in whole months, in any order. */
	childrenMonths: ReadonlyArray<number>;
	/** One adult responsible for the children, which adds 50% to their amounts. */
	singleParent: boolean;
}

export const FAMILY_ALLOWANCE_EXAMPLE: FamilyAllowanceInput = {
	income: 21_000,
	// Two children: one of 2 and a half years, one of 8. The eldest is the first titular, so
	// the younger one also takes the second child's increase.
	childrenMonths: [30, 96],
	singleParent: false,
};

export type AgeError = "required" | "negative" | "tooLarge" | "whole";
export type FamilyAllowanceFieldError = "required" | "negative" | "tooLarge";

export interface FamilyAllowanceValidation {
	income?: FamilyAllowanceFieldError;
	children?: "required" | "tooMany";
	/** Keyed by the child's position in `childrenMonths`. */
	ages: Record<number, AgeError>;
}

/** What one child pays a month, and where each part of it comes from. */
export interface FamilyAllowanceChild {
	readonly ageMonths: number;
	readonly group: AgeGroup;
	/** The band's amount for the age group, in cents: 0 when the band or the age group pays nothing. */
	readonly baseCents: number;
	/** The second (or later) child's increase, in cents: 0 when the child takes none. */
	readonly secondChildCents: number;
	/** 50% of the two above, in cents, for a single-parent household. */
	readonly singleParentCents: number;
	/** What the child pays a month, all parts together. */
	readonly monthlyCents: number;
	/** The household's eldest child, the first titular, takes no second child's increase. */
	readonly firstTitular: boolean;
}

export interface FamilyAllowanceResult {
	/** The household's annual income, in cents, as entered. */
	readonly incomeCents: number;
	/** The children entitled to the allowance, which is the divisor below plus one. */
	readonly childrenCount: number;
	/** Income ÷ (children + 1), in cents, rounded to the cent. */
	readonly referenceIncomeCents: number;
	readonly band: Band;
	/** The four band limits in cents, so a page can show where the household sits. */
	readonly bandLimitsCents: ReadonlyArray<number>;
	/** The band is the fifth one: no allowance is paid. */
	readonly withinBands: boolean;
	readonly children: ReadonlyArray<FamilyAllowanceChild>;
	readonly monthlyTotalCents: number;
	readonly annualTotalCents: number;
	readonly singleParent: boolean;
}

export function validateFamilyAllowance(input: FamilyAllowanceInput): FamilyAllowanceValidation {
	const validation: FamilyAllowanceValidation = { ages: {} };

	if (Number.isNaN(input.income)) validation.income = "required";
	else if (input.income < 0) validation.income = "negative";
	else if (input.income > FAMILY_ALLOWANCE_LIMITS.income) validation.income = "tooLarge";

	if (input.childrenMonths.length === 0) validation.children = "required";
	else if (input.childrenMonths.length > FAMILY_ALLOWANCE_LIMITS.children) validation.children = "tooMany";

	input.childrenMonths.forEach((months, index) => {
		if (Number.isNaN(months)) validation.ages[index] = "required";
		else if (months < 0) validation.ages[index] = "negative";
		else if (months > FAMILY_ALLOWANCE_LIMITS.ageMonths) validation.ages[index] = "tooLarge";
		else if (!Number.isInteger(months)) validation.ages[index] = "whole";
	});

	return validation;
}

function hasErrors(validation: FamilyAllowanceValidation): boolean {
	return (
		validation.income !== undefined ||
		validation.children !== undefined ||
		Object.keys(validation.ages).length > 0
	);
}

export function computeFamilyAllowance(
	input: FamilyAllowanceInput,
): { ok: true; result: FamilyAllowanceResult } | { ok: false; validation: FamilyAllowanceValidation } {
	const validation = validateFamilyAllowance(input);
	if (hasErrors(validation)) return { ok: false, validation };

	const incomeCents = Math.round(input.income * 100);
	const childrenCount = input.childrenMonths.length;
	// Guide 4001, section D2: the household's annual incomes divided by the children entitled
	// to the allowance plus one.
	const referenceIncomeCents = Math.round(incomeCents / (childrenCount + 1));
	const band = bandOf(referenceIncomeCents);
	const withinBands = band <= 4;
	const amounts = MONTHLY_AMOUNTS_CENTS[band - 1];
	// The eldest child is the first titular: the increase belongs to the second one and the
	// following ones, and only while they are 36 months old or younger.
	const eldestFirst = input.childrenMonths
		.map((months, index) => ({ months, index }))
		.sort((a, b) => b.months - a.months || a.index - b.index);
	const positionByIndex = new Map(eldestFirst.map((entry, position) => [entry.index, position]));
	const increaseRow = childrenCount === 2 ? SECOND_CHILD_INCREASE_CENTS.twoChildren : SECOND_CHILD_INCREASE_CENTS.moreThanTwo;

	const children: FamilyAllowanceChild[] = input.childrenMonths.map((ageMonths, index) => {
		const group = ageGroupOf(ageMonths);
		const baseCents = amounts[group];
		const firstTitular = positionByIndex.get(index) === 0;
		const secondChildCents =
			withinBands && !firstTitular && group === "upTo36" ? increaseRow[band - 1] : 0;
		const singleParentCents = input.singleParent
			? Math.round(((baseCents + secondChildCents) * SINGLE_PARENT_BP) / 10_000)
			: 0;
		return {
			ageMonths,
			group,
			baseCents,
			secondChildCents,
			singleParentCents,
			monthlyCents: baseCents + secondChildCents + singleParentCents,
			firstTitular,
		};
	});

	const monthlyTotalCents = children.reduce((total, child) => total + child.monthlyCents, 0);

	return {
		ok: true,
		result: {
			incomeCents,
			childrenCount,
			referenceIncomeCents,
			band,
			bandLimitsCents: bandLimitsCents(),
			withinBands,
			children,
			monthlyTotalCents,
			annualTotalCents: monthlyTotalCents * FAMILY_ALLOWANCE_TABLE.paymentsPerYear,
			singleParent: input.singleParent,
		},
	};
}
