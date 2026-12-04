// @vitest-environment jsdom
import type { ComponentType } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Lang } from "@/lib/i18nLocale";
import { FIXTURE_OFFERS } from "@/lib/calculators/electricityTariffComparison.fixtures";
import type { OffersLoader } from "./ElectricityTariffComparisonComp";
import ApplianceCostCalculatorComp from "./ApplianceCostCalculatorComp";
import BorrowingCapacityCalculatorComp from "./BorrowingCapacityCalculatorComp";
import BrokerFeesComp from "./BrokerFeesComp";
import BuyVsRentCalculatorComp from "./BuyVsRentCalculatorComp";
import CarLoanCalculatorComp from "./CarLoanCalculatorComp";
import CategoryBRegimeCalculatorComp from "./CategoryBRegimeCalculatorComp";
import ChildcareCalculatorComp from "./ChildcareCalculatorComp";
import CompoundInterestCalculatorComp from "./CompoundInterestCalculatorComp";
import CryptoTaxCalculatorComp from "./CryptoTaxCalculatorComp";
import DebtToIncomeCalculatorComp from "./DebtToIncomeCalculatorComp";
import DepositRateIndexComp from "./DepositRateIndexComp";
import DismissalCompensationCalculatorComp from "./DismissalCompensationCalculatorComp";
import DividendIncomeCalculatorComp from "./DividendIncomeCalculatorComp";
import EarlyRepaymentCalculatorComp from "./EarlyRepaymentCalculatorComp";
import ElectricVsFuelCalculatorComp from "./ElectricVsFuelCalculatorComp";
import ElectricityIndexComp from "./ElectricityIndexComp";
import ElectricityTariffComparisonComp from "./ElectricityTariffComparisonComp";
import EmergencyFundCalculatorComp from "./EmergencyFundCalculatorComp";
import EuriborCalculatorComp from "./EuriborCalculatorComp";
import FamilyAllowanceCalculatorComp from "./FamilyAllowanceCalculatorComp";
import FinancialInsuranceComp from "./FinancialInsuranceComp";
import FireCalculatorComp from "./FireCalculatorComp";
import FreeBankAccountsComp from "./FreeBankAccountsComp";
import HouseholdBudgetCalculatorComp from "./HouseholdBudgetCalculatorComp";
import InflationCalculatorComp from "./InflationCalculatorComp";
import InvestmentReturnCalculatorComp from "./InvestmentReturnCalculatorComp";
import InvestmentTaxCalculatorComp from "./InvestmentTaxCalculatorComp";
import InvestorProfileQuiz from "./InvestorProfileQuiz";
import IsvCalculatorComp from "./IsvCalculatorComp";
import MortgageTransferCalculatorComp from "./MortgageTransferCalculatorComp";
import NetWorthCalculatorComp from "./NetWorthCalculatorComp";
import ParentalLeaveCalculatorComp from "./ParentalLeaveCalculatorComp";
import PersonalLoanCalculatorComp from "./PersonalLoanCalculatorComp";
import Porta65CalculatorComp from "./Porta65CalculatorComp";
import PprComparisonComp from "./PprComparisonComp";
import PropertyCapitalGainsCalculatorComp from "./PropertyCapitalGainsCalculatorComp";
import RateRevisionCalculatorComp from "./RateRevisionCalculatorComp";
import RemuneratedAccountsComp from "./RemuneratedAccountsComp";
import RetirementDateCalculatorComp from "./RetirementDateCalculatorComp";
import SavingsCertificatesCalculatorComp from "./SavingsCertificatesCalculatorComp";
import SavingsRateCalculatorComp from "./SavingsRateCalculatorComp";
import SickPayCalculatorComp from "./SickPayCalculatorComp";
import Sp500HistoryCalculatorComp from "./Sp500HistoryCalculatorComp";
import StatePensionCalculatorComp from "./StatePensionCalculatorComp";
import TermDepositCalculatorComp from "./TermDepositCalculatorComp";
import TermDepositOffersComp from "./TermDepositOffersComp";
import TreasuryBondsCalculatorComp from "./TreasuryBondsCalculatorComp";
import TripCostCalculatorComp from "./TripCostCalculatorComp";
import UnemploymentBenefitCalculatorComp from "./UnemploymentBenefitCalculatorComp";
import VatExemptionCalculatorComp from "./VatExemptionCalculatorComp";
import VehicleTaxCalculatorComp from "./VehicleTaxCalculatorComp";
import WithholdingTablesComp from "./WithholdingTablesComp";
import YouthMortgageCalculatorComp from "./YouthMortgageCalculatorComp";

vi.mock("@/lib/gtm", () => ({ pushGtmEvent: () => {}, getPageType: () => "tools/test" }));

/**
 * Every tool page that does not carry its result into the app (`CalculatorHandoffCard`) shows
 * one line under its result leading to signup (`ResultSignupLink`), and only while the result is
 * valid. Each tool opens on a worked example, so the line is there on load.
 */
const TOOLS: Array<[string, ComponentType<{ locale: Lang }>]> = [
  ["ApplianceCostCalculatorComp", ApplianceCostCalculatorComp],
  ["BorrowingCapacityCalculatorComp", BorrowingCapacityCalculatorComp],
  ["BrokerFeesComp", BrokerFeesComp],
  ["BuyVsRentCalculatorComp", BuyVsRentCalculatorComp],
  ["CarLoanCalculatorComp", CarLoanCalculatorComp],
  ["CategoryBRegimeCalculatorComp", CategoryBRegimeCalculatorComp],
  ["ChildcareCalculatorComp", ChildcareCalculatorComp],
  ["CompoundInterestCalculatorComp", CompoundInterestCalculatorComp],
  ["CryptoTaxCalculatorComp", CryptoTaxCalculatorComp],
  ["DebtToIncomeCalculatorComp", DebtToIncomeCalculatorComp],
  ["DepositRateIndexComp", DepositRateIndexComp],
  ["DismissalCompensationCalculatorComp", DismissalCompensationCalculatorComp],
  ["DividendIncomeCalculatorComp", DividendIncomeCalculatorComp],
  ["EarlyRepaymentCalculatorComp", EarlyRepaymentCalculatorComp],
  ["ElectricVsFuelCalculatorComp", ElectricVsFuelCalculatorComp],
  ["ElectricityIndexComp", ElectricityIndexComp],
  ["EmergencyFundCalculatorComp", EmergencyFundCalculatorComp],
  ["EuriborCalculatorComp", EuriborCalculatorComp],
  ["FamilyAllowanceCalculatorComp", FamilyAllowanceCalculatorComp],
  ["FinancialInsuranceComp", FinancialInsuranceComp],
  ["FireCalculatorComp", FireCalculatorComp],
  ["FreeBankAccountsComp", FreeBankAccountsComp],
  ["HouseholdBudgetCalculatorComp", HouseholdBudgetCalculatorComp],
  ["InflationCalculatorComp", InflationCalculatorComp],
  ["InvestmentReturnCalculatorComp", InvestmentReturnCalculatorComp],
  ["InvestmentTaxCalculatorComp", InvestmentTaxCalculatorComp],
  ["IsvCalculatorComp", IsvCalculatorComp],
  ["MortgageTransferCalculatorComp", MortgageTransferCalculatorComp],
  ["NetWorthCalculatorComp", NetWorthCalculatorComp],
  ["ParentalLeaveCalculatorComp", ParentalLeaveCalculatorComp],
  ["PersonalLoanCalculatorComp", PersonalLoanCalculatorComp],
  ["Porta65CalculatorComp", Porta65CalculatorComp],
  ["PprComparisonComp", PprComparisonComp],
  ["PropertyCapitalGainsCalculatorComp", PropertyCapitalGainsCalculatorComp],
  ["RateRevisionCalculatorComp", RateRevisionCalculatorComp],
  ["RemuneratedAccountsComp", RemuneratedAccountsComp],
  ["RetirementDateCalculatorComp", RetirementDateCalculatorComp],
  ["SavingsCertificatesCalculatorComp", SavingsCertificatesCalculatorComp],
  ["SavingsRateCalculatorComp", SavingsRateCalculatorComp],
  ["SickPayCalculatorComp", SickPayCalculatorComp],
  ["Sp500HistoryCalculatorComp", Sp500HistoryCalculatorComp],
  ["StatePensionCalculatorComp", StatePensionCalculatorComp],
  ["TermDepositCalculatorComp", TermDepositCalculatorComp],
  ["TermDepositOffersComp", TermDepositOffersComp],
  ["TreasuryBondsCalculatorComp", TreasuryBondsCalculatorComp],
  ["TripCostCalculatorComp", TripCostCalculatorComp],
  ["UnemploymentBenefitCalculatorComp", UnemploymentBenefitCalculatorComp],
  ["VatExemptionCalculatorComp", VatExemptionCalculatorComp],
  ["VehicleTaxCalculatorComp", VehicleTaxCalculatorComp],
  ["WithholdingTablesComp", WithholdingTablesComp],
  ["YouthMortgageCalculatorComp", YouthMortgageCalculatorComp],
];

beforeAll(() => {
  // Recharts' ResponsiveContainer measures itself; jsdom has no layout to measure.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

afterEach(cleanup);

const signupLinks = () => Array.from(document.querySelectorAll<HTMLAnchorElement>("[data-result-signup] a"));

describe.each(TOOLS)("%s", (_name, Tool) => {
  it("shows one signup line under its worked example's result", async () => {
    render(<Tool locale="pt" />);
    await waitFor(() => expect(signupLinks()).toHaveLength(1));
    expect(signupLinks()[0]?.getAttribute("href")).toBe("https://app.wonder.money/pt/auth/signup");
  });
});

/**
 * The comparator loads ERSE's whole offer list (a large module, imported on demand) and ranks it,
 * which can take seconds on a busy CI runner. Its case uses the comparator tests' small fixture
 * list instead, and waits for the ranked list itself rather than a fixed delay.
 */
const loadFixtureOffers: OffersLoader = async () => ({
  ELECTRICITY_OFFERS: FIXTURE_OFFERS,
  ELECTRICITY_OFFERS_SOURCE: {
    name: "ERSE",
    url: "https://simuladorprecos.erse.pt/",
    exportFile: "fixture.zip",
    exportedOn: "2026-11-17",
    fetchedOn: "2026-11-20",
    offerCount: FIXTURE_OFFERS.length,
    supplierCount: new Set(FIXTURE_OFFERS.map((offer) => offer.supplier)).size,
    version: 1,
  },
});

describe("ElectricityTariffComparisonComp", () => {
  it("shows one signup line under the ranked offers once they are loaded", async () => {
    render(<ElectricityTariffComparisonComp locale="en" loadOffers={loadFixtureOffers} />);
    expect(signupLinks()).toHaveLength(0);
    await screen.findByRole("list", { name: "Offers, cheapest first" });
    expect(signupLinks()).toHaveLength(1);
    expect(signupLinks()[0]?.getAttribute("href")).toBe("https://app.wonder.money/en/auth/signup");
  });
});

describe("the signup line under a result", () => {
  it("waits for the investor profile quiz to have a result", () => {
    render(<InvestorProfileQuiz locale="en" />);
    expect(signupLinks()).toHaveLength(0);
  });

  it.each([
    ["CarLoanCalculatorComp", CarLoanCalculatorComp],
    ["DividendIncomeCalculatorComp", DividendIncomeCalculatorComp],
    ["SavingsCertificatesCalculatorComp", SavingsCertificatesCalculatorComp],
    ["VatExemptionCalculatorComp", VatExemptionCalculatorComp],
    ["PersonalLoanCalculatorComp", PersonalLoanCalculatorComp],
    ["TermDepositCalculatorComp", TermDepositCalculatorComp],
  ] as const)("goes away from %s while its fields are empty", async (_name, Tool) => {
    const user = userEvent.setup();
    render(<Tool locale="en" />);
    expect(signupLinks()).toHaveLength(1);
    for (const field of screen.getAllByRole("spinbutton") as HTMLInputElement[]) await user.clear(field);
    expect(signupLinks()).toHaveLength(0);
  });
});
