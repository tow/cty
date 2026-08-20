/**
 * Refusal logic (plan §1): the tool must know what it can't do and say so,
 * rather than let an unusual case through with wrong numbers. Errors block
 * submission; warnings require acknowledgement on the review screen.
 */

import type { ReturnInput } from "../model/types.ts";
import { compute } from "./compute.ts";
import {
  longerThanEighteenMonths,
  longerThanTwelveMonths,
  parseISO,
  splitFirstPeriod,
} from "./dates.ts";
import { EARLIEST_SUPPORTED_FY } from "./financialYears.ts";
import { computeLongPeriod, isLongPeriod } from "./longPeriod.ts";

const fmt = (p: number) =>
  "£" + (p / 100).toLocaleString("en-GB", { minimumFractionDigits: 2 });

export interface Finding {
  severity: "error" | "warning";
  field: string;
  message: string;
}

/**
 * HMRC UTRs carry a modulus-11 check digit (first digit, computed over the
 * other nine with weights 6,7,8,9,10,5,4,3,2 via the "21987654321" table).
 * Used as a warning, never a hard block, in case of algorithm drift.
 */
export function utrCheckDigitValid(utr: string): boolean {
  if (!/^\d{10}$/.test(utr)) return false;
  const weights = [6, 7, 8, 9, 10, 5, 4, 3, 2];
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += weights[i]! * Number(utr[i + 1]);
  return utr[0] === "21987654321"[sum % 11];
}

/** Registered-number prefixes in current Companies House use. */
const CRN_PREFIXES = new Set([
  "SC", "NI", "OC", "SO", "NC", "SL", "IP", "SP", "RC", "SR", "NL", "FC", "SF", "NF", "CE", "CS", "ZC",
]);

const MICRO_TURNOVER_LIMIT = 1_000_000_00;
const MICRO_BALANCE_SHEET_LIMIT = 500_000_00;
const MICRO_EMPLOYEE_LIMIT = 10;

export function validate(input: ReturnInput): Finding[] {
  const findings: Finding[] = [];
  const err = (field: string, message: string) =>
    findings.push({ severity: "error", field, message });
  const warn = (field: string, message: string) =>
    findings.push({ severity: "warning", field, message });

  const c = input.company;

  // HMRC letters sometimes print the UTR with a trailing "K" — accept it.
  const utr = c.utr.trim().replace(/[Kk]$/, "");
  if (!/^\d{10}$/.test(utr)) {
    err("company.utr", "The Unique Taxpayer Reference must be exactly 10 digits.");
  } else if (!utrCheckDigitValid(utr)) {
    warn(
      "company.utr",
      "This doesn't look like a valid UTR (its check digit doesn't match) — " +
        "double-check it against an HMRC letter before filing.",
    );
  }
  const crn = c.registrationNumber.toUpperCase();
  if (!/^(\d{8}|[A-Z]{2}\d{6})$/.test(crn)) {
    err(
      "company.registrationNumber",
      "The company registration number must be 8 digits, or a 2-letter prefix followed by 6 digits.",
    );
  } else if (/^[A-Z]{2}/.test(crn) && !CRN_PREFIXES.has(crn.slice(0, 2))) {
    warn(
      "company.registrationNumber",
      `"${crn.slice(0, 2)}" is not a Companies House prefix we recognise — check the number on your certificate of incorporation.`,
    );
  }
  if (c.name.trim() === "") {
    err("company.name", "The company name is required.");
  } else if (!/\b(limited|ltd)\.?$/i.test(c.name.trim())) {
    warn(
      "company.name",
      "Registered company names normally end in “Limited” or “Ltd” — enter the " +
        "registered name exactly as it appears at Companies House, not a trading name.",
    );
  }
  if (c.directorName.trim() === "") {
    err("company.directorName", "A director's name is required for the approval statement.");
  }
  if ((c.principalActivity ?? "").trim() === "") {
    err(
      "company.principalActivity",
      "A description of the company's principal activity is required — HMRC rejects accounts without it.",
    );
  }

  try {
    const start = parseISO(c.periodStart);
    const end = parseISO(c.periodEnd);
    if (end < start) {
      err("company.periodEnd", "The accounting period ends before it starts.");
    } else if (longerThanEighteenMonths(c.periodStart, c.periodEnd)) {
      err(
        "company.periodEnd",
        "This period is longer than 18 months, which a period of account cannot be. " +
          "Check the dates against your incorporation letter and accounting reference date.",
      );
    } else if (longerThanTwelveMonths(c.periodStart, c.periodEnd)) {
      const { ap1, ap2 } = splitFirstPeriod(c.periodStart, c.periodEnd);
      warn(
        "company.periodEnd",
        `A period longer than 12 months is filed as TWO Corporation Tax returns: ` +
          `${ap1.start} to ${ap1.end}, and ${ap2.start} to ${ap2.end}. This tool prepares ` +
          `and submits both from these figures, with one set of accounts. Profits are ` +
          `apportioned by days; equipment purchases are allocated to the period they ` +
          `were bought in (see the capital allowances step).`,
      );
    }
    if (start < parseISO(`${EARLIEST_SUPPORTED_FY}-04-01`)) {
      err(
        "company.periodStart",
        `This tool supports accounting periods starting on or after 1 April ${EARLIEST_SUPPORTED_FY}.`,
      );
    }
    if (end.getTime() > Date.now()) {
      err(
        "company.periodEnd",
        "This period hasn't ended yet — a return can only be filed after the " +
          "accounting period is over. Check the year in the date.",
      );
    }
  } catch {
    err("company.periodStart", "Enter valid period dates (YYYY-MM-DD).");
  }

  if (c.associatedCompanies < 0 || !Number.isInteger(c.associatedCompanies)) {
    err("company.associatedCompanies", "The associated-company count must be a whole number.");
  }

  // Micro-entity eligibility: FRS 105 requires meeting 2 of the 3 limits.
  const bs = input.balanceSheet.current;
  const notPaid = bs.calledUpShareCapitalNotPaid ?? 0;
  const balanceSheetTotal = notPaid + bs.fixedAssets + bs.debtors + bs.cashAtBankAndInHand;
  const overTurnover = input.income.turnover > MICRO_TURNOVER_LIMIT;
  const overBalance = balanceSheetTotal > MICRO_BALANCE_SHEET_LIMIT;
  const overEmployees = c.averageEmployees > MICRO_EMPLOYEE_LIMIT;
  if ([overTurnover, overBalance, overEmployees].filter(Boolean).length >= 2) {
    err(
      "company",
      "This company exceeds two of the three micro-entity limits (£1m turnover, " +
        "£500k balance sheet, 10 employees), so it cannot report under FRS 105 " +
        "and this tool cannot prepare its accounts.",
    );
  }

  // Per-category sanity
  for (const [key, entry] of Object.entries(input.expenses)) {
    if (typeof entry === "number") {
      if (entry < 0) err(`expenses.${key}`, "Amounts cannot be negative.");
      continue;
    }
    if (entry.total < 0 || entry.disallowable < 0) {
      err(`expenses.${key}`, "Amounts cannot be negative.");
    } else if (entry.disallowable > entry.total) {
      err(`expenses.${key}`, "The disallowable portion cannot exceed the category total.");
    }
  }

  const ca = input.capitalAllowances;
  if (ca.mainPoolBroughtForward < 0 || ca.additionsQualifyingForAIA < 0 || ca.disposalProceeds < 0) {
    err("capitalAllowances", "Amounts cannot be negative.");
  }
  const additions2 = ca.additionsInSecondPeriod ?? 0;
  const disposals2 = ca.disposalsInSecondPeriod ?? 0;
  if (additions2 < 0 || disposals2 < 0) {
    err("capitalAllowances", "Amounts cannot be negative.");
  }
  if (additions2 > ca.additionsQualifyingForAIA) {
    err(
      "capitalAllowances",
      "The equipment bought in the second period cannot exceed the total equipment bought.",
    );
  }
  if (disposals2 > ca.disposalProceeds) {
    err(
      "capitalAllowances",
      "The disposal proceeds in the second period cannot exceed the total disposal proceeds.",
    );
  }
  if (input.losses.broughtForward < 0) {
    err("losses.broughtForward", "Amounts cannot be negative.");
  }
  if (input.income.turnover < 0 || input.income.otherIncome < 0) {
    err("income", "Amounts cannot be negative.");
  }

  // Balance-sheet lines that can never be negative (the reserve can).
  const columns: [string, typeof bs][] = [["", bs]];
  if (input.balanceSheet.prior) columns.push([" (previous year)", input.balanceSheet.prior]);
  for (const [suffix, col] of columns) {
    if (col.cashAtBankAndInHand < 0) {
      err("balanceSheet", `Cash at bank cannot be negative${suffix} — an overdraft belongs in creditors due within one year.`);
    }
    for (const [label, v] of [
      ["Fixed assets", col.fixedAssets],
      ["Debtors", col.debtors],
      ["Creditors due within one year", col.creditorsDueWithinOneYear],
      ["Creditors due after one year", col.creditorsDueAfterOneYear],
      ["Called-up share capital", col.calledUpShareCapital],
    ] as const) {
      if (v < 0) err("balanceSheet", `${label} cannot be negative${suffix}.`);
    }
  }
  for (const [suffix, col] of columns) {
    const np = col.calledUpShareCapitalNotPaid ?? 0;
    if (np < 0) err("balanceSheet", `Share capital not paid cannot be negative${suffix}.`);
    if (np > col.calledUpShareCapital) {
      err(
        "balanceSheet",
        `Share capital not paid cannot exceed the called-up share capital${suffix}.`,
      );
    }
  }
  const dividends = input.dividendsPaid ?? 0;
  if (dividends < 0) err("dividendsPaid", "Dividends cannot be negative.");
  if (bs.calledUpShareCapital === 0) {
    warn(
      "balanceSheet",
      "Called-up share capital is £0 — almost every company has at least £1 of " +
        "share capital. Check your statement of capital.",
    );
  }
  if (input.expenses.depreciationAndDisposalLosses > 0 && bs.fixedAssets === 0 && input.capitalAllowances.disposalProceeds === 0) {
    warn(
      "balanceSheet",
      "You entered depreciation but the balance sheet shows no fixed assets — " +
        "depreciation is the writing-down of assets the company holds. Check both figures.",
    );
  }
  if (input.expenses.staffCosts.total > 0 && c.averageEmployees === 0) {
    warn(
      "company.averageEmployees",
      "You entered staff costs but zero average employees — directors count as " +
        "employees for this figure.",
    );
  }

  // The balance sheet must balance: net assets = capital and reserves.
  const netAssets =
    balanceSheetTotal - bs.creditorsDueWithinOneYear - bs.creditorsDueAfterOneYear;
  const capitalAndReserves = bs.calledUpShareCapital + bs.profitAndLossReserve;
  if (netAssets !== capitalAndReserves) {
    const diff = netAssets - capitalAndReserves;
    err(
      "balanceSheet",
      `The balance sheet does not balance: net assets are ${fmt(netAssets)} but ` +
        `called-up share capital plus the profit and loss reserve is ` +
        `${fmt(capitalAndReserves)} — a difference of ${fmt(Math.abs(diff))}` +
        `${diff > 0 ? " (capital and reserves too low)" : " (capital and reserves too high)"}.`,
    );
  }

  if (input.income.otherIncome > 0) {
    warn(
      "income.otherIncome",
      "Other income is treated as bank interest or similar (a non-trading " +
        "loan-relationship credit). If it is anything else — rent, grants, " +
        "capital gains — this tool cannot file this return correctly.",
    );
  }

  // Cross-checks against the computed tax, only once the input is otherwise
  // sound (computing on broken input would produce noise, not insight).
  if (findings.every((f) => f.severity !== "error")) {
    try {
      const comp = isLongPeriod(input) ? computeLongPeriod(input).combined : compute(input);
      if (comp.corporationTaxDue > 0 && bs.creditorsDueWithinOneYear < comp.corporationTaxDue) {
        warn(
          "balanceSheet",
          `Creditors due within one year (${fmt(bs.creditorsDueWithinOneYear)}) are less than ` +
            `the corporation tax due on these figures (${fmt(comp.corporationTaxDue)}). The tax ` +
            `owed for the period normally appears in creditors — check the balance sheet ` +
            `includes it.`,
        );
      }
      // A dividend can only come out of distributable profits (s.830 CA 2006).
      const distributable =
        (input.balanceSheet.prior?.profitAndLossReserve ?? 0) + comp.profitAfterTax;
      if (dividends > Math.max(0, distributable)) {
        warn(
          "dividendsPaid",
          `Dividends of ${fmt(dividends)} exceed the distributable profits ` +
            `(${fmt(Math.max(0, distributable))}: the opening reserve plus this year's profit ` +
            `after tax). A company cannot lawfully pay dividends beyond its distributable ` +
            `profits — check the figure, and speak to an accountant if it's right.`,
        );
      }
      const reserveMovement = input.balanceSheet.prior
        ? bs.profitAndLossReserve - input.balanceSheet.prior.profitAndLossReserve
        : bs.profitAndLossReserve;
      if (reserveMovement > comp.profitAfterTax) {
        const scope = input.balanceSheet.prior
          ? "grew this year by more than"
          : "exceeds";
        warn(
          "balanceSheet",
          `The profit and loss reserve ${scope} the year's profit after tax ` +
            `(${fmt(reserveMovement)} vs ${fmt(comp.profitAfterTax)}). Reserves can only ` +
            `increase by profit — dividends reduce them. Check the balance sheet against ` +
            `the income and expenses entered.`,
        );
      }
    } catch {
      /* computation not possible yet; the errors above explain why */
    }
  }

  return findings;
}
