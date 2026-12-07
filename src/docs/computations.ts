/**
 * iXBRL corporation tax computations (plan §3.3): HMRC CT computational
 * taxonomy (2024) plus the FRC detailed profit & loss taxonomy (2023),
 * with the FRS-102 entry point supplying the uk-core concepts.
 * Mirrors the tax engine's intermediate values one-to-one.
 *
 * Dimensional model (from the comp taxonomy's hypercubes): company-level
 * facts carry BusinessTypeDimension=Company; trade-level adjustments carry
 * Trade + Post-lossReform + UK; DPL expense lines carry
 * ExpenseTypeDimension members; totals are undimensioned. Header facts
 * (company name, UTR, period dates) are instant-period concepts.
 *
 * Trap (same as the CT600): post-2023 marginal relief reuses
 * MarginalRateReliefForRingFenceTradesPayable.
 */

import type { ReturnInput } from "../model/types.ts";
import { disallowableOf, type Computation, type FYTaxPart } from "../engine/compute.ts";
import { el, serializeDocument, type XmlElement } from "../xml/builder.ts";
import {
  context,
  defineFactSites,
  factFromSite,
  gbpUnit,
  pureUnit,
  ixHeader,
  ixhtml,
  resetFactIds,
} from "./ixbrl.ts";

// Taxonomy vintages matter to ChRIS (both proven on TPVS, error 3321):
// HMRC's standalone DPL 2021 is only accepted for periods of account to
// 31 March 2024 — its successor is the DPL inside the FRC suite — and the
// comp taxonomy must be current: 2024 covered periods only to 31 March 2026
// (errors 3318/3320 after it). The windows live in engine/taxonomyWindows.ts.
// The FRC DPL defines only the detail lines, so the FRS-102 entry point
// supplies the uk-core concepts (turnover, profit, depreciation).
export const COMPUTATIONS_IXBRL_SCHEMA_REFS = [
  "http://www.hmrc.gov.uk/schemas/ct/comp/2025-01-01/ct-comp-2025.xsd",
  "https://xbrl.frc.org.uk/dpl/2025-01-01/dpl-2025-01-01.xsd",
  "https://xbrl.frc.org.uk/FRS-102/2025-01-01/FRS-102-2025-01-01.xsd",
] as const;
const NAMESPACES = {
  "xmlns:ct-comp": "http://www.hmrc.gov.uk/schemas/ct/comp/2025-01-01",
  "xmlns:dpl": "http://xbrl.frc.org.uk/dpl/2025-01-01",
  "xmlns:uk-core": "http://xbrl.frc.org.uk/fr/2025-01-01/core",
};

const DIM_BUSINESS = "ct-comp:BusinessTypeDimension";
const DIM_LOSS_REFORM = "ct-comp:LossReformDimension";
const DIM_TERRITORY = "ct-comp:TerritoryDimension";
const DIM_EXPENSE = "dpl:ExpenseTypeDimension";

const TRADE_DIMS = {
  [DIM_BUSINESS]: "ct-comp:Trade",
  [DIM_LOSS_REFORM]: "ct-comp:Post-lossReform",
  [DIM_TERRITORY]: "ct-comp:UK",
};

/**
 * The UK-property hypercube has no typed business-name dimension. Its
 * LandlordDimension and DetailedAnalysisDimension both have taxonomy
 * defaults, so they are intentionally omitted.
 */
const PROPERTY_DIMS = {
  [DIM_BUSINESS]: "ct-comp:PropertyBusiness",
  [DIM_LOSS_REFORM]: "ct-comp:Post-lossReform",
  [DIM_TERRITORY]: "ct-comp:UK",
};

export const COMPUTATIONS_IXBRL_CONTEXT_SITES = {
  period: { signature: "duration", presence: "always" },
  company: { signature: "duration|ct-comp:BusinessTypeDimension=ct-comp:Company", presence: "always" },
  "company-end": { signature: "instant|ct-comp:BusinessTypeDimension=ct-comp:Company", presence: "always" },
  trade: { signature: "duration|ct-comp:BusinessTypeDimension=ct-comp:Trade|ct-comp:LossReformDimension=ct-comp:Post-lossReform|ct-comp:TerritoryDimension=ct-comp:UK|ct-comp:BusinessNameDimension=<ct-comp:BusinessNameDomain>", presence: "always" },
  "trade-end": { signature: "instant|ct-comp:BusinessTypeDimension=ct-comp:Trade|ct-comp:LossReformDimension=ct-comp:Post-lossReform|ct-comp:TerritoryDimension=ct-comp:UK|ct-comp:BusinessNameDimension=<ct-comp:BusinessNameDomain>", presence: "always" },
  property: { signature: "duration|ct-comp:BusinessTypeDimension=ct-comp:PropertyBusiness|ct-comp:LossReformDimension=ct-comp:Post-lossReform|ct-comp:TerritoryDimension=ct-comp:UK", presence: "conditional" },
  "dpl-admin": { signature: "duration|dpl:ExpenseTypeDimension=dpl:AdministrativeExpenses", presence: "always" },
  "dpl-costsales": { signature: "duration|dpl:ExpenseTypeDimension=dpl:CostSales", presence: "always" },
} as const;

/**
 * The 2023 UKTradeHypercube added a typed BusinessNameDimension with no
 * default, so every trade-level context must name the trade.
 */
const tradeTyped = (name: string) => ({
  "ct-comp:BusinessNameDimension": { element: "ct-comp:BusinessNameDomain", value: name },
});

/** CATO category → trade-level disallowable adjustment concept. */
type DisallowableSiteId =
  | "adjust.disallowable.staff"
  | "adjust.disallowable.premises"
  | "adjust.disallowable.repairs"
  | "adjust.disallowable.admin"
  | "adjust.disallowable.motor"
  | "adjust.disallowable.advertising"
  | "adjust.disallowable.legal"
  | "adjust.disallowable.finance"
  | "adjust.disallowable.cost-sales"
  | "adjust.disallowable.other";

const DISALLOWABLE_SITES: [keyof ReturnInput["expenses"], DisallowableSiteId, string][] = [
  ["staffCosts", "adjust.disallowable.staff", "Disallowable staff costs"],
  ["premisesCosts", "adjust.disallowable.premises", "Disallowable premises costs"],
  ["repairsAndMaintenance", "adjust.disallowable.repairs", "Disallowable repairs"],
  ["generalAdmin", "adjust.disallowable.admin", "Disallowable administrative expenses"],
  ["motorAndTravel", "adjust.disallowable.motor", "Disallowable motor and travel"],
  ["advertising", "adjust.disallowable.advertising", "Disallowable advertising"],
  ["legalAndProfessional", "adjust.disallowable.legal", "Disallowable legal and professional fees"],
  ["bankChargesAndInterest", "adjust.disallowable.finance", "Disallowable interest and financial charges"],
  ["costOfSales", "adjust.disallowable.cost-sales", "Disallowable cost of sales"],
  ["otherExpenses", "adjust.disallowable.other", "Disallowable other expenses"],
];

const fact = (
  concept: string,
  contextRef: string,
  kind: "money" | "pure" | "percentage" | "text" = "money",
  presence: "always" | "conditional" = "always",
) => ({ concept, contextRef, kind, presence });

export const COMPUTATIONS_IXBRL_FACT_SITES = defineFactSites({
  "dpl.turnover": fact("uk-core:TurnoverRevenue", "period"),
  "dpl.cost-sales": fact("dpl:PurchaseRawMaterialsConsumables", "dpl-costsales", "money", "conditional"),
  "dpl.staff": fact("dpl:StaffCostsExcludingDirectors", "dpl-admin", "money", "conditional"),
  "dpl.premises": fact("dpl:RentRatesServicesCosts", "dpl-admin", "money", "conditional"),
  "dpl.general-admin": fact("dpl:OtherOperationalAdministrationCosts", "dpl-admin", "money", "conditional"),
  "dpl.motor-travel": fact("dpl:TravelSubsistenceCosts", "dpl-admin", "money", "conditional"),
  "dpl.advertising": fact("dpl:AdvertisingPromotionsMarketingCosts", "dpl-admin", "money", "conditional"),
  "dpl.legal": fact("dpl:LegalProfessionalCosts", "dpl-admin", "money", "conditional"),
  "dpl.bank": fact("dpl:BankCharges", "dpl-admin", "money", "conditional"),
  "dpl.depreciation": fact("uk-core:DepreciationAmortisationImpairmentExpense", "period", "money", "conditional"),
  "dpl.repairs-other": fact("dpl:OtherCosts", "dpl-admin", "money", "conditional"),
  "dpl.donations": fact("dpl:CharitableDonations", "dpl-admin", "money", "conditional"),
  "dpl.total-costs": fact("dpl:TotalCosts", "period"),
  "dpl.profit-before-tax": fact("uk-core:ProfitLossBeforeTax", "period"),
  "adjust.profit-accounts": fact("ct-comp:ProfitLossPerAccounts", "trade"),
  "adjust.depreciation": fact("ct-comp:AdjustmentsDepreciationAmortisationAndLossOrProfitOnSale", "trade"),
  "adjust.donations": fact("ct-comp:AdjustmentsDonations", "trade", "money", "conditional"),
  "adjust.disallowable.staff": fact("ct-comp:AdjustmentsOtherStaffCosts", "trade", "money", "conditional"),
  "adjust.disallowable.premises": fact("ct-comp:AdjustmentsRentRatesPowerAndOtherPremisesCosts", "trade", "money", "conditional"),
  "adjust.disallowable.repairs": fact("ct-comp:AdjustmentsRepairsAndRenewals", "trade", "money", "conditional"),
  "adjust.disallowable.admin": fact("ct-comp:AdjustmentsTelephoneFaxStationeryAndOtherOfficeCosts", "trade", "money", "conditional"),
  "adjust.disallowable.motor": fact("ct-comp:AdjustmentsMotorTravelAndSubsistence", "trade", "money", "conditional"),
  "adjust.disallowable.advertising": fact("ct-comp:AdjustmentsAdvertisingAndPromotions", "trade", "money", "conditional"),
  "adjust.disallowable.legal": fact("ct-comp:AdjustmentsAccountancyLegalAndProfessionalFees", "trade", "money", "conditional"),
  "adjust.disallowable.finance": fact("ct-comp:AdjustmentsInterestAndOtherFinancialCharges", "trade", "money", "conditional"),
  "adjust.disallowable.cost-sales": fact("ct-comp:AdjustmentsOtherExpenditureNotWhollyAndExclusivelyForPurposesOfTradeOrBusiness", "trade", "money", "conditional"),
  "adjust.disallowable.other": fact("ct-comp:AdjustmentsOtherAdditions", "trade", "money", "conditional"),
  "adjust.non-trade-income": fact("ct-comp:AdjustmentsOtherDeductions", "trade", "money", "conditional"),
  "allowances.aia": fact("ct-comp:MainPoolAnnualInvestmentAllowance", "trade", "money", "conditional"),
  "allowances.zero-emission-car-fya": fact("ct-comp:MainPoolFYAForCarsWithLowCO2Emissions", "trade", "money", "conditional"),
  "allowances.wda": fact("ct-comp:MainPoolWritingDownAllowances", "trade", "money", "conditional"),
  "allowances.balancing-charge": fact("ct-comp:MainPoolBalancingCharges", "trade", "money", "conditional"),
  "allowances.pool-carried-forward": fact("ct-comp:MainPoolWrittenDownValue", "trade-end"),
  "allowances.special-pool-wda": fact("ct-comp:SpecialRatePoolWritingDownAllowance", "trade", "money", "conditional"),
  "allowances.special-pool-balancing-charge": fact("ct-comp:SpecialRatePoolBalancingCharge", "trade", "money", "conditional"),
  "allowances.special-pool-carried-forward": fact("ct-comp:SpecialRatePoolWrittenDownValue", "trade-end", "money", "conditional"),
  "trade.adjusted-profit": fact("ct-comp:AdjustedProfitForThePeriod", "trade", "money", "conditional"),
  "trade.adjusted-loss": fact("ct-comp:AdjustedLossOfPeriod", "trade", "money", "conditional"),
  "company.adjusted-profit": fact("ct-comp:AdjustedTradingProfitOfThisPeriod", "company", "money", "conditional"),
  "company.net-trading-profit": fact("ct-comp:NetTradingProfits", "company", "money", "conditional"),
  "property.profit-accounts": fact("ct-comp:ProfitLossPerAccounts", "property", "money", "conditional"),
  "property.receipts-accounts": fact("ct-comp:AdjustmentsPropertyReceiptsPerAccounts", "property", "money", "conditional"),
  "property.expenses-accounts": fact("ct-comp:AdjustmentsPropertyExpensesPerAccounts", "property", "money", "conditional"),
  "property.adjusted-profit": fact("ct-comp:AdjustedProfitForThePeriod", "property", "money", "conditional"),
  "property.income": fact("ct-comp:IncomeFromAPropertyBusiness", "company", "money", "conditional"),
  "losses.bf-trading": fact("ct-comp:TradingLossesBroughtForwardSetAgainstTradingProfits", "company", "money", "conditional"),
  "losses.bf-total": fact("ct-comp:TradingLossesBroughtForwardSetAgainstTotalProfits", "company", "money", "conditional"),
  "losses.same-period": fact("ct-comp:TradingLossesOfThisOrLaterAP", "company", "money", "conditional"),
  "losses.carried-back": fact("ct-comp:LossesCarriedBack", "trade", "money", "conditional"),
  "losses.carried-forward": fact("ct-comp:BalanceOfLossesBroughtForwardCarriedForward", "trade-end", "money", "conditional"),
  "profits.before-reliefs": fact("ct-comp:ProfitsBeforeOtherDeductionsAndReliefs", "company"),
  "donations.charitable": fact("ct-comp:QualifyingCharitableDonationsToUKCharities", "company", "money", "conditional"),
  "donations.governing-body": fact("ct-comp:QualifyingGrassrootsSportPaymentsToASportGoverningBody", "company", "money", "conditional"),
  "donations.direct-allowed": fact("ct-comp:DirectGrassrootsSportPaymentsWithinDirectPaymentLimit", "company", "money", "conditional"),
  "donations.direct-excess": fact("ct-comp:DirectGrassrootsSportPaymentsThatExceedDirectPaymentLimit", "company", "money", "conditional"),
  "donations.qualifying-total": fact("ct-comp:QualifyingDonations", "company", "money", "conditional"),
  "profits.taxable-total": fact("ct-comp:TotalProfitsChargeableToCorporationTax", "company"),
  "tax.associated-companies": fact("ct-comp:NumberOfAssociatedCompaniesInThisPeriod", "company", "pure", "conditional"),
  "tax.fy1.profits": fact("ct-comp:FY1AmountOfProfitChargeableAtFirstRate", "company"),
  "tax.fy1.rate": fact("ct-comp:FY1FirstRateOfTax", "company", "percentage"),
  "tax.fy1.tax": fact("ct-comp:FY1TaxAtFirstRate", "company"),
  "tax.fy2.profits": fact("ct-comp:FY2AmountOfProfitChargeableAtFirstRate", "company", "money", "conditional"),
  "tax.fy2.rate": fact("ct-comp:FY2FirstRateOfTax", "company", "percentage", "conditional"),
  "tax.fy2.tax": fact("ct-comp:FY2TaxAtFirstRate", "company", "money", "conditional"),
  "tax.corporation-chargeable": fact("ct-comp:CorporationTaxChargeable", "company"),
  "tax.marginal-relief": fact("ct-comp:MarginalRateReliefForRingFenceTradesPayable", "company", "money", "conditional"),
  "tax.s455": fact("ct-comp:TaxPayableOnLoansToParticipators", "company", "money", "conditional"),
  "tax.chargeable": fact("ct-comp:TaxChargeable", "company"),
  "tax.payable": fact("ct-comp:TaxPayable", "company"),
  "header.company-name": fact("ct-comp:CompanyName", "company-end", "text"),
  "header.tax-reference": fact("ct-comp:TaxReference", "company-end", "text"),
  "header.return-start": fact("ct-comp:StartOfPeriodCoveredByReturn", "company-end", "text"),
  "header.return-end": fact("ct-comp:EndOfPeriodCoveredByReturn", "company-end", "text"),
  "header.accounts-start": fact("ct-comp:PeriodOfAccountStartDate", "company-end", "text"),
  "header.accounts-end": fact("ct-comp:PeriodOfAccountEndDate", "company-end", "text"),
  "header.partner": fact("ct-comp:CompanyIsAPartnerInAFirm", "company", "text"),
});

type ComputationsFactSiteId = keyof typeof COMPUTATIONS_IXBRL_FACT_SITES;

function line(label: string, fact: XmlElement | string): XmlElement {
  return el("tr", {}, el("td", {}, label), el("td", { class: "num" }, fact));
}

/** A whole-pound figure with no XBRL tag, formatted as money() formats one. */
function wholePounds(pence: number): string {
  return Math.abs(Math.round(pence / 100)).toLocaleString("en-GB");
}

/** A rate as a plain percentage label, e.g. 0.18 → "18%". */
function percent(value: number): string {
  return `${Number((value * 100).toFixed(2))}%`;
}

export function buildComputations(input: ReturnInput, comp: Computation): string {
  resetFactIds();
  const emit = (siteId: ComputationsFactSiteId, value: number | string) =>
    factFromSite(COMPUTATIONS_IXBRL_FACT_SITES, siteId, value);
  const c = input.company;
  const e = input.expenses;
  const num = c.registrationNumber;

  const contexts = [
    context({ id: "period", companyNumber: num, period: { start: c.periodStart, end: c.periodEnd } }),
    context({
      id: "company",
      companyNumber: num,
      period: { start: c.periodStart, end: c.periodEnd },
      dimensions: { [DIM_BUSINESS]: "ct-comp:Company" },
    }),
    context({
      id: "company-end",
      companyNumber: num,
      period: { instant: c.periodEnd },
      dimensions: { [DIM_BUSINESS]: "ct-comp:Company" },
    }),
    context({
      id: "trade",
      companyNumber: num,
      period: { start: c.periodStart, end: c.periodEnd },
      dimensions: TRADE_DIMS,
      typedDimensions: tradeTyped(c.name),
    }),
    context({
      id: "trade-end",
      companyNumber: num,
      period: { instant: c.periodEnd },
      dimensions: TRADE_DIMS,
      typedDimensions: tradeTyped(c.name),
    }),
    ...(comp.propertyReceipts > 0
      ? [
          context({
            id: "property",
            companyNumber: num,
            period: { start: c.periodStart, end: c.periodEnd },
            dimensions: PROPERTY_DIMS,
          }),
        ]
      : []),
    context({
      id: "dpl-admin",
      companyNumber: num,
      period: { start: c.periodStart, end: c.periodEnd },
      dimensions: { [DIM_EXPENSE]: "dpl:AdministrativeExpenses" },
    }),
    context({
      id: "dpl-costsales",
      companyNumber: num,
      period: { start: c.periodStart, end: c.periodEnd },
      dimensions: { [DIM_EXPENSE]: "dpl:CostSales" },
    }),
  ];

  const disallowableRows: XmlElement[] = [];
  for (const [key, siteId, label] of DISALLOWABLE_SITES) {
    if (key === "depreciationAndDisposalLosses") continue;
    const disallowable = disallowableOf(e, key);
    if (disallowable > 0) {
      disallowableRows.push(line(label, emit(siteId, disallowable)));
    }
  }

  const fyBlock = (part: FYTaxPart, which: "FY1" | "FY2"): XmlElement[] => [
    line(
      `Financial year ${part.fy}: profits chargeable`,
      emit(`tax.${which.toLowerCase()}.profits` as ComputationsFactSiteId, part.profits),
    ),
    line("Rate", emit(`tax.${which.toLowerCase()}.rate` as ComputationsFactSiteId, part.rateApplied)),
    line("Tax", emit(`tax.${which.toLowerCase()}.tax` as ComputationsFactSiteId, part.taxBeforeMarginalRelief)),
  ];

  const fyOne = comp.fyParts[0]!;
  const fyTwo = comp.fyParts[1];

  const dplTotal =
    e.costOfSales.total +
    e.staffCosts.total +
    e.premisesCosts.total +
    e.repairsAndMaintenance.total +
    e.generalAdmin.total +
    e.motorAndTravel.total +
    e.advertising.total +
    e.legalAndProfessional.total +
    e.bankChargesAndInterest.total +
    e.depreciationAndDisposalLosses +
    e.otherExpenses.total +
    comp.propertyExpenses +
    comp.donationsPaid;

  const detailedPL = el(
    "table",
    { class: "statement" },
    el("caption", {}, "Detailed profit and loss"),
    line("Turnover", emit("dpl.turnover", comp.turnover)),
    comp.propertyReceipts > 0
      ? line("Property income", wholePounds(comp.propertyReceipts))
      : "",
    e.costOfSales.total > 0
      ? line("Cost of sales", emit("dpl.cost-sales", e.costOfSales.total))
      : "",
    e.staffCosts.total > 0
      ? line("Staff costs", emit("dpl.staff", e.staffCosts.total))
      : "",
    e.premisesCosts.total > 0
      ? line("Premises costs", emit("dpl.premises", e.premisesCosts.total))
      : "",
    e.generalAdmin.total > 0
      ? line("General administrative expenses", emit("dpl.general-admin", e.generalAdmin.total))
      : "",
    e.motorAndTravel.total > 0
      ? line("Motor and travel", emit("dpl.motor-travel", e.motorAndTravel.total))
      : "",
    e.advertising.total > 0
      ? line("Advertising and promotion", emit("dpl.advertising", e.advertising.total))
      : "",
    e.legalAndProfessional.total > 0
      ? line("Legal and professional fees", emit("dpl.legal", e.legalAndProfessional.total))
      : "",
    e.bankChargesAndInterest.total > 0
      ? line("Bank charges and interest", emit("dpl.bank", e.bankChargesAndInterest.total))
      : "",
    e.depreciationAndDisposalLosses > 0
      ? line("Depreciation", emit("dpl.depreciation", e.depreciationAndDisposalLosses))
      : "",
    e.repairsAndMaintenance.total + e.otherExpenses.total > 0
      ? line("Repairs and other expenses", emit("dpl.repairs-other", e.repairsAndMaintenance.total + e.otherExpenses.total))
      : "",
    comp.propertyExpenses > 0
      ? line("Property expenses", wholePounds(comp.propertyExpenses))
      : "",
    comp.donationsPaid > 0
      ? line("Charitable and sport donations", emit("dpl.donations", comp.donationsPaid))
      : "",
    line("Total costs", emit("dpl.total-costs", dplTotal)),
    line("Profit before tax", emit("dpl.profit-before-tax", comp.profitPerAccountsBeforeTax)),
  );

  const propertyComputation =
    comp.propertyReceipts > 0
      ? el(
          "table",
          { class: "statement" },
          el("caption", {}, "UK property business computation"),
          line(
            "Property receipts per accounts",
            emit("property.receipts-accounts", comp.propertyReceipts),
          ),
          line(
            "Less: property expenses per accounts",
            emit("property.expenses-accounts", comp.propertyExpenses),
          ),
          line(
            "Profit per accounts",
            emit("property.profit-accounts", comp.propertyBusinessProfit),
          ),
          line(
            "Adjusted profit for the period",
            emit("property.adjusted-profit", comp.propertyBusinessProfit),
          ),
          line(
            "Income from a UK property business",
            emit("property.income", comp.wholePounds.propertyBusinessIncome),
          ),
        )
      : "";

  const computation = el(
    "table",
    { class: "statement" },
    el("caption", {}, "Computation of adjusted trading profit"),
    line("Profit per accounts", emit("adjust.profit-accounts", comp.profitPerAccountsBeforeTax)),
    line(
      "Depreciation added back",
      emit("adjust.depreciation", comp.depreciationAddedBack),
    ),
    comp.donationsAddedBack > 0
      ? line("Donations added back", emit("adjust.donations", comp.donationsAddedBack))
      : "",
    ...disallowableRows,
    comp.nonTradeIncomeDeducted > 0
      ? line("Less: non-trade income", emit("adjust.non-trade-income", comp.nonTradeIncomeDeducted))
      : "",
    comp.aiaClaimed > 0
      ? line("Annual investment allowance", emit("allowances.aia", comp.aiaClaimed))
      : "",
    comp.zeroEmissionCarFyaClaimed > 0
      ? line(
          "First year allowance on zero-emission cars (100%)",
          emit("allowances.zero-emission-car-fya", comp.zeroEmissionCarFyaClaimed),
        )
      : "",
    comp.wdaClaimed > 0
      ? line(
          `Main pool writing down allowance (${percent(comp.mainPoolWdaRate)})`,
          emit("allowances.wda", comp.wdaClaimed),
        )
      : "",
    comp.balancingCharge > 0
      ? line("Balancing charge", emit("allowances.balancing-charge", comp.balancingCharge))
      : "",
    line("Main pool written down value carried forward", emit("allowances.pool-carried-forward", comp.mainPoolCarriedForward)),
    // Cars over 50g/km (D6): shown only for a company that has the pool.
    comp.specialPoolWdaClaimed > 0
      ? line(
          `Special rate pool writing down allowance (${percent(comp.specialPoolWdaRate)})`,
          emit("allowances.special-pool-wda", comp.specialPoolWdaClaimed),
        )
      : "",
    comp.specialPoolBalancingCharge > 0
      ? line("Special rate pool balancing charge", emit("allowances.special-pool-balancing-charge", comp.specialPoolBalancingCharge))
      : "",
    comp.specialPoolAfterAdditionsAndDisposals > 0 || comp.specialPoolBalancingCharge > 0
      ? line("Special rate pool written down value carried forward", emit("allowances.special-pool-carried-forward", comp.specialPoolCarriedForward))
      : "",
    comp.tradingProfit > 0
      ? line(
          "Adjusted profit for the period",
          emit("trade.adjusted-profit", comp.tradingProfit),
        )
      : "",
    comp.tradingLossArising > 0
      ? line("Adjusted trading loss of the period", emit("trade.adjusted-loss", comp.tradingLossArising))
      : "",
    // These are the company-level CT600 boxes, not intermediate trade
    // arithmetic. In particular AdjustedTradingProfitOfThisPeriod is box
    // 155: emitting the pre-capital-allowance result here used to create a
    // negative "profit" fact for loss cases, which HMRC.5.3 correctly
    // rejects. A single-trade return still carries both the trade-level
    // adjusted result above and the company aggregate here.
    comp.tradingProfit > 0
      ? line(
          "Adjusted trading profit of this period",
          emit("company.adjusted-profit", comp.wholePounds.tradingProfit),
        )
      : "",
    comp.tradingProfit > 0
      ? line(
          "Net trading profits",
          emit("company.net-trading-profit", comp.wholePounds.netTradingProfits),
        )
      : "",
    comp.lossesUsedAgainstTrading > 0
      ? line(
          "Trading losses brought forward set against trading profits",
          emit("losses.bf-trading", comp.lossesUsedAgainstTrading),
        )
      : "",
    comp.lossesUsedAgainstOtherProfits > 0
      ? line(
          "Trading losses brought forward set against total profits",
          emit("losses.bf-total", comp.lossesUsedAgainstOtherProfits),
        )
      : "",
    comp.lossSetAgainstSamePeriod > 0
      ? line(
          "Loss of this period set against total profits (s37(3)(a) CTA 2010)",
          emit("losses.same-period", comp.lossSetAgainstSamePeriod),
        )
      : "",
    // Both of these are members of the UK trade hypercube, not the
    // company-level one: they carry the trade dimensions, and the balance
    // carried forward is an instant fact at the period end. Arelle rejects
    // them (xbrldie:PrimaryItemDimensionallyInvalidError) in a company context.
    comp.lossCarriedBack > 0
      ? line(
          "Loss carried back to the previous accounting period (s37(3)(b) CTA 2010)",
          emit("losses.carried-back", comp.lossCarriedBack),
        )
      : "",
    comp.lossesCarriedForward > 0
      ? line(
          "Trading losses carried forward",
          emit("losses.carried-forward", comp.lossesCarriedForward),
        )
      : "",
    line("Profits before other deductions and reliefs", emit("profits.before-reliefs", comp.tradingProfit - comp.lossesUsedAgainstTrading + comp.nonTradingProfits)),
    ...(comp.qualifyingDonationsUsed > 0
      ? [
          (input.donations?.charitable ?? 0) > 0
            ? line(
                "Qualifying charitable donations (UK charities and CASCs)",
                emit("donations.charitable", input.donations!.charitable),
              )
            : "",
          (input.donations?.grassrootsBody ?? 0) > 0
            ? line(
                "Grassroots sport payments to a qualifying governing body",
                emit("donations.governing-body", input.donations!.grassrootsBody),
              )
            : "",
          comp.grassrootsDirectAllowed > 0
            ? line(
                "Direct grassroots sport payments (within the £2,500 limit)",
                emit("donations.direct-allowed", comp.grassrootsDirectAllowed),
              )
            : "",
          (input.donations?.grassrootsDirect ?? 0) > comp.grassrootsDirectAllowed
            ? line(
                "Direct grassroots sport payments over the limit (no relief)",
                emit("donations.direct-excess", input.donations!.grassrootsDirect - comp.grassrootsDirectAllowed),
              )
            : "",
          line(
            "Qualifying donations deducted",
            emit("donations.qualifying-total", comp.qualifyingDonationsUsed),
          ),
        ]
      : []),
    line("Total profits chargeable to corporation tax", emit("profits.taxable-total", comp.taxableTotalProfits)),
  );

  const taxCalc = el(
    "table",
    { class: "statement" },
    el("caption", {}, "Computation of tax chargeable"),
    input.company.associatedCompanies > 0
      ? line(
          "Associated companies",
          emit("tax.associated-companies", input.company.associatedCompanies),
        )
      : "",
    ...fyBlock(fyOne, "FY1"),
    ...(fyTwo ? fyBlock(fyTwo, "FY2") : []),
    line("Corporation tax chargeable", emit("tax.corporation-chargeable", comp.corporationTaxDue + comp.totalMarginalRelief)),
    comp.totalMarginalRelief > 0
      ? line("Marginal relief", emit("tax.marginal-relief", comp.totalMarginalRelief))
      : "",
    comp.s455TaxPayable > 0
      ? line(
          "Tax payable on loans to participators (s455 CTA 2010)",
          emit("tax.s455", comp.s455TaxPayable),
        )
      : "",
    line("Tax chargeable", emit("tax.chargeable", comp.totalTaxPayable)),
    line("Tax payable", emit("tax.payable", comp.totalTaxPayable)),
  );

  const headerFacts = [
    emit("header.company-name", c.name),
    emit("header.tax-reference", c.utr),
    emit("header.return-start", c.periodStart),
    emit("header.return-end", c.periodEnd),
    // Required alongside CompanyName by the taxonomy's mandatory-items
    // arcs (proven on TPVS). Partnerships are out of scope (plan §1).
    emit("header.accounts-start", c.periodStart),
    emit("header.accounts-end", c.periodEnd),
    emit("header.partner", "false"),
  ];

  const doc = ixhtml(
    NAMESPACES,
    el("head", {}, el("title", {}, `${c.name} — Corporation tax computations`)),
    el(
      "body",
      {},
      el(
        "div",
        { style: "display:none" },
        el(
          "ix:header",
          {},
          el("ix:hidden", {}, ...headerFacts),
          el(
            "ix:references",
            {},
            ...COMPUTATIONS_IXBRL_SCHEMA_REFS.map((href) =>
              el("link:schemaRef", { "xlink:type": "simple", "xlink:href": href }),
            ),
          ),
          el("ix:resources", {}, ...contexts, gbpUnit(), pureUnit()),
        ),
      ),
      el("h1", {}, `${c.name}`),
      el("h2", {}, `Corporation tax computations for the period ${c.periodStart} to ${c.periodEnd}`),
      detailedPL,
      propertyComputation,
      computation,
      taxCalc,
    ),
  );
  return serializeDocument(doc);
}
