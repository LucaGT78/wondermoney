import { IAS_2026_CENTS } from "./data/ias";

/** Rules in force for 2026 income, reviewed 2026-12-02 against the official texts below. */
export const IRS_JOVEM_2026 = { year: 2026, reviewed: "2026-12-02", capCents: 55 * IAS_2026_CENTS } as const;
const CIRS = "https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/codigos_tributarios/cirs_rep/Pages";
export const IRS_JOVEM_SOURCES = {
  eligibility: `${CIRS}/irs12B.aspx`,
  progression: `${CIRS}/irs22.aspx`,
  withholding: `${CIRS}/irs99f.aspx`,
  allowances: `${CIRS}/irs99c.aspx`,
  payrollInstructions: "https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/legislacao/instrucoes_administrativas/Documents/Oficio_circulado_20274_2025.pdf",
  leaflet: "https://info.portaldasfinancas.gov.pt/pt/apoio_contribuinte/Folhetos_informativos/Documents/Folheto_IRS_jovem_2025.pdf",
  ias: "https://diariodarepublica.pt/dr/detalhe/portaria/480-a-2025-993056222",
} as const;

/** An explicit annual election; the caller leaves this undefined for the standard scenario. */
export interface IrsJovemInput {
  /** Age on 31 December of the income year (AT leaflet, conditions of access). */
  readonly age: number;
  /** Income year 1–10, not the number of times the person has claimed the benefit. */
  readonly year: number;
  /** Not a dependant; no RNH, IFICI or art. 12.º-A election; tax affairs regularised. */
  readonly conditionsMet: boolean;
}

export function validIrsJovem(input: IrsJovemInput): boolean {
  return Number.isInteger(input.age) && input.age >= 0 && input.age <= 35 &&
    Number.isInteger(input.year) && input.year >= 1 && input.year <= 10 && input.conditionsMet;
}

export function irsJovemRateBp(year: number): number {
  if (!Number.isInteger(year) || year < 1 || year > 10) return 0;
  return year === 1 ? 10000 : year <= 4 ? 7500 : year <= 7 ? 5000 : 2500;
}

/** Art. 12.º-B(5): the ceiling limits the exemption, not the income to which its rate applies. */
export function irsJovemExemptionCents(grossCents: number, year: number, capCents: number = IRS_JOVEM_2026.capCents): number {
  return Math.min(Math.max(0, grossCents), capCents, Math.round(Math.max(0, grossCents) * irsJovemRateBp(year) / 10000));
}
