import { describe, expect, it } from "vitest"
import { ISV_AGE_REDUCTIONS, ISV_ENGINE_BANDS } from "@/lib/calculators/data/isvTables"
import { ISV_IMPORT_EXAMPLE, ISV_NEW_PETROL_EXAMPLE } from "@/lib/calculators/isv"
import { formatMoney } from "@/lib/numberFormat"
import { SUPPORTED_LANGS } from "@/lib/routes"
import { getTranslations } from "@/lib/translations"
import { expectFigures, expectFormulaLinks, expectStableIds, expectTerms } from "./guideTestUtils"
import { ISV_GUIDE_IDS, buildIsvGuide, isvExample } from "./isvGuide"

describe("ISV guide content", () => {
	it.each(SUPPORTED_LANGS)("builds every note, figure, formula and table in %s", (lang) => {
		const guide = buildIsvGuide(lang)
		expectTerms(guide.notes)
		expectTerms(guide.scope)
		expectFigures(guide.newFlow)
		expectFigures(guide.importFlow)
		expect(guide.notes).toHaveLength(8)
		expect(guide.scope).toHaveLength(6)
		expect(guide.formulas).toHaveLength(3)
		expect(guide.rateTables).toHaveLength(5)
		expect(guide.rateTables[0].rows).toHaveLength(ISV_ENGINE_BANDS.length)
		expect(guide.ageTable).toHaveLength(ISV_AGE_REDUCTIONS.length)
		const t = getTranslations(lang)
		for (const key of ["example", "exampleImport", "reviewed", "tablesTitle"]) {
			expect(t(`tools.isv.guide.${key}`, guide.values)).not.toMatch(/\{\{/)
		}
	})

	it.each(SUPPORTED_LANGS)("links every formula variable to a note in %s", (lang) => {
		const guide = buildIsvGuide(lang)
		const hrefs = expectFormulaLinks(guide.formulas, guide.notes)
		for (const id of [ISV_GUIDE_IDS.engine, ISV_GUIDE_IDS.co2, ISV_GUIDE_IDS.rate, ISV_GUIDE_IDS.diesel, ISV_GUIDE_IDS.age, ISV_GUIDE_IDS.minimum]) {
			expect(hrefs).toContain(`#${id}`)
		}
	})

	it("keeps the same note ids in every locale", () => {
		expectStableIds((lang) => buildIsvGuide(lang).notes, "isv-note")
	})

	it.each(SUPPORTED_LANGS)("takes both worked examples from the calculator in %s", (lang) => {
		const guide = buildIsvGuide(lang)
		const money = (value: number) => formatMoney(lang, value, { decimals: 2 })
		expect(isvExample(ISV_NEW_PETROL_EXAMPLE).total).toBe(2274.83)
		expect(guide.newFlow.map((figure) => figure.value)).toEqual([money(2208.9), money(65.93), money(2274.83)])
		expect(isvExample(ISV_IMPORT_EXAMPLE).total).toBe(1746.68)
		expect(guide.importFlow.map((figure) => figure.value)).toEqual([money(3138.91), money(500), money(1892.23), money(1746.68)])
	})

	it("prints Tabela A and Tabela D as the code writes them", () => {
		const { rateTables, ageTable } = buildIsvGuide("pt")
		const money = (value: number) => formatMoney("pt", value, { decimals: 2 })
		expect(rateTables[0].rows).toEqual([
			{ band: "Até 1000", rate: money(1.09), deduction: money(849.03) },
			{ band: "De 1001 a 1250", rate: money(1.18), deduction: money(850.69) },
			{ band: "Mais de 1250", rate: money(5.61), deduction: money(6194.88) },
		])
		expect(rateTables.find((table) => table.id === "isv-table-wltp-petrol")?.rows.at(3)).toEqual({ band: "De 121 a 130", rate: money(5.27), deduction: money(619.17) })
		expect(ageTable.at(0)).toEqual({ band: "Até 1 ano", reduction: "10%" })
		expect(ageTable.at(-1)).toEqual({ band: "Mais de 10 anos", reduction: "80%" })
	})
})
