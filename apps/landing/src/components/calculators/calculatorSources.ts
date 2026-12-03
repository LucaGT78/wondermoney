/**
 * The official sources a calculator's guide lists, as label and URL pairs, so the guide and the
 * printable summary (CalculatorPrintSummary.tsx) print the same list. The URLs are the
 * calculators' own source constants; nothing here is a second copy of them.
 */
import { IRS_ANNUAL_SOURCE_URLS } from "@/lib/calculators/irsAnnual";
import { IRS_JOVEM_SOURCES } from "@/lib/calculators/irsJovem";
import { HOME_PURCHASE_COSTS, PURCHASE_TAXES_TABLE } from "@/lib/calculators/purchaseTaxes";
import type { Translate } from "@/lib/translations";

export interface CalculatorSource {
  readonly label: string;
  readonly url: string;
}

/** The CIRS articles and the IAS order the annual IRS settlement reads, in the guide's order. */
const IRS_ANNUAL_SOURCE_KEYS = [
  ["sourceArt13", IRS_ANNUAL_SOURCE_URLS.art13],
  ["sourceArt14", IRS_ANNUAL_SOURCE_URLS.art14],
  ["sourceArt25", IRS_ANNUAL_SOURCE_URLS.art25],
  ["sourceArt68", IRS_ANNUAL_SOURCE_URLS.art68],
  ["sourceArt68a", IRS_ANNUAL_SOURCE_URLS.art68a],
  ["sourceArt69", IRS_ANNUAL_SOURCE_URLS.art69],
  ["sourceArt59", IRS_ANNUAL_SOURCE_URLS.art59],
  ["sourceArt70", IRS_ANNUAL_SOURCE_URLS.art70],
  ["sourceArt78", IRS_ANNUAL_SOURCE_URLS.art78],
  ["sourceArt78a", IRS_ANNUAL_SOURCE_URLS.art78a],
  ["sourceArt78b", IRS_ANNUAL_SOURCE_URLS.art78b],
  ["sourceArt78c", IRS_ANNUAL_SOURCE_URLS.art78c],
  ["sourceArt78d", IRS_ANNUAL_SOURCE_URLS.art78d],
  ["sourceArt78e", IRS_ANNUAL_SOURCE_URLS.art78e],
  ["sourceArt78f", IRS_ANNUAL_SOURCE_URLS.art78f],
  ["sourceArt83a", IRS_ANNUAL_SOURCE_URLS.art83a],
  ["sourceArt84", IRS_ANNUAL_SOURCE_URLS.art84],
  ["sourceIas", IRS_ANNUAL_SOURCE_URLS.ias],
] as const;

export function irsAnnualSources(t: Translate): CalculatorSource[] {
  return IRS_ANNUAL_SOURCE_KEYS.map(([key, url]) => ({ label: t(`tools.irsAnnual.guide.${key}`), url }));
}

/** IRS Jovem's own sources: the annual settlement's articles or the monthly withholding's. */
export function irsJovemSources(mode: "annual" | "payroll"): CalculatorSource[] {
  const own: CalculatorSource[] =
    mode === "annual"
      ? [
          { label: "CIRS · 12.º-B", url: IRS_JOVEM_SOURCES.eligibility },
          { label: "CIRS · 22.º", url: IRS_JOVEM_SOURCES.progression },
        ]
      : [
          { label: "CIRS · 99.º-F", url: IRS_JOVEM_SOURCES.withholding },
          { label: "CIRS · 99.º-C", url: IRS_JOVEM_SOURCES.allowances },
          { label: "AT · 20274/2025", url: IRS_JOVEM_SOURCES.payrollInstructions },
        ];
  return [...own, { label: "AT · IRS Jovem", url: IRS_JOVEM_SOURCES.leaflet }, { label: "IAS · 2026", url: IRS_JOVEM_SOURCES.ias }];
}

/** The tax code, circular and price lists the cash-at-closing calculator reads. */
export function purchaseTaxesSources(t: Translate): CalculatorSource[] {
  const k = (key: string) => t(`tools.purchaseTaxes.guide.${key}`);
  return [
    { label: k("sourceImt"), url: PURCHASE_TAXES_TABLE.sources.cimt },
    { label: k("sourceCircular"), url: PURCHASE_TAXES_TABLE.sources.circular },
    { label: k("sourceStamp"), url: PURCHASE_TAXES_TABLE.sources.stampDuty },
    { label: k("sourceRegistration"), url: HOME_PURCHASE_COSTS.sources.registration },
    { label: k("sourceCgd"), url: HOME_PURCHASE_COSTS.sources.cgd },
    { label: k("sourceMillennium"), url: HOME_PURCHASE_COSTS.sources.millenniumBcp },
    { label: k("sourceLtv"), url: HOME_PURCHASE_COSTS.sources.ltv },
  ];
}
