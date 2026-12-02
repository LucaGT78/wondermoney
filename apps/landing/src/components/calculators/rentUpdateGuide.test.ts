import { describe, expect, it } from "vitest";
import { RENT_UPDATE_COEFFICIENTS, RENT_UPDATE_EXAMPLE, computeRentUpdate } from "@/lib/calculators/rentUpdate";
import { formatMoney, formatNumber } from "@/lib/numberFormat";
import { SUPPORTED_LANGS } from "@/lib/routes";
import { formulaHrefs } from "./guideBlocks";
import { expectFigures, expectFormulaLinks, expectStableIds, expectTerms } from "./guideTestUtils";
import { RENT_UPDATE_GUIDE_IDS, buildRentUpdateGuide } from "./rentUpdateGuide";

const calculation = computeRentUpdate(RENT_UPDATE_EXAMPLE);
if (!calculation.ok) throw new Error("invalid example");
const result = calculation.result;
const withCompany = computeRentUpdate({ ...RENT_UPDATE_EXAMPLE, tenant: "company" });
if (!withCompany.ok || !withCompany.result.withholding) throw new Error("invalid company example");
const companyWithholding = withCompany.result.withholding;

describe("rent update guide content", () => {
	it.each(SUPPORTED_LANGS)("builds every term, figure and formula in %s", (lang) => {
		const guide = buildRentUpdateGuide(lang);

		expectTerms([...guide.notes, ...guide.oldRent, ...guide.scope]);
		expectFigures(guide.flow);
		expectFigures(guide.breakdown);
		expectFormulaLinks(guide.formulas, [...guide.notes, ...guide.oldRent]);
		expect(formulaHrefs(guide.formulas)).toHaveLength(6);
		expect(guide.flowOperators).toHaveLength(guide.flow.length - 1);
	});

	it("keeps the same note ids in every locale", () => {
		expectStableIds((lang) => {
			const guide = buildRentUpdateGuide(lang);
			return [...guide.notes, ...guide.oldRent];
		}, "rent-update");
		const guide = buildRentUpdateGuide("en");
		expect([...guide.notes, ...guide.oldRent].map((note) => note.id)).toEqual(
			Object.values(RENT_UPDATE_GUIDE_IDS),
		);
	});

	it.each(SUPPORTED_LANGS)("takes the example's figures from the calculator in %s", (lang) => {
		const guide = buildRentUpdateGuide(lang);
		const money = (cents: number) => formatMoney(lang, cents / 100, { decimals: 2 });

		expect(guide.flow.map((figure) => figure.value)).toEqual([
			money(result.rentCents),
			formatNumber(lang, 1 + result.applied[0].rateBp / 10_000, 4),
			money(result.newRentCents),
		]);
		expect(guide.breakdown.map((figure) => figure.value)).toEqual([
			formatMoney(lang, result.annualIncreaseCents / 100, { decimals: 2, sign: "always" }),
			money(result.annualCostCents),
			money(companyWithholding.netCents),
		]);
	});

	it("states the ends of the series and the year of the next notice from the data", () => {
		const newest = RENT_UPDATE_COEFFICIENTS[0];

		for (const lang of SUPPORTED_LANGS) {
			const guide = buildRentUpdateGuide(lang);

			expect(guide.values.firstYear).toBe(String(RENT_UPDATE_COEFFICIENTS.at(-1)?.year));
			expect(guide.values.lastYear).toBe(String(newest.year));
			expect(guide.values.lastCoefficient).toBe(formatNumber(lang, 1 + newest.rateBp / 10_000, 4));
			expect(guide.values.lastAct).toBe(newest.act);
			expect(guide.values.nextYear).toBe(String(newest.year + 1));
		}
	});

	it("works the example out the way the figures say", () => {
		expect(result.rentCents + result.increaseCents).toBe(result.newRentCents);
		expect(result.increaseCents * result.paymentsPerYear).toBe(result.annualIncreaseCents);
		expect(result.newRentCents * result.paymentsPerYear).toBe(result.annualCostCents);
		expect(companyWithholding.amountCents + companyWithholding.netCents).toBe(
			withCompany.result.newRentCents,
		);
	});
});
