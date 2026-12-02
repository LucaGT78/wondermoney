import { describe, expect, it } from "vitest"
import { CAR_LOAN_EXAMPLE, computeCarLoan } from "@/lib/calculators/carLoan"
import { formatMoney, formatNumber } from "@/lib/numberFormat"
import { SUPPORTED_LANGS } from "@/lib/routes"
import { CAR_LOAN_GUIDE_IDS, buildCarLoanGuide } from "./carLoanGuide"
import { formulaHrefs } from "./guideBlocks"
import { expectFigures, expectFormulaLinks, expectStableIds, expectTerms } from "./guideTestUtils"

const calculation = computeCarLoan(CAR_LOAN_EXAMPLE)
if (!calculation.ok) throw new Error("invalid example")
const result = calculation.result

describe("car loan guide content", () => {
	it.each(SUPPORTED_LANGS)("builds every term, figure and formula in %s", (lang) => {
		const guide = buildCarLoanGuide(lang)
		expectTerms([...guide.notes, ...guide.assumptions])
		expectFigures([...guide.financing, ...guide.budget, ...guide.ownership])
		expectFormulaLinks(guide.formulas, [...guide.notes, ...guide.assumptions])
		expect(formulaHrefs(guide.formulas).length).toBeGreaterThanOrEqual(15)
	})

	it("keeps the same note ids in every locale", () => {
		expectStableIds((lang) => {
			const guide = buildCarLoanGuide(lang)
			return [...guide.notes, ...guide.assumptions]
		}, "car-loan")
		const guide = buildCarLoanGuide("en")
		expect([...guide.notes, ...guide.assumptions].map((note) => note.id)).toEqual(Object.values(CAR_LOAN_GUIDE_IDS))
	})

	it.each(SUPPORTED_LANGS)("takes the example's figures from the calculator in %s", (lang) => {
		const guide = buildCarLoanGuide(lang)
		const money = (value: number) => formatMoney(lang, value, { decimals: 2 })

		expect(guide.financing.map((figure) => figure.value)).toEqual(
			[CAR_LOAN_EXAMPLE.price, CAR_LOAN_EXAMPLE.deposit, result.financedAmount].map(money),
		)
		expect(guide.budget.map((figure) => figure.value)).toEqual(
			[result.monthlyPayment, result.monthlyRunning, result.monthlyBudget].map(money),
		)
		expect(guide.ownership.map((figure) => figure.value)).toEqual(
			[
				result.depreciation,
				result.financingCostToSale,
				result.runningOverHorizon,
				result.totalOwnershipCost,
			].map(money),
		)
		// The figures of the period name it, in every locale, with no placeholder left behind.
		const years = formatNumber(lang, CAR_LOAN_EXAMPLE.ownershipYears)
		expect(guide.ownership.map((figure) => figure.label)).toEqual([
			expect.stringContaining(years),
			expect.any(String),
			expect.stringContaining(years),
			expect.stringContaining(years),
		])
		expect(guide.ownership.every((figure) => figure.label === figure.label.trimEnd())).toBe(true)
	})

	it("adds up the way the figures say", () => {
		const cents = (value: number) => Math.round(value * 100)
		expect(cents(CAR_LOAN_EXAMPLE.price - CAR_LOAN_EXAMPLE.deposit)).toBe(cents(result.financedAmount))
		expect(cents(result.monthlyPayment + result.monthlyRunning)).toBe(cents(result.monthlyBudget))
		expect(cents(result.depreciation + result.financingCostToSale + result.runningOverHorizon))
			.toBe(cents(result.totalOwnershipCost))
		expect(cents(result.resaleValue + result.depreciation)).toBe(cents(CAR_LOAN_EXAMPLE.price))
		expect(cents(result.runningOverHorizon)).toBe(cents(result.monthlyRunning * result.horizonMonths))
	})
})
