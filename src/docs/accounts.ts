/**
 * iXBRL micro-entity accounts, FRS 105 (plan §3.2). Full members' accounts:
 * profit & loss, balance sheet, and the statutory statements — not the
 * filleted set Companies House accepts. Fixed template with slots; concepts
 * from the FRC 2023 suite (FRS-105 entry point).
 */

import type { ReturnInput } from "../model/types.ts";
import { wholePoundBalanceSheet, type WholePoundBalanceSheet } from "../engine/balanceSheet.ts";
import type { Computation } from "../engine/compute.ts";
import { expenseLines, wholePoundIncomeStatement } from "../engine/incomeStatement.ts";
import { longDate, longRange, parseISO } from "../engine/dates.ts";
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

// Micro-entities have no dedicated FRS-105 entry point; FRS 105 filings
// reference the FRS 102 entry schema (as accepted filings in the wild do).
export const ACCOUNTS_IXBRL_SCHEMA_REFS = [
  "https://xbrl.frc.org.uk/FRS-102/2025-01-01/FRS-102-2025-01-01.xsd",
] as const;
const NAMESPACES = {
  "xmlns:uk-bus": "http://xbrl.frc.org.uk/cd/2025-01-01/business",
  "xmlns:uk-core": "http://xbrl.frc.org.uk/fr/2025-01-01/core",
  "xmlns:uk-direp": "http://xbrl.frc.org.uk/reports/2025-01-01/direp",
};

const DIM_MATURITIES = "uk-core:MaturitiesOrExpirationPeriodsDimension";
const DIM_OFFICERS = "uk-bus:EntityOfficersDimension";

export const ACCOUNTS_IXBRL_CONTEXT_SITES = {
  period: { signature: "duration", presence: "always" },
  end: { signature: "instant", presence: "always" },
  "end-within": { signature: "instant|uk-core:MaturitiesOrExpirationPeriodsDimension=uk-core:WithinOneYear", presence: "always" },
  "end-after": { signature: "instant|uk-core:MaturitiesOrExpirationPeriodsDimension=uk-core:AfterOneYear", presence: "always" },
  director: { signature: "duration|uk-bus:EntityOfficersDimension=uk-bus:Director1", presence: "always" },
  "accounts-status": { signature: "duration|uk-bus:AccountsStatusDimension=uk-bus:AuditExempt-NoAccountantsReport", presence: "always" },
  "legal-form-shares": { signature: "duration|uk-bus:LegalFormEntityDimension=uk-bus:PrivateLimitedCompanyLtd", presence: "conditional" },
  "legal-form-guarantee": { signature: "duration|uk-bus:LegalFormEntityDimension=uk-bus:CompanyLimitedByGuarantee", presence: "conditional" },
  "legal-form-cic": { signature: "duration|uk-bus:LegalFormEntityDimension=uk-bus:CommunityInterestCompanyCIC", presence: "conditional" },
  "accounts-type": { signature: "duration|uk-bus:AccountsTypeDimension=uk-bus:FullAccounts", presence: "always" },
  standards: { signature: "duration|uk-bus:AccountingStandardsDimension=uk-bus:Micro-entities", presence: "always" },
  "prior-end": { signature: "instant", presence: "conditional" },
  "prior-end-within": { signature: "instant|uk-core:MaturitiesOrExpirationPeriodsDimension=uk-core:WithinOneYear", presence: "conditional" },
  "prior-end-after": { signature: "instant|uk-core:MaturitiesOrExpirationPeriodsDimension=uk-core:AfterOneYear", presence: "conditional" },
} as const;

const fact = (
  concept: string,
  contextRef: string,
  kind: "money" | "pure" | "text" | "date",
  presence: "always" | "conditional" = "always",
) => ({ concept, contextRef, kind, presence });

export const ACCOUNTS_IXBRL_FACT_SITES = defineFactSites({
  "pnl.turnover": fact("uk-core:TurnoverRevenue", "period", "money"),
  "pnl.other-income": fact("uk-core:OtherOperatingIncomeFormat2", "period", "money"),
  "pnl.cost-of-sales": fact("uk-core:RawMaterialsConsumablesUsed", "period", "money"),
  "pnl.staff-costs": fact("uk-core:StaffCostsEmployeeBenefitsExpense", "period", "money"),
  "pnl.depreciation": fact("uk-core:DepreciationAmortisationImpairmentExpense", "period", "money"),
  "pnl.other-charges": fact("uk-core:OtherOperatingExpensesFormat2", "period", "money"),
  "pnl.tax": fact("uk-core:IncomeTaxExpenseCredit", "period", "money"),
  "pnl.profit-loss": fact("uk-core:ProfitLoss", "period", "money"),
  "balance.called-up-unpaid.current": fact("uk-core:CalledUpShareCapitalNotPaidNotExpressedAsCurrentAsset", "end", "money", "conditional"),
  "balance.called-up-unpaid.prior": fact("uk-core:CalledUpShareCapitalNotPaidNotExpressedAsCurrentAsset", "prior-end", "money", "conditional"),
  "balance.fixed-assets.current": fact("uk-core:FixedAssets", "end", "money"),
  "balance.fixed-assets.prior": fact("uk-core:FixedAssets", "prior-end", "money", "conditional"),
  "balance.stocks.current": fact("uk-core:TotalInventories", "end", "money", "conditional"),
  "balance.stocks.prior": fact("uk-core:TotalInventories", "prior-end", "money", "conditional"),
  "balance.debtors.current": fact("uk-core:Debtors", "end", "money"),
  "balance.debtors.prior": fact("uk-core:Debtors", "prior-end", "money", "conditional"),
  "balance.cash.current": fact("uk-core:CashBankOnHand", "end", "money"),
  "balance.cash.prior": fact("uk-core:CashBankOnHand", "prior-end", "money", "conditional"),
  "balance.current-assets.current": fact("uk-core:CurrentAssets", "end", "money"),
  "balance.current-assets.prior": fact("uk-core:CurrentAssets", "prior-end", "money", "conditional"),
  "balance.creditors-within.current": fact("uk-core:Creditors", "end-within", "money"),
  "balance.creditors-within.prior": fact("uk-core:Creditors", "prior-end-within", "money", "conditional"),
  "balance.net-current.current": fact("uk-core:NetCurrentAssetsLiabilities", "end", "money"),
  "balance.net-current.prior": fact("uk-core:NetCurrentAssetsLiabilities", "prior-end", "money", "conditional"),
  "balance.total-assets-less-current.current": fact("uk-core:TotalAssetsLessCurrentLiabilities", "end", "money"),
  "balance.total-assets-less-current.prior": fact("uk-core:TotalAssetsLessCurrentLiabilities", "prior-end", "money", "conditional"),
  "balance.creditors-after.current": fact("uk-core:Creditors", "end-after", "money"),
  "balance.creditors-after.prior": fact("uk-core:Creditors", "prior-end-after", "money", "conditional"),
  "balance.net-assets.current": fact("uk-core:NetAssetsLiabilities", "end", "money"),
  "balance.net-assets.prior": fact("uk-core:NetAssetsLiabilities", "prior-end", "money", "conditional"),
  "balance.equity.current": fact("uk-core:Equity", "end", "money"),
  "balance.equity.prior": fact("uk-core:Equity", "prior-end", "money", "conditional"),
  "statement.audit-exemption": fact("uk-direp:StatementThatCompanyEntitledToExemptionFromAuditUnderSection477CompaniesAct2006RelatingToSmallCompanies", "period", "text"),
  "statement.audit-not-required": fact("uk-direp:StatementThatMembersHaveNotRequiredCompanyToObtainAnAudit", "period", "text"),
  "statement.director-responsibilities": fact("uk-direp:StatementThatDirectorsAcknowledgeTheirResponsibilitiesUnderCompaniesAct", "period", "text"),
  "statement.small-company-regime": fact("uk-direp:StatementThatAccountsHaveBeenPreparedInAccordanceWithProvisionsSmallCompaniesRegime", "period", "text"),
  "statement.average-employees": fact("uk-core:AverageNumberEmployeesDuringPeriod", "period", "pure"),
  "statement.director-name": fact("uk-bus:NameEntityOfficer", "director", "text"),
  "statement.director-signing": fact("uk-core:DirectorSigningFinancialStatements", "director", "text"),
  "statement.authorisation-date": fact("uk-core:DateAuthorisationFinancialStatementsForIssue", "end", "date"),
  "header.company-name": fact("uk-bus:EntityCurrentLegalOrRegisteredName", "period", "text"),
  "header.company-number": fact("uk-bus:UKCompaniesHouseRegisteredNumber", "period", "text"),
  "header.period-start": fact("uk-bus:StartDateForPeriodCoveredByReport", "end", "text"),
  "header.period-end": fact("uk-bus:EndDateForPeriodCoveredByReport", "end", "text"),
  "header.balance-sheet-date": fact("uk-bus:BalanceSheetDate", "end", "text"),
  "header.dormant": fact("uk-bus:EntityDormantTruefalse", "period", "text"),
  "header.director-name": fact("uk-bus:NameEntityOfficer", "director", "text"),
  "header.accounts-status": fact("uk-bus:AccountsStatusAuditedOrUnaudited", "accounts-status", "text"),
  "header.legal-form.shares": fact("uk-bus:LegalFormEntity", "legal-form-shares", "text", "conditional"),
  "header.legal-form.guarantee": fact("uk-bus:LegalFormEntity", "legal-form-guarantee", "text", "conditional"),
  "header.legal-form.cic": fact("uk-bus:LegalFormEntity", "legal-form-cic", "text", "conditional"),
  "header.accounts-type": fact("uk-bus:AccountsType", "accounts-type", "text"),
  "header.standards": fact("uk-bus:AccountingStandardsApplied", "standards", "text"),
  "header.trading-status": fact("uk-bus:EntityTradingStatus", "period", "text"),
  "body.principal-activity": fact("uk-bus:DescriptionPrincipalActivities", "period", "text"),
  "body.guarantee-note": fact("uk-core:ShareCapitalFree-textComment", "period", "text", "conditional"),
});

type AccountsFactSiteId = keyof typeof ACCOUNTS_IXBRL_FACT_SITES;
type AccountsBalanceSite =
  | "balance.called-up-unpaid"
  | "balance.fixed-assets"
  | "balance.stocks"
  | "balance.debtors"
  | "balance.cash"
  | "balance.current-assets"
  | "balance.creditors-within"
  | "balance.net-current"
  | "balance.total-assets-less-current"
  | "balance.creditors-after"
  | "balance.net-assets"
  | "balance.equity";

/**
 * HMRC's mandatory report metadata (ChRIS error 3312 without them). These
 * are fixedItemType facts — empty content, meaning carried by the explicit
 * dimension member; EntityTradingStatus's dimension defaults to
 * EntityTradingDefault (= trading), so that fact sits undimensioned.
 */
const REPORT_METADATA_DIMS: [string, string, string][] = [
  ["accounts-status", "uk-bus:AccountsStatusDimension", "uk-bus:AuditExempt-NoAccountantsReport"],
  ["accounts-type", "uk-bus:AccountsTypeDimension", "uk-bus:FullAccounts"],
  ["standards", "uk-bus:AccountingStandardsDimension", "uk-bus:Micro-entities"],
];

function fmt(pence: number): string {
  return Math.round(pence / 100).toLocaleString("en-GB");
}

/** A line of a statement: its label, its figure and, on a balance sheet with comparatives, the earlier figure. */
function row(label: string, cur: XmlElement | string, prior?: XmlElement | string): XmlElement {
  return el(
    "tr",
    {},
    el("td", {}, label),
    el("td", { class: "num" }, cur),
    prior === undefined ? undefined : el("td", { class: "num" }, prior),
  );
}

/** Whether the period is exactly 12 months: it ends the day before the anniversary of its start. */
function isTwelveMonths(start: string, end: string): boolean {
  const anniversary = parseISO(start);
  anniversary.setUTCFullYear(anniversary.getUTCFullYear() + 1);
  const dayAfterEnd = parseISO(end);
  dayAfterEnd.setUTCDate(dayAfterEnd.getUTCDate() + 1);
  return anniversary.getTime() === dayAfterEnd.getTime();
}

export function buildAccounts(input: ReturnInput, comp: Computation): string {
  resetFactIds();
  const emit = (siteId: AccountsFactSiteId, value: number | string, opts: { sign?: "negative" } = {}) =>
    factFromSite(ACCOUNTS_IXBRL_FACT_SITES, siteId, value, opts);
  const c = input.company;
  const isCic = (c.status ?? "ordinary") === "cic";
  const isGuarantee = c.legalForm === "guarantee";
  const legalFormContext = isCic
    ? "legal-form-cic"
    : isGuarantee
      ? "legal-form-guarantee"
      : "legal-form-shares";
  const legalFormMember = isCic
    ? "uk-bus:CommunityInterestCompanyCIC"
    : isGuarantee
      ? "uk-bus:CompanyLimitedByGuarantee"
      : "uk-bus:PrivateLimitedCompanyLtd";
  const legalFormSite = isCic
    ? "header.legal-form.cic"
    : isGuarantee
      ? "header.legal-form.guarantee"
      : "header.legal-form.shares";
  // A long or short period is not a "year" in what the accounts say.
  const isYear = isTwelveMonths(c.periodStart, c.periodEnd);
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
    context({
      id: legalFormContext,
      companyNumber: c.registrationNumber,
      period: { start: c.periodStart, end: c.periodEnd },
      dimensions: { "uk-bus:LegalFormEntityDimension": legalFormMember },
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

  // Donations are within the expense totals (D30 as amended 2026-12-08):
  // their tax treatment is the engine's business.
  const lines = expenseLines(input.expenses);
  const otherCharges = lines.otherCharges + comp.propertyExpenses;

  // Whole pounds by the rule the Companies House guide uses, so the two
  // filings show one figure on every line and each column adds up.
  const cur = wholePoundBalanceSheet(bs.current, isGuarantee);
  const prior = bs.prior ? wholePoundBalanceSheet(bs.prior, isGuarantee) : undefined;
  const notPaidShown =
    !isGuarantee && ((bs.current.calledUpShareCapitalNotPaid ?? 0) > 0 || (bs.prior?.calledUpShareCapitalNotPaid ?? 0) > 0);

  // Stocks is printed when either column holds any, like the unpaid share capital.
  const stocksShown = bs.current.stocks > 0 || (bs.prior?.stocks ?? 0) > 0;

  const bsRow = (
    label: string,
    siteId: AccountsBalanceSite,
    value: (b: WholePoundBalanceSheet) => number,
  ) =>
    row(
      label,
      emit(`${siteId}.current` as AccountsFactSiteId, value(cur)),
      prior ? emit(`${siteId}.prior` as AccountsFactSiteId, value(prior)) : undefined,
    );

  // Whole pounds by one rule (engine/incomeStatement.ts): income as the
  // return rounds it, and a profit that the lines above it add up to.
  const pnl = wholePoundIncomeStatement({
    turnover: comp.turnover,
    interest: comp.otherIncome,
    propertyReceipts: comp.propertyReceipts,
    costOfSales: lines.costOfSales,
    staffCosts: lines.staffCosts,
    depreciation: lines.depreciation,
    otherCharges,
    tax: comp.totalTaxPayable,
  });

  const profitAndLoss = el(
    "table",
    { class: "statement" },
    el("caption", {}, "Income statement"),
    row("Turnover", emit("pnl.turnover", pnl.turnover)),
    row("Other income", emit("pnl.other-income", pnl.otherIncome)),
    row(
      "Cost of raw materials and consumables",
      emit("pnl.cost-of-sales", pnl.costOfSales),
    ),
    row(
      "Staff costs",
      emit("pnl.staff-costs", pnl.staffCosts),
    ),
    row(
      "Depreciation and other amounts written off assets",
      emit("pnl.depreciation", pnl.depreciation),
    ),
    row("Other charges", emit("pnl.other-charges", pnl.otherCharges)),
    // Includes the s455 charge on any loan to a participator: it is tax the
    // company owes at the balance sheet date (see compute.ts).
    row("Tax", emit("pnl.tax", pnl.tax)),
    row("Profit (loss)", emit("pnl.profit-loss", pnl.profit)),
  );

  const balanceSheet = el(
    "table",
    { class: "statement" },
    el("caption", {}, `Balance sheet as at ${longDate(c.periodEnd)}`),
    ...(priorEnd
      ? [el("tr", {}, el("th", {}, ""), el("th", { class: "num" }, longDate(c.periodEnd)), el("th", { class: "num" }, longDate(priorEnd)))]
      : []),
    ...(notPaidShown
      ? [bsRow("Called up share capital not paid", "balance.called-up-unpaid", (b) => b.calledUpShareCapitalNotPaid)]
      : []),
    bsRow("Fixed assets", "balance.fixed-assets", (b) => b.fixedAssets),
    ...(stocksShown ? [bsRow("Stocks", "balance.stocks", (b) => b.stocks)] : []),
    bsRow("Debtors", "balance.debtors", (b) => b.debtors),
    bsRow("Cash at bank and in hand", "balance.cash", (b) => b.cashAtBankAndInHand),
    bsRow("Current assets", "balance.current-assets", (b) => b.currentAssets),
    bsRow("Creditors: amounts falling due within one year", "balance.creditors-within", (b) => b.creditorsDueWithinOneYear),
    bsRow("Net current assets (liabilities)", "balance.net-current", (b) => b.netCurrentAssets),
    bsRow("Total assets less current liabilities", "balance.total-assets-less-current", (b) => b.totalAssetsLessCurrentLiabilities),
    bsRow("Creditors: amounts falling due after more than one year", "balance.creditors-after", (b) => b.creditorsDueAfterOneYear),
    bsRow("Net assets", "balance.net-assets", (b) => b.netAssets),
    bsRow(isGuarantee ? "Members' funds" : "Capital and reserves", "balance.equity", (b) => b.equity),
  );

  const statements = el(
    "div",
    { class: "statements" },
    el(
      "p",
      {},
      emit(
        "statement.audit-exemption",
        `For the ${isYear ? "year" : "period"} ending ${longDate(c.periodEnd)} the company was entitled to exemption from audit under section 477 of the Companies Act 2006 relating to small companies.`,
      ),
    ),
    el(
      "p",
      {},
      emit(
        "statement.audit-not-required",
        "The members have not required the company to obtain an audit in accordance with section 476 of the Companies Act 2006.",
      ),
    ),
    el(
      "p",
      {},
      emit(
        "statement.director-responsibilities",
        "The directors acknowledge their responsibilities for complying with the requirements of the Act with respect to accounting records and the preparation of accounts.",
      ),
    ),
    el(
      "p",
      {},
      emit(
        "statement.small-company-regime",
        "These accounts have been prepared in accordance with the micro-entity provisions.",
      ),
    ),
    el(
      "p",
      {},
      "Average number of employees during the period: ",
      emit("statement.average-employees", c.averageEmployees),
    ),
    el(
      "p",
      {},
      "Approved by the board and signed on its behalf by ",
      emit("statement.director-name", c.directorName),
      emit("statement.director-signing", ""),
      " on ",
      emit("statement.authorisation-date", approvalDate(input)),
      ".",
    ),
  );

  const hidden = ixHeader(
    [...ACCOUNTS_IXBRL_SCHEMA_REFS],
    [...contexts, gbpUnit(), pureUnit()],
    [
      emit("header.company-name", c.name),
      emit("header.company-number", c.registrationNumber),
      emit("header.period-start", c.periodStart),
      emit("header.period-end", c.periodEnd),
      emit("header.balance-sheet-date", c.periodEnd),
      emit("header.dormant", "false"),
      emit("header.director-name", c.directorName),
      emit("header.accounts-status", ""),
      emit(legalFormSite, ""),
      emit("header.accounts-type", ""),
      emit("header.standards", ""),
      emit("header.trading-status", ""),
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
      el("h2", {}, isYear
        ? `Unaudited micro-entity accounts for the year ended ${longDate(c.periodEnd)}`
        : `Unaudited micro-entity accounts for the period from ${longRange(c.periodStart, c.periodEnd)}`),
      el("p", {}, `Company number ${c.registrationNumber}`),
      el(
        "p",
        {},
        "Principal activity: ",
        emit("body.principal-activity", c.principalActivity),
      ),
      ...(isCic
        ? [
            el(
              "p",
              { class: "company-cic-note" },
              "The company is a community interest company and is subject to the statutory asset lock.",
            ),
          ]
        : []),
      ...(isGuarantee
        ? [
            el(
              "p",
              { class: "company-guarantee-note" },
              emit(
                "body.guarantee-note",
                `The company is limited by guarantee and has no share capital. Each member's liability is limited to ${formatGuarantee(c.guaranteeAmountPerMember ?? 0)} if the company is wound up.`,
              ),
            ),
          ]
        : []),
      profitAndLoss,
      balanceSheet,
      statements,
    ),
  );
  return serializeDocument(doc);
}

/**
 * The day the directors approved the accounts (D32). The validator asks for
 * it before anything is filed. The accounts print it in words, and the
 * fact's format reads it back as the date.
 */
function approvalDate(input: ReturnInput): string {
  const approved = input.company.accountsApprovedOn?.trim();
  if (!approved) throw new Error("The accounts' approval date is missing (D32); validate() asks for it before the accounts are built.");
  return approved;
}

function formatGuarantee(pence: number): string {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(pence / 100);
}

/** The day before the period start, as the prior balance sheet date. */
function priorPeriodEnd(periodStart: string): string {
  const d = new Date(new Date(`${periodStart}T00:00:00Z`).getTime() - 86_400_000);
  return d.toISOString().slice(0, 10);
}

export { fmt as formatPounds };
