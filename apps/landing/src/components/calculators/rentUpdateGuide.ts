/**
 * The rent update guide's content for one locale (RentUpdateGuide.astro): the worked example's
 * figures, the method's formulas with the notes they link to, the NRAU limits, the scope and the
 * sources. Every figure comes from `computeRentUpdate` on the example the calculator starts from.
 */
import { CalendarCheck, House, Percent, Receipt, TrendingUp } from "lucide-react";
import {
	RENT_UPDATE_EXAMPLE,
	RENT_UPDATE_LIMITS_2026,
	computeRentUpdate,
	findRentUpdateCoefficient,
} from "@/lib/calculators/rentUpdate";
import { formatMoney, formatNumber, formatPercent } from "@/lib/numberFormat";
import type { Lang } from "@/lib/routes";
import { getTranslations } from "@/lib/translations";
import {
	number,
	operator,
	variable,
	type GuideFigure,
	type GuideFormulaLine,
	type GuideTerm,
} from "./guideBlocks";

/** Stable ids of the notes the formulas link to: the same in every locale. */
export const RENT_UPDATE_GUIDE_IDS = {
	coefficient: "rent-update-note-coefficient",
	rounding: "rent-update-note-rounding",
	annual: "rent-update-note-annual",
	caps: "rent-update-note-caps",
	oldRent: "rent-update-note-old-rent",
	household: "rent-update-note-household",
} as const;

export function buildRentUpdateGuide(locale: Lang) {
	const t = getTranslations(locale);
	const tool = (key: string, values?: Record<string, string>) => t(`tools.rentUpdate.${key}`, values);
	const guide = (key: string, values?: Record<string, string>) => t(`tools.rentUpdate.guide.${key}`, values);
	const ids = RENT_UPDATE_GUIDE_IDS;

	const calculation = computeRentUpdate(RENT_UPDATE_EXAMPLE);
	if (!calculation.ok) throw new Error("Invalid rent update worked example");
	const result = calculation.result;
	const coefficient = findRentUpdateCoefficient(result.year);
	if (!coefficient) throw new Error("Invalid rent update worked example year");
	if (!result.oldRent || !result.household) throw new Error("The rent update example should carry both NRAU figures");

	const money = (cents: number) => formatMoney(locale, cents / 100, { decimals: 2 });
	const change = (cents: number) => formatMoney(locale, cents / 100, { decimals: 2, sign: "always" });
	const values = {
		year: String(result.year),
		rent: money(result.rentCents),
		coefficient: formatNumber(locale, 1 + result.rateBp / 10_000, 4),
		change: formatPercent(locale, result.rateBp / 100, { decimals: 2, sign: "always" }),
		newRent: money(result.newRentCents),
		monthlyIncrease: change(result.monthlyIncreaseCents),
		annualIncrease: change(result.annualIncreaseCents),
		annualCost: money(result.annualCostCents),
		act: result.act,
		vpt: money(result.oldRent.vptCents),
		reference: money(result.oldRent.referenceCents),
		rabc: money(result.household.rabcCents),
		fiveRmna: money(result.household.fiveRmnaCents),
		rmmg: money(RENT_UPDATE_LIMITS_2026.rmmgCents),
		reviewed: new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" }).format(
			new Date(RENT_UPDATE_LIMITS_2026.reviewed),
		),
	};

	// The update itself: the rent times the year's coefficient, rounded up to the cent.
	const flow: GuideFigure[] = [
		{ label: tool("fields.rent"), value: money(result.rentCents), icon: House },
		{
			label: tool("result.coefficient", { year: String(result.year) }),
			value: values.coefficient,
			detail: values.change,
			icon: Percent,
		},
		{ label: tool("result.newRent"), value: money(result.newRentCents), icon: CalendarCheck },
	];
	const flowOperators = ["×", "="] as const;

	// What it does to the year: the increase a month, over the year, and the year's whole cost.
	const breakdown: GuideFigure[] = [
		{ label: tool("result.monthlyIncrease"), value: change(result.monthlyIncreaseCents), icon: Receipt },
		{ label: tool("result.annualIncrease"), value: change(result.annualIncreaseCents), icon: TrendingUp },
		{ label: tool("result.annualCost"), value: money(result.annualCostCents), icon: CalendarCheck },
	];

	const formulas: GuideFormulaLine[] = [
		{
			result: variable(tool("result.newRent"), ids.rounding),
			expression: [
				variable(tool("fields.rent"), ids.coefficient),
				operator("×"),
				variable(tool("result.coefficient", { year: String(result.year) }), ids.coefficient),
			],
		},
		{
			result: variable(tool("result.annualCost"), ids.annual),
			expression: [
				variable(tool("result.newRent"), ids.rounding),
				operator("×"),
				number(formatNumber(locale, RENT_UPDATE_LIMITS_2026.months)),
			],
		},
		{
			result: variable(tool("result.annualIncrease"), ids.annual),
			expression: [
				variable(tool("result.monthlyIncrease"), ids.annual),
				operator("×"),
				number(formatNumber(locale, RENT_UPDATE_LIMITS_2026.months)),
			],
		},
	];

	const notes: GuideTerm[] = [
		{ term: guide("terms.coefficient"), body: guide("method.coefficient", values), id: ids.coefficient },
		{ term: guide("terms.rounding"), body: guide("method.rounding"), id: ids.rounding },
		{ term: guide("terms.annual"), body: guide("method.annual"), id: ids.annual },
		{ term: guide("terms.caps"), body: guide("method.caps", values), id: ids.caps },
	];
	const oldRent: GuideTerm[] = [
		{ term: guide("oldRentTerm"), body: guide("oldRentBody", values), id: ids.oldRent },
	];
	const household: GuideTerm[] = [
		{ term: guide("householdTerm"), body: guide("householdBody", values), id: ids.household },
	];
	const scope: GuideTerm[] = [
		{ term: guide("scopeSupportedTerm"), body: guide("scopeSupportedBody") },
		{ term: guide("scopeUnsupportedTerm"), body: guide("scopeUnsupportedBody") },
	];

	return { values, flow, flowOperators, breakdown, formulas, notes, oldRent, household, scope, ids };
}
