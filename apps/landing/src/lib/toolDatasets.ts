/**
 * The data-snapshot tool pages: each shows dated figures from one source, which the page
 * describes as a schema.org Dataset (`buildToolStructuredData` in structuredData.ts) and the
 * sitemap dates with `lastmod`. Kept apart from structuredData.ts so astro.config.mjs can read it
 * without the translations and icons. The electricity offers module is large and must only be
 * imported dynamically (`electricityOffersScript.test.ts`), so the table is loaded once, async.
 *
 * Every `dateModified` here is a date the page prints: its "data as of" line where it has one,
 * otherwise the day it says the copy was read, checked or downloaded. A date the page does not
 * show is never invented, and a page whose date is not printed keeps none.
 */
import { BANK_ACCOUNTS_SOURCE } from "./calculators/data/bankAccountsSource"
import { ACCOUNT_CONTRIBUTION_REVIEWED } from "./calculators/data/accountContributionTerms"
import { REMUNERATED_ACCOUNTS_AS_OF } from "./calculators/data/remuneratedAccounts"
import { BROKER_FEES_REVIEWED } from "./calculators/data/brokerFees"
import { DEPOSIT_RATES_SOURCE } from "./calculators/data/depositRates"
import { ELECTRICITY_PRICES_SOURCE } from "./calculators/data/electricityPrices"
import { ERSE_TARIFFS } from "./calculators/data/erseTariffs"
import { EURIBOR_SOURCE } from "./calculators/data/euribor"
import { FINANCIAL_INSURANCE_SOURCE } from "./calculators/data/financialInsurance"
import { FUEL_PRICES_SOURCE } from "./calculators/data/fuelPrices"
import { FUEL_STATIONS_SOURCE } from "./calculators/data/fuelStations"
import { GOLD_PRICE_SOURCE } from "./calculators/data/goldPrice"
import { PPR_FUNDS_SOURCE } from "./calculators/data/pprFunds"
import { PPR_INSURANCE_SOURCE } from "./calculators/data/pprInsurance"
import { SAVINGS_CERTIFICATES_BASE_RATE } from "./calculators/data/savingsCertificatesRate"
import { SP500_HISTORY_SOURCE } from "./calculators/data/sp500History"
import { TERM_DEPOSIT_OFFERS_AS_OF } from "./calculators/data/termDepositOffers"
import { WITHHOLDING_TABLES_REVIEWED, WITHHOLDING_TABLES_URL } from "./calculators/payroll"
import { SUPPORTED_LANGS } from "./i18nLocale"
import { toLocalizedPath, type ToolRouteId } from "./routes"

/** A source, as the page's source line names it. */
function source(name: string, url: string, alternateName?: string): Record<string, unknown> {
	return {
		"@type": "Organization",
		name,
		...(alternateName ? { alternateName } : {}),
		url,
	}
}

/** WonderMoney, as the creator of the tables it compiles itself. */
const WONDERMONEY = {
	"@type": "Organization",
	"@id": "https://wonder.money/#organization",
	name: "WonderMoney",
	url: "https://wonder.money",
}

export interface DatasetSource {
	/** The date the page gives for its data, YYYY-MM-DD. */
	readonly dateModified: string
	/** Who produced the figures, as the page's source line names them; one entry per named source. */
	readonly creator: Record<string, unknown> | readonly Record<string, unknown>[]
	/** The source the page links, when it links one; one URL per named source. */
	readonly isBasedOn?: string | readonly string[]
	/** ISO 8601 interval of the figures, when the page gives it. */
	readonly temporalCoverage?: string
}

function laterDate(a: string, b: string): string {
	return a > b ? a : b
}

/** The data-snapshot tools, which `loadToolDatasets` describes. */
export const DATASET_TOOL_ROUTE_IDS = [
	"toolFuelPrices",
	"toolElectricityTariffComparison",
	"toolTermDepositOffers",
	"toolFreeBankAccounts",
	"toolEuribor",
	"toolGoldPrice",
	"toolSavingsCertificates",
	"toolPprComparison",
	"toolDepositRateIndex",
	"toolElectricityIndex",
	"toolBrokerFees",
	"toolRemuneratedAccounts",
	"toolFinancialInsurance",
	"toolSp500History",
	"toolWithholdingTables",
] as const satisfies readonly ToolRouteId[]

export type DatasetToolRouteId = (typeof DATASET_TOOL_ROUTE_IDS)[number]

let datasets: Promise<Record<DatasetToolRouteId, DatasetSource>> | undefined

/**
 * The data-snapshot tools: each page shows dated figures from one source, so it also describes
 * them as a Dataset. Licences are left out: none of these sources states one on the page.
 */
export function loadToolDatasets(): Promise<Record<DatasetToolRouteId, DatasetSource>> {
	datasets ??= buildToolDatasets()
	return datasets
}

async function buildToolDatasets(): Promise<Record<DatasetToolRouteId, DatasetSource>> {
	const { ELECTRICITY_OFFERS_SOURCE } = await import("./calculators/data/electricityOffers")

	return {
		toolFuelPrices: {
			// The national averages and the cheapest stations; the page shows both dates.
			dateModified: laterDate(FUEL_PRICES_SOURCE.asOf, FUEL_STATIONS_SOURCE.asOf),
			creator: source("Direção-Geral de Energia e Geologia", "https://www.dgeg.gov.pt", "DGEG"),
			isBasedOn: FUEL_PRICES_SOURCE.url,
			temporalCoverage: `${FUEL_PRICES_SOURCE.firstDate}/${FUEL_PRICES_SOURCE.asOf}`,
		},
		toolElectricityTariffComparison: {
			dateModified: ELECTRICITY_OFFERS_SOURCE.exportedOn,
			creator: source("Entidade Reguladora dos Serviços Energéticos", "https://www.erse.pt", "ERSE"),
			isBasedOn: ELECTRICITY_OFFERS_SOURCE.url,
		},
		toolTermDepositOffers: {
			// "Conditions compiled by WonderMoney from the banks' published offers".
			dateModified: TERM_DEPOSIT_OFFERS_AS_OF,
			creator: WONDERMONEY,
		},
		toolFreeBankAccounts: {
			dateModified: BANK_ACCOUNTS_SOURCE.asOf,
			creator: WONDERMONEY,
		},
		toolEuribor: {
			dateModified: EURIBOR_SOURCE.fetchedOn,
			creator: source("Banco de Portugal", "https://www.bportugal.pt"),
			isBasedOn: EURIBOR_SOURCE.url,
			temporalCoverage: `${EURIBOR_SOURCE.firstMonth}/${EURIBOR_SOURCE.lastMonth}`,
		},

		toolGoldPrice: {
			// "Dados a {date}. A cópia desta página foi criada a {fetched}": the price of the day.
			dateModified: GOLD_PRICE_SOURCE.asOf,
			creator: [
				source("Narodowy Bank Polski", "https://nbp.pl", "NBP"),
				source("European Central Bank", "https://www.ecb.europa.eu", "ECB"),
			],
			isBasedOn: [GOLD_PRICE_SOURCE.url, GOLD_PRICE_SOURCE.fxUrl],
		},
		toolSavingsCertificates: {
			// The guide's "Ficha técnica da Série F no sítio do IGCP (consultada a {date})".
			dateModified: SAVINGS_CERTIFICATES_BASE_RATE.fetchedOn,
			creator: source("Instituto de Gestão da Tesouraria e da Dívida Pública", "https://www.igcp.pt", "IGCP"),
			isBasedOn: SAVINGS_CERTIFICATES_BASE_RATE.source,
			// The base rate the calculator starts at is the one IGCP fixed for this month.
			temporalCoverage: SAVINGS_CERTIFICATES_BASE_RATE.month,
		},
		toolPprComparison: {
			// "a lista da CMVM, lida a {date}" and "a plataforma da ASF ... lidos a {date}": the
			// later of the two days read.
			dateModified: laterDate(PPR_FUNDS_SOURCE.fetchedOn, PPR_INSURANCE_SOURCE.fetchedOn),
			creator: [
				source("Comissão do Mercado de Valores Mobiliários", "https://www.cmvm.pt", "CMVM"),
				source(
					"Autoridade de Supervisão de Seguros e Fundos de Pensões",
					"https://www.asf.com.pt",
					"ASF",
				),
			],
			isBasedOn: [PPR_FUNDS_SOURCE.url, PPR_INSURANCE_SOURCE.url],
		},
		toolDepositRateIndex: {
			// "o último mês publicado quando os dados foram obtidos, em {retrieved}".
			dateModified: DEPOSIT_RATES_SOURCE.retrievedOn,
			creator: [
				source("Banco de Portugal", "https://www.bportugal.pt"),
				source("European Central Bank", "https://www.ecb.europa.eu", "ECB"),
			],
			isBasedOn: DEPOSIT_RATES_SOURCE.url,
			// "de {first} a {last}", the months the page's history covers.
			temporalCoverage: `${DEPOSIT_RATES_SOURCE.firstMonth}/${DEPOSIT_RATES_SOURCE.lastMonth}`,
		},
		toolElectricityIndex: {
			// The later of the day the ERSE documents were read and the day the Eurostat copy was
			// generated: both are printed, the tariffs in "lidas nos documentos da ERSE a {date}".
			dateModified: laterDate(ERSE_TARIFFS.checkedOn, ELECTRICITY_PRICES_SOURCE.fetchedOn),
			creator: [
				source("Entidade Reguladora dos Serviços Energéticos", "https://www.erse.pt", "ERSE"),
				source("Eurostat", "https://ec.europa.eu/eurostat"),
			],
			isBasedOn: [ERSE_TARIFFS.sources.tariffs.url, ELECTRICITY_PRICES_SOURCE.url],
			// "de {firstPeriod} a {lastPeriod}", the half-years the price index covers.
			temporalCoverage: `${ELECTRICITY_PRICES_SOURCE.firstPeriod}/${ELECTRICITY_PRICES_SOURCE.lastPeriod}`,
		},
		toolBrokerFees: {
			// "Comissões verificadas a {date}": the day the whole table was last read in the
			// brokers' own price lists.
			dateModified: BROKER_FEES_REVIEWED,
			creator: WONDERMONEY,
		},
		toolRemuneratedAccounts: {
			// The later of the table's as-of date and the projection terms' review date.
			dateModified: laterDate(REMUNERATED_ACCOUNTS_AS_OF, ACCOUNT_CONTRIBUTION_REVIEWED),
			creator: WONDERMONEY,
		},
		toolFinancialInsurance: {
			// "Condições compiladas a {date}": the day the owner's table was transcribed.
			dateModified: FINANCIAL_INSURANCE_SOURCE.asOf,
			creator: WONDERMONEY,
		},
		toolSp500History: {
			// "descarregados em {date}": Damodaran's returns and Shiller's consumer prices.
			dateModified: laterDate(
				SP500_HISTORY_SOURCE.returns.downloadedOn,
				SP500_HISTORY_SOURCE.inflation.downloadedOn,
			),
			creator: [
				{ "@type": "Person", name: "Aswath Damodaran" },
				{ "@type": "Person", name: "Robert J. Shiller" },
			],
			isBasedOn: [SP500_HISTORY_SOURCE.returns.url, SP500_HISTORY_SOURCE.inflation.url],
			// The years the calculator offers, first to last.
			temporalCoverage: `${SP500_HISTORY_SOURCE.firstYear}/${SP500_HISTORY_SOURCE.lastYear}`,
		},
		toolWithholdingTables: {
			// "Tabelas revistas a {date} face aos anexos publicados", the guide's review line.
			dateModified: WITHHOLDING_TABLES_REVIEWED,
			creator: source("Autoridade Tributária e Aduaneira", WITHHOLDING_TABLES_URL, "Portal das Finanças"),
			isBasedOn: WITHHOLDING_TABLES_URL,
		},
	}
}

/**
 * The sitemap's `lastmod` of a page: the data date of a data-snapshot tool page, in any locale,
 * from the table `loadToolDatasets` gave. Other pages carry none rather than a build date that
 * would change every deploy.
 */
export function toolDataLastmod(
	pathname: string,
	sources: Record<DatasetToolRouteId, DatasetSource>,
): string | undefined {
	const normalized = pathname.replace(/\/+$/, "")
	for (const routeId of DATASET_TOOL_ROUTE_IDS) {
		for (const locale of SUPPORTED_LANGS) {
			if (toLocalizedPath(routeId, locale) === normalized) return sources[routeId].dateModified
		}
	}
	return undefined
}
