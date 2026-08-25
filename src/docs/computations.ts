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
import type { Computation, FYTaxPart } from "../engine/compute.ts";
import { el, serializeDocument, type XmlElement } from "../xml/builder.ts";
import {
  context,
  gbpUnit,
  pureUnit,
  ixHeader,
  ixhtml,
  money,
  nonNumeric,
  resetFactIds,
} from "./ixbrl.ts";

// Taxonomy vintages matter to ChRIS (both proven on TPVS, error 3321):
// HMRC's standalone DPL 2021 is only accepted for periods of account to
// 31 March 2024 — its successor is the DPL inside the FRC suite — and the
// comp taxonomy must be current (2024 covers periods to 31 March 2026).
// The FRC DPL defines only the detail lines, so the FRS-102 entry point
// supplies the uk-core concepts (turnover, profit, depreciation).
const COMP_SCHEMA = "http://www.hmrc.gov.uk/schemas/ct/comp/2024-01-01/ct-comp-2024.xsd";
const DPL_SCHEMA = "https://xbrl.frc.org.uk/dpl/2023-01-01/dpl-2023-01-01.xsd";
const CORE_SCHEMA = "https://xbrl.frc.org.uk/FRS-102/2023-01-01/FRS-102-2023-01-01.xsd";
const NAMESPACES = {
  "xmlns:ct-comp": "http://www.hmrc.gov.uk/schemas/ct/comp/2024-01-01",
  "xmlns:dpl": "http://xbrl.frc.org.uk/dpl/2023-01-01",
  "xmlns:uk-core": "http://xbrl.frc.org.uk/fr/2023-01-01/core",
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
 * The 2023 UKTradeHypercube added a typed BusinessNameDimension with no
 * default, so every trade-level context must name the trade.
 */
const tradeTyped = (name: string) => ({
  "ct-comp:BusinessNameDimension": { element: "ct-comp:BusinessNameDomain", value: name },
});

/** CATO category → trade-level disallowable adjustment concept. */
const DISALLOWABLE_CONCEPTS: [keyof ReturnInput["expenses"], string, string][] = [
  ["staffCosts", "ct-comp:AdjustmentsOtherStaffCosts", "Disallowable staff costs"],
  ["premisesCosts", "ct-comp:AdjustmentsRentRatesPowerAndOtherPremisesCosts", "Disallowable premises costs"],
  ["repairsAndMaintenance", "ct-comp:AdjustmentsRepairsAndRenewals", "Disallowable repairs"],
  ["generalAdmin", "ct-comp:AdjustmentsTelephoneFaxStationeryAndOtherOfficeCosts", "Disallowable administrative expenses"],
  ["motorAndTravel", "ct-comp:AdjustmentsMotorTravelAndSubsistence", "Disallowable motor and travel"],
  ["advertising", "ct-comp:AdjustmentsAdvertisingAndPromotions", "Disallowable advertising"],
  ["legalAndProfessional", "ct-comp:AdjustmentsAccountancyLegalAndProfessionalFees", "Disallowable legal and professional fees"],
  ["bankChargesAndInterest", "ct-comp:AdjustmentsInterestAndOtherFinancialCharges", "Disallowable interest and financial charges"],
  ["costOfSales", "ct-comp:AdjustmentsOtherExpenditureNotWhollyAndExclusivelyForPurposesOfTradeOrBusiness", "Disallowable cost of sales"],
  ["otherExpenses", "ct-comp:AdjustmentsOtherAdditions", "Disallowable other expenses"],
];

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

function rate(name: string, contextRef: string, value: number, id: string): XmlElement {
  return el(
    "ix:nonFraction",
    { name, contextRef, unitRef: "pure", decimals: "2", format: "ixt:numdotdecimal", id },
    (value * 100).toFixed(2),
  );
}

export function buildComputations(input: ReturnInput, comp: Computation): string {
  resetFactIds();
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
  for (const [key, concept, label] of DISALLOWABLE_CONCEPTS) {
    const entry = e[key];
    if (typeof entry === "number") continue;
    if (entry.disallowable > 0) {
      disallowableRows.push(line(label, money(concept, "trade", entry.disallowable)));
    }
  }

  const fyBlock = (part: FYTaxPart, which: "FY1" | "FY2"): XmlElement[] => [
    line(
      `Financial year ${part.fy}: profits chargeable`,
      money(`ct-comp:${which}AmountOfProfitChargeableAtFirstRate`, "company", part.profits),
    ),
    line("Rate", rate(`ct-comp:${which}FirstRateOfTax`, "company", part.rateApplied, `rate-${which}`)),
    line("Tax", money(`ct-comp:${which}TaxAtFirstRate`, "company", part.taxBeforeMarginalRelief)),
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
    comp.donationsPaid;

  const detailedPL = el(
    "table",
    { class: "statement" },
    el("caption", {}, "Detailed profit and loss"),
    line("Turnover", money("uk-core:TurnoverRevenue", "period", comp.turnover)),
    e.costOfSales.total > 0
      ? line("Cost of sales", money("dpl:PurchaseRawMaterialsConsumables", "dpl-costsales", e.costOfSales.total))
      : "",
    e.staffCosts.total > 0
      ? line("Staff costs", money("dpl:StaffCostsExcludingDirectors", "dpl-admin", e.staffCosts.total))
      : "",
    e.premisesCosts.total > 0
      ? line("Premises costs", money("dpl:RentRatesServicesCosts", "dpl-admin", e.premisesCosts.total))
      : "",
    e.generalAdmin.total > 0
      ? line("General administrative expenses", money("dpl:OtherOperationalAdministrationCosts", "dpl-admin", e.generalAdmin.total))
      : "",
    e.motorAndTravel.total > 0
      ? line("Motor and travel", money("dpl:TravelSubsistenceCosts", "dpl-admin", e.motorAndTravel.total))
      : "",
    e.advertising.total > 0
      ? line("Advertising and promotion", money("dpl:AdvertisingPromotionsMarketingCosts", "dpl-admin", e.advertising.total))
      : "",
    e.legalAndProfessional.total > 0
      ? line("Legal and professional fees", money("dpl:LegalProfessionalCosts", "dpl-admin", e.legalAndProfessional.total))
      : "",
    e.bankChargesAndInterest.total > 0
      ? line("Bank charges and interest", money("dpl:BankCharges", "dpl-admin", e.bankChargesAndInterest.total))
      : "",
    e.depreciationAndDisposalLosses > 0
      ? line("Depreciation", money("uk-core:DepreciationAmortisationImpairmentExpense", "period", e.depreciationAndDisposalLosses))
      : "",
    e.repairsAndMaintenance.total + e.otherExpenses.total > 0
      ? line("Repairs and other expenses", money("dpl:OtherCosts", "dpl-admin", e.repairsAndMaintenance.total + e.otherExpenses.total))
      : "",
    comp.donationsPaid > 0
      ? line("Charitable and sport donations", money("dpl:CharitableDonations", "dpl-admin", comp.donationsPaid))
      : "",
    line("Total costs", money("dpl:TotalCosts", "period", dplTotal)),
    line("Profit before tax", money("uk-core:ProfitLossBeforeTax", "period", comp.profitPerAccountsBeforeTax)),
  );

  const computation = el(
    "table",
    { class: "statement" },
    el("caption", {}, "Computation of adjusted trading profit"),
    line("Profit per accounts", money("ct-comp:ProfitLossPerAccounts", "trade", comp.profitPerAccountsBeforeTax)),
    line(
      "Depreciation added back",
      money("ct-comp:AdjustmentsDepreciationAmortisationAndLossOrProfitOnSale", "trade", comp.depreciationAddedBack),
    ),
    comp.donationsAddedBack > 0
      ? line("Donations added back", money("ct-comp:AdjustmentsDonations", "trade", comp.donationsAddedBack))
      : "",
    ...disallowableRows,
    comp.nonTradeIncomeDeducted > 0
      ? line("Less: non-trade income", money("ct-comp:AdjustmentsOtherDeductions", "trade", comp.nonTradeIncomeDeducted))
      : "",
    comp.aiaClaimed > 0
      ? line("Annual investment allowance", money("ct-comp:MainPoolAnnualInvestmentAllowance", "trade", comp.aiaClaimed))
      : "",
    // Untagged: the taxonomy concept for this is unconfirmed and a guessed
    // one fails at HMRC. TODO item 9; box 726 carries the figure regardless.
    comp.zeroEmissionCarFyaClaimed > 0
      ? line(
          "First year allowance on zero-emission cars (100%)",
          wholePounds(comp.zeroEmissionCarFyaClaimed),
        )
      : "",
    comp.wdaClaimed > 0
      ? line(
          `Main pool writing down allowance (${percent(comp.mainPoolWdaRate)})`,
          money("ct-comp:MainPoolWritingDownAllowances", "trade", comp.wdaClaimed),
        )
      : "",
    comp.balancingCharge > 0
      ? line("Balancing charge", money("ct-comp:MainPoolBalancingCharges", "trade", comp.balancingCharge))
      : "",
    line("Main pool written down value carried forward", money("ct-comp:MainPoolWrittenDownValue", "trade-end", comp.mainPoolCarriedForward)),
    comp.tradingProfit > 0
      ? line(
          "Adjusted profit for the period",
          money("ct-comp:AdjustedProfitForThePeriod", "trade", comp.tradingProfit),
        )
      : "",
    comp.tradingLossArising > 0
      ? line("Adjusted trading loss of the period", money("ct-comp:AdjustedLossOfPeriod", "trade", comp.tradingLossArising))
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
          money(
            "ct-comp:AdjustedTradingProfitOfThisPeriod",
            "company",
            comp.wholePounds.tradingProfit,
          ),
        )
      : "",
    comp.tradingProfit > 0
      ? line(
          "Net trading profits",
          money("ct-comp:NetTradingProfits", "company", comp.wholePounds.netTradingProfits),
        )
      : "",
    comp.lossesUsedAgainstTrading > 0
      ? line(
          "Trading losses brought forward set against trading profits",
          money("ct-comp:TradingLossesBroughtForwardSetAgainstTradingProfits", "company", comp.lossesUsedAgainstTrading),
        )
      : "",
    comp.lossesUsedAgainstOtherProfits > 0
      ? line(
          "Trading losses brought forward set against total profits",
          money("ct-comp:TradingLossesBroughtForwardSetAgainstTotalProfits", "company", comp.lossesUsedAgainstOtherProfits),
        )
      : "",
    comp.lossSetAgainstSamePeriod > 0
      ? line(
          "Loss of this period set against total profits (s37(3)(a) CTA 2010)",
          money("ct-comp:TradingLossesOfThisOrLaterAP", "company", comp.lossSetAgainstSamePeriod),
        )
      : "",
    // Both of these are members of the UK trade hypercube, not the
    // company-level one: they carry the trade dimensions, and the balance
    // carried forward is an instant fact at the period end. Arelle rejects
    // them (xbrldie:PrimaryItemDimensionallyInvalidError) in a company context.
    comp.lossCarriedBack > 0
      ? line(
          "Loss carried back to the previous accounting period (s37(3)(b) CTA 2010)",
          money("ct-comp:LossesCarriedBack", "trade", comp.lossCarriedBack),
        )
      : "",
    comp.lossesCarriedForward > 0
      ? line(
          "Trading losses carried forward",
          money("ct-comp:BalanceOfLossesBroughtForwardCarriedForward", "trade-end", comp.lossesCarriedForward),
        )
      : "",
    line("Profits before other deductions and reliefs", money("ct-comp:ProfitsBeforeOtherDeductionsAndReliefs", "company", comp.tradingProfit - comp.lossesUsedAgainstTrading + comp.nonTradingProfits)),
    ...(comp.qualifyingDonationsUsed > 0
      ? [
          (input.donations?.charitable ?? 0) > 0
            ? line(
                "Qualifying charitable donations (UK charities and CASCs)",
                money("ct-comp:QualifyingCharitableDonationsToUKCharities", "company", input.donations!.charitable),
              )
            : "",
          (input.donations?.grassrootsBody ?? 0) > 0
            ? line(
                "Grassroots sport payments to a qualifying governing body",
                money("ct-comp:QualifyingGrassrootsSportPaymentsToASportGoverningBody", "company", input.donations!.grassrootsBody),
              )
            : "",
          comp.grassrootsDirectAllowed > 0
            ? line(
                "Direct grassroots sport payments (within the £2,500 limit)",
                money("ct-comp:DirectGrassrootsSportPaymentsWithinDirectPaymentLimit", "company", comp.grassrootsDirectAllowed),
              )
            : "",
          (input.donations?.grassrootsDirect ?? 0) > comp.grassrootsDirectAllowed
            ? line(
                "Direct grassroots sport payments over the limit (no relief)",
                money("ct-comp:DirectGrassrootsSportPaymentsThatExceedDirectPaymentLimit", "company", input.donations!.grassrootsDirect - comp.grassrootsDirectAllowed),
              )
            : "",
          line(
            "Qualifying donations deducted",
            money("ct-comp:QualifyingDonations", "company", comp.qualifyingDonationsUsed),
          ),
        ]
      : []),
    line("Total profits chargeable to corporation tax", money("ct-comp:TotalProfitsChargeableToCorporationTax", "company", comp.taxableTotalProfits)),
  );

  const taxCalc = el(
    "table",
    { class: "statement" },
    el("caption", {}, "Computation of tax chargeable"),
    input.company.associatedCompanies > 0
      ? line(
          "Associated companies",
          el(
            "ix:nonFraction",
            {
              name: "ct-comp:NumberOfAssociatedCompaniesInThisPeriod",
              contextRef: "company",
              unitRef: "pure",
              decimals: "0",
              format: "ixt:numdotdecimal",
              id: "assoc",
            },
            String(input.company.associatedCompanies),
          ),
        )
      : "",
    ...fyBlock(fyOne, "FY1"),
    ...(fyTwo ? fyBlock(fyTwo, "FY2") : []),
    line("Corporation tax chargeable", money("ct-comp:CorporationTaxChargeable", "company", comp.corporationTaxDue + comp.totalMarginalRelief)),
    comp.totalMarginalRelief > 0
      ? line("Marginal relief", money("ct-comp:MarginalRateReliefForRingFenceTradesPayable", "company", comp.totalMarginalRelief))
      : "",
    comp.s455TaxPayable > 0
      ? line(
          "Tax payable on loans to participators (s455 CTA 2010)",
          money("ct-comp:TaxPayableOnLoansToParticipators", "company", comp.s455TaxPayable),
        )
      : "",
    line("Tax chargeable", money("ct-comp:TaxChargeable", "company", comp.totalTaxPayable)),
    line("Tax payable", money("ct-comp:TaxPayable", "company", comp.totalTaxPayable)),
  );

  const headerFacts = [
    nonNumeric("ct-comp:CompanyName", "company-end", c.name),
    nonNumeric("ct-comp:TaxReference", "company-end", c.utr),
    nonNumeric("ct-comp:StartOfPeriodCoveredByReturn", "company-end", c.periodStart),
    nonNumeric("ct-comp:EndOfPeriodCoveredByReturn", "company-end", c.periodEnd),
    // Required alongside CompanyName by the taxonomy's mandatory-items
    // arcs (proven on TPVS). Partnerships are out of scope (plan §1).
    nonNumeric("ct-comp:PeriodOfAccountStartDate", "company-end", c.periodStart),
    nonNumeric("ct-comp:PeriodOfAccountEndDate", "company-end", c.periodEnd),
    nonNumeric("ct-comp:CompanyIsAPartnerInAFirm", "company", "false"),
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
            el("link:schemaRef", { "xlink:type": "simple", "xlink:href": COMP_SCHEMA }),
            el("link:schemaRef", { "xlink:type": "simple", "xlink:href": DPL_SCHEMA }),
            el("link:schemaRef", { "xlink:type": "simple", "xlink:href": CORE_SCHEMA }),
          ),
          el("ix:resources", {}, ...contexts, gbpUnit(), pureUnit()),
        ),
      ),
      el("h1", {}, `${c.name}`),
      el("h2", {}, `Corporation tax computations for the period ${c.periodStart} to ${c.periodEnd}`),
      detailedPL,
      computation,
      taxCalc,
    ),
  );
  return serializeDocument(doc);
}
