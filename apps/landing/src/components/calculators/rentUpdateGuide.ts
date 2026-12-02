/**
 * The rent update guide's content for one locale (RentUpdateGuide.astro): the worked example's
 * figures, the method's formulas with the notes they link to, the old-rent compensation and the
 * withholding, the scope and the sources. Every figure comes from `computeRentUpdate` on the
 * example the calculator starts from, and on the same example with a company as the tenant; the
 * years the coverage sentence states come from `RENT_UPDATE_COEFFICIENTS`.
 */
import { CalendarCheck, House, Percent, Receipt, TrendingUp } from "lucide-react";
import {
	RENT_UPDATE_COEFFICIENTS,
	RENT_UPDATE_EXAMPLE,
	RENT_UPDATE_LIMITS_2026,
	computeRentUpdate,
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
	accumulated: "rent-update-note-accumulated",
	rounding: "rent-update-note-rounding",
	periodicity: "rent-update-note-periodicity",
	withholding: "rent-update-note-withholding",
	annual: "rent-update-note-annual",
	oldRent: "rent-update-note-old-rent",
} as const;

export function buildRentUpdateGuide(locale: Lang) {
	const t = getTranslations(locale);
	const tool = (key: string, values?: Record<string, string>) => t(`tools.rentUpdate.${key}`, values);
	const guide = (key: string, values?: Record<string, string>) => t(`tools.rentUpdate.guide.${key}`, values);
	const ids = RENT_UPDATE_GUIDE_IDS;

	const calculation = computeRentUpdate(RENT_UPDATE_EXAMPLE);
	if (!calculation.ok) throw new Error("Invalid rent update worked example");
	const result = calculation.result;
	const withCompany = computeRentUpdate({ ...RENT_UPDATE_EXAMPLE, tenant: "company" });
	if (!withCompany.ok) throw new Error("Invalid rent update worked example");
	const company = withCompany.result;
	if (!result.oldRent) throw new Error("The rent update example should carry the old-rent figures");
	if (!company.withholding) throw new Error("The company example should withhold IRS");

	// The coverage sentence states the ends of the series and the year of the next notice from the
	// data itself, so a new coefficient updates it: the notice comes out by 30 October of each year
	// (NRAU art. 24.º n.º 2).
	const newest = {
		firstYear: RENT_UPDATE_COEFFICIENTS[RENT_UPDATE_COEFFICIENTS.length - 1].year,
		lastYear: RENT_UPDATE_COEFFICIENTS[0].year,
	};
	const money = (cents: number) => formatMoney(locale, cents / 100, { decimals: 2 });
	const change = (cents: number) => formatMoney(locale, cents / 100, { decimals: 2, sign: "always" });
	const percent = (basisPoints: number) => formatPercent(locale, basisPoints / 100, { decimals: 2, sign: "always" });
	const values = {
		year: String(result.year),
		period: tool(`periodUnits.${result.periodicity}`),
		rent: money(result.rentCents),
		coefficient: formatNumber(locale, 1 + result.applied[0].rateBp / 10_000, 4),
		change: percent(result.applied[0].rateBp),
		newRent: money(result.newRentCents),
		increase: change(result.increaseCents),
		annualIncrease: change(result.annualIncreaseCents),
		annualCost: money(result.annualCostCents),
		act: result.applied[0].act,
		rate: percent(company.withholding.rateBp),
		withheld: money(company.withholding.amountCents),
		net: money(company.withholding.netCents),
		limit: money(RENT_UPDATE_LIMITS_2026.moderateRentLimitCents),
		threshold: money(RENT_UPDATE_LIMITS_2026.withholdingDispensationUnderCents),
		vpt: money(result.oldRent.vptCents),
		reference: money(result.oldRent.referenceCents),
		rentInForce: money(result.oldRent.rentInForceCents),
		compensation: money(result.oldRent.compensationCents),
		firstYear: String(newest.firstYear),
		lastYear: String(newest.lastYear),
		lastCoefficient: formatNumber(locale, 1 + RENT_UPDATE_COEFFICIENTS[0].rateBp / 10_000, 4),
		lastAct: RENT_UPDATE_COEFFICIENTS[0].act,
		nextYear: String(newest.lastYear + 1),
		reviewed: new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" }).format(
			new Date(RENT_UPDATE_LIMITS_2026.reviewed),
		),
	};

	// The update itself: the rent times the year's coefficient, rounded up to the cent.
	const flow: GuideFigure[] = [
		{ label: tool("fields.rent"), value: money(result.rentCents), icon: House },
		{
			label: tool("result.coefficient", values),
			value: values.coefficient,
			detail: values.change,
			icon: Percent,
		},
		{ label: tool("result.newRent", values), value: money(result.newRentCents), icon: CalendarCheck },
	];
	const flowOperators = ["×", "="] as const;

	// What it does to the year, and what reaches the landlord when the tenant withholds.
	const breakdown: GuideFigure[] = [
		{ label: tool("result.annualIncrease"), value: change(result.annualIncreaseCents), icon: TrendingUp },
		{ label: tool("result.annualCost"), value: money(result.annualCostCents), icon: CalendarCheck },
		{ label: tool("result.netRent", values), value: money(company.withholding.netCents), icon: Receipt },
	];

	const formulas: GuideFormulaLine[] = [
		{
			result: variable(tool("result.newRent", values), ids.rounding),
			expression: [
				variable(tool("fields.rent")),
				operator("×"),
				variable(tool("result.coefficient", values), ids.coefficient),
			],
		},
		{
			result: variable(tool("result.annualCost"), ids.periodicity),
			expression: [
				variable(tool("result.newRent", values), ids.rounding),
				operator("×"),
				number(formatNumber(locale, result.paymentsPerYear)),
			],
		},
		{
			result: variable(tool("result.annualIncrease"), ids.annual),
			expression: [
				variable(tool("result.increase", values), ids.annual),
				operator("×"),
				number(formatNumber(locale, result.paymentsPerYear)),
			],
		},
	];

	const notes: GuideTerm[] = [
		{ term: guide("terms.coefficient"), body: guide("method.coefficient", values), id: ids.coefficient },
		{ term: guide("terms.accumulated"), body: guide("method.accumulated", values), id: ids.accumulated },
		{ term: guide("terms.rounding"), body: guide("method.rounding"), id: ids.rounding },
		{ term: guide("terms.periodicity"), body: guide("method.periodicity"), id: ids.periodicity },
		{ term: guide("terms.withholding"), body: guide("method.withholding", values), id: ids.withholding },
		{ term: guide("terms.annual"), body: guide("method.annual"), id: ids.annual },
	];
	const oldRent: GuideTerm[] = [
		{ term: guide("oldRentTerm"), body: guide("oldRentBody", values), id: ids.oldRent },
	];
	const scope: GuideTerm[] = [
		{ term: guide("scopeSupportedTerm"), body: guide("scopeSupportedBody") },
		{ term: guide("scopeUnsupportedTerm"), body: guide("scopeUnsupportedBody") },
	];

	return { values, flow, flowOperators, breakdown, formulas, notes, oldRent, scope, ids };
}
