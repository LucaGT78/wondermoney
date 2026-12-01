import { describe, expect, it } from "vitest";
import {
	PORTA65_REFERENCE_RENTS,
	PORTA65_REFERENCE_RENTS_SOURCE,
	PORTA65_REFERENCE_TYPOLOGIES,
} from "./data/porta65ReferenceRents";
import {
	PORTA65_EXAMPLE,
	PORTA65_LIMITS_2026,
	PORTA65_SUPPORT_BANDS,
	classifyHousehold,
	computePorta65,
	municipalReferenceRentCents,
	validatePorta65,
} from "./porta65";

const base = { ...PORTA65_EXAMPLE };

/** A single applicant whose figures make each score criterion land where the test wants it. */
const single = (overrides: Partial<typeof PORTA65_EXAMPLE> = {}) => ({
	...base,
	applicantAge: 28,
	otherAges: [],
	monthlyIncome: 1000,
	municipality: "Abrantes",
	typology: 2,
	rent: 200,
	manualReferenceRent: 0,
	...overrides,
});

describe("municipal reference rents", () => {
	it("publishes the official 2026 table, 308 municipalities, alphabetical and unique", () => {
		const names = PORTA65_REFERENCE_RENTS.map((row) => row.municipality);
		expect(names).toHaveLength(308);
		expect(new Set(names).size).toBe(names.length);
		expect([...names].sort((a, b) => a.localeCompare(b, "pt"))).toEqual(names);
		expect(PORTA65_REFERENCE_RENTS_SOURCE.year).toBe(2026);
		expect(PORTA65_REFERENCE_RENTS_SOURCE.readOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
	});

	it("keeps every row a ceiling that never falls as the typology grows", () => {
		for (const { municipality, rents } of PORTA65_REFERENCE_RENTS) {
			expect(rents, municipality).toHaveLength(PORTA65_REFERENCE_TYPOLOGIES.length);
			for (const rent of rents) expect(rent, municipality).toBeGreaterThan(0);
			for (let index = 1; index < rents.length; index += 1) {
				expect(rents[index], `${municipality} T${index}`).toBeGreaterThanOrEqual(rents[index - 1]);
			}
		}
	});

	it("keeps the figures the portal prints", () => {
		expect(municipalReferenceRentCents("Lisboa", 2)).toBe(1_286_00);
		expect(municipalReferenceRentCents("Porto", 2)).toBe(1_118_00);
		expect(municipalReferenceRentCents("Abrantes", 2)).toBe(560_00);
		expect(municipalReferenceRentCents("Faro", 2)).toBe(671_00);
		expect(municipalReferenceRentCents("Ponta Delgada", 2)).toBe(599_00);
		expect(municipalReferenceRentCents("Não Existe", 2)).toBeNull();
	});
});

describe("household", () => {
	it("counts the young applicants, their dependents and the adults the program leaves out", () => {
		expect(classifyHousehold(28, [26, 4, 2])).toMatchObject({
			youngCandidates: 2,
			dependents: 2,
			otherAdults: 0,
			members: 4,
		});
		expect(classifyHousehold(30, [])).toMatchObject({ youngCandidates: 1, dependents: 0, otherAdults: 0, members: 1 });
		expect(classifyHousehold(30, [41])).toMatchObject({ youngCandidates: 1, dependents: 0, otherAdults: 1, members: 2 });
	});

	it.each([
		// One young person alone: A = 1, and 30 points.
		[28, [], 1, 30],
		// A couple: A = 1 + 0,7.
		[28, [27], 1.7, 51],
		// One adult with a child is a single-parent household: + 0,25 for the household and + 0,25 for the situation.
		[28, [5], 1.5, 45],
		// Two adults and one child.
		[28, [27, 5], 1.95, 58.5],
		// Six people reach neither the cap nor the table's last typology.
		[28, [27, 6, 4, 2, 1], 2.7, 81],
	] as const)("scores the household %# as A = %s and %s points", (applicantAge, otherAges, scale, points) => {
		const calculation = computePorta65(single({ applicantAge, otherAges }));

		expect(calculation.ok).toBe(true);
		if (!calculation.ok) return;
		expect(calculation.result.scale).toBeCloseTo(scale, 10);
		expect(calculation.result.score.householdPoints).toBeCloseTo(points, 10);
	});
});

describe("conditions", () => {
	it.each([
		[17, [], "unmet"],
		[18, [], "met"],
		[35, [], "met"],
		[36, [], "unmet"],
		// One half of a couple may be up to 37.
		[37, [30], "met"],
		[36, [34], "met"],
		[38, [30], "unmet"],
		// The tolerance is a couple's, not a shared flat's.
		[36, [30, 29], "unmet"],
		[35, [35, 35], "met"],
	] as const)("checks the age window for an applicant of %s with %s", (applicantAge, otherAges, status) => {
		const calculation = computePorta65(single({ applicantAge, otherAges }));
		expect(calculation.ok).toBe(true);
		if (!calculation.ok) return;
		expect(conditionStatus(calculation.result, "age")).toBe(status);
	});

	it("holds the rent to 60% of the gross monthly income, to the cent", () => {
		const atCap = computePorta65(single({ monthlyIncome: 1000, rent: 600 }));
		const overCap = computePorta65(single({ monthlyIncome: 1000, rent: 600.01 }));

		expect(atCap.ok && conditionStatus(atCap.result, "effortRate")).toBe("met");
		expect(atCap.ok && atCap.result.effortRateBp).toBe(6000);
		expect(overCap.ok && conditionStatus(overCap.result, "effortRate")).toBe("unmet");
		expect(overCap.ok && overCap.result.eligible).toBe(false);
	});

	it("holds the corrected income to four times the minimum wage, to the cent", () => {
		const limit = 4 * PORTA65_LIMITS_2026.rmmgCents;
		expect(limit).toBe(3_680_00);

		const at = computePorta65(single({ monthlyIncome: 3680 }));
		const over = computePorta65(single({ monthlyIncome: 3680.01 }));

		expect(at.ok && at.result.correctedIncomeCents).toBe(limit);
		expect(at.ok && conditionStatus(at.result, "incomeRmmg")).toBe("met");
		expect(over.ok && conditionStatus(over.result, "incomeRmmg")).toBe("unmet");
	});

	it("holds the income to four times the reference rent of the municipality and typology", () => {
		// Abrantes T2 is 560 euros: four times it is 2 240.
		const at = computePorta65(single({ monthlyIncome: 2240, rent: 200 }));
		const over = computePorta65(single({ monthlyIncome: 2240.01, rent: 200 }));

		expect(at.ok && at.result.incomeLimitReferenceCents).toBe(2_240_00);
		expect(at.ok && conditionStatus(at.result, "incomeReference")).toBe("met");
		expect(over.ok && conditionStatus(over.result, "incomeReference")).toBe("unmet");
	});

	it("keeps the typology to the one the household's size allows (Quadro III)", () => {
		const householdOfTwo = [27];
		const householdOfThree = [27, 5];

		expect(computePorta65(single({ otherAges: householdOfTwo, typology: 2 })).ok).toBe(true);
		const tooBig = computePorta65(single({ otherAges: householdOfTwo, typology: 3 }));
		const threeAllowed = computePorta65(single({ otherAges: householdOfThree, typology: 3 }));

		expect(tooBig.ok && conditionStatus(tooBig.result, "typology")).toBe("unmet");
		expect(tooBig.ok && tooBig.result.maxTypology).toBe(2);
		expect(threeAllowed.ok && conditionStatus(threeAllowed.result, "typology")).toBe("met");
	});

	it.each([
		[1, 2],
		[2, 2],
		[3, 3],
		[4, 4],
		[5, 5],
		[6, 5],
	] as const)("gives a household of %s the typology up to T%s", (members, maxTypology) => {
		const otherAges = Array.from({ length: members - 1 }, (_, index) => (index === 0 ? 27 : 4));
		const calculation = computePorta65(single({ otherAges }));

		expect(calculation.ok && calculation.result.maxTypology).toBe(maxTypology);
	});

	it("warns, without failing, when the rent goes above the reference rent", () => {
		const calculation = computePorta65(single({ rent: 900, monthlyIncome: 2000 }));

		expect(calculation.ok).toBe(true);
		if (!calculation.ok) return;
		expect(conditionStatus(calculation.result, "rentReference")).toBe("warning");
		// The grant is a percentage of the reference rent, not of the rent.
		expect(calculation.result.subsidyBaseCents).toBe(municipalReferenceRentCents("Abrantes", 2));
		expect(calculation.result.eligible).toBe(true);
	});

	it("leaves the conditions this estimate cannot check for the visitor to confirm", () => {
		const calculation = computePorta65(single());

		expect(calculation.ok && conditionStatus(calculation.result, "otherHome")).toBe("check");
		expect(calculation.ok && conditionStatus(calculation.result, "landlord")).toBe("check");
		// A check is not a failure: the estimate is still made.
		expect(calculation.ok && calculation.result.eligible).toBe(true);
	});
});

describe("support", () => {
	it("takes the percentage from the score band and the reference rent for the base", () => {
		// One applicant, 30 + 30 + 30 points from the household, the income and the rent, and
		// (200 / 1 000) / 60% × 90 = 30 points from the effort rate: 120 points is band 1.
		const calculation = computePorta65(single({ monthlyIncome: 1000, rent: 200 }));

		expect(calculation.ok).toBe(true);
		if (!calculation.ok) return;
		expect(calculation.result.score.totalPoints).toBe(120);
		expect(calculation.result.band).toBe(1);
		expect(calculation.result.percentageBp).toBe(5000);
		expect(calculation.result.subsidyCents).toBe(100_00);
		expect(calculation.result.outOfPocketCents).toBe(100_00);
	});

	it.each([
		// One applicant, no dependents: 30 points each from the household, the income and the rent,
		// plus the effort rate's points, so the band starts at 90 points and the fourth case falls
		// to the third band through the income and the rent.
		["band 1, 120 points", { monthlyIncome: 1000, rent: 200 }, 1_200, 5_000],
		["band 2 just under the first band, 119.7 points", { monthlyIncome: 1000, rent: 198 }, 1_197, 4_000],
		["band 2 at its floor, 90 points", { monthlyIncome: 1000, rent: 0 }, 900, 4_000],
		["band 3, 82.4 points", { monthlyIncome: 2000, rent: 550 }, 824, 3_000],
	] as const)("puts %s", (_name, overrides, totalTenths, percentageBp) => {
		const calculation = computePorta65(single(overrides));

		expect(calculation.ok).toBe(true);
		if (!calculation.ok) return;
		expect(calculation.result.score.totalTenths).toBe(totalTenths);
		expect(calculation.result.percentageBp).toBe(percentageBp);
	});

	it("stops the rent criterion at zero when the rent passes the reference rent", () => {
		const calculation = computePorta65(single({ rent: 1200, monthlyIncome: 4000 }));

		expect(calculation.ok && calculation.result.score.rentPoints).toBe(0);
	});

	it("pays nothing while a condition the program requires fails", () => {
		const calculation = computePorta65(single({ rent: 700 }));

		expect(calculation.ok).toBe(true);
		if (!calculation.ok) return;
		expect(conditionStatus(calculation.result, "effortRate")).toBe("unmet");
		expect(calculation.result.subsidyCents).toBeNull();
		expect(calculation.result.outOfPocketCents).toBe(700_00);
	});

	it("lists the support percentages of the three bands and the three periods", () => {
		expect(PORTA65_SUPPORT_BANDS.map((band) => band.minimumPointsTenths)).toEqual([1200, 900, 0]);
		expect(PORTA65_SUPPORT_BANDS.map((band) => band.percentagesBp[0])).toEqual([5000, 4000, 3000]);
		expect(PORTA65_SUPPORT_BANDS.every((band) => band.percentagesBp.length === 3)).toBe(true);
		expect(PORTA65_LIMITS_2026.maxMonths).toBe(60);
	});

	it("uses the reference rent the visitor enters for a municipality the table does not have", () => {
		const calculation = computePorta65(
			single({ municipality: null, manualReferenceRent: 900, rent: 700, monthlyIncome: 2000 }),
		);

		expect(calculation.ok).toBe(true);
		if (!calculation.ok) return;
		expect(calculation.result.referenceSource).toBe("manual");
		expect(calculation.result.referenceRentCents).toBe(900_00);
		expect(calculation.result.subsidyBaseCents).toBe(700_00);
	});

	it("works through the example the page starts from", () => {
		const calculation = computePorta65(PORTA65_EXAMPLE);

		expect(calculation.ok).toBe(true);
		if (!calculation.ok) return;
		const { result } = calculation;
		expect(result.eligible).toBe(true);
		expect(result.referenceRentCents).toBe(1_118_00);
		expect(result.scale).toBeCloseTo(1.95, 10);
		expect(result.correctedIncomeCents).toBe(Math.round(180_000 / 1.95));
		expect(result.effortRateBp).toBe(5000);
		expect(result.score.totalPoints).toBeCloseTo(175.2, 10);
		expect(result.band).toBe(1);
		expect(result.subsidyCents).toBe(450_00);
		expect(result.outOfPocketCents).toBe(450_00);
	});
});

describe("input", () => {
	it.each([
		[{ applicantAge: Number.NaN }, "applicantAge", "required"],
		[{ applicantAge: 0 }, "applicantAge", "tooSmall"],
		[{ applicantAge: 121 }, "applicantAge", "tooLarge"],
		[{ otherAges: [Number.NaN] }, "otherAges", "required"],
		[{ otherAges: [-1] }, "otherAges", "tooSmall"],
		[{ otherAges: [121] }, "otherAges", "tooLarge"],
		[{ monthlyIncome: Number.NaN }, "monthlyIncome", "required"],
		[{ monthlyIncome: -1 }, "monthlyIncome", "negative"],
		[{ monthlyIncome: 100_001 }, "monthlyIncome", "tooLarge"],
		[{ rent: Number.NaN }, "rent", "required"],
		[{ rent: -1 }, "rent", "negative"],
		[{ rent: 10_001 }, "rent", "tooLarge"],
		[{ typology: 6 }, "typology", "unknown"],
		[{ municipality: null, manualReferenceRent: 0 }, "manualReferenceRent", "required"],
		[{ municipality: "Não Existe" }, "municipality", "unknown"],
	] as const)("rejects %o on %s", (overrides, field, error) => {
		const input = single({ ...overrides });
		expect(validatePorta65(input)[field as keyof typeof input]).toBe(error);
		expect(computePorta65(input).ok).toBe(false);
	});

	it("accepts a household with no income to report but no rent either", () => {
		const calculation = computePorta65(single({ monthlyIncome: 0, rent: 0 }));

		expect(calculation.ok).toBe(true);
		if (!calculation.ok) return;
		expect(conditionStatus(calculation.result, "effortRate")).toBe("unmet");
		expect(calculation.result.subsidyCents).toBeNull();
		expect(calculation.result.outOfPocketCents).toBe(0);
	});
});

function conditionStatus(
	result: { conditions: ReadonlyArray<{ id: string; status: string }> },
	id: string,
): string | undefined {
	return result.conditions.find((condition) => condition.id === id)?.status;
}
