import type { FilingStructuralSignature } from "../testing/filingCase.ts";

/**
 * What each filing-universe factor exists to move, in HMRC's terms: the
 * CT600 elements (paths under CompanyTaxReturn, box numbers alongside) whose
 * presence or sign class the factor is meant to change. Transcribed from the
 * CT600 guide, like `boxes.ts`.
 *
 * This is the declaration the coupling is derived from and the emitter is
 * held to (filing-universe-methodology.md, factor coupling):
 *
 * - Two factors are coupled when an HMRC business rule reads an element of
 *   each — derived from the Schematron index over these lists, never from
 *   our code's data flow.
 * - The emitter must move exactly these elements for each factor, observed
 *   over the full core product in the report: a declared element a factor
 *   never moves is an emitter defect, an undeclared one it does move is a
 *   missing declaration or a stray dependence. Either fails
 *   `factorCoupling.test.ts` rather than silently shrinking the universe.
 *
 * "Move" means: present in one case and absent in another that differs only
 * in this factor, or present in both with a different sign class
 * (negative / zero / positive, yes / no). A date, a year or a rate that
 * changes value but not class is not a move, so those elements are not
 * listed even where the factor is what sets them.
 */
export type Factor = keyof FilingStructuralSignature;

const CALC = "CompanyTaxCalculation";
const FY1 = `${CALC}/CorporationTaxChargeable/FinancialYearOne`;
const FY2 = `${CALC}/CorporationTaxChargeable/FinancialYearTwo`;
const OUT = "CalculationOfTaxOutstandingOrOverpaid";

/** The tax totals from chargeable profits down to tax payable: anything that changes taxable profit can move these between zero and positive. */
const TAX_TOTALS = [
  `${CALC}/ChargeableProfits`, // 315
  `${CALC}/CorporationTax`, // 430
  `${CALC}/NetCorporationTaxChargeable`, // 440
  `${OUT}/NetCorporationTaxLiability`, // 475
  `${OUT}/TaxChargeable`, // 510
  `${OUT}/TaxPayable`, // 525
  `${FY1}/Details/Profit`, `${FY1}/Details/Tax`, // 335, 345
  `${FY2}/Details/Profit`, `${FY2}/Details/Tax`, // 385, 395
];
/** Reliefs shown against the profits: the donation capped at what it relieves, the associated-company count shown only when a reduced rate applies, marginal relief. */
const RELIEF_PRESENTATION = [
  `${CALC}/ChargesAndReliefs/QualifyingDonations`, // 305
  `${CALC}/CorporationTaxChargeable/AssociatedCompanies`, // 326 container
  `${CALC}/CorporationTaxChargeable/AssociatedCompanies/ThisPeriod`, // 326
  `${CALC}/CorporationTaxChargeable/AssociatedCompanies/StartingOrSmallCompaniesRate`, // 329
  `${CALC}/MarginalReliefForRingFenceTrades`, // 435 (HMRC's element name for marginal relief)
];
/** The profit chain above the tax: 235 and 300. */
const PROFIT_CHAIN = [`${CALC}/ProfitsBeforeOtherDeductions`, `${CALC}/ChargesAndReliefs/ProfitsBeforeDonationsAndGroupRelief`];
/** The trading profit after capital allowances and the brought-forward loss set against it: 155, 160, 165. */
const TRADING_BOXES = [`${CALC}/Income/Trading`, `${CALC}/Income/Trading/Profits`, `${CALC}/Income/Trading/LossesBroughtForward`, `${CALC}/Income/Trading/NetProfits`];
/** Losses set against total profits: brought forward (285) and the total (295); the same-period claim (275) is the profit path's alone. */
const DEDUCTIONS = [`${CALC}/DeductionsAndReliefs`, `${CALC}/DeductionsAndReliefs/TradingLossesCarriedForward`, `${CALC}/DeductionsAndReliefs/Total`];
const SAME_PERIOD_LOSS = [`${CALC}/DeductionsAndReliefs/TradingLosses`]; // 275
/** The trading loss arising in the period: 780. */
const LOSS_ARISING = ["LossesDeficitsAndExcess", "LossesDeficitsAndExcess/AmountArising", "LossesDeficitsAndExcess/AmountArising/LossesOfTradesUK", "LossesDeficitsAndExcess/AmountArising/LossesOfTradesUK/Arising"];
/** What a factor feeding the trade moves in a long period: apportionment across two returns can tip one return's trading result. */
const TRADE_FED = [...TRADING_BOXES, ...DEDUCTIONS, ...LOSS_ARISING, ...PROFIT_CHAIN, ...TAX_TOTALS, ...RELIEF_PRESENTATION];
/** What a factor changing total profits (not the trade) moves. */
const PROFITS_FED = [...PROFIT_CHAIN, ...TAX_TOTALS, ...RELIEF_PRESENTATION, ...LOSS_ARISING];

/** The CT600E page as CTY emits it (D24). */
const CT600E_ELEMENTS = [
  "Charity", "Charity/ClaimExemption", "Charity/ClaimExemption/Status", "Charity/ClaimExemption/Status/ClaimingExemptionAllOrPart",
  "Charity/ClaimExemption/Status/AllCharitable", "Charity/ClaimExemption/Status/AllCharitable/AllExempt",
  "Charity/InformationRequired", "Charity/InformationRequired/Income", "Charity/InformationRequired/Expenditure",
  "Charity/InformationRequired/Assets", "Charity/InformationRequired/Assets/TangibleFixed",
  "Charity/InformationRequired/Assets/TangibleFixed/Disposals", "Charity/InformationRequired/Assets/TangibleFixed/Held",
  ...["TotalTurnover", "InvestmentIncome", "UKlandBuildings", "GiftAid", "OtherSources", "Total"].map((b) => `Charity/InformationRequired/Income/${b}`),
  ...["TradingCosts", "UKlandBuildings", "GeneralAdminCosts", "OtherExpenditure", "Total"].map((b) => `Charity/InformationRequired/Expenditure/${b}`),
];

export const FACTOR_ELEMENTS: Record<Factor, readonly string[]> = {
  period: [
    FY2, `${FY2}/Year`, `${FY2}/Details`, `${FY2}/Details/TaxRate`, // 380–390 exist only when the period straddles two financial years
    "ReturnInfoSummary/MultipleReturns", // 40
    "ReturnInfoSummary/Accounts/ThisPeriodAccounts", "ReturnInfoSummary/Accounts/DifferentPeriod", "ReturnInfoSummary/Accounts/NoAccountsReason", // 80A, 85A, 90A
    ...TRADE_FED, // apportionment across two returns moves what each return reports
  ],
  turnover: ["Turnover/Total", ...TAX_TOTALS], // 145; the zero-turnover nil return carries no tax
  profitPath: [`${CALC}/Income/NonTradingLoanProfitsAndGains`, "ReturnInfoSummary/EarlierPeriod", ...SAME_PERIOD_LOSS, ...TRADE_FED], // 170, 45, 275
  rateBand: [...PROFITS_FED],
  donationRelief: [...PROFITS_FED],
  donations: [...TAX_TOTALS, ...RELIEF_PRESENTATION],
  pool: [
    "AllowancesAndCharges", "AllowancesAndCharges/MachineryAndPlantMainPool", "AllowancesAndCharges/MachineryAndPlantMainPool/CapitalAllowances", "AllowancesAndCharges/MachineryAndPlantMainPool/BalancingCharges", // 705, 710
    "AllowancesAndCharges/MachineryAndPlantSpecialRatePool", "AllowancesAndCharges/MachineryAndPlantSpecialRatePool/CapitalAllowances", "AllowancesAndCharges/MachineryAndPlantSpecialRatePool/BalancingCharges", // 695, 700 (D6)
    "QualifyingExpenditure", "QualifyingExpenditure/OtherMachineryAndPlant", // 775: cars that take no first-year allowance
    "QualifyingExpenditure/MachineryAndPlantLongLife", // 770: special-wda's fixtures, where equipment was bought
    ...TRADE_FED,
  ],
  aia: ["AllowancesAndCharges", "AllowancesAndCharges/AIACapitalAllowancesInc", "AllowancesAndCharges/MachineryAndPlantMainPool", "AllowancesAndCharges/MachineryAndPlantMainPool/CapitalAllowances", "QualifyingExpenditure", "QualifyingExpenditure/OtherMachineryAndPlant", "QualifyingExpenditure/MachineryAndPlantLongLife", ...TRADE_FED], // 690, 705, 775; 770 with special-wda's fixtures
  zeroEmissionCar: ["AllowancesAndCharges", "AllowancesAndCharges/ZeroEmissionsCars", "AllowancesAndCharges/ZeroEmissionsCars/CapitalAllowances", "QualifyingExpenditure", "QualifyingExpenditure/MachineryAndPlantExpenditure", ...TRADE_FED], // 726, 760
  loans: [
    "LoansByCloseCompanies", "LoansByCloseCompanies/BeforeEndPeriod", "LoansByCloseCompanies/LoansInformation", "LoansByCloseCompanies/LoansInformation/Loan",
    "LoansByCloseCompanies/LoansInformation/Loan/Name", "LoansByCloseCompanies/LoansInformation/Loan/AmountOfLoan", "LoansByCloseCompanies/LoansInformation/TotalLoans", "LoansByCloseCompanies/LoansInformation/TaxChargeable",
    "LoansByCloseCompanies/ReliefEarlierThan", "LoansByCloseCompanies/ReliefEarlierThan/Loan", "LoansByCloseCompanies/ReliefEarlierThan/Loan/Name", "LoansByCloseCompanies/ReliefEarlierThan/Loan/AmountRepaid",
    "LoansByCloseCompanies/ReliefEarlierThan/Loan/AmountReleasedOrWrittenOff", "LoansByCloseCompanies/ReliefEarlierThan/Loan/Date", "LoansByCloseCompanies/ReliefEarlierThan/TotalAmountRepaid",
    "LoansByCloseCompanies/ReliefEarlierThan/TotalAmountReleasedOrWritten", "LoansByCloseCompanies/ReliefEarlierThan/TotalLoans", "LoansByCloseCompanies/ReliefEarlierThan/ReliefDue",
    "LoansByCloseCompanies/TotalLoansOutstanding", "LoansByCloseCompanies/TaxPayable",
    `${OUT}/LoansToParticipators`, `${OUT}/TaxChargeable`, `${OUT}/TaxPayable`, // 480, 510, 525
    "ReturnInfoSummary/SupplementaryPages", "ReturnInfoSummary/SupplementaryPages/CT600A", // 95
  ],
  loansBeforeEnd: ["LoansByCloseCompanies/BeforeEndPeriod"], // A5
  avoidanceSchemes: ["TaxAvoidanceSchemes", "TaxAvoidanceSchemes/AvoidanceSchemes", "TaxAvoidanceSchemes/AvoidanceSchemes/ReferenceNumber", "TaxAvoidanceSchemes/AvoidanceSchemes/AccountingPeriod", "ReturnInfoSummary/RegisteredAvoidanceScheme", "ReturnInfoSummary/SupplementaryPages", "ReturnInfoSummary/SupplementaryPages/CT600J"], // 65, 140, J rows
  repaymentBank: ["OverpaymentsAndRepayments", "OverpaymentsAndRepayments/BankAccountDetails", "OverpaymentsAndRepayments/BankAccountDetails/BankName", "OverpaymentsAndRepayments/BankAccountDetails/SortCode", "OverpaymentsAndRepayments/BankAccountDetails/AccountNumber", "OverpaymentsAndRepayments/BankAccountDetails/AccountName"], // 920–935
  associatedCompanies: [...PROFITS_FED], // 326, and the thresholds it halves
  trade: [
    "ReturnInfoSummary/Accounts/ThisPeriodAccounts", "ReturnInfoSummary/Accounts/DifferentPeriod", "ReturnInfoSummary/Accounts/NoAccountsReason", "ReturnInfoSummary/Computations/ThisPeriodComputations", "ReturnInfoSummary/Computations/NoComputationsReason", // 80A, 85A, 90A, 80B, 90B
    "AttachedFiles", "AttachedFiles/XBRLsubmission", "AttachedFiles/XBRLsubmission/Accounts", "AttachedFiles/XBRLsubmission/Accounts/Instance", "AttachedFiles/XBRLsubmission/Accounts/Instance/EncodedInlineXBRLDocument",
    "AttachedFiles/XBRLsubmission/Computation", "AttachedFiles/XBRLsubmission/Computation/Instance", "AttachedFiles/XBRLsubmission/Computation/Instance/EncodedInlineXBRLDocument",
    // The exempt CASC (D24): box 115, the CT600E, the PDF note, and box 145 nil (its turnover is on the CT600E).
    "ReturnInfoSummary/SupplementaryPages", "ReturnInfoSummary/SupplementaryPages/CT600E", "AttachedFiles/Attachment", "Turnover/Total",
    ...CT600E_ELEMENTS,
  ],
  property: [`${CALC}/Income/PropertyBusinessIncome`, ...DEDUCTIONS, ...SAME_PERIOD_LOSS, ...PROFITS_FED], // 190
};

/**
 * Couplings that exist by construction rather than by an HMRC rule: a long
 * period of account is filed as two returns, and the timing factors say which
 * return carries an amount, so their values only exist against the period.
 * CT600A's two factors describe one schedule.
 */
export const CONSTRUCTION_COUPLINGS: readonly (readonly Factor[])[] = [
  ["period", "donations"],
  ["period", "aia"],
  ["period", "zeroEmissionCar"],
  ["period", "pool"],
  ["loans", "loansBeforeEnd"],
];
