/**
 * Refusal logic (plan §1): the tool must know what it can't do and say so,
 * rather than let an unusual case through with wrong numbers. Errors block
 * submission; warnings require acknowledgement on the review screen.
 */

import type { ReturnInput } from "../model/types.ts";
import { longerThanTwelveMonths, parseISO } from "./dates.ts";
import { EARLIEST_SUPPORTED_FY } from "./financialYears.ts";

export interface Finding {
  severity: "error" | "warning";
  field: string;
  message: string;
}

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

  if (!/^\d{10}$/.test(c.utr)) {
    err("company.utr", "The Unique Taxpayer Reference must be exactly 10 digits.");
  }
  if (!/^[A-Z0-9]{8}$/i.test(c.registrationNumber)) {
    err(
      "company.registrationNumber",
      "The company registration number must be 8 characters (digits, or a 2-letter prefix followed by digits).",
    );
  }
  if (c.name.trim() === "") err("company.name", "The company name is required.");
  if (c.directorName.trim() === "") {
    err("company.directorName", "A director's name is required for the approval statement.");
  }

  try {
    const start = parseISO(c.periodStart);
    const end = parseISO(c.periodEnd);
    if (end < start) {
      err("company.periodEnd", "The accounting period ends before it starts.");
    } else if (longerThanTwelveMonths(c.periodStart, c.periodEnd)) {
      err(
        "company.periodEnd",
        "This tool cannot yet handle accounting periods longer than 12 months. " +
          "A long first period needs two returns — this is planned, but for now use " +
          "commercial software or an accountant.",
      );
    }
    if (start < parseISO(`${EARLIEST_SUPPORTED_FY}-04-01`)) {
      err(
        "company.periodStart",
        `This tool supports accounting periods starting on or after 1 April ${EARLIEST_SUPPORTED_FY}.`,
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
  const balanceSheetTotal = bs.fixedAssets + bs.debtors + bs.cashAtBankAndInHand;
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
  if (input.losses.broughtForward < 0) {
    err("losses.broughtForward", "Amounts cannot be negative.");
  }
  if (input.income.turnover < 0 || input.income.otherIncome < 0) {
    err("income", "Amounts cannot be negative.");
  }

  // The balance sheet must balance: net assets = capital and reserves.
  const netAssets =
    balanceSheetTotal - bs.creditorsDueWithinOneYear - bs.creditorsDueAfterOneYear;
  const capitalAndReserves = bs.calledUpShareCapital + bs.profitAndLossReserve;
  if (netAssets !== capitalAndReserves) {
    err(
      "balanceSheet",
      "The balance sheet does not balance: net assets must equal called-up share " +
        "capital plus the profit and loss reserve.",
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

  return findings;
}
