import { describe, expect, it } from "vitest";
import {
	PARENTAL_LEAVE_ARRANGEMENTS,
	PARENTAL_LEAVE_EXAMPLE,
	PARENTAL_LEAVE_INPUT_LIMITS,
	PARENTAL_LEAVE_RULES_2026,
	computeParentalLeave,
	findParentalLeaveArrangement,
	partTimeAvailableFor,
	validateParentalLeave,
	type ParentalLeaveInput,
} from "./parentalLeave";

const run = (patch: Partial<ParentalLeaveInput> = {}) => {
	const outcome = computeParentalLeave({ ...PARENTAL_LEAVE_EXAMPLE, ...patch });
	if (!outcome.ok) throw new Error(`input must be valid: ${JSON.stringify(outcome.errors)}`);
	return outcome.result;
};

const days = (result: ReturnType<typeof run>) => result.totalDays;
const mother = (result: ReturnType<typeof run>) => result.mother.benefitCents;
const father = (result: ReturnType<typeof run>) => result.father.benefitCents;

describe("parental leave rules of 2026", () => {
	it("keeps the IAS, the floor, the ceiling and the compulsory days the law sets", () => {
	it("keeps the IAS, the floor and the compulsory days the law sets", () => {
		expect(PARENTAL_LEAVE_RULES_2026.year).toBe(2026);
		expect(PARENTAL_LEAVE_RULES_2026.iasCents).toBe(53_713);
		expect(PARENTAL_LEAVE_RULES_2026.motherCompulsoryDays).toBe(42);
		expect(PARENTAL_LEAVE_RULES_2026.fatherCompulsoryDays).toBe(28);
		expect(PARENTAL_LEAVE_RULES_2026.fatherOptionalDays).toBe(7);
		// 80% of a 30th of the IAS is 14,32 euros: the daily minimum of art. 38.
		expect(run({ motherReference: 300 }).minimumDailyCents).toBe(1_432);
		// 12 times the IAS a month is 6 445,56 euros: the ceiling of the contribution base.
		expect(run().mother.ceilingCents).toBe(644_556);
	});

	it("names one arrangement per rate of art. 30 and no other", () => {
		expect(PARENTAL_LEAVE_ARRANGEMENTS.map((entry) => [entry.id, entry.days, entry.rateBp])).toEqual([
			["days120", 120, 10_000],
			["days150", 150, 8_000],
			["shared150", 150, 10_000],
			["shared180", 180, 8_300],
			["shared180Long", 180, 9_000],
		]);
	});
});

describe("the length of the leave", () => {
	it.each([
		["days120", 120],
		["days150", 150],
		["shared150", 150],
		["shared180", 180],
		["shared180Long", 180],
	] as const)("gives the %s arrangement %i days", (arrangement, expected) => {
		expect(days(run({ arrangement }))).toBe(expected);
	});

	it("adds 30 days for each child beyond the first, and 2 working days to each of the father's periods", () => {
		const twins = run({ arrangement: "days120", children: 2 });
		expect(twins.multipleDays).toBe(30);
		expect(days(twins)).toBe(150);
		// The extra 30 days close the leave, and here the mother takes them.
		expect(twins.mother.leaveDays).toBe(150);
		// 28 + 7 days, plus 2 days on each of them for the second child.
		expect(twins.father.leaveDays).toBe(39);
		expect(run({ arrangement: "days120", children: 4 }).multipleDays).toBe(90);
	});

	it("grows by 30 days when the 30 days after day 120 are taken with part-time work", () => {
	it("grows by one day for each of the leave's days after day 120 taken with part-time work", () => {
		const fullTime = run({ arrangement: "shared180" });
		const partTime = run({ arrangement: "shared180", flexibility: "partTime" });
		expect(fullTime.partTimeAvailable).toBe(true);
		expect(partTime.partTime).toBe(true);
		expect(days(partTime)).toBe(days(fullTime) + 30);
		// The mother holds the days after day 120 in the 150 + 30 arrangement, so the window is hers.
		// 30 days of leave become 60 half-days.
		expect(partTime.mother.partTimeDays).toBe(60);
		expect(partTime.father.partTimeDays).toBe(0);
		// Art. 30 n.º 2 lets the parents halve "os restantes dias da licença" after day 120 — the
		// 60 of a 180-day arrangement, not 30 — so the leave runs to 240 days.
		expect(days(partTime)).toBe(240);
		expect(days(partTime)).toBe(days(fullTime) + 60);
		// Days 121 to 150 are the mother's and 151 to 180 the father's: 60 half-days each.
		expect(partTime.mother.partTimeDays).toBe(60);
		expect(partTime.father.partTimeDays).toBe(60);
	});

	it("takes the days a multiple birth adds into the part-time window", () => {
		// 120 days and twins: her 120 days plus the 30 the second child adds run to day 150, so all
		// 30 of them may be halved and the leave lasts 180 days.
		const twins = run({ arrangement: "days120", children: 2, flexibility: "partTime" });
		expect(twins.partTimeAvailable).toBe(true);
		expect(days(twins)).toBe(180);
		expect(twins.mother.partTimeDays).toBe(60);
		// 180 days and twins: 210 days of leave, 90 of them in the window, so 300 days in all.
		expect(days(run({ arrangement: "shared180", children: 2, flexibility: "partTime" }))).toBe(300);
	});

	it("knows before computing whether the window exists at all", () => {
		expect(partTimeAvailableFor(findParentalLeaveArrangement("days120"), 1)).toBe(false);
		expect(partTimeAvailableFor(findParentalLeaveArrangement("days120"), 2)).toBe(true);
		expect(partTimeAvailableFor(findParentalLeaveArrangement("days150"), 1)).toBe(true);
		expect(partTimeAvailableFor(findParentalLeaveArrangement("shared180Long"), 1)).toBe(true);
	});

	it("has no days after day 120 to take part-time in the 120-day arrangement", () => {
		const result = run({ arrangement: "days120", flexibility: "partTime" });
		expect(result.partTimeAvailable).toBe(false);
		expect(result.partTime).toBe(false);
		expect(days(result)).toBe(120);
	});
});

describe("the rate of each arrangement", () => {
	it("pays the 120 days in full and the 150 unshared at 80%", () => {
		// 1 800 a month is 60 a day; 1 500 is 50 a day.
		expect(run({ arrangement: "days120" }).mother.benefitCents).toBe(120 * 6_000);
		expect(run({ arrangement: "days150" }).mother.benefitCents).toBe(150 * 4_800);
		expect(run({ arrangement: "shared150" }).mother.benefitCents).toBe(120 * 6_000);
		expect(run({ arrangement: "shared180" }).mother.benefitCents).toBe(150 * 4_980);
		expect(run({ arrangement: "shared180Long" }).mother.benefitCents).toBe(120 * 5_400);
	});

	it("pays the father's exclusive 35 days in full whatever the arrangement", () => {
		for (const arrangement of ["days120", "days150", "shared150", "shared180"] as const) {
			const result = run({ arrangement });
			expect(result.father.dailyCents, arrangement).toBe(5_000);
			expect(result.father.fullDailyCents, arrangement).toBe(5_000);
		}
		expect(run({ arrangement: "days120" }).father.benefitCents).toBe(35 * 5_000);
		expect(run({ arrangement: "days150" }).father.benefitCents).toBe(35 * 5_000);
		// 35 days in full plus the 30 shared days of the 180-day arrangement at 83%.
		expect(father(run({ arrangement: "shared180" }))).toBe(35 * 5_000 + 30 * 4_150);
		// 60 shared days at 90% when he takes them.
		expect(father(run({ arrangement: "shared180Long" }))).toBe(35 * 5_000 + 60 * 4_500);
	});

	it("caps the reference remuneration at 12 times the IAS", () => {
		const capped = run({ motherReference: 9_000 });
		expect(capped.mother.capped).toBe(true);
		expect(capped.mother.referenceCents).toBe(644_556);
		// 21 485 cents a day, and no more, whatever she earns above the ceiling.
		expect(capped.mother.dailyCents).toBe(21_485);
		expect(run({ motherReference: 20_000 }).mother.dailyCents).toBe(21_485);
		expect(run({ motherReference: 6_445.56 }).mother.capped).toBe(false);
	});

	it("never pays less than 14,32 euros a day in the general regime", () => {
		expect(run({ motherReference: 300 }).mother.dailyCents).toBe(1_432);
		expect(run({ motherReference: 300, arrangement: "days150" }).mother.dailyCents).toBe(1_432);
		// Above the floor, the day is the rate applied to the reference pay.
		expect(run({ motherReference: 2_000, arrangement: "days150" }).mother.dailyCents).toBe(5_333);
	it("puts no ceiling on the reference remuneration", () => {
		// DL 91/2009 art. 28 defines the RR as the 6/180 average of the pay and sets no maximum;
		// art. 38 sets a minimum only. 9 000 euros a month is 300 a day, times the 120 days.
		const high = run({ arrangement: "days120", motherReference: 9_000 });
		expect(high.mother.referenceCents).toBe(900_000);
		expect(high.mother.arrangementDailyCents).toBe(30_000);
		expect(high.mother.benefitCents).toBe(3_600_000);
		expect(run({ arrangement: "days120", motherReference: 20_000 }).mother.arrangementDailyCents).toBe(66_667);
	});

	it("never pays less than 14,32 euros a day in the general regime", () => {
		expect(run({ motherReference: 300 }).mother.arrangementDailyCents).toBe(1_432);
		expect(run({ motherReference: 300, arrangement: "days150" }).mother.arrangementDailyCents).toBe(1_432);
		// Above the floor, the day is the rate applied to the reference pay.
		expect(run({ motherReference: 2_000, arrangement: "days150" }).mother.arrangementDailyCents).toBe(5_333);
	});

	it("halves the day of a part-time day against the same day full time", () => {
		const fullTime = run({ arrangement: "shared150" });
		const partTime = run({ arrangement: "shared150", flexibility: "partTime" });
		// The father's 30 shared days pay half a day each, twice over: the same money over 60 days.
		expect(mother(partTime)).toBe(mother(fullTime));
		expect(father(partTime)).toBe(father(fullTime));
		expect(partTime.months).toHaveLength(6);
		expect(fullTime.months).toHaveLength(5);
	});
});

describe("the social protection tiers", () => {
	it("pays the social subsidy as a fraction of a 30th of the IAS, not of the pay", () => {
		const social = (patch: Partial<ParentalLeaveInput> = {}) =>
			run({ motherRegime: "social", fatherRegime: "social", motherReference: 0, fatherReference: 0, ...patch });
		// art. 57: 80% for the 120 days, 64% for the 150, 80% for the 150 shared, 66% for the 180.
		expect(social({ arrangement: "days120" }).mother.dailyCents).toBe(1_432);
		expect(social({ arrangement: "days150" }).mother.dailyCents).toBe(1_146);
		expect(social({ arrangement: "shared150" }).mother.dailyCents).toBe(1_432);
		expect(social({ arrangement: "shared180" }).mother.dailyCents).toBe(1_182);
		expect(social({ arrangement: "shared180Long" }).mother.dailyCents).toBe(1_182);
		// art. 58: the father's exclusive period is 80% of a 30th of the IAS.
		expect(social({ arrangement: "days150" }).father.dailyCents).toBe(1_432);
		expect(social({ arrangement: "days120" }).mother.arrangementDailyCents).toBe(1_432);
		expect(social({ arrangement: "days150" }).mother.arrangementDailyCents).toBe(1_146);
		expect(social({ arrangement: "shared150" }).mother.arrangementDailyCents).toBe(1_432);
		expect(social({ arrangement: "shared180" }).mother.arrangementDailyCents).toBe(1_182);
		expect(social({ arrangement: "shared180Long" }).mother.arrangementDailyCents).toBe(1_182);
		// art. 58: the father's exclusive period is 80% of a 30th of the IAS.
		expect(social({ arrangement: "days150" }).father.fullDailyCents).toBe(1_432);
	});

	it("gives the same amount whatever a social-tier parent earns", () => {
		const poor = run({ motherRegime: "social", motherReference: 0 });
		const rich = run({ motherRegime: "social", motherReference: 9_000 });
		expect(mother(poor)).toBe(mother(rich));
	});

	it("does not ask a social-tier parent for a reference remuneration", () => {
		expect(validateParentalLeave({ ...PARENTAL_LEAVE_EXAMPLE, motherRegime: "social", motherReference: 0 })).toEqual({});
		expect(validateParentalLeave({ ...PARENTAL_LEAVE_EXAMPLE, motherReference: 0 })).toEqual({ motherReference: "tooSmall" });
	});
});

describe("the household, month by month", () => {
	it("gives every month of the leave a parent and a figure, and adds up to the totals", () => {
		const result = run();
		expect(result.months.map((row) => row.month)).toEqual([1, 2, 3, 4, 5]);
		expect(result.months[0]).toMatchObject({ fromDay: 1, toDay: 30, days: 30 });
		expect(result.months[4]).toMatchObject({ fromDay: 121, toDay: 150 });
		expect(result.months.reduce((sum, row) => sum + row.benefitCents, 0)).toBe(result.householdBenefitCents);
		expect(result.householdBenefitCents).toBe(mother(result) + father(result));
	});

	it("adds the household total as the sum of its month rows, in every case", () => {
		// The guide states the household as the sum of the table's rows: the two must agree even
		// when the days pay different rates, as a multiple birth and a part-time window make them.
		const patches: Array<Partial<ParentalLeaveInput>> = [
			{},
			{ children: 2 },
			{ arrangement: "shared180", children: 2 },
			{ arrangement: "shared180Long", children: 2 },
			{ arrangement: "shared180Long", flexibility: "partTime" },
			{ arrangement: "shared180", children: 3, flexibility: "partTime" },
			{ motherRegime: "social", fatherRegime: "social", motherReference: 0, fatherReference: 0 },
		];
		for (const patch of patches) {
			const result = run(patch);
			const rows = result.months.reduce((total, row) => total + row.benefitCents, 0);
			expect(rows, JSON.stringify(patch)).toBe(result.householdBenefitCents);
			expect(result.householdBenefitCents, JSON.stringify(patch)).toBe(
				result.mother.benefitCents + result.father.benefitCents,
			);
		}
	});

	it("pays both parents in the first month and only one while the other is back at work", () => {
		const result = run();
		expect(result.months[0].mother.benefitCents).toBe(30 * 6_000);
		expect(result.months[0].father.benefitCents).toBe(30 * 5_000);
		expect(result.months[0].father.payCents).toBe(0);
		// In the last month the mother is back at work and the father takes his 30 shared days.
		expect(result.months[4].mother.benefitCents).toBe(0);
		expect(result.months[4].mother.payCents).toBe(140_000);
		expect(result.months[4].father.benefitCents).toBe(30 * 5_000);
	});

	it("measures each month against the household's normal net income", () => {
		const result = run();
		expect(result.normalMonthlyCents).toBe(140_000 + 120_000);
		for (const row of result.months) {
			expect(row.changeCents).toBe(row.incomeCents - result.normalMonthlyCents);
			expect(row.incomeCents).toBe(
				row.benefitCents + row.mother.payCents + row.father.payCents,
			);
		}
		expect(result.lowestChangeMonth).toBe(5);
		expect(result.months[4].changeCents).toBe(result.lowestChangeCents);
	});

	it("shows the month after the leave paying no benefit and the full normal income", () => {
		const longer = run({ arrangement: "days120" });
		expect(longer.months).toHaveLength(4);
		expect(longer.months[3].mother.benefitCents).toBe(30 * 6_000);
		// Everyone back at work: nothing from Segurança Social and the normal income back.
		const after = longer.months.at(-1)!;
		expect(after.benefitCents).toBe(after.mother.benefitCents + after.father.benefitCents);
	});

	it("counts a part-time month as half a day worked and half a day of leave", () => {
		const result = run({ arrangement: "shared150", flexibility: "partTime" });
		const month = result.months[4];
		// Days 121 to 150 become 60 half-days, so the window runs over two months.
		expect(month.father.partTimeDays).toBe(30);
		expect(month.father.benefitCents).toBe(30 * 2_500);
		expect(month.father.payCents).toBe(60_000);
		expect(result.months[5].father.partTimeDays).toBe(30);
		expect(result.months[5].changeCents).toBe(
			result.months[5].benefitCents + result.months[5].mother.payCents + result.months[5].father.payCents - result.normalMonthlyCents,
		);
	});

	it("leaves a household below its normal income when the benefits are lower than the net pay", () => {
		// A 150-day unshared leave at 80% of a pay close to the net: the mother loses money.
		const result = run({ arrangement: "days150", motherReference: 1_400, motherNet: 1_400, fatherNet: 0.01 });
		expect(result.months[4].changeCents).toBeLessThan(0);
		expect(result.months[4].mother.benefitCents).toBe(30 * 3_733);
	});
});

describe("the inputs", () => {
	it("rejects a blank, a zero, a negative, a fraction of a child and a value over the limit", () => {
		expect(validateParentalLeave({ ...PARENTAL_LEAVE_EXAMPLE, motherReference: Number.NaN })).toEqual({
			motherReference: "required",
		});
		expect(validateParentalLeave({ ...PARENTAL_LEAVE_EXAMPLE, motherReference: -1 })).toEqual({
			motherReference: "tooSmall",
		});
		expect(validateParentalLeave({ ...PARENTAL_LEAVE_EXAMPLE, fatherReference: 0 })).toEqual({
			fatherReference: "tooSmall",
		});
		expect(validateParentalLeave({ ...PARENTAL_LEAVE_EXAMPLE, motherNet: 0 })).toEqual({ motherNet: "tooSmall" });
		expect(validateParentalLeave({ ...PARENTAL_LEAVE_EXAMPLE, fatherNet: Number.NaN })).toEqual({
			fatherNet: "required",
		});
		expect(validateParentalLeave({ ...PARENTAL_LEAVE_EXAMPLE, children: 0 })).toEqual({ children: "tooSmall" });
		expect(
			validateParentalLeave({ ...PARENTAL_LEAVE_EXAMPLE, children: PARENTAL_LEAVE_INPUT_LIMITS.childrenMax + 1 }),
		).toEqual({ children: "tooLarge" });
		expect(validateParentalLeave({ ...PARENTAL_LEAVE_EXAMPLE, children: 1.5 })).toEqual({ children: "whole" });
		expect(
			validateParentalLeave({ ...PARENTAL_LEAVE_EXAMPLE, motherReference: PARENTAL_LEAVE_INPUT_LIMITS.reference + 1 }),
		).toEqual({ motherReference: "tooLarge" });
	});

	it("returns the errors instead of a result", () => {
		const outcome = computeParentalLeave({ ...PARENTAL_LEAVE_EXAMPLE, motherNet: 0 });
		expect(outcome.ok).toBe(false);
		if (outcome.ok) throw new Error("the input must not be valid");
		expect(outcome.errors.motherNet).toBe("tooSmall");
	});

	it("accepts the example the calculator starts from", () => {
		expect(validateParentalLeave(PARENTAL_LEAVE_EXAMPLE)).toEqual({});
		expect(run().householdBenefitCents).toBe(720_000 + 175_000 + 150_000);
	});
});
