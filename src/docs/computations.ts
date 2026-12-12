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
import { carHireAddBack, donationsName, type Computation, type FYTaxPart } from "../engine/compute.ts";
import { longDate } from "../engine/dates.ts";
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

/**
 * The list of costs that can't be claimed (D30 as amended 2026-12-07), each
 * on its own line under HMRC's concept for why it is not allowable.
 * Donations are added back on their own line, and an amount a save from
 * before the list gave per row joins "anything else": one concept per context.
 */
type AddBackSiteId =
  | "adjust.entertaining"
  | "adjust.penalties-fines"
  | "adjust.capital-expenditure"
  | "adjust.unpaid-remuneration"
  | "adjust.leased-cars"
  | "adjust.other-additions";

const fact = (
  concept: string,
  contextRef: string,
  kind: "money" | "pure" | "percentage" | "text" = "money",
  presence: "always" | "conditional" = "always",
) => ({ concept, contextRef, kind, presence });

/** A tax figure, in pounds and pence as the CT600 sends it. */
const taxFact = (concept: string, presence: "always" | "conditional" = "always") =>
  ({ ...fact(concept, "company", "money", presence), pence: true as const });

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
  "dpl.total-costs": fact("dpl:TotalCosts", "period"),
  "dpl.profit-before-tax": fact("uk-core:ProfitLossBeforeTax", "period"),
  "adjust.profit-accounts": fact("ct-comp:ProfitLossPerAccounts", "trade"),
  "adjust.depreciation": fact("ct-comp:AdjustmentsDepreciationAmortisationAndLossOrProfitOnSale", "trade"),
  "adjust.donations": fact("ct-comp:AdjustmentsDonations", "trade", "money", "conditional"),
  "adjust.entertaining": fact("ct-comp:AdjustmentsEntertaining", "trade", "money", "conditional"),
  "adjust.penalties-fines": fact("ct-comp:AdjustmentsPenaltiesAndFines", "trade", "money", "conditional"),
  "adjust.capital-expenditure": fact("ct-comp:AdjustmentsCapitalExpenditure", "trade", "money", "conditional"),
  "adjust.unpaid-remuneration": fact("ct-comp:AdjustmentsStaffRemunerationIncludingWagesSalariesAndSocialSecurity", "trade", "money", "conditional"),
  "adjust.leased-cars": fact("ct-comp:AdjustmentsLeasedCars", "trade", "money", "conditional"),
  "adjust.other-additions": fact("ct-comp:AdjustmentsOtherAdditions", "trade", "money", "conditional"),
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
  "tax.fy1.tax": taxFact("ct-comp:FY1TaxAtFirstRate"),
  "tax.fy2.profits": fact("ct-comp:FY2AmountOfProfitChargeableAtFirstRate", "company", "money", "conditional"),
  "tax.fy2.rate": fact("ct-comp:FY2FirstRateOfTax", "company", "percentage", "conditional"),
  "tax.fy2.tax": taxFact("ct-comp:FY2TaxAtFirstRate", "conditional"),
  "tax.corporation-chargeable": taxFact("ct-comp:CorporationTaxChargeable"),
  "tax.marginal-relief": taxFact("ct-comp:MarginalRateReliefForRingFenceTradesPayable", "conditional"),
  "tax.s455": taxFact("ct-comp:TaxPayableOnLoansToParticipators", "conditional"),
  "tax.chargeable": taxFact("ct-comp:TaxChargeable"),
  "tax.payable": taxFact("ct-comp:TaxPayable"),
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
function wholePounds(pence: number, round: "nearest" | "down" = "nearest"): string {
  return Math.abs(round === "down" ? Math.floor(pence / 100) : Math.round(pence / 100)).toLocaleString("en-GB");
}

/**
 * Whole pounds (kept in pence) for lines that add up to a total already
 * fixed: each is rounded down, then the ones with the most pence are
 * rounded up until the lines reach the total. Undefined when no rounding
 * of each line up or down reaches it.
 */
function poundsReaching(lines: number[], total: number): number[] | undefined {
  const out = lines.map((pence) => Math.floor(pence / 100) * 100);
  const short = (total - out.reduce((sum, pence) => sum + pence, 0)) / 100;
  const withPence = lines.map((pence, i) => [pence - out[i]!, i] as const).filter(([over]) => over > 0).sort((a, b) => b[0] - a[0]);
  if (short < 0 || short > withPence.length) return undefined;
  for (const [, i] of withPence.slice(0, short)) out[i]! += 100;
  return out;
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
  // A figure that is also a CT600 box is the box's own figure, so the
  // computation and the return it supports never differ: whole pounds
  // rounded down for turnover, income and profits (`wp`, `down`), pounds
  // and pence for tax (the `taxFact` sites). The profit per accounts drops
  // its pence too (a loss as box 780 drops them), so an apportioned result
  // with nothing to adjust is the same figure on both lines. Each table
  // then adds up to those figures: the costs, and the two writing down
  // allowances (not boxes on their own: 695 and 705 add the annual
  // investment allowance in), are each rounded up or down to the pound so
  // that the lines shown reach the figure below them. Whether a line is
  // shown still follows the exact figure: under a pound of relief is a
  // line of 0.
  const wp = comp.wholePounds;
  const down = (siteId: ComputationsFactSiteId, pence: number) =>
    factFromSite(COMPUTATIONS_IXBRL_FACT_SITES, siteId, pence, { round: "down" });
  const floor = (pence: number) => Math.floor(pence / 100) * 100;
  const nearest = (pence: number) => Math.round(pence / 100) * 100;
  const sum = (lines: number[]) => lines.reduce((total, pence) => total + pence, 0);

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

  const listed = (key: keyof NonNullable<typeof e.notAllowable>) => e.notAllowable?.[key] ?? 0;
  const rowParts = (["costOfSales", "staffCosts", "premisesCosts", "repairsAndMaintenance", "generalAdmin", "motorAndTravel",
    "advertising", "legalAndProfessional", "bankChargesAndInterest", "otherExpenses"] as const).reduce((sum, key) => sum + e[key].disallowable, 0);
  const addBacks: [AddBackSiteId, string, number][] = [
    ["adjust.entertaining", "Entertaining", listed("entertaining")],
    ["adjust.penalties-fines", "Fines and penalties", listed("finesAndPenalties")],
    ["adjust.capital-expenditure", "Fees for buying a building or land", listed("buildingOrLandFees")],
    ["adjust.unpaid-remuneration", "Pay unpaid nine months after the period end", listed("unpaidPay")],
    ["adjust.leased-cars", "15% of the lease or hire of a car over 50g/km", carHireAddBack(e)],
    ["adjust.other-additions", "Other costs HMRC doesn't allow", listed("other") + rowParts],
  ];
  const shownAddBacks = addBacks.filter(([, , pence]) => pence > 0);
  const disallowableRows: XmlElement[] = shownAddBacks
    .map(([siteId, label, pence]) => line(label, emit(siteId, pence)));
  const donationsAddedBack = comp.donationsAddedBack;

  const fyBlock = (part: FYTaxPart, which: "FY1" | "FY2"): XmlElement[] => [
    line(
      `Financial year ${part.fy}: profits chargeable`,
      emit(`tax.${which.toLowerCase()}.profits` as ComputationsFactSiteId, part.profits),
    ),
    line("Rate of tax (%)", emit(`tax.${which.toLowerCase()}.rate` as ComputationsFactSiteId, part.rateApplied)),
    line("Tax", emit(`tax.${which.toLowerCase()}.tax` as ComputationsFactSiteId, part.taxBeforeMarginalRelief)),
  ];

  const fyOne = comp.fyParts[0]!;
  const fyTwo = comp.fyParts[1];

  // The detailed profit and loss in whole pounds. Income and the property
  // profit are the return's figures and the profit drops its pence, so the
  // costs are what is left: the property expenses take the receipts to the
  // property profit, and the other costs take the income to the profit.
  const profitShown = Math.trunc(comp.profitPerAccountsBeforeTax / 100) * 100;
  const propertyProfitShown = comp.propertyBusinessProfit > 0 ? floor(comp.propertyBusinessProfit) : nearest(comp.propertyBusinessProfit);
  const propertyExpensesShown = floor(comp.propertyReceipts) - propertyProfitShown;
  const dplTotal = floor(comp.turnover) + floor(comp.otherIncome) + floor(comp.propertyReceipts) - profitShown;
  const costLines = [
    e.costOfSales.total,
    e.staffCosts.total,
    e.premisesCosts.total,
    e.generalAdmin.total,
    e.motorAndTravel.total,
    e.advertising.total,
    e.legalAndProfessional.total,
    e.bankChargesAndInterest.total,
    e.depreciationAndDisposalLosses,
    e.repairsAndMaintenance.total + e.otherExpenses.total,
  ];
  // Three kinds of income each dropping pence can leave the costs a pound
  // or two from any rounding of the lines: the largest line takes it.
  const costsShown = poundsReaching(costLines, dplTotal - propertyExpensesShown) ?? (() => {
    const lines = costLines.map(nearest);
    lines[costLines.indexOf(Math.max(...costLines))]! += dplTotal - propertyExpensesShown - sum(lines);
    return lines;
  })();
  const [costOfSalesShown, staffShown, premisesShown, generalAdminShown, motorTravelShown, advertisingShown, legalShown, bankShown, depreciationShown, repairsOtherShown] =
    costsShown as [number, number, number, number, number, number, number, number, number, number];

  // The adjustments that are not the writing down allowances, as shown.
  const nonTradeIncomeShown = floor(comp.otherIncome) + floor(comp.propertyBusinessProfit);
  const beforeWda =
    profitShown +
    depreciationShown +
    (donationsAddedBack > 0 ? nearest(donationsAddedBack) : 0) +
    sum(shownAddBacks.map(([, , pence]) => nearest(pence))) -
    (comp.nonTradeIncomeDeducted > 0 ? nonTradeIncomeShown : 0) -
    floor(comp.aiaClaimed) -
    floor(comp.zeroEmissionCarFyaClaimed) +
    floor(comp.balancingCharge) +
    floor(comp.specialPoolBalancingCharge);
  const tradingResultShown = comp.tradingProfit > 0 ? wp.tradingProfit : -floor(comp.tradingLossArising);
  // Allowances are rounded up where the lines can't reach the result.
  const [wdaShown, specialPoolWdaShown] = (poundsReaching([comp.wdaClaimed, comp.specialPoolWdaClaimed], beforeWda - tradingResultShown) ??
    [comp.wdaClaimed, comp.specialPoolWdaClaimed].map((pence) => Math.ceil(pence / 100) * 100)) as [number, number];

  const detailedPL = el(
    "table",
    { class: "statement" },
    el("caption", {}, "Detailed profit and loss"),
    line("Turnover", down("dpl.turnover", comp.turnover)),
    comp.otherIncome > 0
      ? line("Bank and other interest received", wholePounds(comp.otherIncome, "down"))
      : "",
    comp.propertyReceipts > 0
      ? line("Property income", wholePounds(comp.propertyReceipts, "down"))
      : "",
    e.costOfSales.total > 0
      ? line("Cost of sales", emit("dpl.cost-sales", costOfSalesShown))
      : "",
    e.staffCosts.total > 0
      ? line("Staff costs", emit("dpl.staff", staffShown))
      : "",
    e.premisesCosts.total > 0
      ? line("Premises costs", emit("dpl.premises", premisesShown))
      : "",
    e.generalAdmin.total > 0
      ? line("General administrative expenses", emit("dpl.general-admin", generalAdminShown))
      : "",
    e.motorAndTravel.total > 0
      ? line("Motor and travel", emit("dpl.motor-travel", motorTravelShown))
      : "",
    e.advertising.total > 0
      ? line("Advertising and promotion", emit("dpl.advertising", advertisingShown))
      : "",
    e.legalAndProfessional.total > 0
      ? line("Legal and professional fees", emit("dpl.legal", legalShown))
      : "",
    e.bankChargesAndInterest.total > 0
      ? line("Bank charges and interest", emit("dpl.bank", bankShown))
      : "",
    e.depreciationAndDisposalLosses > 0
      ? line("Depreciation", emit("dpl.depreciation", depreciationShown))
      : "",
    e.repairsAndMaintenance.total + e.otherExpenses.total > 0
      ? line("Repairs and other expenses", emit("dpl.repairs-other", repairsOtherShown))
      : "",
    comp.propertyExpenses > 0
      ? line("Property expenses", wholePounds(propertyExpensesShown))
      : "",
    line("Total costs", emit("dpl.total-costs", dplTotal)),
    line("Profit (loss) before tax", emit("dpl.profit-before-tax", profitShown)),
  );

  const propertyComputation =
    comp.propertyReceipts > 0
      ? el(
          "table",
          { class: "statement" },
          el("caption", {}, "UK property business computation"),
          line(
            "Property receipts per accounts",
            down("property.receipts-accounts", comp.propertyReceipts),
          ),
          line(
            "Less: property expenses per accounts",
            emit("property.expenses-accounts", propertyExpensesShown),
          ),
          line(
            "Profit per accounts",
            emit("property.profit-accounts", propertyProfitShown),
          ),
          line(
            "Adjusted profit for the period",
            emit("property.adjusted-profit", propertyProfitShown),
          ),
          line(
            "Income from a UK property business",
            emit("property.income", wp.propertyBusinessIncome),
          ),
        )
      : "";

  const computation = el(
    "table",
    { class: "statement" },
    el("caption", {}, "Computation of adjusted trading profit"),
    line("Profit (loss) per accounts", emit("adjust.profit-accounts", profitShown)),
    line(
      "Depreciation added back",
      emit("adjust.depreciation", depreciationShown),
    ),
    donationsAddedBack > 0
      ? line(`Add back: ${donationsName(input.donations)}`, emit("adjust.donations", donationsAddedBack))
      : "",
    ...disallowableRows,
    comp.nonTradeIncomeDeducted > 0
      ? line("Less: non-trading income", emit("adjust.non-trade-income", nonTradeIncomeShown))
      : "",
    comp.aiaClaimed > 0
      ? line("Annual investment allowance", down("allowances.aia", comp.aiaClaimed))
      : "",
    comp.zeroEmissionCarFyaClaimed > 0
      ? line(
          "First year allowance on zero-emission cars (100%)",
          down("allowances.zero-emission-car-fya", comp.zeroEmissionCarFyaClaimed),
        )
      : "",
    comp.wdaClaimed > 0
      ? line(
          `Main pool writing down allowance (${percent(comp.mainPoolWdaRate)})`,
          emit("allowances.wda", wdaShown),
        )
      : "",
    comp.balancingCharge > 0
      ? line("Balancing charge", down("allowances.balancing-charge", comp.balancingCharge))
      : "",
    line("Main pool written down value carried forward", emit("allowances.pool-carried-forward", comp.mainPoolCarriedForward)),
    // Cars over 50g/km (D6): shown only for a company that has the pool.
    comp.specialPoolWdaClaimed > 0
      ? line(
          `Special rate pool writing down allowance (${percent(comp.specialPoolWdaRate)})`,
          emit("allowances.special-pool-wda", specialPoolWdaShown),
        )
      : "",
    comp.specialPoolBalancingCharge > 0
      ? line("Special rate pool balancing charge", down("allowances.special-pool-balancing-charge", comp.specialPoolBalancingCharge))
      : "",
    comp.specialPoolAfterAdditionsAndDisposals > 0 || comp.specialPoolBalancingCharge > 0
      ? line("Special rate pool written down value carried forward", emit("allowances.special-pool-carried-forward", comp.specialPoolCarriedForward))
      : "",
    comp.tradingProfit > 0
      ? line(
          "Adjusted profit for the period",
          emit("trade.adjusted-profit", wp.tradingProfit),
        )
      : "",
    comp.tradingLossArising > 0
      ? line("Adjusted trading loss of the period", down("trade.adjusted-loss", comp.tradingLossArising))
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
          emit("company.adjusted-profit", wp.tradingProfit),
        )
      : "",
    comp.tradingProfit > 0
      ? line(
          "Net trading profits",
          emit("company.net-trading-profit", wp.netTradingProfits),
        )
      : "",
    comp.lossesUsedAgainstTrading > 0
      ? line(
          "Trading losses brought forward set against trading profits",
          emit("losses.bf-trading", wp.lossesUsedAgainstTrading),
        )
      : "",
    comp.lossesUsedAgainstOtherProfits > 0
      ? line(
          "Trading losses brought forward set against total profits",
          emit("losses.bf-total", wp.lossesUsedAgainstOtherProfits),
        )
      : "",
    comp.lossSetAgainstSamePeriod > 0
      ? line(
          "Loss of this period set against total profits (s37(3)(a) CTA 2010)",
          emit("losses.same-period", wp.lossSetAgainstSamePeriod),
        )
      : "",
    // Both of these are members of the UK trade hypercube, not the
    // company-level one: they carry the trade dimensions, and the balance
    // carried forward is an instant fact at the period end. Arelle rejects
    // them (xbrldie:PrimaryItemDimensionallyInvalidError) in a company context.
    comp.lossCarriedBack > 0
      ? line(
          "Loss carried back to last year (s37(3)(b) CTA 2010)",
          down("losses.carried-back", comp.lossCarriedBack),
        )
      : "",
    comp.lossesCarriedForward > 0
      ? line(
          "Trading losses carried forward",
          down("losses.carried-forward", comp.lossesCarriedForward),
        )
      : "",
    line("Profits before other deductions and reliefs", emit("profits.before-reliefs", wp.profitsBeforeOtherDeductions)),
    ...(comp.qualifyingDonationsUsed > 0
      ? [
          (input.donations?.charitable ?? 0) > 0
            ? line(
                "Donations to charities and CASCs",
                emit("donations.charitable", input.donations!.charitable),
              )
            : "",
          (input.donations?.grassrootsBody ?? 0) > 0
            ? line(
                "Paid to a sport's governing body recognised by a UK sports council, or to a body that governing body wholly owns",
                emit("donations.governing-body", input.donations!.grassrootsBody),
              )
            : "",
          comp.grassrootsDirectAllowed > 0
            ? line(
                "Other payments towards grassroots sport (within the £2,500 limit)",
                emit("donations.direct-allowed", comp.grassrootsDirectAllowed),
              )
            : "",
          (input.donations?.grassrootsDirect ?? 0) > comp.grassrootsDirectAllowed
            ? line(
                "Other payments towards grassroots sport over the limit (no relief)",
                emit("donations.direct-excess", input.donations!.grassrootsDirect - comp.grassrootsDirectAllowed),
              )
            : "",
          line(
            `Less: ${donationsName(input.donations)}`,
            emit("donations.qualifying-total", wp.qualifyingDonationsUsed),
          ),
        ]
      : []),
    line("Profits chargeable to corporation tax", emit("profits.taxable-total", wp.taxableTotalProfits)),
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
      el("h2", {}, `Corporation tax computations for the period ${longDate(c.periodStart)} to ${longDate(c.periodEnd)}`),
      detailedPL,
      propertyComputation,
      computation,
      taxCalc,
    ),
  );
  return serializeDocument(doc);
}
