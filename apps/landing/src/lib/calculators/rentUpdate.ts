/**
 * Annual rent updates in Portugal: the official coefficient for each year, the new monthly rent
 * and what it costs over a year, in integer cents. Educational estimate only.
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
 * The NRAU limits the page shows beside the result are dated too: the 2026 minimum wage
 * (Decreto-Lei n.º 139/2025, de 29 de dezembro), the annual minimum wage of 14 of them
 * (Decreto-Lei n.º 158/2006, art. 2.º, alínea a)) and the 1/15 of the property's tax value that
 * Decreto-Lei n.º 132/2023 uses as the reference for a landlord's compensation. They are
 * informative: the estimate's answer is the coefficient and the rent it gives.
 *
 * Not supported: non-residential leases (their coefficients part company with these from 1991
 * back), the phaseamento of old rents (NRAU arts. 38.º to 41.º), a negotiated rent (NRAU art.
 * 37.º), the tenant's rent subsidy, and the income bands the transition to the NRAU used to cap a
 * rent by. Not legal advice.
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
 * The NRAU figures the result quotes beside the estimate, for the year they were set (2026):
 * the minimum wage, the annual minimum wage of 14 monthly ones (RMNA) and the 5 RMNA that keep a
 * lease out of the NRAU, plus the 1/15 of the property's value that Decreto-Lei n.º 132/2023 uses
 * as the monthly reference for a landlord's compensation.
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
	/** The portal da habitação's table of the RMMG, the RMNA and its 3, 5 and 15 RMNA bands. */
	sourceUrl:
		"https://www.portaldahabitacao.pt/retribuicao-minima-nacional-anual-rmna-e-respectivos-escaloes-previstos-no-nrau",
	/** The same portal's list of every minimum wage, with the act that set each one. */
	rmmgSourceUrl: "https://www.portaldahabitacao.pt/retribuicao-minima-mensal-garantida-rmmg",
	/** Decreto-Lei n.º 132/2023, de 27 de dezembro, in the Diário da República. */
	compensationSourceUrl: "https://files.diariodarepublica.pt/1s/2023/12/24800/0000800013.pdf",
	/** The page the coefficients come from, and the day it was read. */
	coefficientsSourceUrl: "https://www.portaldahabitacao.pt/coeficientes-de-atualizacao-de-rendas",
	reviewed: "2026-12-01",
} as const;

/** The years the year field offers, newest first. */
export const SUPPORTED_RENT_UPDATE_YEARS: ReadonlyArray<number> = RENT_UPDATE_COEFFICIENTS.map((entry) => entry.year);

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
	/** The rent in force, in euros per month. */
	rent: number;
	/** The year the update takes effect: one of `SUPPORTED_RENT_UPDATE_YEARS`. */
	year: number;
	/** The property's tax value (VPT) in euros, or 0 when the reader does not have it. */
	vpt: number;
	/** The household's rendimento anual bruto corrigido (RABC) in euros, or 0 when not given. */
	rabc: number;
}

export const RENT_UPDATE_EXAMPLE: RentUpdateInput = {
	rent: 800,
	year: 2026,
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

export interface RentUpdateResult {
	readonly year: number;
	readonly rateBp: number;
	/** The act that set the year's coefficient. */
	readonly act: string;
	/** The rent as entered, in cents. */
	readonly rentCents: number;
	/** The rent the coefficient gives, rounded up to the cent. */
	readonly newRentCents: number;
	readonly monthlyIncreaseCents: number;
	/** Twelve months of the increase: what the update adds to the year's budget. */
	readonly annualIncreaseCents: number;
	/** Twelve months of the new rent: what the year costs after the update. */
	readonly annualCostCents: number;
	readonly fiveRmnaCents: number;
	/** Null without a property value. */
	readonly oldRent: RentUpdateOldRentCap | null;
	/** Null without a household income. */
	readonly household: RentUpdateHouseholdCap | null;
}

export type RentUpdateField = "rent" | "year" | "vpt" | "rabc";
type RentUpdateFieldError = "required" | "tooSmall" | "tooLarge" | "unknownYear";

export function validateRentUpdate(input: RentUpdateInput): Partial<Record<RentUpdateField, RentUpdateFieldError>> {
	const errors: Partial<Record<RentUpdateField, RentUpdateFieldError>> = {};

	if (Number.isNaN(input.rent)) errors.rent = "required";
	else if (input.rent < 0.01) errors.rent = "tooSmall";
	else if (input.rent > RENT_UPDATE_INPUT_LIMITS.rent) errors.rent = "tooLarge";

	if (!findRentUpdateCoefficient(input.year)) errors.year = "unknownYear";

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

export function computeRentUpdate(input: RentUpdateInput): { ok: true; result: RentUpdateResult } | { ok: false; errors: Partial<Record<RentUpdateField, RentUpdateFieldError>> } {
	const errors = validateRentUpdate(input);
	if (Object.keys(errors).length > 0) return { ok: false, errors };

	const coefficient = findRentUpdateCoefficient(input.year);
	if (!coefficient) return { ok: false, errors: { year: "unknownYear" } };

	const { rmmgCents, rmnaMonths, rmnaBelow, vptDivisor, months } = RENT_UPDATE_LIMITS_2026;
	const fiveRmnaCents = rmmgCents * rmnaMonths * rmnaBelow;
	const rentCents = Math.round(input.rent * 100);
	const newRentCents = roundUpCents(rentCents * (10_000 + coefficient.rateBp), 10_000);
	const monthlyIncreaseCents = newRentCents - rentCents;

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
			year: coefficient.year,
			rateBp: coefficient.rateBp,
			act: coefficient.act,
			rentCents,
			newRentCents,
			monthlyIncreaseCents,
			annualIncreaseCents: monthlyIncreaseCents * months,
			annualCostCents: newRentCents * months,
			fiveRmnaCents,
			oldRent,
			household,
		},
	};
}
