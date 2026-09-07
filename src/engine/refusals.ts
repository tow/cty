/**
 * Refusal logic (plan §1): the tool must know what it can't do and say so,
 * rather than let an unusual case through with wrong numbers. Errors block
 * submission; warnings require acknowledgement on the review screen.
 */

import type { ReturnInput } from "../model/types.ts";
import { validateEligibility } from "./eligibility.ts";
import { compute, GRASSROOTS_DIRECT_CAP } from "./compute.ts";
import {
  daysInclusive,
  longerThanEighteenMonths,
  longerThanTwelveMonths,
  parseISO,
  splitFirstPeriod,
} from "./dates.ts";
import { EARLIEST_SUPPORTED_FY, ZERO_EMISSION_CAR_FYA_LAST_DAY } from "./financialYears.ts";
import { computeLongPeriod, isLongPeriod } from "./longPeriod.ts";
import { withinNineMonths } from "./participatorLoans.ts";

const fmt = (p: number) =>
  "£" + (p / 100).toLocaleString("en-GB", { minimumFractionDigits: 2 });

/** An ISO date as a user would write it, e.g. "31 March 2026". */
const longDate = (d: string) =>
  parseISO(d).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

export interface Finding {
  severity: "error" | "warning";
  field: string;
  message: string;
  code?: string;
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

const OLD_MICRO_TURNOVER_LIMIT = 632_000_00;
const OLD_MICRO_BALANCE_SHEET_LIMIT = 316_000_00;
const NEW_MICRO_TURNOVER_LIMIT = 1_000_000_00;
const NEW_MICRO_BALANCE_SHEET_LIMIT = 500_000_00;
const MICRO_LIMIT_CHANGE_START = "2025-04-06";
const MICRO_EMPLOYEE_LIMIT = 10;
/** The maximum gross property income accepted by HMRC's former CATO service. */
export const CATO_PROPERTY_RECEIPTS_LIMIT = 5_200_00;

/**
 * "Is this a long period?" for checks that run before the dates are known
 * to be valid. The date fields have their own errors; a half-typed date
 * must never crash the rest of validation.
 */
function longPeriodOrFalse(start: string, end: string): boolean {
  try {
    return longerThanTwelveMonths(start, end);
  } catch {
    return false;
  }
}

export function validate(input: ReturnInput): Finding[] {
  const findings: Finding[] = [];
  const err = (field: string, message: string, code?: string) =>
    findings.push({ severity: "error", field, message, ...(code ? { code } : {}) });
  const warn = (field: string, message: string) =>
    findings.push({ severity: "warning", field, message });

  findings.push(...validateEligibility(input));

  const c = input.company;
  const declaredStatus = input.eligibility?.specialStatus;
  const companyStatus = c.status ?? (declaredStatus === "ordinary" || declaredStatus === "cic" ? declaredStatus : undefined);
  const isCic = companyStatus === "cic";
  const legalForm = c.legalForm;
  const isGuarantee = legalForm === "guarantee";

  if (companyStatus !== "ordinary" && companyStatus !== "cic") {
    err("company.status", "Choose whether this is an ordinary company or a community interest company (CIC).");
  }
  if (isCic) {
    if (!c.cic) {
      err(
        "company.cic",
        "The saved return is missing its CIC details. Re-select Community interest company on the eligibility step.",
      );
    }
  } else if (c.cic !== undefined) {
    err("company.cic", "CIC details can only be supplied when company status is community interest company (CIC).");
  }

  const requiresLegalForm = input.eligibility?.legalEntity === "uk-private-company";
  if ((requiresLegalForm && legalForm === undefined) || (legalForm !== undefined && legalForm !== "shares" && legalForm !== "guarantee")) {
    err(
      "company.legalForm",
      "Choose whether the company is limited by shares or by guarantee.",
      "scope.unanswered.company.legalForm",
    );
  }
  if (isGuarantee) {
    const guarantee = c.guaranteeAmountPerMember;
    if (!Number.isInteger(guarantee) || (guarantee ?? 0) <= 0) {
      err(
        "company.guaranteeAmountPerMember",
        "Enter the positive maximum amount each member has guaranteed, in pounds and pence, as stated in the company's articles or statement of guarantee.",
      );
    }
  }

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
  const usesNewMicroLimits = !/^\d{4}-\d{2}-\d{2}$/.test(c.periodStart) || c.periodStart >= MICRO_LIMIT_CHANGE_START;
  const turnoverLimit = usesNewMicroLimits ? NEW_MICRO_TURNOVER_LIMIT : OLD_MICRO_TURNOVER_LIMIT;
  const balanceLimit = usesNewMicroLimits ? NEW_MICRO_BALANCE_SHEET_LIMIT : OLD_MICRO_BALANCE_SHEET_LIMIT;
  const overTurnover = input.income.turnover > turnoverLimit;
  const overBalance = balanceSheetTotal > balanceLimit;
  const overEmployees = c.averageEmployees > MICRO_EMPLOYEE_LIMIT;
  if ([overTurnover, overBalance, overEmployees].filter(Boolean).length >= 2) {
    err(
      "company",
      `This company exceeds two of the three micro-entity limits (${usesNewMicroLimits ? "£1m" : "£632,000"} turnover, ` +
        `${usesNewMicroLimits ? "£500,000" : "£316,000"} balance sheet, 10 employees), so it cannot report under FRS 105 ` +
        "and this tool cannot prepare its accounts. Use other accounts/Corporation Tax software or get professional advice.",
      "scope.accounts.micro-size-limits",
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
  const zeroEmissionCars = ca.zeroEmissionCarAdditions ?? 0;
  const poolCars = ca.carAdditionsToMainPool ?? 0;
  if (
    ca.mainPoolBroughtForward < 0 ||
    ca.additionsQualifyingForAIA < 0 ||
    ca.disposalProceeds < 0 ||
    zeroEmissionCars < 0 ||
    poolCars < 0
  ) {
    err("capitalAllowances", "Amounts cannot be negative.");
  }
  const additions2 = ca.additionsInSecondPeriod ?? 0;
  const disposals2 = ca.disposalsInSecondPeriod ?? 0;
  const zeroEmissionCars2 = ca.zeroEmissionCarsInSecondPeriod ?? 0;
  const poolCars2 = ca.carAdditionsToMainPoolInSecondPeriod ?? 0;
  if (additions2 < 0 || disposals2 < 0 || zeroEmissionCars2 < 0 || poolCars2 < 0) {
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
  if (zeroEmissionCars2 > zeroEmissionCars) {
    err(
      "capitalAllowances.zeroEmissionCarAdditions",
      "The zero-emission cars bought in the second period cannot exceed the total.",
    );
  }
  if (poolCars2 > poolCars) {
    err(
      "capitalAllowances.carAdditionsToMainPool",
      "The other cars bought in the second period cannot exceed the total.",
    );
  }

  // --- Cars: outside the AIA entirely (s38B CAA 2001); see D6 ---
  if (ca.boughtCarOverFiftyGrams) {
    err(
      "capitalAllowances.boughtCarOverFiftyGrams",
      "A car emitting more than 50g/km of CO2 goes in the special rate pool at 6% a year, " +
        "which this tool cannot compute. It cannot prepare this return.",
      "scope.tax.car-over-emissions-boundary",
    );
  }
  if (ca.disposedOfRelievedZeroEmissionCar) {
    err(
      "capitalAllowances.disposedOfRelievedZeroEmissionCar",
      "Selling or otherwise disposing of a zero-emission car that previously received the " +
        "100% first-year allowance creates a separate disposal value and may create a balancing " +
        "charge. This tool does not calculate or report it, so it cannot prepare this return.",
      "scope.tax.car-disposal-balancing-treatment",
    );
  }
  if (zeroEmissionCars > 0) {
    // HMRC rejects box 726 outright once the period starts after the
    // relief ended (rule 9388), so this is an error, not a warning.
    const fyaClosed = (() => {
      try {
        return parseISO(c.periodStart) > parseISO(ZERO_EMISSION_CAR_FYA_LAST_DAY);
      } catch {
        return false;
      }
    })();
    const lastDay = longDate(ZERO_EMISSION_CAR_FYA_LAST_DAY);
    if (fyaClosed) {
      err(
        "capitalAllowances.zeroEmissionCarAdditions",
        "The 100% first-year allowance for zero-emission cars covered expenditure up to " +
          `${lastDay}, and HMRC rejects a return claiming it for a period starting after ` +
          "that. A car bought since then goes in the main pool instead.",
      );
    } else {
      warn(
        "capitalAllowances.zeroEmissionCarAdditions",
        "The 100% first-year allowance only covers a car that was new and unused when the " +
          `company bought it, on or before ${lastDay}. A second-hand electric car, or one ` +
          "bought after that date, belongs in the main pool instead.",
      );
    }
  }
  if (input.losses.broughtForward < 0) {
    err("losses.broughtForward", "Amounts cannot be negative.");
  }
  if (input.income.turnover < 0 || input.income.otherIncome < 0) {
    err("income", "Amounts cannot be negative.");
  }

  // --- CATO's incidental UK-property line (D5) ---
  const property = input.property;
  if (property) {
    const hasPropertyActivity =
      property.grossReceipts > 0 ||
      property.expenses > 0 ||
      !!property.overseasProperty ||
      !!property.nonUKResidentLandlord ||
      !!property.furnishedHolidayLetting ||
      !!property.borrowingInterest;
    if (property.grossReceipts < 0 || property.expenses < 0) {
      err("property", "Property amounts cannot be negative.");
    }
    if (property.grossReceipts > CATO_PROPERTY_RECEIPTS_LIMIT) {
      err(
        "property.grossReceipts",
        "Gross property income is over £5,200, the limit this tool supports. " +
          "Use other Corporation Tax software or ask an accountant to prepare this return.",
        "scope.property.beyond-incidental",
      );
    }
    if (property.expenses > property.grossReceipts) {
      err(
        "property.expenses",
        "Property expenses exceed the gross property income, creating a property-business loss " +
          "that this tool cannot handle. Use other Corporation Tax software or ask an accountant.",
        "scope.property.loss",
      );
    }
    if (hasPropertyActivity && input.income.turnover <= 0) {
      err(
        "property",
        "Property income is only supported alongside income from a UK trade. A company whose " +
          "only activity is letting property must use other Corporation Tax software or an accountant.",
        "scope.property.sole-activity",
      );
    }
    if (hasPropertyActivity && input.expenses.bankChargesAndInterest.total > 0) {
      err(
        "expenses.bankChargesAndInterest",
        "Bank charges or interest payable cannot be entered with property income: interest on " +
          "borrowing to buy or improve the let property is a non-trading loan-relationship debit, " +
          "which this tool cannot compute. If the amount is only bank charges, put it in other " +
          "expenses; otherwise use other Corporation Tax software or ask an accountant.",
        "scope.property.borrowing-interest-ambiguous",
      );
    }
    if (hasPropertyActivity && property.borrowingInterest) {
      err(
        "property.borrowingInterest",
        "Interest on borrowing used to buy or improve let property is a non-trading " +
          "loan-relationship debit, which CTY does not compute. Use other Corporation Tax " +
          "software or ask an accountant.",
        "scope.property.borrowing-interest",
      );
    }
    if (hasPropertyActivity && property.overseasProperty) {
      err(
        "property.overseasProperty",
        "Income or expenses from property outside the UK are not supported. Use other Corporation " +
          "Tax software or ask an accountant to prepare the overseas-property computation.",
        "scope.property.overseas",
      );
    }
    if (hasPropertyActivity && property.nonUKResidentLandlord) {
      err(
        "property.nonUKResidentLandlord",
        "A non-UK-resident landlord company is outside this tool's scope. Use other Corporation " +
          "Tax software or ask an accountant to prepare the return.",
        "scope.property.non-uk-resident-landlord",
      );
    }
    if (hasPropertyActivity && property.furnishedHolidayLetting) {
      err(
        "property.furnishedHolidayLetting",
        "A furnished holiday letting for a period before the company rules were abolished needs " +
          "different tax treatment. Use other Corporation Tax software or ask an accountant.",
        "scope.property.furnished-holiday-letting",
      );
    }
  }

  // --- Qualifying donations ---
  const don = input.donations;
  if (don) {
    if (don.charitable < 0 || don.grassrootsBody < 0 || don.grassrootsDirect < 0) {
      err("donations", "Amounts cannot be negative.");
    }
    const second =
      (don.charitableInSecondPeriod ?? 0) +
      (don.grassrootsBodyInSecondPeriod ?? 0) +
      (don.grassrootsDirectInSecondPeriod ?? 0);
    if (
      (don.charitableInSecondPeriod ?? 0) < 0 ||
      (don.grassrootsBodyInSecondPeriod ?? 0) < 0 ||
      (don.grassrootsDirectInSecondPeriod ?? 0) < 0
    ) {
      err("donations", "Amounts cannot be negative.");
    }
    if (
      (don.charitableInSecondPeriod ?? 0) > don.charitable ||
      (don.grassrootsBodyInSecondPeriod ?? 0) > don.grassrootsBody ||
      (don.grassrootsDirectInSecondPeriod ?? 0) > don.grassrootsDirect
    ) {
      err("donations", "The donations paid in the second period cannot exceed the total for that category.");
    }
    if (second > 0 && !longPeriodOrFalse(c.periodStart, c.periodEnd)) {
      err("donations", "Second-period donation amounts only apply to a period longer than 12 months.");
    }
  }

  // --- Loss relief claims (same period and carry-back) ---
  const cb = input.losses.carryBack;
  if (cb) {
    if (longPeriodOrFalse(c.periodStart, c.periodEnd)) {
      err(
        "losses.carryBack",
        "Carry-back from a period of accounts longer than 12 months is not supported: " +
          "the accounts are filed as two Corporation Tax accounting periods and the claim " +
          "must be allocated to the period whose loss is being carried back. Speak to an " +
          "accountant, or file through other software.",
        "scope.long-period.carry-back",
      );
    }
    if (cb.priorTaxableProfits < 0) {
      err("losses.carryBack", "The previous period's taxable profits cannot be negative.");
    }
    try {
      const priorStart = parseISO(cb.priorPeriodStart);
      const priorEnd = parseISO(cb.priorPeriodEnd);
      const thisStart = parseISO(c.periodStart);
      if (priorEnd < priorStart) {
        err("losses.carryBack", "The previous period ends before it starts.");
      } else {
        if (priorEnd.getTime() !== thisStart.getTime() - 86_400_000) {
          err(
            "losses.carryBack",
            "The previous period must end the day before this period starts — carry-back " +
              "goes to the immediately preceding accounting period.",
          );
        }
        if (daysInclusive(cb.priorPeriodStart, cb.priorPeriodEnd) > 366) {
          err(
            "losses.carryBack",
            "The previous period is longer than 12 months, which an accounting period cannot be — " +
              "check the dates against the return you filed for it.",
          );
        }
      }
    } catch {
      err("losses.carryBack", "Enter valid dates for the previous period (YYYY-MM-DD).");
    }
  }
  const rep = input.repayment;
  if (rep) {
    if (rep.bankName.trim().length < 2) err("repayment", "Enter the bank or building society name.");
    if (!/^\d{6}$/.test(rep.sortCode.replace(/[-\s]/g, ""))) {
      err("repayment", "The sort code must be 6 digits.");
    }
    if (!/^\d{8}$/.test(rep.accountNumber.replace(/\s/g, ""))) {
      err("repayment", "The account number must be 8 digits.");
    }
    if (rep.accountName.trim().length < 2) err("repayment", "Enter the name on the account.");
  } else if (cb) {
    warn(
      "repayment",
      "A carry-back claim normally produces a repayment for the earlier period — add the " +
        "company's bank details so HMRC can pay it directly rather than by cheque.",
    );
  }

  // --- Loans to participators (CT600A) ---
  const pl = input.participatorLoans;
  if (pl && (pl.loans.length > 0 || (pl.outstandingFromEarlierPeriods ?? 0) !== 0 || pl.repayments.length > 0)) {
    if (pl.laterSection458Relief === undefined) {
      err(
        "participatorLoans.laterSection458Relief",
        "Say whether this return needs CT600A Part 3 relief under section 458 for a repayment " +
          "from an earlier return. A missing answer is not treated as no.",
        "scope.unanswered.participatorLoans.laterSection458Relief",
      );
    } else if (pl.laterSection458Relief) {
      err(
        "participatorLoans.laterSection458Relief",
        "CT600A Part 3 relief under section 458 for a repayment from an earlier return is a " +
          "valid claim, but CTY does not prepare it. Use form L2P, other software or professional advice.",
        "scope.tax.ct600a-part-3",
      );
    }
    if (longPeriodOrFalse(c.periodStart, c.periodEnd)) {
      err(
        "participatorLoans",
        "Loans to participators in a period longer than 12 months are not supported: the " +
          "period is filed as two returns and the loans would need allocating between them. " +
          "Speak to an accountant, or file through other software.",
        "scope.long-period.ct600a",
      );
    }
    if ((pl.outstandingFromEarlierPeriods ?? 0) < 0) {
      err("participatorLoans", "Amounts cannot be negative.");
    }
    const loanTotals = new Map<string, number>();
    for (const loan of pl.loans) {
      const name = loan.name.trim();
      if (name.length < 2 || name.length > 56) {
        err("participatorLoans", `Each participator's name must be 2 to 56 characters ("${name}").`);
      }
      if (loan.amount <= 0) {
        err("participatorLoans", "Each loan needs an amount greater than zero.");
      } else if (loan.amount < 100) {
        err(
          "participatorLoans",
          "Each loan must be at least £1 because CT600A reports individual loans in whole pounds.",
        );
      }
      loanTotals.set(name, (loanTotals.get(name) ?? 0) + loan.amount);
    }
    const repaidTotals = new Map<string, number>();
    const cashRepaymentRowTotals = new Map<string, number>();
    for (const r of pl.repayments) {
      const name = r.name.trim();
      if (!loanTotals.has(name)) {
        err(
          "participatorLoans",
          `The repayment for "${name}" doesn't match any loan above — use exactly the same name.`,
        );
      }
      if (r.amount <= 0) {
        err("participatorLoans", "Each repayment needs an amount greater than zero.");
      } else if (r.releasedOrWrittenOff && r.amount < 100) {
        err(
          "participatorLoans",
          "Each release or write-off must be at least £1 because CT600A reports it as a separate whole-pound row.",
        );
      }
      repaidTotals.set(name, (repaidTotals.get(name) ?? 0) + r.amount);
      if (!r.releasedOrWrittenOff) {
        cashRepaymentRowTotals.set(name, (cashRepaymentRowTotals.get(name) ?? 0) + r.amount);
      }
      try {
        const d = parseISO(r.date);
        if (c.periodEnd && d <= parseISO(c.periodEnd)) {
          err(
            "participatorLoans",
            `The repayment for "${name}" is dated on or before the period end. Loans repaid ` +
              "before the end of the period are never charged: leave them out of the loans " +
              "list and tick the “repaid before the period end” box instead.",
          );
        } else if (d.getTime() > Date.now()) {
          err(
            "participatorLoans",
            `The repayment for "${name}" is dated in the future — only repayments already made can be claimed.`,
          );
        } else if (c.periodEnd && !withinNineMonths(c.periodEnd, r.date)) {
          warn(
            "participatorLoans",
            `The repayment for "${name}" is more than nine months after the period end, so its ` +
              "relief cannot be claimed in this return. The s455 tax is charged now; claim the " +
              "relief separately (form L2P, or next year's return) once it falls due — nine " +
              "months after the end of the period the repayment was made in.",
          );
        }
        if (r.amount >= 5_000_00 && !r.releasedOrWrittenOff) {
          warn(
            "participatorLoans",
            `Repayments of £5,000 or more ("${name}"): if a similar amount was re-borrowed within ` +
              "30 days, the repayment doesn't count for relief (the “bed and breakfasting” " +
              "rule, s464C CTA 2010). Only enter repayments that genuinely stood.",
          );
        }
      } catch {
        err("participatorLoans", `Enter a valid date for the repayment for "${name}" (YYYY-MM-DD).`);
      }
    }
    for (const [name, repaid] of cashRepaymentRowTotals) {
      if (repaid > 0 && repaid < 100) {
        err(
          "participatorLoans",
          `The repayments for "${name}" total less than £1; CT600A reports their combined row in whole pounds.`,
        );
      }
    }
    for (const [name, repaid] of repaidTotals) {
      const loan = loanTotals.get(name);
      if (loan !== undefined && repaid > loan) {
        err(
          "participatorLoans",
          `Repayments for "${name}" exceed the loan outstanding at the period end.`,
        );
      }
    }
    if (pl.loans.length === 0 && (pl.outstandingFromEarlierPeriods ?? 0) === 0) {
      err(
        "participatorLoans",
        "Add the loans made in the period (or remove the loans section) — repayments alone " +
          "don't make a CT600A.",
      );
    }
  }

  // --- Disclosure of tax avoidance schemes (CT600J) ---
  const avoidanceSchemes = input.avoidanceSchemes;
  if (avoidanceSchemes !== undefined) {
    if (avoidanceSchemes.length < 1 || avoidanceSchemes.length > 10) {
      err(
        "avoidanceSchemes",
        "CT600J must contain between 1 and 10 reference rows. Use form AAG4 for any scheme reference numbers that do not fit on the return.",
      );
    }
    for (const [index, scheme] of avoidanceSchemes.entries()) {
      const row = index + 1;
      if (!/^\d{8}$/.test(scheme.referenceNumber.trim())) {
        err(
          `avoidanceSchemes.${index}.referenceNumber`,
          `CT600J row ${row}: the scheme or promoter reference number must be exactly 8 digits.`,
        );
      }
      try {
        parseISO(scheme.accountingPeriodEnd.trim());
      } catch {
        err(
          `avoidanceSchemes.${index}.accountingPeriodEnd`,
          `CT600J row ${row}: enter the last day of the earliest accounting period in which the expected advantage arises as a real date (YYYY-MM-DD).`,
        );
      }
    }
    if (longPeriodOrFalse(c.periodStart, c.periodEnd)) {
      err(
        "avoidanceSchemes",
        "CT600J for a period of account longer than 12 months needs a separate disclosure decision for each of the two Corporation Tax returns. These whole-period rows do not say which return or returns they belong on, so CTY will not duplicate or allocate them. File through other software or speak to an accountant.",
        "scope.long-period.ct600j",
      );
    }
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
    ] as const) {
      if (v < 0) err("balanceSheet", `${label} cannot be negative${suffix}.`);
    }
    if (col.calledUpShareCapital < 0) {
      err("balanceSheet", `Called-up share capital cannot be negative${suffix}.`);
    }
  }
  for (const [suffix, col] of columns) {
    const np = col.calledUpShareCapitalNotPaid ?? 0;
    if (np < 0) err("balanceSheet", `Share capital not paid cannot be negative${suffix}.`);
    if (isGuarantee && (np !== 0 || col.calledUpShareCapital !== 0)) {
      err(
        "balanceSheet",
        `A company limited by guarantee has no share capital${suffix}; called-up and unpaid share-capital amounts must both be zero. The member guarantee is not part of the balance sheet.`,
      );
    } else if (np > col.calledUpShareCapital) {
      err(
        "balanceSheet",
        `Share capital not paid cannot exceed the called-up share capital${suffix}.`,
      );
    }
  }
  const dividends = input.dividendsPaid ?? 0;
  if (dividends < 0) {
    err("dividendsPaid", isGuarantee ? "Distributions cannot be negative." : "Dividends cannot be negative.");
  }
  const cappedCicDividends = c.cic?.dividendsSubjectToCap;
  if (isCic && isGuarantee && dividends > 0) {
    err(
      "dividendsPaid",
      "A CIC limited by guarantee cannot pay owner distributions. Remove the amount or use an accountant if it represents something else.",
      "scope.cic.guarantee-owner-distribution",
    );
  }
  if (isCic && isGuarantee && (cappedCicDividends ?? 0) !== 0) {
    err("company.cic.dividendsSubjectToCap", "Only a CIC with share capital can enter capped dividends.");
  }
  if (isCic && !isGuarantee) {
    if (dividends > 0 && cappedCicDividends === undefined) {
      err(
        "company.cic.dividendsSubjectToCap",
        "Enter the part of the CIC's dividends paid to shareholders that is subject to the 35% aggregate dividend cap. Enter £0 only when every dividend is exempt. Establish the treatment from the articles, recipient status and any Regulator consent, or get professional advice.",
        "scope.unanswered.cic-dividend-classification",
      );
    } else if (cappedCicDividends !== undefined && (!Number.isInteger(cappedCicDividends) || cappedCicDividends < 0)) {
      err("company.cic.dividendsSubjectToCap", "CIC capped dividends must be a whole number of pence and cannot be negative.");
    } else if ((cappedCicDividends ?? 0) > dividends) {
      err(
        "company.cic.dividendsSubjectToCap",
        "Dividends subject to the CIC cap cannot exceed total dividends paid.",
      );
    }
  }
  if (!isGuarantee && bs.calledUpShareCapital === 0) {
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
  // ATED reaches ordinary trading companies, and no figure on an FRS 105
  // balance sheet can find them — hence a question rather than a threshold
  // (D7). A warning: the CT600 is right, it is just silent about ATED.
  if (input.balanceSheet.ownsResidentialProperty) {
    warn(
      "balanceSheet.ownsResidentialProperty",
      "The company owns residential property, so it may be within the Annual Tax on " +
        "Enveloped Dwellings — a separate return, due every year by 30 April, for any UK " +
        "dwelling worth over £500,000. Letting it commercially can relieve the charge, but " +
        "the relief has to be claimed on the ATED return; a dwelling a director or a " +
        "connected person lives in gets no relief and real tax is due. This tool files " +
        "neither the ATED return nor the claim.",
    );
  }

  if (input.expenses.staffCosts.total > 0 && c.averageEmployees === 0) {
    warn(
      "company.averageEmployees",
      "You entered staff costs but zero average employees — directors count as " +
        "employees for this figure.",
    );
  }

  // The balance sheet must balance. A guarantee is contingent and never
  // equity: guarantee-company net assets reconcile to reserves alone.
  const netAssets =
    balanceSheetTotal - bs.creditorsDueWithinOneYear - bs.creditorsDueAfterOneYear;
  const capitalAndReserves = (isGuarantee ? 0 : bs.calledUpShareCapital) + bs.profitAndLossReserve;
  if (netAssets !== capitalAndReserves) {
    const diff = netAssets - capitalAndReserves;
    err(
      "balanceSheet",
      `The balance sheet does not balance: net assets are ${fmt(netAssets)} but ` +
        `${isGuarantee ? "the profit and loss reserve is" : "called-up share capital plus the profit and loss reserve is"} ` +
        `${fmt(capitalAndReserves)} — a difference of ${fmt(Math.abs(diff))}` +
        `${diff > 0 ? " (capital and reserves too low)" : " (capital and reserves too high)"}.`,
    );
  }

  if (input.income.otherIncome > 0) {
    warn(
      "income.otherIncome",
      "Other income is treated as bank interest or similar (a non-trading " +
        "loan-relationship credit). Enter rent in the property section below; if this is a grant, " +
        "capital gain or anything else, this tool cannot file the return correctly.",
    );
  }

  // Cross-checks against the computed tax, only once the input is otherwise
  // sound (computing on broken input would produce noise, not insight).
  if (findings.every((f) => f.severity !== "error")) {
    try {
      const comp = isLongPeriod(input) ? computeLongPeriod(input).combined : compute(input);
      if (comp.totalTaxPayable > 0 && bs.creditorsDueWithinOneYear < comp.totalTaxPayable) {
        const s455Note =
          comp.s455TaxPayable > 0
            ? ` That includes ${fmt(comp.s455TaxPayable)} on the loan to a participator, which ` +
              `the company owes at the balance sheet date even though it comes back when the ` +
              `loan is repaid.`
            : "";
        warn(
          "balanceSheet",
          `Creditors due within one year (${fmt(bs.creditorsDueWithinOneYear)}) are less than ` +
            `the tax due on these figures (${fmt(comp.totalTaxPayable)}). The tax ` +
            `owed for the period normally appears in creditors — check the balance sheet ` +
            `includes it.${s455Note}`,
        );
      }
      // A dividend can only come out of distributable profits (s.830 CA 2006).
      const distributable =
        (input.balanceSheet.prior?.profitAndLossReserve ?? 0) + comp.profitAfterTax;
      if (isGuarantee && !isCic && dividends > 0) {
        warn(
          "dividendsPaid",
          `The company has distributed ${fmt(dividends)} to members. Companies limited by guarantee usually retain their profits; confirm that the company's articles permit this distribution.`,
        );
      }
      if (isCic && !isGuarantee && cappedCicDividends !== undefined) {
        const cicCap = Math.floor(Math.max(0, distributable) * 35 / 100);
        if (cappedCicDividends > cicCap) {
          warn(
            "company.cic.dividendsSubjectToCap",
            `Capped CIC dividends of ${fmt(cappedCicDividends)} exceed 35% of distributable profits (${fmt(cicCap)}). The excess breaches the CIC aggregate dividend cap; check which dividends are exempt and obtain professional advice before filing the accounts.`,
          );
        }
      }
      if (dividends > Math.max(0, distributable)) {
        warn(
          "dividendsPaid",
          `${isGuarantee ? "Distributions" : "Dividends"} of ${fmt(dividends)} exceed the distributable profits ` +
            `(${fmt(Math.max(0, distributable))}: the opening reserve plus this year's profit ` +
            `after tax). A company cannot lawfully make distributions beyond its distributable ` +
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
            `increase by profit — owner distributions reduce them. Check the balance sheet against ` +
            `the income and expenses entered.`,
        );
      }
      // Donations relief that couldn't be given.
      if (don && don.grassrootsDirect > comp.grassrootsDirectAllowed) {
        warn(
          "donations",
          `Relief on direct grassroots sport payments is capped at ` +
            `${fmt(Math.round(GRASSROOTS_DIRECT_CAP * Math.min(1, comp.periodDays / 365)))} for this ` +
            `period — ${fmt(don.grassrootsDirect - comp.grassrootsDirectAllowed)} of the amount ` +
            `entered gets no relief. Payments made through a qualifying sport governing body ` +
            `are not capped.`,
        );
      }
      if (comp.qualifyingDonationsEligible > comp.qualifyingDonationsUsed) {
        warn(
          "donations",
          `Donations cannot reduce profits below zero: ` +
            `${fmt(comp.qualifyingDonationsEligible - comp.qualifyingDonationsUsed)} of the ` +
            `donations gets no relief this period, and unlike a trading loss it cannot be ` +
            `carried forward.`,
        );
      }
      // Loss-relief claims that don't match the figures.
      if (input.losses.claimAgainstSamePeriod && comp.tradingLossArising === 0 && !cb) {
        warn(
          "losses.claimAgainstSamePeriod",
          "A same-period loss claim is ticked but these figures show no trading loss — the " +
            "claim will simply not apply. Untick it if the loss has gone away.",
        );
      }
      if (cb && comp.tradingLossArising === 0) {
        warn(
          "losses.carryBack",
          "A carry-back is claimed but these figures show no trading loss — the claim will " +
            "simply not apply. Remove it if the loss has gone away.",
        );
      }
      if (cb && comp.lossCarriedBack === 0 && comp.tradingLossArising > 0) {
        warn(
          "losses.carryBack",
          "Nothing can be carried back: the loss is fully used against this period's other " +
            "income, or the previous period shows no taxable profits.",
        );
      }
      // A loan outstanding at the period end is money owed to the company.
      if (comp.participatorLoans) {
        const outstanding = comp.participatorLoans.totalOutstanding;
        if (outstanding > 0 && bs.debtors < outstanding) {
          warn(
            "balanceSheet",
            `Loans to participators outstanding at the period end (${fmt(outstanding)}) exceed ` +
              `debtors (${fmt(bs.debtors)}). A director's loan the company is owed normally ` +
              `appears in debtors — check both figures.`,
          );
        }
      }
    } catch {
      /* computation not possible yet; the errors above explain why */
    }
  }

  return findings;
}
