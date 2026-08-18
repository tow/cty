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
  "ReturnInfoSummary/Accounts/ThisPeriodAccounts": ["80A", "Accounts attached for this period"],
  "ReturnInfoSummary/Computations/ThisPeriodComputations": ["80B", "Computations attached for this period"],
  "Turnover/Total": ["145", "Total turnover from trade"],
  "CompanyTaxCalculation/Income/Trading/Profits": ["155", "Trading profits"],
  "CompanyTaxCalculation/Income/Trading/LossesBroughtForward": ["160", "Trading losses brought forward set against trading profits"],
  "CompanyTaxCalculation/Income/Trading/NetProfits": ["165", "Net trading profits"],
  "CompanyTaxCalculation/Income/NonTradingLoanProfitsAndGains": ["170", "Bank and other interest (non-trading loan relationships)"],
  "CompanyTaxCalculation/ProfitsBeforeOtherDeductions": ["235", "Profits before other deductions and reliefs"],
  "CompanyTaxCalculation/ChargesAndReliefs/ProfitsBeforeDonationsAndGroupRelief": ["300", "Profits before qualifying donations and group relief"],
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
  "CalculationOfTaxOutstandingOrOverpaid/TaxChargeable": ["510", "Tax chargeable"],
  "CalculationOfTaxOutstandingOrOverpaid/TaxPayable": ["525", "Self-assessment of tax payable"],
  "AllowancesAndCharges/AIACapitalAllowancesInc": ["690", "Annual investment allowance"],
  "AllowancesAndCharges/MachineryAndPlantMainPool/BalancingCharges": ["705", "Main pool: balancing charges"],
  "AllowancesAndCharges/MachineryAndPlantMainPool/CapitalAllowances": ["710", "Main pool: capital allowances"],
  "QualifyingExpenditure/MachineryAndPlantExpenditure": ["760", "Qualifying expenditure: machinery and plant"],
  "Declaration/Name": ["975", "Declaration: name"],
  "Declaration/Status": ["985", "Declaration: status"],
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
  const IGNORED = new Set([
    "AttachedFiles",
    "ReturnInfoSummary/Accounts",
    "ReturnInfoSummary/Computations",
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
