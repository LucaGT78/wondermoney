import { describe, expect, it } from "vitest";
import { PARENTAL_LEAVE_EXAMPLE, computeParentalLeave } from "@/lib/calculators/parentalLeave";
import { formatMoney } from "@/lib/numberFormat";
import { SUPPORTED_LANGS, type Lang } from "@/lib/routes";
import { buildParentalLeaveGuide, PARENTAL_LEAVE_GUIDE_IDS } from "./parentalLeaveGuide";
import { expectFigures, expectFormulaLinks, expectStableIds, expectTerms } from "./guideTestUtils";

const euros = (lang: Lang, cents: number) => formatMoney(lang, cents / 100, { decimals: 2 });

describe("parental leave guide content", () => {
	it.each(SUPPORTED_LANGS)("has a term for every method note and links every formula variable in %s", (lang) => {
		const guide = buildParentalLeaveGuide(lang);

		expectTerms(guide.notes);
		expectTerms(guide.scope);
		expectFigures(guide.flow);
		expectFigures(guide.grid);
		expectFormulaLinks(guide.formulas, guide.notes);
		expect(guide.flowOperators).toHaveLength(guide.flow.length - 1);
	});

	it("keeps the same note ids in every locale", () => {
		expectStableIds((lang) => buildParentalLeaveGuide(lang).notes, "parental-leave");
		expect(Object.values(PARENTAL_LEAVE_GUIDE_IDS).every((id) => id.startsWith("parental-leave-note-"))).toBe(true);
	});

	it.each(SUPPORTED_LANGS)("takes the worked example from the calculator in %s", (lang) => {
		const outcome = computeParentalLeave(PARENTAL_LEAVE_EXAMPLE);
		if (!outcome.ok) throw new Error("example must be valid");
		const { result } = outcome;
		const guide = buildParentalLeaveGuide(lang);

		// Her days at her day's rate, then her total: the flow of the worked example.
		expect(guide.flow[0].value).toContain(String(result.mother.leaveDays));
		expect(guide.flow[1].value).toBe(guide.values.rate);
		expect(guide.flow[2].value).toBe(euros(lang, result.mother.benefitCents));
		expect(guide.grid.map((figure) => figure.value)).toEqual([
			euros(lang, result.father.benefitCents),
			euros(lang, result.householdBenefitCents),
			euros(lang, result.normalMonthlyCents),
			guide.values.lowestChange,
		]);
		expect(result.lowestChangeCents).toBe(
			result.months[result.lowestChangeMonth - 1].changeCents,
		);
		expect(result.months[result.lowestChangeMonth - 1].changeCents).toBe(
			Math.min(...result.months.map((row) => row.changeCents)),
		);
	});
});
