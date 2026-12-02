/**
 * The content of the annual IRS guide (IrsAnnualGuide.astro): the worked example's figures, the
 * method's notes and the formula block, all from `computeIrsAnnual` on the example the calculator
 * starts from. The copy itself is under `tools.irsAnnual.guide` in every locale.
 */
import { Building2, FileText, Landmark, Receipt, Scale, Users, Wallet } from "lucide-react";
import {
  IRS_ANNUAL_COUPLE_EXAMPLE,
  IRS_ANNUAL_EXAMPLE,
  computeIrsAnnual,
  computeIrsAnnualCouple,
} from "@/lib/calculators/irsAnnual";
import { formatMoney } from "@/lib/numberFormat";
import type { Lang } from "@/lib/routes";
import { getTranslations } from "@/lib/translations";
import {
  call,
  group,
  number,
  operator,
  variable,
  type GuideFigure,
  type GuideFlowOperator,
  type GuideFormulaLine,
  type GuideTerm,
} from "./guideBlocks";

/** Stable ids of the notes the formula links to, so a link survives translation. */
export const IRS_ANNUAL_GUIDE_IDS = {
  income: "irs-annual-note-income",
  dependants: "irs-annual-note-dependants",
  brackets: "irs-annual-note-brackets",
  deductions: "irs-annual-note-deductions",
  cap: "irs-annual-note-cap",
  settlement: "irs-annual-note-settlement",
  joint: "irs-annual-note-joint",
  separate: "irs-annual-note-separate",
  eligibility: "irs-annual-note-eligibility",
} as const;

export type IrsAnnualGuideContent = {
  /** Values for the example's paragraph. */
  values: Record<string, string>;
  /** Gross − specific deduction = taxable income → the tax on it. */
  incomeFlow: GuideFigure[];
  incomeOperators: GuideFlowOperator[];
  /** Tax − withholding = the refund. */
  settlementFlow: GuideFigure[];
  settlementOperators: GuideFlowOperator[];
  formulas: GuideFormulaLine[];
  notes: GuideTerm[];
  /** The same household settled both ways: the paragraph's values, its figures and its notes. */
  couple: {
    values: Record<string, string>;
    flow: GuideFigure[];
    formulas: GuideFormulaLine[];
    notes: GuideTerm[];
  };
};

export function buildIrsAnnualGuide(locale: Lang): IrsAnnualGuideContent {
  const t = getTranslations(locale);
  const tool = (key: string) => t(`tools.irsAnnual.${key}`);
  const guide = (key: string) => t(`tools.irsAnnual.guide.${key}`);
  const example = computeIrsAnnual(IRS_ANNUAL_EXAMPLE);
  if (!example.ok) throw new Error("Invalid annual IRS worked example");
  const ids = IRS_ANNUAL_GUIDE_IDS;

  const money = (cents: number) => formatMoney(locale, Math.abs(cents) / 100, { decimals: 2 });
  const { result } = example;
  const { deductions } = result;
  const values = {
    gross: formatMoney(locale, IRS_ANNUAL_EXAMPLE.grossAnnual, { decimals: 0 }),
    specific: money(result.specificDeductionCents),
    taxable: money(result.taxableIncomeCents),
    dependants: String(IRS_ANNUAL_EXAMPLE.dependantAges.length),
    dependantsDeduction: money(deductions.dependantsCents),
    general: money(deductions.generalExpensesCents),
    health: money(deductions.healthCents),
    education: money(deductions.educationCents),
    rent: money(deductions.rentCents),
    deductions: money(deductions.appliedCents),
    coleta: money(result.coletaCents),
    // `tax` is the year's full bill, the figure the example's prose and the balance use; the income
    // flow stops at the tax the deductions act on, and the settlement flow starts from the total.
    tax: money(result.taxCents),
    taxAfterDeductions: money(result.taxAfterDeductionsCents),
    withheld: money(result.withholdingCents),
    refund: money(result.balanceCents),
    perMonth: money(result.monthlyBalanceCents),
  };

  const incomeFlow: GuideFigure[] = [
    { label: tool("fields.grossAnnual"), value: values.gross, icon: Wallet },
    { label: tool("result.specificDeduction"), value: values.specific, icon: FileText },
    { label: tool("result.taxableIncome"), value: values.taxable, icon: Receipt },
    { label: tool("result.tax"), value: values.taxAfterDeductions, icon: Landmark },
  ];

  const settlementFlow: GuideFigure[] = [
    // The total: the surcharge of art. 68.º-A is not reduced by the deductions, so the settlement
    // starts from it, not from the tax before it.
    { label: tool("result.totalTax"), value: values.tax, icon: Landmark },
    { label: tool("result.withheld"), value: values.withheld, icon: Building2 },
    { label: tool("result.refund"), value: values.refund, icon: Receipt, tone: "positive" },
  ];

  const formulas: GuideFormulaLine[] = [
    {
      result: variable(tool("result.taxableIncome"), ids.income),
      expression: [
        variable(tool("fields.grossAnnual"), ids.income),
        operator("−"),
        variable(tool("result.specificDeduction"), ids.income),
        operator("−"),
        variable(tool("result.minimumExistence"), ids.income),
      ],
    },
    {
      result: variable(guide("methodBalanceTerm"), ids.settlement),
      expression: [
        // The coleta before the deductions, so the line reads like the calculator's ledger.
        variable(tool("result.coleta"), ids.brackets),
        operator("−"),
        variable(tool("result.deductionsFromTax"), ids.deductions),
        operator("−"),
        variable(tool("result.withheld"), ids.settlement),
      ],
    },
  ];

  // The two-holder household, settled both ways from the page's own example.
  const compared = computeIrsAnnualCouple(IRS_ANNUAL_COUPLE_EXAMPLE);
  if (!compared.ok) throw new Error("Invalid annual IRS worked example for a couple");
  const { comparison } = compared;
  const { joint, totals } = comparison;
  const jointTotals = totals.joint;
  if (joint === null || jointTotals === null) throw new Error("The couple's example must have a joint return");
  const coupleValues = {
    grossA: formatMoney(locale, IRS_ANNUAL_COUPLE_EXAMPLE.holders[0].grossAnnual, { decimals: 0 }),
    grossB: formatMoney(locale, IRS_ANNUAL_COUPLE_EXAMPLE.holders[1].grossAnnual, { decimals: 0 }),
    dependants: String(IRS_ANNUAL_COUPLE_EXAMPLE.dependantAges.length),
    separateTax: money(totals.separate.taxCents),
    jointTax: money(jointTotals.taxCents),
    difference: money(comparison.differenceCents ?? 0),
    separateBalance: money(totals.separate.balanceCents),
    jointBalance: money(jointTotals.balanceCents),
    taxable: money(joint.taxableIncomeCents),
    half: money(joint.bracketIncomeCents),
    separateDependants: money(comparison.separate[0].deductions.dependantsCents),
  };

  const coupleFlow: GuideFigure[] = [
    { label: guide("coupleSeparateCard"), value: coupleValues.separateTax, icon: Users },
    { label: guide("coupleJointCard"), value: coupleValues.jointTax, icon: Scale },
    { label: guide("coupleDifferenceCard"), value: coupleValues.difference, icon: Receipt, tone: "positive" },
  ];

  const coupleFormulas: GuideFormulaLine[] = [
    {
      result: variable(tool("couple.jointTitle"), ids.joint),
      expression: [
        call(guide("methodBracketsTerm"), [
          group([variable(tool("result.taxableIncome"), ids.joint), operator("÷"), number("2")]),
        ]),
        operator("×"),
        number("2"),
      ],
    },
    {
      result: variable(guide("methodDifferenceTerm"), ids.joint),
      expression: [
        variable(tool("couple.jointTitle"), ids.joint),
        operator("−"),
        variable(tool("couple.separateTitle"), ids.separate),
      ],
    },
  ];

  const coupleNotes: GuideTerm[] = [
    { term: guide("methodJointTerm"), body: guide("methodJoint"), id: ids.joint },
    { term: guide("methodSeparateTerm"), body: guide("methodSeparate"), id: ids.separate },
    { term: guide("methodEligibilityTerm"), body: guide("methodEligibility"), id: ids.eligibility },
  ];

  const notes: GuideTerm[] = [
    { term: tool("result.taxableIncome"), body: guide("methodIncome"), id: ids.income },
    { term: guide("methodDependantsTerm"), body: guide("methodDependants"), id: ids.dependants },
    { term: tool("result.coleta"), body: guide("methodBrackets"), id: ids.brackets },
    { term: tool("result.deductionsFromTax"), body: guide("methodDeductions"), id: ids.deductions },
    { term: guide("methodCapTerm"), body: guide("methodCap"), id: ids.cap },
    { term: guide("methodBalanceTerm"), body: guide("methodSettlement"), id: ids.settlement },
  ];

  return {
    values,
    incomeFlow,
    incomeOperators: ["−", "=", "→"],
    settlementFlow,
    settlementOperators: ["−", "="],
    formulas,
    notes,
    couple: { values: coupleValues, flow: coupleFlow, formulas: coupleFormulas, notes: coupleNotes },
  };
}
