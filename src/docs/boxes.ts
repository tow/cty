/**
 * CT600 box extraction for the review screen (plan §3.7: every box, every
 * figure). Walks the generated IRenvelope and maps element paths to form box
 * numbers, so the review shows exactly what HMRC will receive, keyed the way
 * the paper form and HMRC's own guidance key it.
 *
 * The path → box mapping is transcribed from the v1.994 spec document
 * (CT-specDoc) in the technical pack.
 */

import type { XmlElement } from "../xml/builder.ts";

export interface BoxValue {
  box: string;
  label: string;
  value: string;
  /** Path under CompanyTaxReturn, for debugging and tests */
  path: string;
}

/** path (under CompanyTaxReturn, no ct: prefixes) → [box, label] */
export const BOX_MAP: Record<string, [string, string]> = {
  "CompanyInformation/CompanyName": ["1", "Company name"],
  "CompanyInformation/RegistrationNumber": ["2", "Company registration number"],
  "CompanyInformation/Reference": ["3", "Tax reference (UTR)"],
  "CompanyInformation/CompanyType": ["4", "Type of company"],
  "CompanyInformation/PeriodCovered/From": ["30", "Return period: from"],
  "CompanyInformation/PeriodCovered/To": ["35", "Return period: to"],
  "ReturnInfoSummary/EarlierPeriod": ["45", "Claim or relief affecting an earlier period"],
  "ReturnInfoSummary/MultipleReturns": ["50", "Making more than one return for this company now"],
  "ReturnInfoSummary/RegisteredAvoidanceScheme": ["65", "Registered tax avoidance scheme or monitored promoter reference"],
  "ReturnInfoSummary/Accounts/ThisPeriodAccounts": ["80A", "Accounts attached for this period"],
  "ReturnInfoSummary/Accounts/DifferentPeriod": ["85A", "Accounts attached are for a different period"],
  "ReturnInfoSummary/Accounts/NoAccountsReason": ["90A", "Reason no accounts are attached"],
  "ReturnInfoSummary/Computations/ThisPeriodComputations": ["80B", "Computations attached for this period"],
  "ReturnInfoSummary/Computations/NoComputationsReason": ["90B", "Reason no computations are attached"],
  "ReturnInfoSummary/SupplementaryPages/CT600A": ["95", "Supplementary page CT600A attached"],
  "ReturnInfoSummary/SupplementaryPages/CT600E": ["115", "Supplementary page CT600E attached (charities and CASCs)"],
  "ReturnInfoSummary/SupplementaryPages/CT600J": ["140", "Supplementary page CT600J attached"],
  "Turnover/Total": ["145", "Total turnover from trade"],
  "CompanyTaxCalculation/Income/Trading/Profits": ["155", "Trading profits"],
  "CompanyTaxCalculation/Income/Trading/LossesBroughtForward": ["160", "Trading losses brought forward set against trading profits"],
  "CompanyTaxCalculation/Income/Trading/NetProfits": ["165", "Net trading profits"],
  "CompanyTaxCalculation/Income/NonTradingLoanProfitsAndGains": ["170", "Bank and other interest (non-trading loan relationships)"],
  "CompanyTaxCalculation/Income/PropertyBusinessIncome": ["190", "Income from a UK property business"],
  "CompanyTaxCalculation/ProfitsBeforeOtherDeductions": ["235", "Profits before other deductions and reliefs"],
  "CompanyTaxCalculation/DeductionsAndReliefs/TradingLosses": ["275", "Trading losses of this period set against total profits"],
  "CompanyTaxCalculation/DeductionsAndReliefs/TradingLossesCarriedForward": ["285", "Trading losses carried forward set against total profits"],
  "CompanyTaxCalculation/DeductionsAndReliefs/Total": ["295", "Total of deductions and reliefs"],
  "CompanyTaxCalculation/ChargesAndReliefs/ProfitsBeforeDonationsAndGroupRelief": ["300", "Profits before qualifying donations and group relief"],
  "CompanyTaxCalculation/ChargesAndReliefs/QualifyingDonations": ["305", "Qualifying donations"],
  "CompanyTaxCalculation/ChargeableProfits": ["315", "Profits chargeable to corporation tax"],
  "CompanyTaxCalculation/CorporationTaxChargeable/AssociatedCompanies/ThisPeriod": ["326", "Number of associated companies"],
  "CompanyTaxCalculation/CorporationTaxChargeable/AssociatedCompanies/StartingOrSmallCompaniesRate": ["329", "Small profits rate or marginal relief claimed"],
  "CompanyTaxCalculation/CorporationTaxChargeable/FinancialYearOne/Year": ["330", "First financial year"],
  "CompanyTaxCalculation/CorporationTaxChargeable/FinancialYearOne/Details/Profit": ["335", "FY1: amount of profit"],
  "CompanyTaxCalculation/CorporationTaxChargeable/FinancialYearOne/Details/TaxRate": ["340", "FY1: rate of tax (%)"],
  "CompanyTaxCalculation/CorporationTaxChargeable/FinancialYearOne/Details/Tax": ["345", "FY1: tax"],
  "CompanyTaxCalculation/CorporationTaxChargeable/FinancialYearTwo/Year": ["380", "Second financial year"],
  "CompanyTaxCalculation/CorporationTaxChargeable/FinancialYearTwo/Details/Profit": ["385", "FY2: amount of profit"],
  "CompanyTaxCalculation/CorporationTaxChargeable/FinancialYearTwo/Details/TaxRate": ["390", "FY2: rate of tax (%)"],
  "CompanyTaxCalculation/CorporationTaxChargeable/FinancialYearTwo/Details/Tax": ["395", "FY2: tax"],
  "CompanyTaxCalculation/CorporationTax": ["430", "Corporation tax"],
  "CompanyTaxCalculation/MarginalReliefForRingFenceTrades": ["435", "Marginal relief"],
  "CompanyTaxCalculation/NetCorporationTaxChargeable": ["440", "Net corporation tax chargeable"],
  "CalculationOfTaxOutstandingOrOverpaid/NetCorporationTaxLiability": ["475", "Net corporation tax liability"],
  "CalculationOfTaxOutstandingOrOverpaid/LoansToParticipators": ["480", "Tax payable on loans to participators (CT600A box A80)"],
  "CalculationOfTaxOutstandingOrOverpaid/TaxChargeable": ["510", "Tax chargeable"],
  "CalculationOfTaxOutstandingOrOverpaid/TaxPayable": ["525", "Self-assessment of tax payable"],
  "AllowancesAndCharges/AIACapitalAllowancesInc": ["690", "Annual investment allowance"],
  // The form prints allowances in the left column and balancing charges in
  // the right: 695 | 700 for the special rate pool, 705 | 710 for the main.
  "AllowancesAndCharges/MachineryAndPlantSpecialRatePool/CapitalAllowances": ["695", "Special rate pool: capital allowances"],
  "AllowancesAndCharges/MachineryAndPlantSpecialRatePool/BalancingCharges": ["700", "Special rate pool: balancing charges"],
  "AllowancesAndCharges/MachineryAndPlantMainPool/CapitalAllowances": ["705", "Main pool: capital allowances"],
  "AllowancesAndCharges/MachineryAndPlantMainPool/BalancingCharges": ["710", "Main pool: balancing charges"],
  "AllowancesAndCharges/Others/CapitalAllowances": ["725", "Other capital allowances"],
  // 726/727 from rejection-map.json rules 9388 and 8009, not the spec doc.
  "AllowancesAndCharges/ZeroEmissionsCars/CapitalAllowances": ["726", "Zero-emission cars: first-year allowance"],
  "QualifyingExpenditure/MachineryAndPlantExpenditure": ["760", "Qualifying expenditure: machinery and plant"],
  "QualifyingExpenditure/MachineryAndPlantLongLife": ["770", "Qualifying expenditure: integral features and long-life assets"],
  "QualifyingExpenditure/OtherMachineryAndPlant": ["775", "Qualifying expenditure: other machinery and plant"],
  "LossesDeficitsAndExcess/AmountArising/LossesOfTradesUK/Arising": ["780", "Trading losses arising in the period"],
  "OverpaymentsAndRepayments/BankAccountDetails/BankName": ["920", "Repayment: bank or building society"],
  "OverpaymentsAndRepayments/BankAccountDetails/SortCode": ["925", "Repayment: sort code"],
  "OverpaymentsAndRepayments/BankAccountDetails/AccountNumber": ["930", "Repayment: account number"],
  "OverpaymentsAndRepayments/BankAccountDetails/AccountName": ["935", "Repayment: name on the account"],
  "Declaration/Name": ["975", "Declaration: name"],
  "Declaration/Status": ["985", "Declaration: status"],
  "LoansByCloseCompanies/BeforeEndPeriod": ["A5", "CT600A: loans repaid or released before the period end"],
  "LoansByCloseCompanies/LoansInformation/Loan/Name": ["A10A", "CT600A: participator"],
  "LoansByCloseCompanies/LoansInformation/Loan/AmountOfLoan": ["A10B", "CT600A: amount of loan outstanding"],
  "LoansByCloseCompanies/LoansInformation/TotalLoans": ["A15", "CT600A: total loans"],
  "LoansByCloseCompanies/LoansInformation/TaxChargeable": ["A20", "CT600A: tax chargeable (33.75%)"],
  "LoansByCloseCompanies/ReliefEarlierThan/Loan/Name": ["A25A", "CT600A: relief — participator"],
  "LoansByCloseCompanies/ReliefEarlierThan/Loan/AmountRepaid": ["A25B", "CT600A: amount repaid within nine months"],
  "LoansByCloseCompanies/ReliefEarlierThan/Loan/AmountReleasedOrWrittenOff": ["A25C", "CT600A: amount released or written off within nine months"],
  "LoansByCloseCompanies/ReliefEarlierThan/Loan/Date": ["A25D", "CT600A: date of repayment or release"],
  "LoansByCloseCompanies/ReliefEarlierThan/TotalAmountRepaid": ["A30", "CT600A: total repaid"],
  "LoansByCloseCompanies/ReliefEarlierThan/TotalAmountReleasedOrWritten": ["A35", "CT600A: total released or written off"],
  "LoansByCloseCompanies/ReliefEarlierThan/TotalLoans": ["A40", "CT600A: total repaid, released or written off"],
  "LoansByCloseCompanies/ReliefEarlierThan/ReliefDue": ["A45", "CT600A: relief due"],
  "LoansByCloseCompanies/TotalLoansOutstanding": ["A75", "CT600A: total loans outstanding at the period end"],
  "LoansByCloseCompanies/TaxPayable": ["A80", "CT600A: tax payable (to box 480)"],
  // CT600E (2026) Version 3, as printed.
  "Charity/ClaimExemption/Status/ClaimingExemptionAllOrPart": ["E15", "CT600E: a charity or CASC claiming exemption from all tax on all or part of its income and gains"],
  "Charity/ClaimExemption/Status/AllCharitable/AllExempt": ["E20", "CT600E: all income and gains are exempt and applied for qualifying purposes only"],
  "Charity/InformationRequired/Income/TotalTurnover": ["E50", "CT600E: turnover from exempt trading activities"],
  "Charity/InformationRequired/Income/InvestmentIncome": ["E55", "CT600E: investment income"],
  "Charity/InformationRequired/Income/UKlandBuildings": ["E60", "CT600E: UK land and buildings"],
  "Charity/InformationRequired/Income/GiftAid": ["E65", "CT600E: Gift Aid"],
  "Charity/InformationRequired/Income/OtherSources": ["E85", "CT600E: other sources"],
  "Charity/InformationRequired/Income/Total": ["E90", "CT600E: total income"],
  "Charity/InformationRequired/Expenditure/TradingCosts": ["E95", "CT600E: trading costs"],
  "Charity/InformationRequired/Expenditure/UKlandBuildings": ["E100", "CT600E: UK land and buildings costs"],
  "Charity/InformationRequired/Expenditure/GeneralAdminCosts": ["E105", "CT600E: general administration costs"],
  "Charity/InformationRequired/Expenditure/OtherExpenditure": ["E120", "CT600E: other expenditure"],
  "Charity/InformationRequired/Expenditure/Total": ["E125", "CT600E: total expenditure"],
  "Charity/InformationRequired/Assets/TangibleFixed/Disposals": ["E130", "CT600E: tangible fixed assets disposed of"],
  "Charity/InformationRequired/Assets/TangibleFixed/Held": ["E135", "CT600E: tangible fixed assets added (held at the end, for a period starting before April 2026)"],
  "TaxAvoidanceSchemes/AvoidanceSchemes/ReferenceNumber": ["J5–J50", "CT600J: scheme or promoter reference number"],
  "TaxAvoidanceSchemes/AvoidanceSchemes/AccountingPeriod": ["J5A–J50A", "CT600J: earliest accounting-period end for expected advantage"],
};

function stripPrefix(name: string): string {
  return name.replace(/^ct:/, "");
}

function textOf(el: XmlElement): string {
  return el.children.filter((c): c is string => typeof c === "string").join("");
}

/**
 * Extract every mapped box present in a generated IRenvelope, in form order.
 * Unmapped leaf elements are ignored (attachments, header); the test suite
 * asserts the mapping covers everything the generator can emit.
 */
export function extractBoxes(irenvelope: XmlElement): BoxValue[] {
  const returnEl = irenvelope.children.find(
    (c): c is XmlElement => typeof c !== "string" && stripPrefix(c.name) === "CompanyTaxReturn",
  );
  if (!returnEl) return [];
  const out: BoxValue[] = [];
  const walk = (el: XmlElement, path: string) => {
    for (const child of el.children) {
      if (typeof child === "string") continue;
      const childPath = path ? `${path}/${stripPrefix(child.name)}` : stripPrefix(child.name);
      const mapped = BOX_MAP[childPath];
      if (mapped) {
        const leafText = textOf(child);
        if (leafText !== "" || child.children.length === 0) {
          out.push({ box: mapped[0], label: mapped[1], value: leafText, path: childPath });
        }
      }
      walk(child, childPath);
    }
  };
  walk(returnEl, "");
  return out;
}

/** Leaf element paths the generator can emit that have no box mapping. */
export function unmappedLeafPaths(irenvelope: XmlElement): string[] {
  const returnEl = irenvelope.children.find(
    (c): c is XmlElement => typeof c !== "string" && stripPrefix(c.name) === "CompanyTaxReturn",
  );
  if (!returnEl) return [];
  const misses: string[] = [];
  // The attachment bodies and the declaration's tick; nothing else is exempt.
  const IGNORED = new Set([
    "AttachedFiles",
    "Declaration/AcceptDeclaration",
  ]);
  const walk = (el: XmlElement, path: string) => {
    for (const child of el.children) {
      if (typeof child === "string") continue;
      const childPath = path ? `${path}/${stripPrefix(child.name)}` : stripPrefix(child.name);
      if ([...IGNORED].some((p) => childPath === p || childPath.startsWith(`${p}/`))) continue;
      const isLeaf = child.children.every((c) => typeof c === "string");
      if (isLeaf && !BOX_MAP[childPath]) misses.push(childPath);
      walk(child, childPath);
    }
  };
  walk(returnEl, "");
  return misses;
}
