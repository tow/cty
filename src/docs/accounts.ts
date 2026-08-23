/**
 * iXBRL micro-entity accounts, FRS 105 (plan §3.2). Full members' accounts:
 * profit & loss, balance sheet, and the statutory statements — not the
 * filleted set Companies House accepts. Fixed template with slots; concepts
 * from the FRC 2023 suite (FRS-105 entry point).
 */

import type { ReturnInput, BalanceSheetColumn } from "../model/types.ts";
import type { Computation } from "../engine/compute.ts";
import { el, serializeDocument, type XmlElement } from "../xml/builder.ts";
import {
  context,
  gbpUnit,
  pureUnit,
  ixHeader,
  ixhtml,
  money,
  nonNumeric,
  pureFact,
  resetFactIds,
} from "./ixbrl.ts";

// Micro-entities have no dedicated FRS-105 entry point; FRS 105 filings
// reference the FRS 102 entry schema (as accepted filings in the wild do).
const FRS105_SCHEMA = "https://xbrl.frc.org.uk/FRS-102/2023-01-01/FRS-102-2023-01-01.xsd";
const NAMESPACES = {
  "xmlns:uk-bus": "http://xbrl.frc.org.uk/cd/2023-01-01/business",
  "xmlns:uk-core": "http://xbrl.frc.org.uk/fr/2023-01-01/core",
  "xmlns:uk-direp": "http://xbrl.frc.org.uk/reports/2023-01-01/direp",
};

const DIM_MATURITIES = "uk-core:MaturitiesOrExpirationPeriodsDimension";
const DIM_OFFICERS = "uk-bus:EntityOfficersDimension";

/**
 * HMRC's mandatory report metadata (ChRIS error 3312 without them). These
 * are fixedItemType facts — empty content, meaning carried by the explicit
 * dimension member; EntityTradingStatus's dimension defaults to
 * EntityTradingDefault (= trading), so that fact sits undimensioned.
 */
const REPORT_METADATA_DIMS: [string, string, string][] = [
  ["accounts-status", "uk-bus:AccountsStatusDimension", "uk-bus:AuditExempt-NoAccountantsReport"],
  ["legal-form", "uk-bus:LegalFormEntityDimension", "uk-bus:PrivateLimitedCompanyLtd"],
  ["accounts-type", "uk-bus:AccountsTypeDimension", "uk-bus:FullAccounts"],
  ["standards", "uk-bus:AccountingStandardsDimension", "uk-bus:Micro-entities"],
];

function fmt(pence: number): string {
  return Math.round(pence / 100).toLocaleString("en-GB");
}

function row(label: string, cur: XmlElement | string, prior?: XmlElement | string): XmlElement {
  return el(
    "tr",
    {},
    el("td", {}, label),
    el("td", { class: "num" }, cur),
    el("td", { class: "num" }, prior ?? ""),
  );
}

export function buildAccounts(input: ReturnInput, comp: Computation): string {
  resetFactIds();
  const c = input.company;
  const bs = input.balanceSheet;
  const hasPrior = bs.prior !== undefined;
  const priorEnd = hasPrior ? priorPeriodEnd(c.periodStart) : undefined;

  const contexts: XmlElement[] = [
    context({ id: "period", companyNumber: c.registrationNumber, period: { start: c.periodStart, end: c.periodEnd } }),
    context({ id: "end", companyNumber: c.registrationNumber, period: { instant: c.periodEnd } }),
    context({
      id: "end-within",
      companyNumber: c.registrationNumber,
      period: { instant: c.periodEnd },
      dimensions: { [DIM_MATURITIES]: "uk-core:WithinOneYear" },
    }),
    context({
      id: "end-after",
      companyNumber: c.registrationNumber,
      period: { instant: c.periodEnd },
      dimensions: { [DIM_MATURITIES]: "uk-core:AfterOneYear" },
    }),
    context({
      id: "director",
      companyNumber: c.registrationNumber,
      period: { start: c.periodStart, end: c.periodEnd },
      dimensions: { [DIM_OFFICERS]: "uk-bus:Director1" },
    }),
    ...REPORT_METADATA_DIMS.map(([id, dim, member]) =>
      context({
        id,
        companyNumber: c.registrationNumber,
        period: { start: c.periodStart, end: c.periodEnd },
        dimensions: { [dim]: member },
      }),
    ),
  ];
  if (hasPrior && priorEnd) {
    contexts.push(
      context({ id: "prior-end", companyNumber: c.registrationNumber, period: { instant: priorEnd } }),
      context({
        id: "prior-end-within",
        companyNumber: c.registrationNumber,
        period: { instant: priorEnd },
        dimensions: { [DIM_MATURITIES]: "uk-core:WithinOneYear" },
      }),
      context({
        id: "prior-end-after",
        companyNumber: c.registrationNumber,
        period: { instant: priorEnd },
        dimensions: { [DIM_MATURITIES]: "uk-core:AfterOneYear" },
      }),
    );
  }

  const e = input.expenses;
  // Donations are money out of the company: an expense in the statutory
  // format's Other charges (their tax treatment is the engine's business).
  const otherCharges =
    e.premisesCosts.total +
    e.repairsAndMaintenance.total +
    e.generalAdmin.total +
    e.motorAndTravel.total +
    e.advertising.total +
    e.legalAndProfessional.total +
    e.bankChargesAndInterest.total +
    e.otherExpenses.total +
    comp.donationsPaid;

  const cur = bs.current;
  const currentAssets = (b: BalanceSheetColumn) => b.debtors + b.cashAtBankAndInHand;
  const netCurrent = (b: BalanceSheetColumn) => currentAssets(b) - b.creditorsDueWithinOneYear;
  const notPaid = (b: BalanceSheetColumn) => b.calledUpShareCapitalNotPaid ?? 0;
  const netAssets = (b: BalanceSheetColumn) =>
    notPaid(b) + b.fixedAssets + netCurrent(b) - b.creditorsDueAfterOneYear;

  const bsRow = (
    label: string,
    concept: string,
    value: (b: BalanceSheetColumn) => number,
    ctx: [string, string] = ["end", "prior-end"],
    opts: { sign?: "negative" } = {},
  ) =>
    row(
      label,
      money(concept, ctx[0], value(cur), opts),
      hasPrior ? money(concept, ctx[1], value(bs.prior!), opts) : undefined,
    );

  const profitAndLoss = el(
    "table",
    { class: "statement" },
    el("caption", {}, "Income statement"),
    row("Turnover", money("uk-core:TurnoverRevenue", "period", comp.turnover)),
    row("Other income", money("uk-core:OtherOperatingIncomeFormat2", "period", comp.otherIncome)),
    row(
      "Cost of raw materials and consumables",
      money("uk-core:RawMaterialsConsumablesUsed", "period", e.costOfSales.total),
    ),
    row(
      "Staff costs",
      money("uk-core:StaffCostsEmployeeBenefitsExpense", "period", e.staffCosts.total),
    ),
    row(
      "Depreciation and other amounts written off assets",
      money(
        "uk-core:DepreciationAmortisationImpairmentExpense",
        "period",
        e.depreciationAndDisposalLosses,
      ),
    ),
    row("Other charges", money("uk-core:OtherOperatingExpensesFormat2", "period", otherCharges)),
    // Includes the s455 charge on any loan to a participator: it is tax the
    // company owes at the balance sheet date (see compute.ts).
    row("Tax", money("uk-core:IncomeTaxExpenseCredit", "period", comp.totalTaxPayable)),
    row("Profit or loss", money("uk-core:ProfitLoss", "period", comp.profitAfterTax)),
  );

  const balanceSheet = el(
    "table",
    { class: "statement" },
    el("caption", {}, "Balance sheet"),
    ...(notPaid(cur) > 0 || (hasPrior && notPaid(bs.prior!) > 0)
      ? [bsRow(
          "Called up share capital not paid",
          "uk-core:CalledUpShareCapitalNotPaidNotExpressedAsCurrentAsset",
          notPaid,
        )]
      : []),
    bsRow("Fixed assets", "uk-core:FixedAssets", (b) => b.fixedAssets),
    bsRow("Debtors", "uk-core:Debtors", (b) => b.debtors),
    bsRow("Cash at bank and in hand", "uk-core:CashBankOnHand", (b) => b.cashAtBankAndInHand),
    bsRow("Current assets", "uk-core:CurrentAssets", currentAssets),
    bsRow(
      "Creditors: amounts falling due within one year",
      "uk-core:Creditors",
      (b) => b.creditorsDueWithinOneYear,
      ["end-within", "prior-end-within"],
    ),
    bsRow("Net current assets (liabilities)", "uk-core:NetCurrentAssetsLiabilities", netCurrent),
    bsRow(
      "Total assets less current liabilities",
      "uk-core:TotalAssetsLessCurrentLiabilities",
      (b) => notPaid(b) + b.fixedAssets + netCurrent(b),
    ),
    bsRow(
      "Creditors: amounts falling due after more than one year",
      "uk-core:Creditors",
      (b) => b.creditorsDueAfterOneYear,
      ["end-after", "prior-end-after"],
    ),
    bsRow("Net assets", "uk-core:NetAssetsLiabilities", netAssets),
    bsRow("Capital and reserves", "uk-core:Equity", (b) => b.calledUpShareCapital + b.profitAndLossReserve),
  );

  const statements = el(
    "div",
    { class: "statements" },
    el(
      "p",
      {},
      nonNumeric(
        "uk-direp:StatementThatCompanyEntitledToExemptionFromAuditUnderSection477CompaniesAct2006RelatingToSmallCompanies",
        "period",
        `For the year ending ${c.periodEnd} the company was entitled to exemption from audit under section 477 of the Companies Act 2006 relating to small companies.`,
      ),
    ),
    el(
      "p",
      {},
      nonNumeric(
        "uk-direp:StatementThatMembersHaveNotRequiredCompanyToObtainAnAudit",
        "period",
        "The members have not required the company to obtain an audit in accordance with section 476 of the Companies Act 2006.",
      ),
    ),
    el(
      "p",
      {},
      nonNumeric(
        "uk-direp:StatementThatDirectorsAcknowledgeTheirResponsibilitiesUnderCompaniesAct",
        "period",
        "The directors acknowledge their responsibilities for complying with the requirements of the Act with respect to accounting records and the preparation of accounts.",
      ),
    ),
    el(
      "p",
      {},
      nonNumeric(
        "uk-direp:StatementThatAccountsHaveBeenPreparedInAccordanceWithProvisionsSmallCompaniesRegime",
        "period",
        "These accounts have been prepared in accordance with the micro-entity provisions.",
      ),
    ),
    el(
      "p",
      {},
      "Average number of employees during the period: ",
      pureFact("uk-core:AverageNumberEmployeesDuringPeriod", "period", c.averageEmployees),
    ),
    el(
      "p",
      {},
      "Approved by the board and signed on its behalf by ",
      nonNumeric("uk-bus:NameEntityOfficer", "director", c.directorName),
      nonNumeric("uk-core:DirectorSigningFinancialStatements", "director", ""),
      " on ",
      nonNumeric("uk-core:DateAuthorisationFinancialStatementsForIssue", "end", c.periodEnd),
      ".",
    ),
  );

  const hidden = ixHeader(
    FRS105_SCHEMA,
    [...contexts, gbpUnit(), pureUnit()],
    [
      nonNumeric("uk-bus:EntityCurrentLegalOrRegisteredName", "period", c.name),
      nonNumeric("uk-bus:UKCompaniesHouseRegisteredNumber", "period", c.registrationNumber),
      nonNumeric("uk-bus:StartDateForPeriodCoveredByReport", "end", c.periodStart),
      nonNumeric("uk-bus:EndDateForPeriodCoveredByReport", "end", c.periodEnd),
      nonNumeric("uk-bus:BalanceSheetDate", "end", c.periodEnd),
      nonNumeric("uk-bus:EntityDormantTruefalse", "period", "false"),
      nonNumeric("uk-bus:NameEntityOfficer", "director", c.directorName),
      nonNumeric("uk-bus:AccountsStatusAuditedOrUnaudited", "accounts-status", ""),
      nonNumeric("uk-bus:LegalFormEntity", "legal-form", ""),
      nonNumeric("uk-bus:AccountsType", "accounts-type", ""),
      nonNumeric("uk-bus:AccountingStandardsApplied", "standards", ""),
      nonNumeric("uk-bus:EntityTradingStatus", "period", ""),
    ],
  );

  const doc = ixhtml(
    NAMESPACES,
    el("head", {}, el("title", {}, `${c.name} — Micro-entity accounts`)),
    el(
      "body",
      {},
      hidden,
      el("h1", {}, `${c.name}`),
      el("h2", {}, `Unaudited micro-entity accounts for the year ended ${c.periodEnd}`),
      el("p", {}, `Company number ${c.registrationNumber}`),
      el(
        "p",
        {},
        "Principal activity: ",
        nonNumeric("uk-bus:DescriptionPrincipalActivities", "period", c.principalActivity),
      ),
      profitAndLoss,
      balanceSheet,
      statements,
    ),
  );
  return serializeDocument(doc);
}

/** The day before the period start, as the prior balance sheet date. */
function priorPeriodEnd(periodStart: string): string {
  const d = new Date(new Date(`${periodStart}T00:00:00Z`).getTime() - 86_400_000);
  return d.toISOString().slice(0, 10);
}

export { fmt as formatPounds };
