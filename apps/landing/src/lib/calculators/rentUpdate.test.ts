import { describe, expect, it } from "vitest";
import {
	EARLIEST_LAST_UPDATE_YEAR,
	RENT_PAYMENTS_PER_YEAR,
	RENT_UPDATE_COEFFICIENTS,
	RENT_UPDATE_EXAMPLE,
	RENT_UPDATE_INPUT_LIMITS,
	RENT_UPDATE_LIMITS_2026,
	SUPPORTED_RENT_UPDATE_YEARS,
	computeRentUpdate,
	findRentUpdateCoefficient,
	roundUpCents,
	validateRentUpdate,
} from "./rentUpdate";

const base = { ...RENT_UPDATE_EXAMPLE, vpt: 0, rabc: 0 };

describe("rent update coefficients", () => {
	it("publishes one coefficient for every year from 1986, the oldest free-housing figure", () => {
		const years = RENT_UPDATE_COEFFICIENTS.map((entry) => entry.year);

		expect(Math.min(...years)).toBe(1986);
		expect(Math.max(...years)).toBe(2027);
		expect(new Set(years).size).toBe(years.length);
		expect(years).toEqual([...years].sort((a, b) => b - a));
		expect(SUPPORTED_RENT_UPDATE_YEARS).toEqual(years);
	});

	it.each(RENT_UPDATE_COEFFICIENTS)("states the act that set the $year coefficient", ({ year, act }) => {
		expect(year).toBeGreaterThanOrEqual(1986);
		expect(act.trim()).not.toBe("");
		expect(act).toMatch(/^(Aviso|Portaria|Lei)/);
	});

	it("keeps the figures the portal da habitação publishes", () => {
		const byYear = Object.fromEntries(RENT_UPDATE_COEFFICIENTS.map((entry) => [entry.year, entry.rateBp]));

		expect(byYear[2027]).toBe(256);
		expect(byYear[2026]).toBe(224);
		expect(byYear[2025]).toBe(216);
		expect(byYear[2024]).toBe(694);
		expect(byYear[2023]).toBe(200);
		expect(byYear[2022]).toBe(43);
		expect(byYear[2021]).toBe(-3);
		expect(byYear[2020]).toBe(51);
		expect(byYear[2019]).toBe(115);
		expect(byYear[2018]).toBe(112);
		expect(byYear[2017]).toBe(54);
		expect(byYear[2016]).toBe(16);
		expect(byYear[2015]).toBe(-31);
		expect(byYear[2014]).toBe(99);
		expect(byYear[2013]).toBe(336);
		expect(byYear[2012]).toBe(319);
		expect(byYear[2011]).toBe(30);
		expect(byYear[2010]).toBe(0);
		expect(byYear[2009]).toBe(280);
		expect(byYear[2008]).toBe(250);
		expect(byYear[2007]).toBe(310);
		expect(byYear[2006]).toBe(210);
		expect(byYear[2005]).toBe(250);
		expect(byYear[2004]).toBe(370);
		expect(byYear[2003]).toBe(360);
		expect(byYear[2002]).toBe(430);
		expect(byYear[2001]).toBe(280);
		expect(byYear[2000]).toBe(280);
		expect(byYear[1999]).toBe(230);
		expect(byYear[1998]).toBe(230);
		expect(byYear[1997]).toBe(270);
		expect(byYear[1996]).toBe(370);
		expect(byYear[1995]).toBe(450);
		expect(byYear[1994]).toBe(675);
		expect(byYear[1993]).toBe(800);
		expect(byYear[1992]).toBe(1150);
		expect(byYear[1991]).toBe(1100);
		expect(byYear[1990]).toBe(1000);
		expect(byYear[1989]).toBe(730);
		expect(byYear[1988]).toBe(740);
		expect(byYear[1987]).toBe(850);
		expect(byYear[1986]).toBe(1300);
	});

	it("finds a year's coefficient and nothing outside the series", () => {
		expect(findRentUpdateCoefficient(2026)?.rateBp).toBe(224);
		expect(findRentUpdateCoefficient(1986)?.act).toContain("Portaria");
		expect(findRentUpdateCoefficient(1985)).toBeNull();
		expect(findRentUpdateCoefficient(2030)).toBeNull();
		expect(findRentUpdateCoefficient(Number.NaN)).toBeNull();
	});
});

describe("rounding to the cent", () => {
	it("rounds up to the next whole cent, as NRAU article 25 requires", () => {
		expect(roundUpCents(81_792, 1)).toBe(81_792);
		expect(roundUpCents(81_802.224, 1)).toBe(81_803);
		expect(roundUpCents(75_315.795, 1)).toBe(75_316);
	});
});

describe("annual rent update", () => {
	it("works the 2026 example out in cents", () => {
		const calculation = computeRentUpdate(RENT_UPDATE_EXAMPLE);
		if (!calculation.ok) throw new Error("The example must be valid");

		const result = calculation.result;
		expect(result.year).toBe(2026);
		expect(result.applied.map((entry) => entry.act)).toEqual(["Aviso n.º 23174/2025/2"]);
		expect(result.changeBp).toBe(224);
		expect(result.rentCents).toBe(80_000);
		expect(result.newRentCents).toBe(81_792);
		expect(result.increaseCents).toBe(1_792);
		expect(result.monthlyRentCents).toBe(81_792);
		expect(result.annualIncreaseCents).toBe(21_504);
		expect(result.annualCostCents).toBe(981_504);
		expect(result.withholding).toBeNull();
		expect(result.accumulation).toBeNull();
	});

	it.each(RENT_UPDATE_COEFFICIENTS)("applies the $year coefficient to the rent", ({ year, rateBp }) => {
		const calculation = computeRentUpdate({ ...base, rent: 850.55, year });
		if (!calculation.ok) throw new Error(`${year} must be supported`);

		const expected = roundUpCents((85_055 * (10_000 + rateBp)) / 10_000, 1);
		expect(calculation.result.newRentCents).toBe(expected);
		expect(calculation.result.increaseCents).toBe(expected - 85_055);
		expect(calculation.result.annualIncreaseCents).toBe((expected - 85_055) * 12);
		expect(calculation.result.annualCostCents).toBe(expected * 12);
	});

	it("rounds the new rent up, never down, and leaves an exact figure alone", () => {
		const exact = computeRentUpdate({ ...base, rent: 800, year: 2026 });
		const thirdDecimal = computeRentUpdate({ ...base, rent: 800.1, year: 2026 });
		if (!exact.ok || !thirdDecimal.ok) throw new Error("Both must be valid");

		expect(exact.result.newRentCents).toBe(81_792);
		expect(thirdDecimal.result.newRentCents).toBe(81_803);
	});

	it("lowers the rent when the coefficient is below 1", () => {
		const calculation = computeRentUpdate({ ...base, rent: 755.5, year: 2015 });
		if (!calculation.ok) throw new Error("2015 must be supported");

		expect(calculation.result.changeBp).toBe(-31);
		expect(calculation.result.newRentCents).toBe(75_316);
		expect(calculation.result.increaseCents).toBe(-234);
		expect(calculation.result.annualIncreaseCents).toBe(-2_808);
	});

	it("leaves the rent as it is in 2010, the year of a zero coefficient", () => {
		const calculation = computeRentUpdate({ ...base, rent: 600, year: 2010 });
		if (!calculation.ok) throw new Error("2010 must be supported");

		expect(calculation.result.newRentCents).toBe(60_000);
		expect(calculation.result.increaseCents).toBe(0);
		expect(calculation.result.annualIncreaseCents).toBe(0);
	});

	it("applies the oldest coefficient in the series", () => {
		const calculation = computeRentUpdate({ ...base, rent: 100, year: 1986 });
		if (!calculation.ok) throw new Error("1986 must be supported");

		expect(calculation.result.newRentCents).toBe(11_300);
	});

	it("reports no NRAU limit without the figures it needs", () => {
		const calculation = computeRentUpdate(base);
		if (!calculation.ok) throw new Error("The example must be valid");

		expect(calculation.result.oldRent).toBeNull();
		expect(calculation.result.household).toBeNull();
		expect(calculation.result.fiveRmnaCents).toBe(6_440_000);
	});
});

describe("rent periodicity", () => {
	it.each(Object.entries(RENT_PAYMENTS_PER_YEAR))("counts the payments of a %s rent", (periodicity, payments) => {
		const calculation = computeRentUpdate({
			...base,
			rent: 800,
			year: 2010,
			periodicity: periodicity as keyof typeof RENT_PAYMENTS_PER_YEAR,
		});
		if (!calculation.ok) throw new Error("2010 must be supported");

		expect(calculation.result.paymentsPerYear).toBe(payments);
		expect(calculation.result.annualCostCents).toBe(80_000 * payments);
	});

	it("keeps a quarterly rent quarterly and gives its monthly and yearly figures", () => {
		const calculation = computeRentUpdate({ ...base, rent: 800, year: 2026, periodicity: "quarterly" });
		if (!calculation.ok) throw new Error("2026 must be supported");

		expect(calculation.result.newRentCents).toBe(81_792);
		expect(calculation.result.monthlyRentCents).toBe(27_264);
		expect(calculation.result.annualCostCents).toBe(327_168);
		expect(calculation.result.annualIncreaseCents).toBe(7_168);
	});

	it("takes an annual rent to the same monthly figure the monthly rent gives", () => {
		const monthly = computeRentUpdate({ ...base, rent: 800, year: 2026 });
		const annual = computeRentUpdate({ ...base, rent: 9_600, year: 2026, periodicity: "annual" });
		if (!monthly.ok || !annual.ok) throw new Error("2026 must be supported");

		expect(annual.result.newRentCents).toBe(981_504);
		expect(annual.result.monthlyRentCents).toBe(monthly.result.monthlyRentCents);
	});
});

describe("catching up on years without an update", () => {
	it("multiplies the coefficients of every year since the last update", () => {
		const calculation = computeRentUpdate({ ...base, rent: 800, year: 2026, mode: "accumulated", lastUpdateYear: 2023 });
		if (!calculation.ok) throw new Error("The years must be supported");

		expect(calculation.result.applied.map((entry) => entry.year)).toEqual([2024, 2025, 2026]);
		expect(calculation.result.changeBp).toBe(1_170);
		expect(calculation.result.newRentCents).toBe(89_358);
		expect(calculation.result.accumulation).toEqual({ fromYear: 2024, years: 3, overThreeYears: false });
	});

	it("flags a catch-up longer than the three years the Civil Code allows", () => {
		const calculation = computeRentUpdate({ ...base, rent: 800, year: 2026, mode: "accumulated", lastUpdateYear: 2020 });
		if (!calculation.ok) throw new Error("The years must be supported");

		expect(calculation.result.applied).toHaveLength(6);
		expect(calculation.result.accumulation).toEqual({ fromYear: 2021, years: 6, overThreeYears: true });
	});

	it("applies the whole series when the rent was never updated", () => {
		const calculation = computeRentUpdate({
			...base,
			rent: 100,
			year: 2026,
			mode: "accumulated",
			lastUpdateYear: EARLIEST_LAST_UPDATE_YEAR,
		});
		if (!calculation.ok) throw new Error("The years must be supported");

		// 1986 to 2026: every year of the series up to the update.
		expect(calculation.result.applied).toHaveLength(SUPPORTED_RENT_UPDATE_YEARS.length - 1);
	});

	it("needs a last update before the year it updates to", () => {
		expect(validateRentUpdate({ ...base, year: 2026, mode: "accumulated", lastUpdateYear: 2026 })).toEqual({
			lastUpdateYear: "notBefore",
		});
		expect(computeRentUpdate({ ...base, year: 2026, mode: "accumulated", lastUpdateYear: 2026 }).ok).toBe(false);
	});
});

describe("the tenant's withholding", () => {
	it("withholds nothing when the landlord is an individual", () => {
		const calculation = computeRentUpdate({ ...base, rent: 800, year: 2026, tenant: "individual" });
		if (!calculation.ok) throw new Error("2026 must be supported");

		expect(calculation.result.withholding).toBeNull();
	});

	it("withholds the general 25% from a company's rent", () => {
		const calculation = computeRentUpdate({ ...base, rent: 800, year: 2026, tenant: "company" });
		if (!calculation.ok) throw new Error("2026 must be supported");

		expect(calculation.result.withholding).toEqual({
			rateBp: 2_500,
			chosenRateBp: 2_500,
			aboveModerateLimit: false,
			monthlyRentCents: 81_792,
			moderateLimitCents: 230_000,
			amountCents: 20_448,
			netCents: 61_344,
		});
	});

	it("withholds 10% on a moderate rent and 25% once the rent passes the ceiling", () => {
		const moderate = computeRentUpdate({ ...base, rent: 800, year: 2026, tenant: "companyModerate" });
		const above = computeRentUpdate({ ...base, rent: 3_000, year: 2010, tenant: "companyModerate" });
		if (!moderate.ok || !above.ok) throw new Error("Both must be valid");

		expect(moderate.result.withholding?.rateBp).toBe(1_000);
		expect(moderate.result.withholding?.amountCents).toBe(8_179);
		expect(moderate.result.withholding?.aboveModerateLimit).toBe(false);

		expect(above.result.newRentCents).toBe(300_000);
		expect(above.result.withholding?.chosenRateBp).toBe(1_000);
		expect(above.result.withholding?.rateBp).toBe(2_500);
		expect(above.result.withholding?.aboveModerateLimit).toBe(true);
		expect(above.result.withholding?.amountCents).toBe(75_000);
	});

	it("compares the ceiling with the monthly rent, whatever the periodicity", () => {
		// 6 000 euros a quarter is 2 000 a month: still a moderate rent.
		const calculation = computeRentUpdate({
			...base,
			rent: 6_000,
			year: 2010,
			periodicity: "quarterly",
			tenant: "companyModerate",
		});
		if (!calculation.ok) throw new Error("2010 must be supported");

		expect(calculation.result.withholding?.monthlyRentCents).toBe(200_000);
		expect(calculation.result.withholding?.aboveModerateLimit).toBe(false);
	});

	it("sets the 10% ceiling at 2,5 times the 2026 minimum wage", () => {
		expect(RENT_UPDATE_LIMITS_2026.moderateRentLimitCents).toBe(RENT_UPDATE_LIMITS_2026.rmmgCents * 2.5);
	});
});

describe("the NRAU limits", () => {
	it("sets 5 RMNA from the 2026 minimum wage, as the portal da habitação publishes it", () => {
		expect(RENT_UPDATE_LIMITS_2026.rmmgCents).toBe(92_000);
		expect(RENT_UPDATE_LIMITS_2026.fiveRmnaCents).toBe(6_440_000);
		expect(RENT_UPDATE_LIMITS_2026.rmmgCents * RENT_UPDATE_LIMITS_2026.rmnaMonths * RENT_UPDATE_LIMITS_2026.rmnaBelow).toBe(
			RENT_UPDATE_LIMITS_2026.fiveRmnaCents,
		);
	});

	it("compares the new rent with 1/15 of the property's value over 12 months", () => {
		const calculation = computeRentUpdate({ ...base, rent: 800, year: 2026, vpt: 150_000, rabc: 0 });
		if (!calculation.ok) throw new Error("The example must be valid");

		expect(calculation.result.oldRent).toEqual({
			vptCents: 15_000_000,
			referenceCents: 83_334,
			belowReference: true,
		});
	});

	it("finds the new rent above the 1/15 reference when it is high", () => {
		const calculation = computeRentUpdate({ ...base, rent: 2_000, year: 2026, vpt: 150_000, rabc: 0 });
		if (!calculation.ok) throw new Error("The example must be valid");

		expect(calculation.result.oldRent?.referenceCents).toBe(83_334);
		expect(calculation.result.oldRent?.belowReference).toBe(false);
	});

	it("holds the household below 5 RMNA or above it", () => {
		const below = computeRentUpdate({ ...base, rent: 800, year: 2026, vpt: 0, rabc: 30_000 });
		const above = computeRentUpdate({ ...base, rent: 800, year: 2026, vpt: 0, rabc: 70_000 });
		if (!below.ok || !above.ok) throw new Error("Both must be valid");

		expect(below.result.household).toEqual({
			rabcCents: 3_000_000,
			fiveRmnaCents: 6_440_000,
			belowFiveRmna: true,
		});
		expect(above.result.household?.belowFiveRmna).toBe(false);
	});

	it("counts a household exactly at 5 RMNA as not below it", () => {
		const calculation = computeRentUpdate({ ...base, rent: 800, year: 2026, vpt: 0, rabc: 64_400 });
		if (!calculation.ok) throw new Error("The example must be valid");

		expect(calculation.result.household?.belowFiveRmna).toBe(false);
	});
});

describe("input checks", () => {
	it("takes the example unchanged", () => {
		expect(validateRentUpdate(RENT_UPDATE_EXAMPLE)).toEqual({});
	});

	it("asks for a rent, and rejects a zero or negative one", () => {
		expect(validateRentUpdate({ ...base, rent: Number.NaN })).toEqual({ rent: "required" });
		expect(validateRentUpdate({ ...base, rent: 0 })).toEqual({ rent: "tooSmall" });
		expect(validateRentUpdate({ ...base, rent: -800 })).toEqual({ rent: "tooSmall" });
	});

	it("keeps the rent under the calculator's ceiling", () => {
		expect(validateRentUpdate({ ...base, rent: RENT_UPDATE_INPUT_LIMITS.rent + 1 })).toEqual({ rent: "tooLarge" });
		expect(validateRentUpdate({ ...base, rent: RENT_UPDATE_INPUT_LIMITS.rent })).toEqual({});
	});

	it("takes only the years the series covers", () => {
		expect(validateRentUpdate({ ...base, year: 2026 })).toEqual({});
		expect(validateRentUpdate({ ...base, year: 1985 })).toEqual({ year: "unknownYear" });
		expect(validateRentUpdate({ ...base, year: 2030 })).toEqual({ year: "unknownYear" });
		expect(validateRentUpdate({ ...base, year: Number.NaN })).toEqual({ year: "unknownYear" });
	});

	it("lets the NRAU figures stay empty at zero and rejects a negative one", () => {
		expect(validateRentUpdate({ ...base, vpt: 0, rabc: 0 })).toEqual({});
		expect(validateRentUpdate({ ...base, vpt: -1 })).toEqual({ vpt: "tooSmall" });
		expect(validateRentUpdate({ ...base, rabc: -1 })).toEqual({ rabc: "tooSmall" });
		expect(validateRentUpdate({ ...base, vpt: Number.NaN })).toEqual({ vpt: "tooSmall" });
		expect(validateRentUpdate({ ...base, rabc: RENT_UPDATE_INPUT_LIMITS.rabc + 1 })).toEqual({ rabc: "tooLarge" });
	});

	it("does not compute with an invalid rent or year", () => {
		expect(computeRentUpdate({ ...base, rent: 0 }).ok).toBe(false);
		expect(computeRentUpdate({ ...base, year: 1985 }).ok).toBe(false);
	});

	it("keeps every amount a whole number of cents", () => {
		const calculation = computeRentUpdate({ ...RENT_UPDATE_EXAMPLE, rent: 1234.57 });
		if (!calculation.ok) throw new Error("The example must be valid");

		for (const cents of [
			calculation.result.rentCents,
			calculation.result.newRentCents,
			calculation.result.increaseCents,
			calculation.result.monthlyRentCents,
			calculation.result.annualIncreaseCents,
			calculation.result.annualCostCents,
		]) {
			expect(Number.isInteger(cents)).toBe(true);
		}
	});
});
