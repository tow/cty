/**
 * HMRC's business rules (vendor/hmrc/CT-2014-v1-994.sch) are each written
 * against one element path under the IRenvelope, so a rule can fire only when
 * the product emits that element. The filing-universe report records which
 * rule contexts the universe can reach (`schematronRuleCoverage`: 65 of 620);
 * this file is the reviewed account of every context it cannot. Each pattern
 * names the product boundary that keeps the element out (plan 2.5).
 *
 * A pattern is a path prefix. The test holds three things: every unreachable
 * context in the report matches exactly one pattern; every pattern matches at
 * least one unreachable context (no stale reasons); and no pattern matches a
 * reachable context (no stale claims). A reason that says GAP is not a
 * boundary: it is an accepted input the universe does not yet model.
 */

export interface UnreachableRules {
  /** Element-path prefix under the IRenvelope, no namespace prefixes. */
  prefix: string;
  /** The scope boundary or product decision that keeps the element out. */
  reason: string;
}

const R = "CompanyTaxReturn";
const CALC = `${R}/CompanyTaxCalculation`;
const each = (prefixes: string[], reason: string): UnreachableRules[] => prefixes.map((prefix) => ({ prefix, reason }));

export const UNREACHABLE_RULE_CONTEXTS: readonly UnreachableRules[] = [
  // ---- Whole regimes outside the product (architecture.md §1, the situations list) ----
  { prefix: `${R}/CreativeIndustries`, reason: "Creative-industry reliefs: a supplementary regime CTY does not prepare (extra pages)." },
  { prefix: `${R}/EnhancedExpenditure`, reason: "Enhanced R&D and creative expenditure (boxes 655–680): R&D and creative reliefs are refused." },
  { prefix: `${R}/ResearchAndDevelopment`, reason: "R&D relief is refused (situations list, D15 discussion)." },
  { prefix: `${R}/ResidentialPropertyDeveloperTax`, reason: "RPDT applies to large residential developers, far above micro-entity size." },
  ...each([`${R}/NorthernIreland`, `${R}/NorthernIrelandInformation`, `${R}/CompanyInformation/NorthernIreland`, `${CALC}/NorthernIrelandProfitsIncluded`],
    "The Northern Ireland rate was never commenced; no return uses these boxes."),
  ...each([`${R}/RingFenceTrade`, `${CALC}/RingFenceProfitsIncluded`, `${R}/CalculationOfTaxOutstandingOrOverpaid/SupplementaryCharge`],
    "Oil and gas ring-fence trades: outside scope."),
  ...each([`${R}/EnergyProfitsLevy`, `${R}/CalculationOfTaxOutstandingOrOverpaid/EGLpayable`, `${R}/CalculationOfTaxOutstandingOrOverpaid/EOGPLpayable`],
    "Energy profits and electricity generator levies: oil, gas and generation companies only."),
  ...each([`${R}/TonnageTax`, `${CALC}/Income/TonnageTaxProfits`], "Tonnage tax: shipping companies only."),
  { prefix: `${R}/Charity`, reason: "Charities are refused (situations list); CT600E is not prepared." },
  ...each([`${R}/ControlledForeignCompanies`, `${R}/CalculationOfTaxOutstandingOrOverpaid/CFCtaxPayable`, `${R}/CalculationOfTaxOutstandingOrOverpaid/CFCandBankLevyTotal`],
    "Controlled foreign companies and the bank levy: groups and banks, outside scope."),
  { prefix: `${R}/Freeports`, reason: "Freeport and investment-zone allowances: not offered; the equipment path is AIA." },
  ...each([`${R}/RestitutionTax`, `${R}/CalculationOfTaxOutstandingOrOverpaid/RestitutionTax`, `${R}/CalculationOfTaxOutstandingOrOverpaid/TaxPayableIncludingRestitutionTax`],
    "Restitution interest: a special rate on HMRC restitution payments no micro-entity receives."),
  { prefix: `${R}/CrossBorderRoyalties`, reason: "Cross-border royalty withholding: outside scope." },
  { prefix: `${R}/Insurance`, reason: "Insurers are refused (situations list)." },
  { prefix: `${R}/TaxReconciliation`, reason: "Tax already paid, group refunds and credits surrendered: CTY files an original return with nothing paid or surrendered." },

  // ---- Groups ----
  ...each([`${R}/GroupAndConsortium`, `${CALC}/ChargesAndReliefs/GroupRelief`, `${CALC}/ChargesAndReliefs/GroupReliefForCarriedForwardLosses`, `${R}/LossesDeficitsAndExcess`, `${R}/IndicatorsAndInformation/NumberOf51groupCompanies`],
    "Group relief, surrender and 51% group counts: parents and subsidiaries are refused (situations list)."),
  { prefix: `${R}/IndicatorsAndInformation/VeryLargeQIPs`, reason: "Quarterly instalments for very large companies: far above micro-entity size." },
  { prefix: `${R}/ReturnInfoSummary/TransferPricing`, reason: "Transfer pricing: micro-entities are SME-exempt and CTY does not ask." },

  // ---- Other supplementary pages ----
  ...each(["B", "C", "D", "E", "F", "G", "H", "I", "K", "L", "M", "N", "P"].map((page) => `${R}/ReturnInfoSummary/SupplementaryPages/CT600${page}`),
    "Only CT600A and CT600J are prepared; every other supplementary page is refused by name (extra pages)."),

  // ---- Capital allowances beyond AIA, WDA and the zero-emission car ----
  ...each([
    `${R}/AllowancesAndCharges/BusinessPremisesRenovationIncluded`, `${R}/AllowancesAndCharges/ElectricChargePoints`,
    `${R}/AllowancesAndCharges/EnterpriseZones`, `${R}/AllowancesAndCharges/FullExpensing`,
    `${R}/AllowancesAndCharges/MachineryAndPlantSpecialRateAllowance`, `${R}/AllowancesAndCharges/MachineryAndPlantSuperDeduction`,
    `${R}/AllowancesAndCharges/StructuresAndBuildingsCapitalAllowances`, `${R}/AllowancesAndCharges/ZeroEmissionsGoodsVehicles`,
    `${R}/NotIncluded`, `${R}/QualifyingExpenditure`,
  ], "Allowances CTY does not claim (special rate, super-deduction, full expensing, structures and buildings, enterprise zones, charge points, goods vehicles, renovation), the non-trade 'not included' boxes, and the optional qualifying-expenditure information boxes 760–775. Equipment is AIA and main-pool WDA (D6)."),

  // ---- Income and deductions of investment companies and other loss types ----
  ...each([`${CALC}/Income/DeductedIncome`, `${CALC}/Income/NonLoanAnnuitiesAnnualPaymentsDiscounts`, `${CALC}/Income/NonUKdividends`, `${CALC}/LossesBroughtForward`, `${CALC}/NonTradeDeficitsOnLoans`],
    "Income with tax deducted, annuities, non-UK dividends, losses against investment income and non-trade loan deficits: investment-company income CTY does not model. Bank interest received is the one non-trade income; interest paid is a trade expense category."),
  ...each([`${CALC}/DeductionsAndReliefs/CapitalAllowances`, `${CALC}/DeductionsAndReliefs/ManagementExpenses`, `${CALC}/DeductionsAndReliefs/NonTradeCapitalAllowances`, `${CALC}/DeductionsAndReliefs/CarriedForwardNonTradeDeficits`, `${CALC}/DeductionsAndReliefs/NonTradeDeficits`, `${CALC}/DeductionsAndReliefs/NonTradingLossIntangibles`, `${CALC}/DeductionsAndReliefs/UnquotedShares`],
    "Management expenses, non-trade capital allowances and deficits, intangibles losses, share-loss relief: investment-company deductions outside a single trade."),
  { prefix: `${CALC}/DeductionsAndReliefs/UKpropertyBusinessLosses`, reason: "Property losses are refused (D5: expenses may not exceed the rent)." },
  { prefix: `${CALC}/DeductionsAndReliefs/TradingLossesCarriedBack`, reason: "Box 275 is the receiving period's box: CTY files the loss-making period and claims by box 45; HMRC amends the earlier period." },
  { prefix: `${CALC}/ChargeableGains`, reason: "Chargeable gains are refused (situations list)." },
  { prefix: `${CALC}/CJRS`, reason: "Coronavirus support schemes: closed; no return in scope reports them." },
  { prefix: `${R}/CalculationOfTaxOutstandingOrOverpaid/CJRSoverpaymentsNowDue`, reason: "Coronavirus support schemes: closed; no return in scope reports them." },
  { prefix: `${CALC}/TaxReliefsAndDeductions`, reason: "Double taxation relief, community investment relief and advance corporation tax: none arise for a UK-only micro-entity." },
  { prefix: `${CALC}/CorporationTaxChargeable/AssociatedCompanies/AssociatedCompaniesFinancialYears`, reason: "One associated-company count for the whole period; the per-financial-year split (boxes 327/328) is for a count that changes at 1 April, which CTY does not ask." },
  { prefix: `${R}/CalculationOfTaxOutstandingOrOverpaid/RPDTpayable`, reason: "RPDT applies to large residential developers, far above micro-entity size." },
  { prefix: `${R}/CalculationOfTaxOutstandingOrOverpaid/IncomeTax`, reason: "Income tax repayable: no income is received net of tax." },

  // ---- Loans to participators: Part 3 ----
  ...each([`${R}/LoansByCloseCompanies/LoanLaterReliefNow`, `${R}/CalculationOfTaxOutstandingOrOverpaid/CT600AreliefDue`],
    "CT600A Part 3 — relief now for a loan reported on an earlier return — is refused (plan §6)."),

  // ---- Repayments and attachments ----
  { prefix: `${R}/OverpaymentsAndRepayments`, reason: "Repayment goes to the company's own account; no nominee, no surrendered refund, no R&D, creative, land-remediation or first-year credits." },
  ...each([`${R}/AttachedFiles/Attachment`, `${R}/AttachedFiles/XBRLsubmission/Accounts/Extension`, `${R}/AttachedFiles/XBRLsubmission/Computation/Extension`, `${R}/AttachedFiles/XBRLsubmission/Accounts/Instance/InlineXBRLDocument`, `${R}/AttachedFiles/XBRLsubmission/Computation/Instance/InlineXBRLDocument`],
    "Attachments are the two base64-encoded iXBRL documents only: no PDFs, no taxonomy extensions, no un-encoded inline documents."),

  // ---- GAP: an accepted input the universe does not model ----
  { prefix: `${CALC}/Income/PropertyBusinessIncome`, reason: "GAP — incidental property income (D5) is accepted and fills box 190, but the filing universe has no property factor, so no universe document emits it and its rules have never run in bulk. Plan 2.11." },
];
