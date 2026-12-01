/**
 * Annual rent updates in Portugal: the official coefficient for each year, the new rent, the
 * landlord's net after the tenant withholds IRS, and the NRAU limits that bind, in integer cents.
 * Educational estimate only.
 *
 * The coefficient is one figure for every residential lease ("habitação renda livre"), set once a
 * year by the NRAU (Lei n.º 6/2006, de 27 de fevereiro): article 24.º makes it the full variation
 * of the INE consumer price index without housing over the last 12 months with data available on
 * 31 August, and publishes the notice with it in the Diário da República by 30 October. Article
 * 25.º rounds the rent that comes out of it up to the next whole cent, which `computeRentUpdate`
 * does: the update is a ceiling, so rounding down would quote a rent the law does not allow.
 *
 * Tables: the "Habitação renda livre" column of the Portal da Habitação page "Coeficientes de
 * atualização de rendas", https://www.portaldahabitacao.pt/coeficientes-de-atualizacao-de-rendas,
 * read on 2026-12-01. The page publishes the coefficients since 1982; 1985 to 1982 carry no free
 * housing figure (only renda condicionada), so the series starts at 1986. Each row quotes the act
 * the page attributes the figure to, and the (a) column of the years that have several.
 *
 * Catching up on years without an update follows Código Civil art. 1077.º n.º 2, alínea d), in the
 * wording of the NRAU's republication: a year's coefficient can still be applied later, as long as
 * no more than three years have gone by since it could first have been applied. The accumulated
 * coefficients are multiplied and the product applied once, so the figure the page prints and the
 * rent it shows agree.
 *
 * The tenant withholds IRS on the rent when it keeps (or should keep) organised accounting: CIRS
 * art. 101.º n.º 1, alínea e) sets 25% on category F income, and alínea f) 10% on the income that
 * Estatuto dos Benefícios Fiscais art. 45.º-C n.º 1 covers (a lease for housing only, at a monthly
 * rent within Decreto-Lei n.º 97/2026 art. 2.º n.º 2, that is 2,5 times the 2026 minimum wage, for
 * income up to 31 December 2029). Art. 101.º-B dispenses the withholding on a small rent income and
 * on a withholding under 25 euros; the page only names it.
 *
 * Not supported: non-residential leases (their coefficients part company with these from 1991
 * back), the phaseamento of old rents (NRAU arts. 38.º to 41.º), a rent the two sides negotiate
 * (art. 37.º), the tenant's rent subsidy, and the income bands the transition to the NRAU used to
 * cap a rent by. Not legal advice.
 */

/** One year of the series: the coefficient and the act that set it. */
export interface RentUpdateCoefficient {
	readonly year: number;
	/** The annual increase in basis points of the rent: 224 is +2.24%, -31 is -0.31%. */
	readonly rateBp: number;
	/** The aviso, portaria or law that approved it, as the portal da habitação names it. */
	readonly act: string;
}

/**
 * The coefficients, newest first as the official page lists them. `SUPPORTED_RENT_UPDATE_YEARS`
 * is what the year field offers.
 */
export const RENT_UPDATE_COEFFICIENTS = [
	{ year: 2027, rateBp: 256, act: "Aviso n.º 24199/2026/2" },
	{ year: 2026, rateBp: 224, act: "Aviso n.º 23174/2025/2" },
	{ year: 2025, rateBp: 216, act: "Aviso n.º 23099/2024/2" },
	{ year: 2024, rateBp: 694, act: "Aviso n.º 20980-A/2023" },
	{ year: 2023, rateBp: 200, act: "Lei n.º 19/2022, de 21 de outubro (Aviso n.º 20809-A/2022)" },
	{ year: 2022, rateBp: 43, act: "Aviso n.º 17989/2021" },
	{ year: 2021, rateBp: -3, act: "Aviso n.º 15365/2020" },
	{ year: 2020, rateBp: 51, act: "Aviso n.º 15225/2019" },
	{ year: 2019, rateBp: 115, act: "Aviso n.º 13745/2018" },
	{ year: 2018, rateBp: 112, act: "Aviso n.º 11053/2017" },
	{ year: 2017, rateBp: 54, act: "Aviso n.º 11562/2016" },
	{ year: 2016, rateBp: 16, act: "Aviso n.º 10784/2015" },
	{ year: 2015, rateBp: -31, act: "Aviso n.º 11680/2014" },
	{ year: 2014, rateBp: 99, act: "Aviso n.º 11753/2013" },
	{ year: 2013, rateBp: 336, act: "Aviso n.º 12912/2012" },
	{ year: 2012, rateBp: 319, act: "Aviso n.º 19512/2011" },
	{ year: 2011, rateBp: 30, act: "Aviso n.º 18370/2010" },
	{ year: 2010, rateBp: 0, act: "Aviso n.º 16247/2009" },
	{ year: 2009, rateBp: 280, act: "Aviso n.º 23786/2008" },
	{ year: 2008, rateBp: 250, act: "Aviso n.º 19303/2007" },
	{ year: 2007, rateBp: 310, act: "Aviso n.º 9635/2006, retificado pela Declaração de Retificação n.º 1579/2006" },
	{ year: 2006, rateBp: 210, act: "Aviso n.º 8457/2005" },
	{ year: 2005, rateBp: 250, act: "Aviso n.º 9277/2004" },
	{ year: 2004, rateBp: 370, act: "Aviso n.º 10280/2003" },
	{ year: 2003, rateBp: 360, act: "Aviso n.º 10012/2002" },
	{ year: 2002, rateBp: 430, act: "Aviso n.º 13052-A/2001" },
	{ year: 2001, rateBp: 280, act: "Portaria n.º 1062-A/2000" },
	{ year: 2000, rateBp: 280, act: "Portaria n.º 982-A/99" },
	{ year: 1999, rateBp: 230, act: "Portaria n.º 946-A/98" },
	{ year: 1998, rateBp: 230, act: "Portaria n.º 1089-C/97" },
	{ year: 1997, rateBp: 270, act: "Portaria n.º 616-A/96" },
	{ year: 1996, rateBp: 370, act: "Portaria n.º 1300-A/95" },
	{ year: 1995, rateBp: 450, act: "Portaria n.º 975-A/94" },
	{ year: 1994, rateBp: 675, act: "Portaria n.º 1103-A/93" },
	{ year: 1993, rateBp: 800, act: "Portaria n.º 1024/92" },
	{ year: 1992, rateBp: 1150, act: "Portaria n.º 1133-A/91" },
	{ year: 1991, rateBp: 1100, act: "Portaria n.º 1101-A/90" },
	{ year: 1990, rateBp: 1000, act: "Portaria n.º 965-A/89" },
	{ year: 1989, rateBp: 730, act: "Portaria n.º 715/88" },
	{ year: 1988, rateBp: 740, act: "Portaria n.º 845/87" },
	{ year: 1987, rateBp: 850, act: "Portaria n.º 604/86" },
	{ year: 1986, rateBp: 1300, act: "Portaria n.º 179/86" },
] as const satisfies ReadonlyArray<RentUpdateCoefficient>;

/**
 * The dated figures the result quotes beside the estimate, all read on 2026-12-01: the 2026
 * minimum wage and the annual one (RMNA) that NRAU art. 35.º compares a household's income with,
 * the 1/15 of the property's value Decreto-Lei n.º 132/2023 uses, and the IRS withholding rates of
 * CIRS art. 101.º with the moderate rent ceiling of Decreto-Lei n.º 97/2026.
 */
export const RENT_UPDATE_LIMITS_2026 = {
	year: 2026,
	/** Retribuição mínima mensal garantida, in cents (Decreto-Lei n.º 139/2025, de 29 de dezembro). */
	rmmgCents: 92_000,
	/** The 14 monthly wages that make a retribuição mínima nacional anual (Decreto-Lei n.º 158/2006, art. 2.º). */
	rmnaMonths: 14,
	/** NRAU art. 35.º, n.º 1: below five annual minimum wages a lease does not move to the NRAU. */
	rmnaBelow: 5,
	/** Five annual minimum wages, in cents: 64 400 euros in 2026. */
	fiveRmnaCents: 6_440_000,
	/** Decreto-Lei n.º 132/2023, arts. 3.º and 5.º: 1/15 of the VPT, in 12 months. */
	vptDivisor: 15,
	months: 12,
	/** CIRS art. 101.º n.º 1, alínea e): the withholding on category F income. */
	generalWithholdingBp: 2500,
	/** CIRS art. 101.º n.º 1, alínea f) and EBF art. 45.º-C n.º 1: the moderate-rent withholding, to 31 December 2029. */
	moderateWithholdingBp: 1000,
	/** Decreto-Lei n.º 97/2026, art. 2.º n.º 2, alínea a): 2,5 times the 2026 minimum wage. */
	moderateRentLimitCents: 230_000,
	/** Código Civil art. 1077.º n.º 2, alínea d): a coefficient can be applied up to three years late. */
	accumulationYears: 3,
	/** The portal da habitação's table of the RMMG, the RMNA and its 3, 5 and 15 RMNA bands. */
	sourceUrl:
		"https://www.portaldahabitacao.pt/retribuicao-minima-nacional-anual-rmna-e-respectivos-escaloes-previstos-no-nrau",
	/** The same portal's list of every minimum wage, with the act that set each one. */
	rmmgSourceUrl: "https://www.portaldahabitacao.pt/retribuicao-minima-mensal-garantida-rmmg",
	/** Decreto-Lei n.º 132/2023, de 27 de dezembro, in the Diário da República. */
	compensationSourceUrl: "https://files.diariodarepublica.pt/1s/2023/12/24800/0000800013.pdf",
	/** The page the coefficients come from, and the day it was read. */
	coefficientsSourceUrl: "https://www.portaldahabitacao.pt/coeficientes-de-atualizacao-de-rendas",
	/** CIRS art. 101.º on the Portal das Finanças. */
	withholdingSourceUrl:
		"https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/codigos_tributarios/cirs_rep/Pages/irs101.aspx",
	/** EBF art. 45.º-C, added by Decreto-Lei n.º 97/2026, on the Portal das Finanças. */
	moderateRateSourceUrl:
		"https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/codigos_tributarios/bf_rep/Pages/ebf45c.aspx",
	/** Decreto-Lei n.º 97/2026, de 20 de maio, in the Diário da República. */
	moderateLimitSourceUrl:
		"https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/legislacao/diplomas_legislativos/Documents/decreto-lei-97-2026.pdf",
	/** CIRS art. 101.º-B, the cases a tenant need not withhold in. */
	dispensationSourceUrl:
		"https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/codigos_tributarios/cirs_rep/Pages/irs101b.aspx",
	reviewed: "2026-12-01",
} as const;

/** The years the year field offers, newest first. */
export const SUPPORTED_RENT_UPDATE_YEARS: ReadonlyArray<number> = RENT_UPDATE_COEFFICIENTS.map((entry) => entry.year);

/** The earliest year the last-update field offers: 1985, so 1986's coefficient can still be applied. */
export const EARLIEST_LAST_UPDATE_YEAR = 1985;

/** How often the rent is paid, which only changes the arithmetic: the coefficient is annual. */
export const RENT_PERIODICITIES = ["monthly", "quarterly", "semiAnnual", "annual"] as const;
export type RentPeriodicity = (typeof RENT_PERIODICITIES)[number];

/** Rent payments in a year, per periodicity. */
export const RENT_PAYMENTS_PER_YEAR = {
	monthly: 12,
	quarterly: 4,
	semiAnnual: 2,
	annual: 1,
} as const satisfies Record<RentPeriodicity, number>;

/** Apply the chosen year's coefficient only, or catch up on the years without an update. */
export const RENT_UPDATE_MODES = ["single", "accumulated"] as const;
export type RentUpdateMode = (typeof RENT_UPDATE_MODES)[number];

/** Who pays the rent, because it decides whether the tenant withholds IRS from it. */
export const RENT_TENANT_TYPES = ["individual", "company", "companyModerate"] as const;
export type RentTenantType = (typeof RENT_TENANT_TYPES)[number];

export const RENT_UPDATE_INPUT_LIMITS = {
	rent: 100_000,
	vpt: 10_000_000,
	rabc: 1_000_000,
} as const;

/**
 * The nearest whole cent at or above `numerator / denominator`, in integer arithmetic: NRAU
 * article 25.º rounds a rent up, and doing it on the division rather than through a float keeps an
 * exact figure from growing a cent.
 */
export function roundUpCents(numerator: number, denominator = 1): number {
	const quotient = Math.floor(numerator / denominator);
	return quotient * denominator === numerator ? quotient : quotient + 1;
}

export function findRentUpdateCoefficient(year: number): RentUpdateCoefficient | null {
	return RENT_UPDATE_COEFFICIENTS.find((entry) => entry.year === year) ?? null;
}

export interface RentUpdateInput {
	/** The rent in force, in euros, for one `periodicity` period. */
	rent: number;
	periodicity: RentPeriodicity;
	/** The year the update takes effect: one of `SUPPORTED_RENT_UPDATE_YEARS`. */
	year: number;
	mode: RentUpdateMode;
	/** The year of the last update, read in accumulated mode only. */
	lastUpdateYear: number;
	tenant: RentTenantType;
	/** The property's tax value (VPT) in euros, or 0 when the reader does not have it. */
	vpt: number;
	/** The household's rendimento anual bruto corrigido (RABC) in euros, or 0 when not given. */
	rabc: number;
}

export const RENT_UPDATE_EXAMPLE: RentUpdateInput = {
	rent: 800,
	periodicity: "monthly",
	year: 2026,
	mode: "single",
	lastUpdateYear: 2025,
	tenant: "individual",
	vpt: 150_000,
	rabc: 30_000,
};

/** The old-rent reference: 1/15 of the property's tax value, in 12 months (Decreto-Lei n.º 132/2023). */
export interface RentUpdateOldRentCap {
	readonly vptCents: number;
	/** The monthly rent 1/15 of the value comes to, in cents. */
	readonly referenceCents: number;
	/** The new rent stays under it, so the landlord may apply for the IHRU compensation. */
	readonly belowReference: boolean;
}

/** The household's income against 5 RMNA (NRAU art. 35.º). */
export interface RentUpdateHouseholdCap {
	readonly rabcCents: number;
	readonly fiveRmnaCents: number;
	/** The lease stays out of the NRAU: only the coefficient may move the rent. */
	readonly belowFiveRmna: boolean;
}

/** What the tenant withholds from each rent payment (CIRS art. 101.º). */
export interface RentUpdateWithholding {
	/** The rate the tenant applies, in basis points. */
	readonly rateBp: number;
	/** The rate the choice implies, before the moderate-rent ceiling is checked. */
	readonly chosenRateBp: number;
	/** The 10% rate was chosen but the rent is above the moderate ceiling, so the general rate applies. */
	readonly aboveModerateLimit: boolean;
	/** The monthly rent the ceiling is compared with, and the ceiling itself (2,5 x the 2026 wage). */
	readonly monthlyRentCents: number;
	readonly moderateLimitCents: number;
	/** Withheld from one rent payment. */
	readonly amountCents: number;
	/** What reaches the landlord, per payment. */
	readonly netCents: number;
}

/** How many years the accumulated coefficients cover, and whether the three-year rule is met. */
export interface RentUpdateAccumulation {
	/** The first year whose coefficient is applied. */
	readonly fromYear: number;
	readonly years: number;
	/** More than three years went by: the oldest coefficients can no longer be applied. */
	readonly overThreeYears: boolean;
}

export interface RentUpdateResult {
	readonly year: number;
	/** The years whose coefficients are applied, oldest first. */
	readonly applied: ReadonlyArray<RentUpdateCoefficient>;
	/** The compound change of `applied`, in basis points (224 for a single year at +2.24%). */
	readonly changeBp: number;
	readonly periodicity: RentPeriodicity;
	readonly paymentsPerYear: number;
	/** The rent as entered, in cents, for one period. */
	readonly rentCents: number;
	/** The rent the coefficients give, rounded up to the cent, for one period. */
	readonly newRentCents: number;
	readonly increaseCents: number;
	/** The new rent a month, whichever the periodicity. */
	readonly monthlyRentCents: number;
	/** What the update adds to the year's budget. */
	readonly annualIncreaseCents: number;
	/** What the year costs after the update. */
	readonly annualCostCents: number;
	readonly fiveRmnaCents: number;
	readonly withholding: RentUpdateWithholding | null;
	readonly accumulation: RentUpdateAccumulation | null;
	/** Null without a property value. */
	readonly oldRent: RentUpdateOldRentCap | null;
	/** Null without a household income. */
	readonly household: RentUpdateHouseholdCap | null;
}

export type RentUpdateField = "rent" | "year" | "lastUpdateYear" | "vpt" | "rabc";
type RentUpdateFieldError = "required" | "tooSmall" | "tooLarge" | "unknownYear" | "notBefore";

export function validateRentUpdate(input: RentUpdateInput): Partial<Record<RentUpdateField, RentUpdateFieldError>> {
	const errors: Partial<Record<RentUpdateField, RentUpdateFieldError>> = {};

	if (Number.isNaN(input.rent)) errors.rent = "required";
	else if (input.rent < 0.01) errors.rent = "tooSmall";
	else if (input.rent > RENT_UPDATE_INPUT_LIMITS.rent) errors.rent = "tooLarge";

	if (!findRentUpdateCoefficient(input.year)) errors.year = "unknownYear";

	if (input.mode === "accumulated") {
		const last = input.lastUpdateYear;
		if (Number.isNaN(last) || !Number.isInteger(last)) errors.lastUpdateYear = "required";
		else if (last >= input.year || last < EARLIEST_LAST_UPDATE_YEAR) errors.lastUpdateYear = "notBefore";
	}

	// The two NRAU figures are optional: zero means the reader left them empty.
	const optional = (field: "vpt" | "rabc", value: number, max: number) => {
		if (Number.isNaN(value)) errors[field] = "tooSmall";
		else if (value < 0) errors[field] = "tooSmall";
		else if (value > max) errors[field] = "tooLarge";
	};
	optional("vpt", input.vpt, RENT_UPDATE_INPUT_LIMITS.vpt);
	optional("rabc", input.rabc, RENT_UPDATE_INPUT_LIMITS.rabc);

	return errors;
}

/** The years whose coefficients an accumulated update applies, oldest first. */
function accumulatedYears(year: number, lastUpdateYear: number): ReadonlyArray<RentUpdateCoefficient> {
	const from = Math.max(lastUpdateYear + 1, EARLIEST_LAST_UPDATE_YEAR + 1);
	return RENT_UPDATE_COEFFICIENTS.filter((entry) => entry.year >= from && entry.year <= year).sort(
		(a, b) => a.year - b.year,
	);
}

export function computeRentUpdate(
	input: RentUpdateInput,
): { ok: true; result: RentUpdateResult } | { ok: false; errors: Partial<Record<RentUpdateField, RentUpdateFieldError>> } {
	const errors = validateRentUpdate(input);
	if (Object.keys(errors).length > 0) return { ok: false, errors };

	const chosen = findRentUpdateCoefficient(input.year);
	if (!chosen) return { ok: false, errors: { year: "unknownYear" } };

	const { rmmgCents, rmnaMonths, rmnaBelow, vptDivisor, months, generalWithholdingBp, moderateWithholdingBp } =
		RENT_UPDATE_LIMITS_2026;
	const fiveRmnaCents = rmmgCents * rmnaMonths * rmnaBelow;

	const applied = input.mode === "accumulated" ? accumulatedYears(input.year, input.lastUpdateYear) : [chosen];
	if (applied.length === 0) return { ok: false, errors: { lastUpdateYear: "notBefore" } };

	const paymentsPerYear = RENT_PAYMENTS_PER_YEAR[input.periodicity];
	const rentCents = Math.round(input.rent * 100);
	// Each year's coefficient on the one before it, so the compound figure and the rent agree.
	let newRentCents = rentCents;
	let factor = 1;
	for (const entry of applied) {
		newRentCents = roundUpCents(newRentCents * (10_000 + entry.rateBp), 10_000);
		factor *= (10_000 + entry.rateBp) / 10_000;
	}
	const increaseCents = newRentCents - rentCents;
	const monthlyRentCents = Math.round((newRentCents * paymentsPerYear) / months);

	const chosenRateBp =
		input.tenant === "company"
			? generalWithholdingBp
			: input.tenant === "companyModerate"
				? moderateWithholdingBp
				: 0;
	const aboveModerateLimit = chosenRateBp === moderateWithholdingBp && monthlyRentCents > RENT_UPDATE_LIMITS_2026.moderateRentLimitCents;
	const rateBp = aboveModerateLimit ? generalWithholdingBp : chosenRateBp;
	const withholding: RentUpdateWithholding | null =
		rateBp === 0
			? null
			: {
					rateBp,
					chosenRateBp,
					aboveModerateLimit,
					monthlyRentCents,
					moderateLimitCents: RENT_UPDATE_LIMITS_2026.moderateRentLimitCents,
					amountCents: Math.round((newRentCents * rateBp) / 10_000),
					netCents: newRentCents - Math.round((newRentCents * rateBp) / 10_000),
				};

	const firstYear = applied[0].year;
	const accumulation: RentUpdateAccumulation | null =
		input.mode === "accumulated"
			? {
					fromYear: firstYear,
					years: applied.length,
					overThreeYears: applied.length > RENT_UPDATE_LIMITS_2026.accumulationYears,
				}
			: null;

	const vptCents = Math.round(input.vpt * 100);
	const referenceCents = roundUpCents(vptCents, vptDivisor * months);
	const oldRent: RentUpdateOldRentCap | null =
		vptCents > 0 ? { vptCents, referenceCents, belowReference: newRentCents < referenceCents } : null;

	const rabcCents = Math.round(input.rabc * 100);
	const household: RentUpdateHouseholdCap | null =
		rabcCents > 0 ? { rabcCents, fiveRmnaCents, belowFiveRmna: rabcCents < fiveRmnaCents } : null;

	return {
		ok: true,
		result: {
			year: chosen.year,
			applied,
			changeBp: Math.round((factor - 1) * 10_000),
			periodicity: input.periodicity,
			paymentsPerYear,
			rentCents,
			newRentCents,
			increaseCents,
			monthlyRentCents,
			annualIncreaseCents: increaseCents * paymentsPerYear,
			annualCostCents: newRentCents * paymentsPerYear,
			fiveRmnaCents,
			withholding,
			accumulation,
			oldRent,
			household,
		},
	};
}
