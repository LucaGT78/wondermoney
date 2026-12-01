import { describe, expect, it } from "vitest";
import {
  IRS_ANNUAL_COUPLE_EXAMPLE,
  computeIrsAnnualCouple,
} from "@/lib/calculators/irsAnnual";
import { formatMoney } from "@/lib/numberFormat";
import { SUPPORTED_LANGS } from "@/lib/routes";
import { formulaHrefs } from "./guideBlocks";
import { expectFigures, expectFormulaLinks, expectStableIds, expectTerms } from "./guideTestUtils";
import { IRS_ANNUAL_GUIDE_IDS, buildIrsAnnualGuide } from "./irsAnnualGuide";

const compared = computeIrsAnnualCouple(IRS_ANNUAL_COUPLE_EXAMPLE);
if (!compared.ok) throw new Error("invalid couple example");
const { comparison } = compared;

describe("annual IRS guide content", () => {
  it.each(SUPPORTED_LANGS)("builds every term, figure and formula in %s", (lang) => {
    const guide = buildIrsAnnualGuide(lang);
    expectTerms(guide.notes);
    expectFigures([...guide.incomeFlow, ...guide.settlementFlow, ...guide.couple.flow]);
    // The single holder's formulas link to the income, bracket, deduction and settlement notes,
    // and the couple's to the joint, income and separate ones; every link lands in this guide.
    expectFormulaLinks(guide.formulas, guide.notes);
    expectFormulaLinks(guide.couple.formulas, [...guide.notes, ...guide.couple.notes]);
  });

  it("keeps the same note ids in every locale", () => {
    expectStableIds((lang) => buildIrsAnnualGuide(lang).notes, "irs-annual");
    expectStableIds((lang) => buildIrsAnnualGuide(lang).couple.notes, "irs-annual");
    expect(buildIrsAnnualGuide("en").couple.notes.map((note) => note.id)).toEqual([
      IRS_ANNUAL_GUIDE_IDS.joint,
      IRS_ANNUAL_GUIDE_IDS.separate,
      IRS_ANNUAL_GUIDE_IDS.eligibility,
    ]);
    expect(formulaHrefs(buildIrsAnnualGuide("en").couple.formulas)).toContain(`#${IRS_ANNUAL_GUIDE_IDS.joint}`);
  });

  it.each(SUPPORTED_LANGS)("takes both settlements from the calculator in %s", (lang) => {
    const guide = buildIrsAnnualGuide(lang);
    const money = (cents: number) => formatMoney(lang, Math.abs(cents) / 100, { decimals: 2 });
    const joint = comparison.joint;
    if (joint === null || comparison.totals.joint === null) throw new Error("joint");

    expect(guide.couple.flow.map((figure) => figure.value)).toEqual([
      money(comparison.totals.separate.taxCents),
      money(comparison.totals.joint.taxCents),
      money(comparison.differenceCents ?? 0),
    ]);
    // The paragraph quotes the same figures, and the household's own income halved.
    expect(guide.couple.values.separateTax).toBe(money(comparison.totals.separate.taxCents));
    expect(guide.couple.values.jointTax).toBe(money(comparison.totals.joint.taxCents));
    expect(guide.couple.values.difference).toBe(money(comparison.differenceCents ?? 0));
    expect(guide.couple.values.taxable).toBe(money(joint.taxableIncomeCents));
    expect(guide.couple.values.half).toBe(money(joint.bracketIncomeCents));
    // The joint saving is the two bills' difference, and every figure is filled in.
    expect(comparison.totals.joint.taxCents - comparison.totals.separate.taxCents).toBe(comparison.differenceCents);
    for (const value of Object.values(guide.couple.values)) expect(value.trim()).not.toBe("");
  });

  it("quotes the couple's example in the same words as the numbers", () => {
    const guide = buildIrsAnnualGuide("en");
    // 28 000 € + 14 000 €, two dependants, and the two bills the engine produces.
    expect(guide.couple.values.grossA).toBe(formatMoney("en", 28_000, { decimals: 0 }));
    expect(guide.couple.values.grossB).toBe(formatMoney("en", 14_000, { decimals: 0 }));
    expect(guide.couple.values.dependants).toBe("2");
    expect(guide.couple.values.separateDependants).toBe(
      formatMoney("en", comparison.separate[0].deductions.dependantsCents / 100, { decimals: 2 }),
    );
  });
});
