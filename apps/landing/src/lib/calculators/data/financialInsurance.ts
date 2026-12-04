/**
 * Financial insurance (seguros financeiros: capitalisation insurance and PPR sold as insurance)
 * with a guaranteed rate, transcribed row by row from the table the owner supplied, as of
 * 2026-12-04. Rows keep the table's order (highest first-year TANB first).
 *
 * Rates are TANB net of the management fee, in percent, as the table gives them. Merged cells of
 * the source table are repeated on every row they span. The variable-rate cells (`laterRates`) and
 * the redemption fees are the table's own Portuguese text, verbatim: they are shown as written,
 * never translated. Educational data only: confirm every condition with the insurer.
 */

/** A source cell that describes the rate for a run of contract years in words, not a figure. */
export interface LaterRate {
	/** First contract year the text applies to. */
	fromYear: number
	/** Last contract year, or null for every year after `fromYear`. */
	toYear: number | null
	/** The table's cell, verbatim Portuguese; a line break where the cell has one. */
	text: string
}

export interface FinancialInsurance {
	id: string
	entity: string
	product: string
	/** A plano de poupança-reforma sold as insurance (its own tax and redemption rules). */
	ppr: boolean
	/** Fixed TANB by contract year, year 1 first, in percent, net of the management fee. */
	fixedRates: readonly number[]
	/** The rate after the fixed years, as the table words it. */
	laterRates: readonly LaterRate[]
	/** Contract term in years; null when the table leaves it blank (no fixed term). */
	termYears: number | null
	/** Minimum single premium, in euros. */
	minimum: number
	/** Further premiums (reforços) accepted. */
	topUps: boolean
	/** Maximum subscription fee in percent of each premium; null when the table states none. */
	subscriptionFeeMax: number | null
	/** Redemption fees, the table's lines in Portuguese, verbatim; empty when it states none. */
	redemptionFees: readonly string[]
}

export const FINANCIAL_INSURANCE_SOURCE = {
	asOf: "2026-12-04",
	note: "Conditions compiled by WonderMoney from the insurers' published offers",
} as const

const UPDATED_JANUARY = "Atualizada a 1 janeiro"
const REAL_VIDA_RATES: readonly LaterRate[] = [
	{ fromYear: 2, toYear: 3, text: "80% da E12m + 0,25%, com mín 2,00%" },
	{ fromYear: 4, toYear: null, text: "80% da E12m no penúltimo mês anterior ao aniversário + 0,30%, com mín 1,50%" },
]
const REAL_VIDA_REDEMPTION = ["1,50% no ano 1 e 2", "0,50% nos anos 2 a 4"]

export const FINANCIAL_INSURANCE: readonly FinancialInsurance[] = [
	{
		id: "generali-tranquilidade-poupanca-garantida-4",
		entity: "Generali Tranquilidade",
		product: "Poupança Garantida 4ª série",
		ppr: false,
		fixedRates: [3, 3, 3],
		laterRates: [{ fromYear: 4, toYear: null, text: "Atualizada a 1 janeiro, com mín 50% Euribor 12m em dezembro" }],
		termYears: 5.17,
		minimum: 1_000,
		topUps: false,
		subscriptionFeeMax: null,
		redemptionFees: ["Até fim de 2028, perde-se a rentabilidade acumulada", "1,00% a partir de 2029"],
	},
	{
		id: "lusitania-vida-investimento-mais-1",
		entity: "Lusitania Vida",
		product: "Investimento+ 1ª série",
		ppr: false,
		fixedRates: [3, 3, 2.75],
		laterRates: [{ fromYear: 4, toYear: null, text: "75% da Euribor 12m em março" }],
		termYears: 8,
		minimum: 500,
		topUps: false,
		subscriptionFeeMax: null,
		redemptionFees: ["1,50% no ano 1", "0,75% no ano 2", "0,50% no ano 3", "0,25% nos anos 4 e 5"],
	},
	{
		id: "prevoir-ppr",
		entity: "Prévoir",
		product: "PPR",
		ppr: true,
		fixedRates: [3, 2.25],
		laterRates: [{ fromYear: 3, toYear: null, text: UPDATED_JANUARY }],
		termYears: null,
		minimum: 300,
		topUps: true,
		subscriptionFeeMax: 0.5,
		redemptionFees: ["2,00% no ano 1", "1,00% nos anos 2 a 4"],
	},
	{
		id: "gamalife-ppr-garantia",
		entity: "GamaLife",
		product: "PPR Garantia",
		ppr: true,
		fixedRates: [3, 2, 2],
		laterRates: [{ fromYear: 4, toYear: null, text: UPDATED_JANUARY }],
		termYears: null,
		minimum: 250,
		topUps: true,
		subscriptionFeeMax: null,
		redemptionFees: ["Até fim de 2028, perde-se a rentabilidade acumulada"],
	},
	{
		id: "real-vida-capital-mais-protegido",
		entity: "Real Vida",
		product: "Capital Mais Protegido",
		ppr: false,
		fixedRates: [3],
		laterRates: REAL_VIDA_RATES,
		termYears: 8,
		minimum: 1_000,
		topUps: true,
		subscriptionFeeMax: 0.5,
		redemptionFees: REAL_VIDA_REDEMPTION,
	},
	{
		id: "real-vida-ppr-capital-mais-protegido",
		entity: "Real Vida",
		product: "PPR Capital Mais Protegido",
		ppr: true,
		fixedRates: [3],
		laterRates: REAL_VIDA_RATES,
		termYears: null,
		minimum: 1_000,
		topUps: true,
		subscriptionFeeMax: 0.5,
		redemptionFees: REAL_VIDA_REDEMPTION,
	},
	{
		id: "santander-totta-ppr-santander-garantia",
		entity: "Santander Totta",
		product: "PPR Santander Garantia",
		ppr: true,
		fixedRates: [3],
		laterRates: [{ fromYear: 2, toYear: null, text: "1,75% de 01/04/2027 a 30/06/2029\nDepois, taxas anuais a comunicar" }],
		termYears: null,
		minimum: 500,
		topUps: false,
		subscriptionFeeMax: null,
		redemptionFees: [],
	},
	{
		id: "lusitania-vida-rendimento-mais-1",
		entity: "Lusitania Vida",
		product: "Rendimento+ 1ª série",
		ppr: false,
		fixedRates: [2.85],
		laterRates: [{ fromYear: 2, toYear: null, text: "Comunicada no primeiro trimestre" }],
		termYears: 5,
		minimum: 500,
		topUps: false,
		subscriptionFeeMax: null,
		redemptionFees: ["0,75% nos anos 1 e 2", "0,50% no ano 3", "0,25% no ano 4"],
	},
	{
		id: "prevoir-capital",
		entity: "Prévoir",
		product: "Capital",
		ppr: false,
		fixedRates: [2.6],
		laterRates: [{ fromYear: 2, toYear: null, text: UPDATED_JANUARY }],
		termYears: null,
		minimum: 300,
		topUps: true,
		subscriptionFeeMax: 0.6,
		redemptionFees: ["0,50% nos anos 1 a 3"],
	},
	{
		id: "lusitania-vida-ppr-cresce-1",
		entity: "Lusitania Vida",
		product: "PPR Cresce 1ª série",
		ppr: true,
		fixedRates: [2.5],
		laterRates: [{ fromYear: 2, toYear: null, text: UPDATED_JANUARY }],
		termYears: null,
		minimum: 500,
		topUps: true,
		subscriptionFeeMax: null,
		redemptionFees: ["1,00% nos anos 1 a 5"],
	},
	{
		id: "fidelidade-savings-seguro",
		entity: "Fidelidade",
		product: "Savings - opção seguro",
		ppr: false,
		fixedRates: [2.3],
		laterRates: [
			{ fromYear: 2, toYear: null, text: "Atualizada a 1 janeiro/julho, com mín 80% da Euribor 6m no fim de novembro/maio" },
		],
		termYears: null,
		minimum: 25,
		topUps: true,
		subscriptionFeeMax: null,
		redemptionFees: [],
	},
]
