import { describe, expect, it } from "vitest"
import { formatMoney } from "@/lib/numberFormat"
import { SUPPORTED_LANGS } from "@/lib/routes"
import { getTranslations } from "@/lib/translations"
import { expectFigures, expectFormulaLinks, expectStableIds, expectTerms } from "./guideTestUtils"
import { TRIP_COST_GUIDE_IDS, buildTripCostGuide, tripCostGuideResult } from "./tripCostGuide"

describe("trip cost guide content", () => {
	it.each(SUPPORTED_LANGS)("builds every note, figure and formula in %s", (lang) => {
		const guide = buildTripCostGuide(lang)
		expectTerms(guide.notes)
		expectFigures(guide.flow)
		expect(guide.notes).toHaveLength(6)
		expect(guide.formulas).toHaveLength(4)
		expect(guide.operators).toHaveLength(guide.flow.length - 1)
		const t = getTranslations(lang)
		for (const key of ["example", "exampleSplit", "exampleEven", "exampleOneWay", "reviewed", "sourceErse"]) {
			expect(t(`tools.tripCost.guide.${key}`, guide.values)).not.toMatch(/\{\{/)
		}
	})

	it.each(SUPPORTED_LANGS)("links every formula variable to a note in %s", (lang) => {
		const hrefs = expectFormulaLinks(buildTripCostGuide(lang).formulas, buildTripCostGuide(lang).notes)
		expect(hrefs).toContain(`#${TRIP_COST_GUIDE_IDS.tolls}`)
		expect(hrefs).toContain(`#${TRIP_COST_GUIDE_IDS.split}`)
	})

	it("keeps the same note ids in every locale", () => {
		expectStableIds((lang) => buildTripCostGuide(lang).notes, "trip-cost")
	})

	it.each(SUPPORTED_LANGS)("takes the worked example from the calculator in %s", (lang) => {
		const guide = buildTripCostGuide(lang)
		const result = tripCostGuideResult()
		const euro = (value: number) => formatMoney(lang, value, { decimals: 2 })
		expect(guide.flow.map((figure) => figure.value)).toEqual([
			euro(result.energyCost),
			euro(result.tolls),
			euro(result.total),
			euro(result.perPerson),
		])
		expect(result.tolls).toBe(40)
		expect(result.distance).toBe(600)
		expect(guide.even).toBe(result.even)
	})
})
