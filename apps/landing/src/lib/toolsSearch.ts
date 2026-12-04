import type { SearchableItem } from "./contentSearch";
import type { Lang } from "./i18nLocale";
import { TOOLS_CATALOG, buildToolsHub, toolAnalyticsName } from "./toolsCatalog";
import type { Translate } from "./translations";

export type ToolCatalogKey = (typeof TOOLS_CATALOG)[number]["key"];

export interface ToolSearchAliases {
	/** Official acronyms and well-known Portuguese/international names searched across locales. */
	readonly shared?: readonly string[];
	/** Localized familiar names, everyday phrases and synonyms per locale. */
	readonly byLocale: Record<Lang, readonly string[]>;
}

const COMPARATOR_KEYWORDS: Record<Lang, readonly string[]> = {
	pt: ["comparador", "comparar ofertas"],
	en: ["comparator", "compare offers"],
	es: ["comparador", "comparar ofertas"],
	fr: ["comparateur", "comparer les offres"],
	de: ["Vergleichsrechner", "Vergleich", "Angebote vergleichen"],
	it: ["comparatore", "confronta offerte"],
};

/**
 * Familiar names, acronyms and everyday search terms for every tool on the landing tools hub.
 * Kept server-side (imported by `ToolsHubPage.astro`, never by client islands) so each page only
 * ships its own locale's search items.
 */
export const TOOL_SEARCH_ALIASES: Record<ToolCatalogKey, ToolSearchAliases> = {
	recibosVerdes: {
		shared: ["recibos verdes", "Segurança Social", "IAS"],
		byLocale: {
			pt: ["contribuições", "trabalhador independente", "reserva mensal"],
			en: ["freelance contributions", "self-employed social security", "monthly reserve"],
			es: ["cotizaciones autónomos", "seguridad social portuguesa", "reserva mensual"],
			fr: ["cotisations indépendants", "sécurité sociale portugaise", "réserve mensuelle"],
			de: ["Sozialbeiträge Selbstständige", "portugiesische Sozialversicherung", "monatliche Rücklage"],
			it: ["contributi autonomi", "previdenza portoghese", "riserva mensile"],
		},
	},
	// Budget and save
	householdBudget: {
		shared: ["50/30/20"],
		byLocale: {
			pt: ["orçamento mensal", "despesas mensais", "rendimentos e despesas", "gestão de despesas"],
			en: ["monthly budget", "expenses", "cash flow", "income and spending"],
			es: ["presupuesto mensual", "gastos mensuales", "ingresos y gastos"],
			fr: ["budget mensuel", "dépenses mensuelles", "revenus et dépenses"],
			de: ["Haushaltsbuch", "Monatsbudget", "Einnahmen und Ausgaben"],
			it: ["bilancio familiare", "spese mensili", "entrate e uscite"],
		},
	},
	savingsRate: {
		byLocale: {
			pt: ["quanto poupar", "percentagem de poupança", "poupança mensal"],
			en: ["how much to save", "saving percentage", "monthly savings"],
			es: ["cuánto ahorrar", "porcentaje de ahorro", "ahorro mensual"],
			fr: ["taux d'épargne", "combien épargner", "épargne mensuelle"],
			de: ["Sparrate", "wie viel sparen", "monatliches Sparen"],
			it: ["quanto risparmiare", "percentuale di risparmio", "risparmio mensile"],
		},
	},
	emergencyFund: {
		byLocale: {
			pt: ["reserva de emergência", "almofada financeira", "despesas essenciais"],
			en: ["rainy day fund", "emergency savings", "cash cushion"],
			es: ["colchón financiero", "reserva de emergencia", "fondo imprevistos"],
			fr: ["épargne de précaution", "matelas de sécurité", "fonds d'urgence"],
			de: ["Notgroschen", "Rücklage", "finanzielles Polster"],
			it: ["fondo di emergenza", "cuscinetto finanziario", "riserva emergenze"],
		},
	},
	savingsGoal: {
		byLocale: {
			pt: ["meta de poupança", "juntar dinheiro", "plano de poupança"],
			en: ["saving target", "reach a goal", "savings plan"],
			es: ["meta de ahorro", "plan de ahorro", "objetivo financiero"],
			fr: ["objectif d'épargne", "plan d'épargne", "mettre de côté"],
			de: ["Sparziel", "Sparplan", "Ansparen"],
			it: ["obiettivo di risparmio", "piano di risparmio", "mettere da parte"],
		},
	},
	inflation: {
		shared: ["IPC", "CPI", "INE"],
		byLocale: {
			pt: ["poder de compra", "subida de preços", "desvalorização do dinheiro"],
			en: ["purchasing power", "cost of living", "price index"],
			es: ["poder adquisitivo", "subida de precios", "índice de precios"],
			fr: ["pouvoir d'achat", "hausse des prix", "indice des prix"],
			de: ["Kaufkraft", "Preissteigerung", "Verbraucherpreisindex"],
			it: ["potere d'acquisto", "aumento dei prezzi", "indice dei prezzi"],
		},
	},
	netSalary: {
		shared: ["IRS Jovem", "IRS"],
		byLocale: {
			pt: ["ordenado líquido", "salário bruto para líquido", "subsídio de alimentação", "duodécimos", "Segurança Social"],
			en: ["take-home pay", "gross to net", "meal allowance", "twelfths", "social security"],
			es: ["sueldo neto", "bruto a neto", "nómina Portugal", "subsidio de alimentación"],
			fr: ["salaire net", "brut en net", "fiche de paie Portugal", "panier repas"],
			de: ["Nettolohn", "Brutto Netto", "Gehaltsrechner Portugal", "Essenszuschuss"],
			it: ["stipendio netto", "lordo a netto", "busta paga Portogallo", "buoni pasto"],
		},
	},
	christmasAllowance: {
		shared: ["duodécimos"],
		byLocale: {
			pt: ["13º mês", "décimo terceiro mês", "subsídio Natal"],
			en: ["13th month", "twelfths", "year-end bonus Portugal"],
			es: ["paga extra Navidad", "decimotercer mes", "duodécimos"],
			fr: ["13e mois", "prime de Noël Portugal"],
			de: ["Weihnachtsgeld", "13. Monatsgehalt"],
			it: ["tredicesima", "mensilità aggiuntiva Natale"],
		},
	},
	holidayAllowance: {
		shared: ["duodécimos"],
		byLocale: {
			pt: ["14º mês", "décimo quarto mês", "subsídio férias"],
			en: ["14th month", "vacation pay", "twelfths"],
			es: ["paga extra verano", "vacaciones Portugal", "decimocuarto mes"],
			fr: ["14e mois", "prime de vacances Portugal"],
			de: ["Urlaubsgeld", "14. Monatsgehalt"],
			it: ["quattordicesima", "indennità ferie Portogallo"],
		},
	},
	withholdingTables: {
		shared: ["IRS Jovem", "IRS"],
		byLocale: {
			pt: ["retenção na fonte", "escalões de IRS", "taxas de IRS", "tabelas IRS"],
			en: ["tax brackets Portugal", "PAYE tables", "income tax rates"],
			es: ["tablas de retención", "tramos IRS", "IRPF Portugal"],
			fr: ["barème de retenue à la source", "tranches IRS", "impôt sur le revenu Portugal"],
			de: ["Quellensteuertabellen", "Steuerklassen Portugal", "Lohnsteuer"],
			it: ["tabelle ritenuta d'acconto", "scaglioni IRS", "aliquote Portogallo"],
		},
	},
	irsAnnual: {
		shared: ["IRS Jovem", "IRS", "recibos verdes"],
		byLocale: {
			pt: ["declaração de IRS", "reembolso de IRS", "trabalhador independente", "categoria B", "deduções à coleta", "englobamento"],
			en: ["annual tax return Portugal", "tax refund", "self-employed", "freelancer tax", "tax deductions"],
			es: ["declaración de la renta Portugal", "devolución IRS", "autónomos", "deducciones fiscales"],
			fr: ["déclaration d'impôts Portugal", "remboursement IRS", "indépendant", "déductions fiscales"],
			de: ["Steuererklärung Portugal", "Steuerrückerstattung", "Selbstständige", "Einkommensteuer"],
			it: ["dichiarazione dei redditi Portogallo", "rimborso IRS", "lavoratore autonomo", "detrazioni fiscali"],
		},
	},
	vatExemption: {
		shared: ["IVA", "VAT", "artigo 53", "recibos verdes"],
		byLocale: {
			pt: ["isenção de IVA", "regime de isenção", "15 000 euros", "trabalhador independente", "volume de negócios"],
			en: ["VAT exemption", "small business VAT", "self-employed", "freelancer VAT", "turnover threshold"],
			es: ["exención de IVA", "autónomos", "umbral de facturación", "régimen de franquicia"],
			fr: ["franchise de TVA", "exonération de TVA", "indépendant", "seuil de chiffre d'affaires"],
			de: ["Mehrwertsteuerbefreiung", "Kleinunternehmerregelung", "Selbstständige", "Umsatzgrenze"],
			it: ["esenzione IVA", "franchigia IVA", "lavoratore autonomo", "soglia di fatturato"],
		},
	},
	categoryBRegime: {
		shared: ["categoria B", "recibos verdes", "regime simplificado", "contabilidade organizada"],
		byLocale: {
			pt: ["regime simplificado ou contabilidade organizada", "coeficiente 0,75", "regra dos 15%", "trabalhador independente", "contabilista certificado"],
			en: ["simplified regime", "organised accounting", "self-employed tax regime", "freelancer accounting", "15% rule"],
			es: ["régimen simplificado", "contabilidad organizada", "autónomos", "regla del 15 %"],
			fr: ["régime simplifié", "comptabilité organisée", "indépendant", "règle des 15 %"],
			de: ["vereinfachte Regelung", "Buchführung", "Selbstständige", "15-%-Regel"],
			it: ["regime semplificato", "contabilità organizzata", "lavoratore autonomo", "regola del 15%"],
		},
	},
	unemploymentBenefit: {
		shared: ["IAS", "Segurança Social"],
		byLocale: {
			pt: ["desemprego", "desempregado", "subsídio social de desemprego"],
			en: ["jobless benefit", "unemployment pay Portugal", "social security"],
			es: ["paro Portugal", "prestación por desempleo"],
			fr: ["allocation chômage Portugal", "indemnité chômage"],
			de: ["Arbeitslosengeld Portugal", "Arbeitslosigkeit"],
			it: ["indennità di disoccupazione Portogallo", "NASpI Portogallo"],
		},
	},
	sickPay: {
		shared: ["Segurança Social"],
		byLocale: {
			pt: ["baixa médica", "incapacidade temporária", "CIT", "doença"],
			en: ["medical leave", "sick leave pay", "baixa médica"],
			es: ["baja médica Portugal", "incapacidad temporal"],
			fr: ["arrêt maladie Portugal", "indemnités journalières"],
			de: ["Krankengeld Portugal", "Krankschreibung"],
			it: ["indennità di malattia Portogallo", "congedo per malattia"],
		},
	},
	parentalLeave: {
		shared: ["Segurança Social"],
		byLocale: {
			pt: ["subsídio parental", "licença de maternidade", "licença de paternidade", "nascimento"],
			en: ["maternity leave", "paternity leave", "parental benefit"],
			es: ["baja de maternidad", "baja de paternidad", "permiso parental"],
			fr: ["congé maternité", "congé paternité", "congé parental"],
			de: ["Elternzeit", "Elterngeld", "Mutterschutz"],
			it: ["congedo di maternità", "congedo di paternità", "congedo parentale"],
		},
	},
	dismissalCompensation: {
		byLocale: {
			pt: ["indemnização por despedimento", "caducidade", "rescisão de contrato", "contrato a termo"],
			en: ["severance pay", "redundancy pay", "termination payout", "fixed-term contract"],
			es: ["indemnización por despido", "finiquito Portugal", "contrato temporal"],
			fr: ["indemnité de licenciement", "rupture de contrat", "fin de CDD"],
			de: ["Abfindung", "Kündigung Portugal", "befristeter Vertrag"],
			it: ["indennità di licenziamento", "TFR Portogallo", "fine contratto"],
		},
	},
	familyAllowance: {
		shared: ["IAS", "Segurança Social"],
		byLocale: {
			pt: ["abono", "escalões do abono", "abono pré-natal", "apoio filhos"],
			en: ["child benefit Portugal", "abono de família", "children allowance"],
			es: ["prestación familiar", "ayuda por hijo Portugal"],
			fr: ["allocations familiales Portugal", "aide enfants"],
			de: ["Kindergeld Portugal", "Familienbeihilfe"],
			it: ["assegno familiare Portogallo", "assegno unico figli"],
		},
	},
	electricityIndex: {
		shared: ["ERSE", "kWh"],
		byLocale: {
			pt: ["fatura da luz", "tarifa regulada", "preço da eletricidade", "energia"],
			en: ["electricity bill", "regulated tariff", "power price Portugal"],
			es: ["factura de la luz", "tarifa regulada", "precio electricidad"],
			fr: ["facture d'électricité", "tarif réglementé", "prix kWh"],
			de: ["Stromrechnung", "Strompreis Portugal", "regulierter Tarif"],
			it: ["bolletta luce", "tariffa regolata", "prezzo elettricità"],
		},
	},
	electricityTariffComparison: {
		shared: ["ERSE", "OMIE", "kWh"],
		byLocale: {
			pt: ["tarifa indexada", "tarifa bi-horária", "mercado livre", "fornecedores de luz", "fatura de eletricidade", "potência contratada"],
			en: ["indexed tariff", "time-of-use", "electricity suppliers", "switch energy provider", "power plan"],
			es: ["tarifa indexada", "compañías de luz Portugal", "tarifa eléctrica"],
			fr: ["tarif indexé", "fournisseurs d'électricité Portugal", "offre électricité"],
			de: ["Stromvergleich Portugal", "Stromanbieter", "indexierter Tarif"],
			it: ["tariffe elettriche Portogallo", "fornitori luce", "tariffa indicizzata"],
		},
	},
	fuelPrices: {
		shared: ["DGEG", "GPL"],
		byLocale: {
			pt: ["gasolina", "gasóleo", "diesel", "postos mais baratos", "bombas de gasolina"],
			en: ["petrol", "gasoline", "diesel", "LPG", "cheapest petrol stations"],
			es: ["gasolina", "diésel", "gasóleo", "gasolineras más baratas"],
			fr: ["essence", "gazole", "diesel", "stations-service moins chères"],
			de: ["Benzin", "Diesel", "Autogas", "günstigste Tankstellen"],
			it: ["benzina", "diesel", "gasolio", "distributori più economici"],
		},
	},
	applianceCost: {
		shared: ["kWh", "W"],
		byLocale: {
			pt: ["consumo de eletrodomésticos", "custo de eletricidade", "etiqueta energética", "quanto gasta um aquecedor", "gasto de luz"],
			en: ["appliance energy cost", "electricity cost", "energy label", "running cost", "how much does a heater cost to run"],
			es: ["consumo de electrodomésticos", "coste de la luz", "etiqueta energética"],
			fr: ["consommation électroménager", "coût de l'électricité", "étiquette énergie"],
			de: ["Stromverbrauch Haushaltsgeräte", "Stromkosten", "Energielabel"],
			it: ["consumo elettrodomestici", "costo dell'elettricità", "etichetta energetica"],
		},
	},
	tripCost: {
		shared: ["Via Verde", "km"],
		byLocale: {
			pt: ["custo da viagem", "dividir gasolina", "portagens", "boleia", "custo por pessoa", "viagem de carro"],
			en: ["trip cost", "road trip cost", "split fuel cost", "tolls", "carpool cost", "cost per person"],
			es: ["coste del viaje", "dividir gasolina", "peajes", "coste por persona"],
			fr: ["coût du trajet", "partager les frais d'essence", "péages", "covoiturage"],
			de: ["Fahrtkosten", "Spritkosten teilen", "Maut", "Kosten pro Person"],
			it: ["costo del viaggio", "dividere la benzina", "pedaggi", "costo a persona"],
		},
	},
	freeBankAccounts: {
		byLocale: {
			pt: ["conta à ordem gratuita", "sem comissões", "manutenção de conta", "banco sem custos", "serviços mínimos bancários"],
			en: ["no-fee current account", "zero-fee bank account", "free checking account"],
			es: ["cuenta corriente gratis", "sin comisiones", "bancos gratis Portugal"],
			fr: ["compte courant gratuit", "sans frais bancaires", "banque gratuite"],
			de: ["kostenloses Girokonto", "ohne Kontoführungsgebühren", "Bankkonto Portugal"],
			it: ["conto corrente gratuito", "senza commissioni", "banca a zero spese"],
		},
	},
	childcare: {
		shared: ["Creche Feliz"],
		byLocale: {
			pt: ["creche gratuita", "infantário", "berçário", "IPSS", "apoio creche"],
			en: ["nursery cost", "daycare", "free creche Portugal"],
			es: ["guardería Portugal", "escuela infantil", "creche gratuita"],
			fr: ["crèche Portugal", "frais de garde", "crèche gratuite"],
			de: ["Kita Kosten Portugal", "Kinderbetreuung", "Kinderkrippe"],
			it: ["asilo nido Portogallo", "retta nido", "nido gratuito"],
		},
	},

	// Borrow and buy a home
	mortgage: {
		shared: ["TAEG", "MTIC", "TAN"],
		byLocale: {
			pt: ["empréstimo casa", "prestação da casa", "hipoteca", "crédito à habitação"],
			en: ["home loan", "APR", "monthly mortgage payment", "fixed-rate mortgage"],
			es: ["hipoteca", "préstamo vivienda", "TAE", "cuota hipotecaria"],
			fr: ["prêt immobilier", "crédit immobilier", "mensualité prêt"],
			de: ["Hypothek", "Baufinanzierung", "Immobilienkredit", "Effektivzins"],
			it: ["mutuo casa", "rata mutuo", "finanziamento casa"],
		},
	},
	debtToIncome: {
		shared: ["DSTI", "DTI"],
		byLocale: {
			pt: ["endividamento", "Banco de Portugal", "prestações mensais", "limite de crédito"],
			en: ["debt ratio", "affordability", "monthly debt burden"],
			es: ["tasa de esfuerzo", "ratio de endeudamiento", "capacidad de pago"],
			fr: ["taux d'endettement", "capacité de remboursement"],
			de: ["Schuldenquote", "Belastungsquote", "Kreditbelastung"],
			it: ["rapporto rata reddito", "tasso di indebitamento"],
		},
	},
	borrowingCapacity: {
		shared: ["LTV", "DSTI"],
		byLocale: {
			pt: ["capacidade de endividamento", "valor máximo da casa", "entrada inicial", "quanto posso gastar na casa"],
			en: ["how much can I borrow", "maximum mortgage", "down payment", "home affordability"],
			es: ["cuánto puedo pedir prestado", "capacidad de endeudamiento", "hipoteca máxima"],
			fr: ["capacité d'emprunt", "combien emprunter", "apport personnel"],
			de: ["Kreditrahmen", "wie viel Haus kann man sich leisten", "Eigenkapital"],
			it: ["capacità di indebitamento", "quanto mutuo posso chiedere", "anticipo casa"],
		},
	},
	earlyRepayment: {
		shared: ["TAN"],
		byLocale: {
			pt: ["abater crédito", "amortizar empréstimo", "comissão de amortização", "reduzir prazo"],
			en: ["mortgage overpayment", "lump sum repayment", "pay off loan early"],
			es: ["amortización anticipada", "cancelación parcial hipoteca", "reducir cuota"],
			fr: ["remboursement anticipé", "soldes de prêt", "réduire la durée"],
			de: ["Sondertilgung", "vorzeitige Rückzahlung", "Kredit ablösen"],
			it: ["estinzione anticipata", "rimborso anticipato mutuo", "ridurre rata"],
		},
	},
	mortgageTransfer: {
		shared: ["TAN"],
		byLocale: {
			pt: ["mudar crédito de banco", "renegociar crédito habitação", "refinanciamento"],
			en: ["remortgage", "refinance mortgage", "switch lender"],
			es: ["subrogación hipoteca", "cambiar hipoteca de banco", "refinanciar"],
			fr: ["rachat de crédit immobilier", "renégocier son prêt"],
			de: ["Umschuldung", "Anschlussfinanzierung", "Kredit wechseln"],
			it: ["surroga mutuo", "cambiare banca mutuo", "rinegoziare mutuo"],
		},
	},
	buyVsRent: {
		byLocale: {
			pt: ["alugar vs comprar", "arrendamento ou compra", "casa própria"],
			en: ["rent or buy", "homeownership vs renting"],
			es: ["comprar o alquilar", "vivienda en propiedad o alquiler"],
			fr: ["acheter ou louer", "location ou achat immobilier"],
			de: ["Kaufen oder Mieten", "Eigenheim vs Miete"],
			it: ["comprare o affittare", "acquisto casa o affitto"],
		},
	},
	rateRevision: {
		shared: ["Euribor", "spread"],
		byLocale: {
			pt: ["atualização da Euribor", "taxa variável", "indexante", "subida da prestação"],
			en: ["variable rate reset", "mortgage rate change", "adjustable rate"],
			es: ["revisión de hipoteca", "revisión Euribor", "tipo variable"],
			fr: ["révision de taux", "taux variable", "hausse des mensualités"],
			de: ["Zinsanpassung", "variabler Zinssatz", "Zinsänderung"],
			it: ["revisione tasso mutuo", "tasso variabile", "aggiornamento rata"],
		},
	},
	euribor: {
		shared: ["Euribor", "spread"],
		byLocale: {
			pt: ["Euribor 3 meses", "Euribor 6 meses", "Euribor 12 meses", "média mensal Euribor"],
			en: ["Euribor 3m", "Euribor 6m", "Euribor 12m", "Euribor history"],
			es: ["Euribor hoy", "media mensual Euribor", "Euribor 12 meses"],
			fr: ["taux Euribor", "historique Euribor", "Euribor 12 mois"],
			de: ["Euribor aktuell", "Euribor Verlauf", "Euribor 12 Monate"],
			it: ["Euribor oggi", "storico Euribor", "Euribor 12 mesi"],
		},
	},
	electricVsFuel: {
		byLocale: {
			pt: ["carro elétrico", "carregamento em casa", "custo por quilómetro", "elétrico ou gasolina"],
			en: ["electric vehicle", "home charging", "charging losses", "EV versus petrol"],
			es: ["coche eléctrico", "carga doméstica", "eléctrico o gasolina"],
			fr: ["voiture électrique", "recharge à domicile", "électrique ou essence"],
			de: ["Elektroauto", "Ladeverluste", "zu Hause laden", "Strom oder Benzin"],
			it: ["auto elettrica", "ricarica domestica", "elettrica o benzina"],
		},
	},
	carLoan: {
		shared: ["TAEG", "MTIC", "TAN"],
		byLocale: {
			pt: ["financiamento carro", "empréstimo carro", "prestação automóvel"],
			en: ["auto loan", "car finance", "APR", "vehicle loan"],
			es: ["préstamo coche", "financiación automóvil", "TAE"],
			fr: ["crédit auto", "prêt voiture", "financement véhicule"],
			de: ["Autokredit", "Autofinanzierung", "Effektivzins"],
			it: ["finanziamento auto", "prestito auto"],
		},
	},
	propertyTax: {
		shared: ["IMI", "VPT"],
		byLocale: {
			pt: ["imposto municipal sobre imóveis", "valor patrimonial tributário", "IMI familiar", "isenção IMI"],
			en: ["Portuguese property tax", "municipal housing tax", "VPT"],
			es: ["impuesto sobre bienes inmuebles Portugal", "IBI Portugal"],
			fr: ["taxe foncière Portugal", "impôt immobilier Portugal"],
			de: ["Grundsteuer Portugal", "Immobiliensteuer Portugal"],
			it: ["IMU Portogallo", "tassa sulla casa Portogallo"],
		},
	},
	purchaseTaxes: {
		shared: ["IMT", "LTV"],
		byLocale: {
			pt: ["Imposto do Selo", "escritura", "custos de compra de casa", "IMT Jovem", "entrada casa"],
			en: ["stamp duty", "closing costs Portugal", "property transfer tax", "cash at signing"],
			es: ["impuestos compra vivienda Portugal", "escritura", "impuesto de timbre"],
			fr: ["frais de notaire Portugal", "droits de mutation", "droit de timbre"],
			de: ["Kaufnebenkosten Portugal", "Grunderwerbsteuer Portugal", "Stempelsteuer"],
			it: ["imposte acquisto casa Portogallo", "rogito", "imposta di bollo"],
		},
	},
	youthMortgage: {
		shared: ["IMT", "LTV", "TAN"],
		byLocale: {
			pt: ["garantia pública", "isenção IMT", "IMT Jovem", "financiamento a 100%", "até 35 anos"],
			en: ["public guarantee mortgage", "100% financing Portugal", "IMT exemption", "under 35 mortgage"],
			es: ["hipoteca joven Portugal", "aval estatal", "exención IMT"],
			fr: ["prêt immobilier jeune Portugal", "garantie publique", "exonération IMT"],
			de: ["Jugendhypothek Portugal", "staatliche Bürgschaft", "100 Prozent Finanzierung"],
			it: ["mutuo giovani Portogallo", "garanzia pubblica", "esenzione IMT"],
		},
	},
	vehicleTax: {
		shared: ["IUC"],
		byLocale: {
			pt: ["imposto único de circulação", "selo do carro", "imposto automóvel"],
			en: ["road tax Portugal", "car tax Portugal", "annual vehicle tax"],
			es: ["impuesto de circulación Portugal", "impuesto coche Portugal"],
			fr: ["taxe automobile Portugal", "vignette voiture Portugal"],
			de: ["Kfz-Steuer Portugal", "Autosteuer Portugal"],
			it: ["bollo auto Portogallo", "tassa automobilistica Portogallo"],
		},
	},
	isv: {
		shared: ["ISV", "DAV"],
		byLocale: {
			pt: ["imposto sobre veículos", "importar carro", "carro importado", "legalização automóvel", "ISV usados"],
			en: ["car import tax Portugal", "vehicle registration tax", "import a car to Portugal"],
			es: ["impuesto de matriculación Portugal", "importar coche a Portugal"],
			fr: ["taxe d'immatriculation Portugal", "importer une voiture au Portugal"],
			de: ["Zulassungssteuer Portugal", "Auto nach Portugal einführen"],
			it: ["tassa di immatricolazione Portogallo", "importare auto in Portogallo"],
		},
	},
	propertyCapitalGains: {
		shared: ["IRS"],
		byLocale: {
			pt: ["mais-valias imobiliárias", "venda de casa", "reinvestimento", "habitação própria permanente", "HPP"],
			en: ["selling a house tax", "real estate capital gains", "reinvestment exclusion"],
			es: ["plusvalía venta vivienda", "ganancias patrimoniales inmueble", "reinversión"],
			fr: ["plus-value immobilière Portugal", "vente maison impôt", "réinvestissement"],
			de: ["Immobilienverkauf Steuer", "Veräußerungsgewinn Immobilie", "Reinvestition"],
			it: ["plusvalenza vendita casa", "tasse vendita immobile", "reinvestimento"],
		},
	},
	personalLoan: {
		shared: ["TAEG", "MTIC", "TAN"],
		byLocale: {
			pt: ["empréstimo pessoal", "crédito ao consumo", "prestação mensal crédito"],
			en: ["APR", "consumer loan", "unsecured loan", "total credit cost"],
			es: ["préstamo personal", "crédito al consumo", "TAE"],
			fr: ["prêt personnel", "crédit à la consommation"],
			de: ["Privatkredit", "Ratenkredit", "Effektivzins", "Konsumentenkredit"],
			it: ["prestito personale", "credito al consumo"],
		},
	},
	rentUpdate: {
		shared: ["INE"],
		byLocale: {
			pt: ["coeficiente de atualização", "aumento da renda", "senhorio", "inquilino", "contrato de arrendamento"],
			en: ["rent increase Portugal", "annual rent coefficient", "landlord tenant"],
			es: ["subida del alquiler Portugal", "actualización renta"],
			fr: ["révision de loyer Portugal", "hausse du loyer"],
			de: ["Mieterhöhung Portugal", "Mietanpassung"],
			it: ["aggiornamento affitto Portogallo", "aumento canone"],
		},
	},
	porta65: {
		shared: ["Porta 65", "Porta65", "recibos verdes"],
		byLocale: {
			pt: ["apoio à renda", "arrendamento jovem", "IHRU", "subsídio de renda"],
			en: ["youth rent subsidy Portugal", "rent support", "IHRU"],
			es: ["ayuda al alquiler joven Portugal", "subvención alquiler"],
			fr: ["aide au loyer jeune Portugal", "subvention loyer"],
			de: ["Mietzuschuss Portugal", "Wohngeld Jugendliche Portugal"],
			it: ["bonus affitto giovani Portogallo", "contributo affitto"],
		},
	},

	// Invest and grow
	compoundInterest: {
		byLocale: {
			pt: ["capitalização", "efeito bola de neve", "juro composto", "crescimento do investimento"],
			en: ["compounding", "snowball effect", "savings growth"],
			es: ["interés compuesto", "capitalización", "crecimiento ahorros"],
			fr: ["intérêts composés", "capitalisation", "croissance épargne"],
			de: ["Zinseszins", "Zinseszinsrechner", "Vermögensaufbau"],
			it: ["interesse composto", "capitalizzazione", "crescita investimenti"],
		},
	},
	investmentReturn: {
		shared: ["ETF", "DCA", "CAGR"],
		byLocale: {
			pt: ["projeção de índice", "reforços mensais", "rentabilidade", "MSCI World", "fundo de índice"],
			en: ["index fund projection", "monthly contributions", "ROI", "dollar-cost averaging"],
			es: ["rentabilidad inversión", "fondos indexados", "aportaciones mensuales"],
			fr: ["rendement investissement", "versements programmés", "fonds indiciels"],
			de: ["ETF Sparplan", "Rendite berechnen", "Indexfonds"],
			it: ["rendimento investimento", "PAC ETF", "fondi indicizzati"],
		},
	},
	sp500History: {
		shared: ["S&P 500", "SP500", "CAGR"],
		byLocale: {
			pt: ["TCAC", "bolsa americana", "histórico S&P 500", "dividendos"],
			en: ["US stock market history", "historical returns", "dividends reinvested"],
			es: ["bolsa americana", "histórico S&P 500", "dividendos"],
			fr: ["bourse américaine", "historique S&P 500", "dividendes"],
			de: ["US-Aktienmarkt", "historische Rendite S&P 500", "Dividenden"],
			it: ["borsa americana", "storico S&P 500", "dividendi"],
		},
	},
	investorProfile: {
		byLocale: {
			pt: ["tolerância ao risco", "questionário de risco", "perfil conservador moderado agressivo"],
			en: ["risk tolerance", "risk assessment", "investment risk quiz"],
			es: ["tolerancia al riesgo", "test perfil inversor"],
			fr: ["tolérance au risque", "questionnaire risque investisseur"],
			de: ["Risikoprofil", "Risikobereitschaft", "Anlegertyp"],
			it: ["tolleranza al rischio", "profilo di rischio", "questionario investitore"],
		},
	},
	fire: {
		shared: ["FIRE"],
		byLocale: {
			pt: ["regra dos 4%", "independência financeira", "reforma antecipada", "viver de rendimentos"],
			en: ["4% rule", "early retirement", "financial independence", "retire early"],
			es: ["regla del 4%", "independencia financiera", "jubilación anticipada"],
			fr: ["règle des 4\u00a0%", "indépendance financière", "retraite anticipée"],
			de: ["4-Prozent-Regel", "finanzielle Freiheit", "Frührente"],
			it: ["regola del 4%", "indipendenza finanziaria", "pensione anticipata"],
		},
	},
	dividendIncome: {
		shared: ["ETF"],
		byLocale: {
			pt: ["dividendos", "rendimento passivo", "taxa de dividendos", "viver de dividendos", "retenção 28%"],
			en: ["dividend yield", "passive income", "dividend portfolio", "live off dividends"],
			es: ["dividendos", "ingresos pasivos", "rentabilidad por dividendo", "vivir de dividendos"],
			fr: ["dividendes", "revenus passifs", "rendement des dividendes", "vivre des dividendes"],
			de: ["Dividenden", "passives Einkommen", "Dividendenrendite", "von Dividenden leben"],
			it: ["dividendi", "reddito passivo", "rendimento da dividendi", "vivere di dividendi"],
		},
	},
	statePension: {
		shared: ["Segurança Social"],
		byLocale: {
			pt: ["reforma", "idade da reforma", "pensão de velhice", "fator de sustentabilidade"],
			en: ["retirement pension Portugal", "retirement age", "social security pension"],
			es: ["pensión de jubilación Portugal", "edad de jubilación"],
			fr: ["pension de retraite Portugal", "âge de la retraite"],
			de: ["Altersrente Portugal", "Rentenalter", "gesetzliche Rente"],
			it: ["pensione di vecchiaia Portogallo", "età pensionabile"],
		},
	},
	retirementDate: {
		shared: ["Segurança Social", "Portaria"],
		byLocale: {
			pt: ["idade da reforma", "idade legal da reforma", "data da reforma", "idade normal de acesso à pensão"],
			en: ["retirement age Portugal", "retirement date", "state pension age"],
			es: ["edad de jubilación Portugal", "fecha de jubilación"],
			fr: ["âge légal de la retraite Portugal", "date de départ à la retraite"],
			de: ["Renteneintrittsalter Portugal", "Rentenbeginn"],
			it: ["età pensionabile Portogallo", "data della pensione"],
		},
	},
	termDeposit: {
		shared: ["TANB", "TANL"],
		byLocale: {
			pt: ["depósito a prazo", "juros líquidos", "retenção 28%", "taxa de juro depósito"],
			en: ["fixed-term deposit", "CD calculator", "net interest after tax"],
			es: ["depósito a plazo fijo", "intereses netos", "retención"],
			fr: ["compte à terme", "dépôt à terme", "intérêts nets"],
			de: ["Festgeld", "Festgeldrechner", "Zinsen nach Steuern"],
			it: ["conto deposito vincolato", "interessi netti", "ritenuta fiscale"],
		},
	},
	treasuryBonds: {
		shared: ["OT", "IGCP"],
		byLocale: {
			pt: ["obrigações do Tesouro", "cupão", "rentabilidade até ao vencimento"],
			en: ["Portuguese Treasury bonds", "coupon", "yield to maturity"],
			es: ["bonos del Tesoro portugués", "cupón", "rentabilidad a vencimiento"],
			fr: ["obligations du Trésor portugais", "coupon", "rendement à échéance"],
			de: ["portugiesische Staatsanleihen", "Kupon", "Rendite bis Fälligkeit"],
			it: ["titoli di Stato portoghesi", "cedola", "rendimento a scadenza"],
		},
	},
	savingsCertificates: {
		shared: ["Certificados de Aforro", "Série F", "IGCP", "Euribor"],
		byLocale: {
			pt: ["aforro", "CTT", "prémios de permanência", "dívida pública"],
			en: ["Portuguese savings bonds", "Series F", "public debt savings"],
			es: ["certificados de ahorro Portugal", "Serie F"],
			fr: ["certificats d'épargne Portugal", "Série F"],
			de: ["portugiesische Sparbriefe", "Serie F"],
			it: ["certificati di risparmio Portogallo", "Serie F"],
		},
	},
	depositRateIndex: {
		shared: ["TANB", "BCE", "ECB"],
		byLocale: {
			pt: ["taxas médias depósitos", "Banco de Portugal", "juro real depósitos"],
			en: ["average deposit rates", "euro area deposits", "real return"],
			es: ["tipos medios depósitos", "Banco de Portugal", "rentabilidad real"],
			fr: ["taux moyens dépôts", "zone euro", "rendement réel"],
			de: ["Durchschnittszinsen Festgeld", "EZB Einlagenzinsen", "Realzins"],
			it: ["tassi medi depositi", "area euro", "rendimento reale"],
		},
	},
	termDepositOffers: {
		shared: ["TANB", "TANL"],
		byLocale: {
			pt: ["taxas depósitos a prazo", "ofertas bancos Portugal", "comparar depósitos"],
			en: ["deposit rates Portugal", "bank term deposits", "compare deposits"],
			es: ["ofertas depósitos Portugal", "comparar depósitos"],
			fr: ["offres dépôts à terme Portugal", "comparer dépôts"],
			de: ["Festgeld Vergleich Portugal", "Bankzinsen vergleichen"],
			it: ["offerte conti deposito Portogallo", "confronto depositi"],
		},
	},
	remuneratedAccounts: {
		shared: ["TANB"],
		byLocale: {
			pt: ["conta poupança", "juros à ordem", "conta à ordem remunerada", "rendimento liquidez"],
			en: ["high-yield savings account", "interest checking account", "cash yield"],
			es: ["cuentas remuneradas", "cuentas de ahorro", "intereses cuenta"],
			fr: ["comptes rémunérés", "livrets d'épargne Portugal", "intérêts compte"],
			de: ["Tagesgeld Portugal", "Sparkonto Zinsen", "verzinstes Konto"],
			it: ["conti remunerati", "conti risparmio", "interessi conto"],
		},
	},
	financialInsurance: {
		shared: ["TANB", "PPR", "Euribor"],
		byLocale: {
			pt: ["seguros financeiros", "seguro de capitalização", "taxa garantida", "PPR seguro"],
			en: ["capitalisation insurance", "guaranteed rate savings", "insurance savings Portugal"],
			es: ["seguros de ahorro", "seguro de capitalización", "tipo garantizado"],
			fr: ["assurance épargne", "contrat de capitalisation", "taux garanti"],
			de: ["Kapitalversicherung", "Garantiezins", "Sparversicherung Portugal"],
			it: ["assicurazione risparmio", "polizza di capitalizzazione", "tasso garantito"],
		},
	},
	brokerFees: {
		shared: ["ETF"],
		byLocale: {
			pt: ["corretoras", "comissões de bolsa", "custódia", "compra de ações", "proteção do investidor"],
			en: ["stock brokers Portugal", "trading fees", "custody fee", "FX fee", "buy ETFs"],
			es: ["brókeres Portugal", "comisiones bolsa", "custodia", "comprar ETFs"],
			fr: ["courtiers bourse Portugal", "frais de courtage", "droits de garde"],
			de: ["Broker Vergleich Portugal", "Ordergebühren", "Depotgebühren", "Wertpapierdepot"],
			it: ["broker Portogallo", "commissioni trading", "custodia titoli"],
		},
	},
	pprComparison: {
		shared: ["PPR", "CMVM", "ASF", "ETF"],
		byLocale: {
			pt: ["plano de poupança reforma", "fundos PPR", "seguros PPR", "benefício fiscal PPR", "fundos de pensões"],
			en: ["retirement savings plan Portugal", "PPR funds", "PPR insurance", "pension funds"],
			es: ["plan de pensiones Portugal", "fondos PPR", "seguros PPR"],
			fr: ["plan épargne retraite Portugal", "fonds PPR", "assurance PPR"],
			de: ["Altersvorsorge Portugal", "PPR Fonds", "PPR Versicherung"],
			it: ["piano pensionistico Portogallo", "fondi PPR", "assicurazioni PPR"],
		},
	},
	investmentTax: {
		shared: ["IRS", "ETF"],
		byLocale: {
			pt: ["mais-valias ações", "englobamento", "taxa liberatória 28%", "Anexo G", "Anexo J", "exclusão prazo"],
			en: ["capital gains tax shares", "ETF tax Portugal", "28% flat rate", "tax aggregation"],
			es: ["impuesto plusvalías acciones", "impuesto ETFs Portugal", "tasa 28%"],
			fr: ["impôt plus-values actions", "fiscalité ETF Portugal", "taux 28\u00a0%"],
			de: ["Aktiensteuer Portugal", "Kapitalertragsteuer", "ETF Steuer", "Abgeltungssteuer"],
			it: ["tasse plusvalenze azioni", "tassazione ETF Portogallo", "aliquota 28%"],
		},
	},

	cryptoTax: {
		shared: ["BTC", "Bitcoin", "FIFO", "IRS"],
		byLocale: {
			pt: ["mais-valias criptoativos", "365 dias", "comissões"],
			en: ["365 days", "cash sale tax", "transaction fees"],
			es: ["365 días", "venta por euros", "comisiones"],
			fr: ["365 jours", "vente contre euros", "frais"],
			de: ["365 Tage", "Verkauf gegen Euro", "Gebühren"],
			it: ["365 giorni", "vendita in euro", "commissioni"],
		},
	},

	// Track your wealth
	netWorth: {
		byLocale: {
			pt: ["ativos e passivos", "balanço pessoal", "riqueza líquida"],
			en: ["assets and liabilities", "personal balance sheet", "total wealth"],
			es: ["activos y pasivos", "patrimonio neto", "balance personal"],
			fr: ["actifs et passifs", "bilan patrimonial", "patrimoine net"],
			de: ["Nettovermögen", "Vermögensbilanz", "Aktiva und Passiva"],
			it: ["attivo e passivo", "patrimonio netto", "bilancio personale"],
		},
	},
	goldPrice: {
		shared: ["XAU", "24k", "18k"],
		byLocale: {
			pt: ["cotação do ouro", "grama de ouro", "quilates", "ouro em euros"],
			en: ["gold spot price", "gold value", "karats", "gold per gram"],
			es: ["precio del oro", "gramo de oro", "quilates", "oro en euros"],
			fr: ["cours de l'or", "gramme d'or", "carats", "or en euros"],
			de: ["Goldpreis", "Gramm Gold", "Karat", "Goldrechner"],
			it: ["prezzo dell'oro", "grammo d'oro", "carati", "valore oro"],
		},
	},
};

/** Returns the deduplicated search keywords for a single tool in `locale`. */
export function getToolSearchKeywords(
	key: ToolCatalogKey,
	locale: Lang,
	options: { shortName?: string; comparator?: boolean } = {},
): string[] {
	const entry = TOOL_SEARCH_ALIASES[key];
	const combined: string[] = [];

	if (options.shortName) combined.push(options.shortName);
	if (entry.shared) combined.push(...entry.shared);
	combined.push(...entry.byLocale[locale]);
	if (options.comparator) combined.push(...COMPARATOR_KEYWORDS[locale]);

	return [...new Set(combined)];
}

/**
 * Builds the `ContentSearch` items for the landing tools hub (`/{locale}/tools`), in catalog
 * display order, carrying each tool's localized title, description, task group, familiar search
 * aliases and hub click-tracking data attributes.
 */
export function buildToolsHubSearchItems(locale: Lang, t: Translate): SearchableItem[] {
	const groups = buildToolsHub(locale);

	return groups.flatMap((group) => {
		const groupTitle = t(`tools.hub.groups.${group.id}.title`);

		return group.tools.map((tool) => {
			const key = tool.key as ToolCatalogKey;
			return {
				title: t(`tools.${tool.key}.title`),
				description: t(`tools.${tool.key}.description`),
				href: tool.href,
				category: groupTitle,
				keywords: getToolSearchKeywords(key, locale, {
					shortName: t(`tools.${tool.key}.shortName`),
					comparator: Boolean(tool.comparator),
				}),
				data: {
					"data-tools-hub-link": "tool",
					"data-tool": toolAnalyticsName(tool.key),
					"data-group": group.id,
					"data-position": String(tool.position),
				},
			};
		});
	});
}
