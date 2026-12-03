import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

const page = readFileSync(
	fileURLToPath(new URL("../components/pages/ToolDetailPage.astro", import.meta.url)),
	"utf8",
)
// The per-tool closing cards: `nextStepCtaByRouteId` up to the end of its object literal.
const endCards = page.slice(page.indexOf("const nextStepCtaByRouteId"), page.indexOf("\n};\n"))

describe("tool page end cards", () => {
	it("never send a visitor to a feature page: the card's action is signup unless it names an app or tool page", () => {
		expect(endCards.length).toBeGreaterThan(1000)
		expect(endCards).not.toMatch(/toLocalizedPath\("feature/)
	})

	it("send the dividend income and electricity tools' visitors to signup, keeping their copy", () => {
		for (const routeId of ["toolDividendIncome", "toolElectricityTariffComparison", "toolElectricityIndex"]) {
			const card = endCards.match(new RegExp(`${routeId}: \\{[^}]*\\}`))?.[0]
			expect(card, routeId).toBeDefined()
			expect(card, routeId).toContain("nextStepCta")
			// No `ctaHref`: CTABanner then links the app's signup (`appSignupUrl`), which the layout attributes.
			expect(card, routeId).not.toContain("ctaHref")
		}
	})
})
