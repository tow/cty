/**
 * Refusal logic (plan §1): the tool must know what it can't do and say so,
 * rather than let an unusual case through with wrong numbers. Errors block
 * submission; warnings require acknowledgement on the review screen.
 */

import { FIGURES } from "./statutoryFigures.ts";
import type { ReturnInput } from "../model/types.ts";
import { validateEligibility } from "./eligibility.ts";
import { compute, GRASSROOTS_DIRECT_CAP, NOT_ALLOWABLE_KEYS } from "./compute.ts";
import {
  balanceSheetColumn,
  daysInclusive,
  daysInYearFrom,
  longerThanEighteenMonths,
  longerThanTwelveMonths,
  longRange,
  parseISO,
  splitFirstPeriod,
  yearFraction,
} from "./dates.ts";
import {
  EARLIEST_SUPPORTED_FY,
  LAST_SUPPORTED_PERIOD_END,
  ZERO_EMISSION_CAR_FYA_LAST_DAY,
} from "./financialYears.ts";
import { computeLongPeriod, isLongPeriod } from "./longPeriod.ts";
import { withinNineMonths } from "./participatorLoans.ts";
import { figuresEntered, isDormant } from "./dormant.ts";
import {
  CASC_EXPENDITURE_BOXES,
  CASC_INCOME_BOXES,
  CASC_INERT_SECTIONS,
  CASC_PROPERTY_LIMIT,
  CASC_TAX_ONLY_PATHS,
  proratedCascLimit,
} from "./casc.ts";
import { taxonomyOutsideWindow } from "./taxonomyWindows.ts";
import { OTHER_SOFTWARE } from "./exclusions.ts";
import { limitAssets } from "./sheetNames.ts";
import { wholePoundBalanceSheet } from "./balanceSheet.ts";
import { overInstalmentThreshold } from "./payment.ts";
import { registerContradiction, registerLastAccountsMicro, registerLastAccountsUnread, registerPriorYear } from "./register.ts";

/** Money as the screen writes it: the minus before the pound sign. */
const fmt = (p: number) =>
  (p < 0 ? "−" : "") + "£" + (Math.abs(p) / 100).toLocaleString("en-GB", { minimumFractionDigits: 2 });

/** A limit in whole pounds, e.g. "£1,000,000". */
const pounds = (p: number) => "£" + Math.floor(p / 100).toLocaleString("en-GB");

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

// Micro-entity limits: s384A(4) Companies Act 2006; turnover and balance
// sheet raised by SI 2024/1303 reg 9(3) for financial years beginning on or
// after 6 April 2025.
const OLD_MICRO_TURNOVER_LIMIT = FIGURES.microEntity.turnoverBefore;
const OLD_MICRO_BALANCE_SHEET_LIMIT = FIGURES.microEntity.balanceSheetBefore;
const NEW_MICRO_TURNOVER_LIMIT = FIGURES.microEntity.turnoverFrom;
const NEW_MICRO_BALANCE_SHEET_LIMIT = FIGURES.microEntity.balanceSheetFrom;
const MICRO_LIMIT_CHANGE_START = FIGURES.microEntity.changeFrom;
const MICRO_EMPLOYEE_LIMIT = FIGURES.microEntity.employees;
/**
 * The micro-entity size test for this period (Companies Act 2006 s384A(4),
 * D35): over when two or more of turnover, balance sheet total and average
 * employees exceed their limits. The turnover limit is adjusted for a
 * financial year that is not a year (s384A(5)) by days, as D27 reduces every
 * limit: down for a short period, up for a long one; the other two are not.
 * The limits in force are those for the period's start (SI 2024/1303 reg 9(3)).
 */
export interface MicroEntityTest {
  /** Over two or more of the three limits this period. */
  over: boolean;
  /** Which limits this period's figures are over. */
  passed: { turnover: boolean; balanceSheet: boolean; employees: boolean };
  /** The turnover limit for this period, adjusted for its length. */
  turnoverLimit: number;
  /** The turnover limit for a 12-month year. */
  fullTurnoverLimit: number;
  balanceSheetLimit: number;
  /** What the Act calls the balance sheet total: the assets, before anything owed is taken off. */
  balanceSheetTotal: number;
}

/**
 * Where the micro-entity refusal is said: under the employee count on
 * Company details, the one limit asked there. Not a stored answer.
 */
export const MICRO_ENTITY_FIELD = "company.microEntity";

export function microEntityTest(input: ReturnInput): MicroEntityTest {
  const c = input.company;
  const dated = /^\d{4}-\d{2}-\d{2}$/;
  const usesNew = !dated.test(c.periodStart) || c.periodStart >= MICRO_LIMIT_CHANGE_START;
  const fullTurnoverLimit = usesNew ? NEW_MICRO_TURNOVER_LIMIT : OLD_MICRO_TURNOVER_LIMIT;
  const balanceSheetLimit = usesNew ? NEW_MICRO_BALANCE_SHEET_LIMIT : OLD_MICRO_BALANCE_SHEET_LIMIT;
  let fraction = 1;
  if (dated.test(c.periodStart) && dated.test(c.periodEnd) && c.periodEnd >= c.periodStart) {
    fraction = longerThanTwelveMonths(c.periodStart, c.periodEnd)
      ? daysInclusive(c.periodStart, c.periodEnd) / daysInYearFrom(c.periodStart)
      : yearFraction(c.periodStart, c.periodEnd);
  }
  const turnoverLimit = Math.floor(fullTurnoverLimit * fraction);
  const bs = input.balanceSheet.current;
  const balanceSheetTotal = (bs.calledUpShareCapitalNotPaid ?? 0) + bs.fixedAssets + bs.stocks + bs.debtors + bs.cashAtBankAndInHand;
  // A figure CTY couldn't read is over no limit: its own error asks for it.
  const exceeds = (figure: number, limit: number) => Number.isFinite(figure) && figure > limit;
  const passed = {
    turnover: exceeds(input.income.turnover, turnoverLimit),
    balanceSheet: exceeds(balanceSheetTotal, balanceSheetLimit),
    employees: exceeds(c.averageEmployees, MICRO_EMPLOYEE_LIMIT),
  };
  const over = Object.values(passed).filter(Boolean).length >= 2;
  return { over, passed, turnoverLimit, fullTurnoverLimit, balanceSheetLimit, balanceSheetTotal };
}

/**
 * That the company is too big for CTY's accounts, and the limits this
 * period's figures are over, each with the company's own figure, so the
 * owner can check them against what they entered (D35). Meaningful only
 * when the test is over.
 */
export function microLimitsPassed(input: ReturnInput, micro: MicroEntityTest = microEntityTest(input)): string {
  const has: string[] = [];
  if (micro.passed.turnover) {
    const adjusted = micro.turnoverLimit !== micro.fullTurnoverLimit ? " for a period of this length" : "";
    has.push(`turnover of ${pounds(input.income.turnover)} (limit ${pounds(micro.turnoverLimit)}${adjusted})`);
  }
  if (micro.passed.employees) has.push(`${input.company.averageEmployees} employees (limit ${MICRO_EMPLOYEE_LIMIT})`);
  if (micro.passed.balanceSheet) {
    has.push(`${pounds(micro.balanceSheetTotal)} of assets (limit ${pounds(micro.balanceSheetLimit)})`);
  }
  const listed = has.length > 2 ? `${has.slice(0, -1).join(", ")} and ${has.at(-1)}` : has.join(" and ");
  // The assets' parts are named in a sentence of their own, by their short names.
  const parts = micro.passed.balanceSheet
    ? ` Its assets are its ${limitAssets((input.balanceSheet.current.calledUpShareCapitalNotPaid ?? 0) !== 0)}.`
    : "";
  return `The company is too big for the micro-entity accounts CTY prepares. It has ${listed}.${parts}`;
}

/** The maximum gross property income accepted by HMRC's former CATO service: a product limit (D5), not statutory. */
export const CATO_PROPERTY_RECEIPTS_LIMIT = 5_200_00;

/**
 * The characters HMRC's CT600 schema accepts in a name (CT_CTstringType):
 * plain letters, digits and basic punctuation — no accented letters, though
 * Companies House permits them. Transcribed from the vendored XSD; a test
 * holds it to the schema's own pattern.
 */
export const HMRC_NAME_CHARACTERS = new RegExp("^[A-Za-z0-9 ,\\.\\(\\)/&'\\-\"!%\\*_\\+:@<>\\?=;]*$");

/** The characters of a name HMRC's form would reject, in the order they appear. */
export function hmrcRejectedCharacters(value: string): string[] {
  return [...new Set([...value].filter((c) => !HMRC_NAME_CHARACTERS.test(c)))];
}

function nameCharacterMessage(rejected: string[]): string {
  const shown = rejected.map((c) => `“${c}”`).join(", ");
  const plain = rejected.map((c) => c.normalize("NFD").replace(/[\u0300-\u036f]/g, "")).filter((c) => HMRC_NAME_CHARACTERS.test(c) && c.trim());
  const hint = plain.length === rejected.length ? ` Write ${rejected.map((c, i) => `${c} as ${plain[i]}`).join(", ")}.` : "";
  return `HMRC's form does not accept ${shown} in a name — only plain letters, digits and basic punctuation.${hint}`;
}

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

/**
 * A balance sheet figure in whole pounds, as the accounts show it; the gap
 * between the sides in pence when it is under a pound, since the two sides
 * must agree to the penny and "£0" would hide it. A dash while a figure it
 * is worked out from is lost.
 */
export const sheetMoney = (p: number) =>
  !Number.isFinite(p) ? "—" : (p < 0 ? "−" : "") + "£" + Math.round(Math.abs(p) / 100).toLocaleString("en-GB");
export const sheetGap = (p: number) =>
  p !== 0 && Math.abs(p) < 100 ? `${p < 0 ? "−" : ""}${Math.abs(p)}p` : sheetMoney(p);
/** A figure as the owner types it: with its pence, when it has any, since the sheet must agree to the penny. */
const sheetExact = (p: number) => (p % 100 === 0 ? sheetMoney(p) : fmt(p));

const TAX_FIELDS = ["income", "expenses", "donations", "property", "capitalAllowances", "losses", "participatorLoans",
  "casc", "company.periodStart", "company.periodEnd", "company.associatedCompanies", "company.dormant", "company.casc"];
/** An error in a figure, date or answer the profit and the tax are worked out from: until it is put right, neither is known. */
export const stopsTax = (f: Finding): boolean =>
  f.severity === "error" && TAX_FIELDS.some((p) => f.field === p || f.field.startsWith(`${p}.`) || f.field.startsWith(`${p}[`));

/**
 * The two sides a balance sheet column must make equal, and the gap between
 * them. A guarantee is contingent and never equity: a guarantee company's
 * net assets reconcile to reserves alone. The form shows these as the
 * figures are typed; `validate` refuses a gap.
 */
export function balanceSheetSides(
  col: ReturnInput["balanceSheet"]["current"],
  isGuarantee: boolean,
): { netAssets: number; capitalAndReserves: number; diff: number } {
  const assets = (col.calledUpShareCapitalNotPaid ?? 0) + col.fixedAssets + col.stocks + col.debtors + col.cashAtBankAndInHand;
  const netAssets = assets - col.creditorsDueWithinOneYear - col.creditorsDueAfterOneYear;
  const capitalAndReserves = (isGuarantee ? 0 : col.calledUpShareCapital) + col.profitAndLossReserve;
  return { netAssets, capitalAndReserves, diff: netAssets - capitalAndReserves };
}

/** A long period's loans, refused at the tick: the card shows no loan rows there, so the tick is the whole answer. */
const LONG_PERIOD_LOANS_REFUSAL =
  "A period longer than 12 months is filed as two returns, and loans to directors or " +
  `shareholders would need allocating between them. CTY can't prepare that. ${OTHER_SOFTWARE}`;

/** Said at a figure CTY couldn't read, or one too large to hold. */
export const FIGURE_LOST = "Enter this figure again, in numbers only. CTY couldn't read it.";

/** Where a figure's finding shows, when that isn't its own path. */
const FIGURE_FIELD: readonly [RegExp, string][] = [
  [/^(expenses\.\w+)\.(?:total|disallowable)$/, "$1"],
  [/^losses\.carryBack\.priorTaxableProfits$/, "losses.carryBack.profits"],
  [/^(participatorLoans\.(?:loans|repayments)\[\d+\])\.amount$/, "$1"],
  // The box is the owner's own part of the creditors.
  [/^balanceSheet\.otherCreditorsWithinOneYear$/, "balanceSheet.current.creditorsDueWithinOneYear"],
  [/^participatorLoans\.outstandingFromEarlierPeriods$/, "participatorLoans.earlier"],
];

/**
 * The field of every figure asked of this return and lost. One rule for all
 * of them, so a figure the model gains is covered. A figure that isn't asked
 * is no part of the return, and nothing is said of it.
 */
function lostFigures({ eligibility: _e, taxPath: _t, hmrcFiling: _h, companiesHouse: _c, ...figures }: ReturnInput, asked: (path: string) => boolean): string[] {
  const lost = new Set<string>();
  const look = (value: unknown, path: string): void => {
    if (typeof value === "number" && !Number.isFinite(value)) {
      if (asked(path)) lost.add(FIGURE_FIELD.reduce((field, [from, to]) => field.replace(from, to), path));
    } else if (Array.isArray(value)) value.forEach((v, i) => look(v, `${path}[${i}]`));
    else if (value && typeof value === "object") for (const [key, v] of Object.entries(value)) look(v, path === "" ? key : `${path}.${key}`);
  };
  look(figures, "");
  return [...lost];
}

export function validate(input: ReturnInput): Finding[] {
  const findings: Finding[] = [];
  const err = (field: string, message: string, code?: string) =>
    findings.push({ severity: "error", field, message, ...(code ? { code } : {}) });
  const warn = (field: string, message: string) =>
    findings.push({ severity: "warning", field, message });

  findings.push(...validateEligibility(input));

  const c = input.company;
  // Legal form and CIC status are questions about a UK private company. Any
  // other entity is refused by the eligibility gate, and answers left over
  // from an earlier choice must not add findings of their own.
  const privateCompany = input.eligibility?.legalEntity === "uk-private-company";
  const companyStatus = privateCompany ? c.status : undefined;
  const isCic = companyStatus === "cic";
  const legalForm = privateCompany ? c.legalForm : undefined;
  const isGuarantee = legalForm === "guarantee";

  // Absence is the eligibility gate's unanswered finding; this catches a
  // malformed value from raw JSON.
  if (companyStatus !== undefined && companyStatus !== "ordinary" && companyStatus !== "cic") {
    err("company.status", "Choose whether this is an ordinary company or a community interest company (CIC).");
  }
  if (!privateCompany) {
    // Nothing to reconcile: status and CIC details are not asked.
  } else if (isCic) {
    if (!c.cic) {
      err(
        "company.cic",
        "The saved return is missing its CIC details. Answer the community interest company question again on Your company.",
      );
    }
  } else if (c.cic !== undefined) {
    err("company.cic", "CIC details can only be supplied when company status is community interest company (CIC).");
  }

  if (privateCompany && (legalForm === undefined || (legalForm !== "shares" && legalForm !== "guarantee"))) {
    err(
      "company.legalForm",
      "Choose whether the company is limited by shares or by guarantee.",
      "scope.unanswered.company.legalForm",
    );
  }
  // The register is authoritative for who the company is (D14), and the
  // registration number and type strings the facts were read from are stored
  // beside them. Facts that disagree with them — a hand-edited save, or a
  // number changed while the register could not be reached — are a
  // contradiction, refused beside the register's statement rather than
  // believed either way. Judged once the entity is settled as a private
  // company, like the dormant tick: any other entity is refused upstream.
  const contradiction = privateCompany ? registerContradiction(input) : undefined;
  if (contradiction !== undefined) {
    const identity = input.eligibility!.identity!;
    const recorded = [identity.registerType, identity.registerSubtype].filter(Boolean).join(", ");
    err(
      "eligibility.legalEntity",
      contradiction === "number"
        ? `These company details were read from Companies House for company ${identity.registerNumber}, not ${c.registrationNumber.trim().toUpperCase()}. ` +
            "Connect to the internet and open this step again to read the company from Companies House."
        : `These company details disagree with Companies House, which records the company as “${recorded || "no type"}”. ` +
            "Connect to the internet and open this step again to read the company from Companies House.",
      "input.identity-contradicts-register",
    );
  }
  // Whether the accounts show last year's figures is a fact the register
  // settles when it can (D14); a stored column that disagrees is refused
  // beside the box, which is then on screen so it can be changed.
  const priorYear = privateCompany ? registerPriorYear(input) : undefined;
  if (priorYear === "required" && input.balanceSheet.prior === undefined) {
    err(
      "balanceSheet.prior",
      `Companies House has this company's accounts made up to ${longDate(input.eligibility!.identity!.registerLastAccountsMadeUpTo!)}, ` +
        "before this period starts. Enter last year's balance sheet alongside this period's.",
      "input.prior-year-contradicts-register",
    );
  }
  if (priorYear === "none" && input.balanceSheet.prior !== undefined) {
    err(
      "balanceSheet.prior",
      "Companies House shows this is the company's first period of accounts, so there are no figures for last year. " +
        "Untick the box to remove them, or check the period start date.",
      "input.prior-year-contradicts-register",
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
      "The “Unique Taxpayer Reference, or UTR (10 digits)” doesn't look right. " +
        "Compare it with a letter from HMRC before filing.",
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
  const nameCharacters = (field: string, value: string) => {
    const rejected = hmrcRejectedCharacters(value);
    if (rejected.length > 0) err(field, nameCharacterMessage(rejected));
  };
  // HMRC's form gives each name a fixed width (the schema's minLength and
  // maxLength, held to it by formatLimits.test.ts).
  const nameLength = (field: string, value: string, what: string, max: number) => {
    const length = value.trim().length;
    if (length > 0 && (length < 2 || length > max)) err(field, `${what} must be 2 to ${max} characters — HMRC's form has no room for more.`);
  };
  nameCharacters("company.name", c.name);
  nameCharacters("company.directorName", c.directorName);
  nameLength("company.name", c.name, "The company name", 56);
  nameLength("company.directorName", c.directorName, "The director's name", 56);
  if (c.name.trim() === "") {
    err("company.name", "The company name is required.");
  } else if (input.eligibility?.identity?.source !== "register" && !/\b(limited|ltd)\.?$/i.test(c.name.trim())) {
    // With the register read, its name is the one to check against, and
    // the lookup says when the name typed differs; a CIC's name need not
    // end in Limited at all.
    warn(
      "company.name",
      "Registered company names normally end in “Limited” or “Ltd” — enter the " +
        "registered name exactly as it appears at Companies House, not a trading name.",
    );
  }
  if (c.directorName.trim() === "") {
    err("company.directorName", "A director's name is required for the approval statement.");
  }
  // A dormant company has no figures. A tick alongside any figure is a
  // contradiction, refused where the tick is rather than quietly reread (D15).
  // Judged once the entity is settled as a private company: that is when the
  // box is on screen, and an unsettled or refused entity is refused upstream.
  if (privateCompany && c.dormant === true && c.casc !== true && figuresEntered(input).length > 0) {
    err(
      "company.dormant",
      "The company is marked dormant, but figures have been entered. A dormant company has no trade " +
        "and no income of any kind: untick this, or take the figures out.",
      "input.dormant-with-figures",
    );
  }
  // An exempt CASC (D24): a private company, ordinary, single-period, with
  // its CT600E figures and nothing that only a taxed company has.
  if (privateCompany && (c.casc === true) !== (input.casc !== undefined)) {
    err(
      "company.casc",
      c.casc === true
        ? "The saved return is missing the club's CT600E figures. Untick and tick the CASC box again on Your company."
        : "The saved return has CT600E figures but is not marked as a CASC. Tick the CASC box on Your company, or start the return again.",
      "input.casc-section-mismatch",
    );
  }
  if (privateCompany && c.casc === true) {
    if (isCic) {
      err("company.casc", "CTY can't prepare the return of a community interest company that is also registered as a CASC. " +
        OTHER_SOFTWARE, "scope.status.casc-cic");
    }
    if (longPeriodOrFalse(c.periodStart, c.periodEnd)) {
      err("company.casc", "CTY can't prepare a CASC's return for a period longer than 12 months, which HMRC splits into two. " +
        OTHER_SOFTWARE, "scope.period.casc-long");
    }
    const taxOnly = figuresEntered(input, CASC_TAX_ONLY_PATHS);
    if (taxOnly.length > 0) {
      err("company.casc", "This return has figures only a taxed company has — allowances, losses, donations, property income or " +
        "director's loans. A CASC claiming exemption pays no Corporation Tax: untick the CASC box, take them out, and tick it again.",
        "input.casc-with-tax-figures");
    }
    const casc = input.casc;
    if (casc !== undefined) {
      const figures = [
        ...CASC_INCOME_BOXES.map(([k]) => [`casc.income.${k}`, casc.income?.[k]] as const),
        ...CASC_EXPENDITURE_BOXES.map(([k]) => [`casc.expenditure.${k}`, casc.expenditure?.[k]] as const),
        ["casc.assets.tangibleDisposals", casc.assets?.tangibleDisposals] as const,
        ["casc.assets.tangibleAddedOrHeld", casc.assets?.tangibleAddedOrHeld] as const,
      ];
      for (const [field, value] of figures) {
        if (!Number.isInteger(value) || (value as number) < 0) err(field, "Enter an amount of zero or more.");
      }
      let propertyLimit: number | undefined;
      try {
        propertyLimit = proratedCascLimit(CASC_PROPERTY_LIMIT, c.periodStart, c.periodEnd);
      } catch {
        propertyLimit = undefined;
      }
      if (propertyLimit !== undefined && (casc.income?.property ?? 0) > propertyLimit) {
        err("casc.income.property", `A CASC's property income is exempt only up to ${fmt(propertyLimit)} for this period; ` +
          "over that, all of it is taxed. CTY can't prepare a partly taxed CASC's return. " +
          OTHER_SOFTWARE, "scope.tax.casc-property-limit");
      }
      if (casc.confirmedAllExempt !== true) {
        err("casc.confirmedAllExempt", "Tick to confirm that none of these applies to the club.",
          "scope.unanswered.casc.confirmedAllExempt");
      }
    }
  }
  // No accounts are attached for a dormant company, so nothing needs the activity.
  if ((c.principalActivity ?? "").trim() === "" && !isDormant(input)) {
    err(
      "company.principalActivity",
      "A description of the company's principal activity is required — HMRC rejects accounts without it.",
    );
  }
  // The accounts state the day the directors approved them (D32). It is
  // asked, never assumed; a dormant company attaches no accounts.
  if (!isDormant(input)) {
    const approved = (c.accountsApprovedOn ?? "").trim();
    if (approved === "") {
      err("company.accountsApprovedOn", "Enter the date the directors approved the accounts: the day you signed them off as final, after the period ended.");
    } else {
      try {
        const day = parseISO(approved);
        if (/^\d{4}-\d{2}-\d{2}$/.test(c.periodEnd) && approved <= c.periodEnd) {
          err(
            "company.accountsApprovedOn",
            `The directors approve the accounts after the period ends: enter a date after ${longDate(c.periodEnd)}.`,
          );
        } else if (day.getTime() > Date.now()) {
          err("company.accountsApprovedOn", "This date is in the future. Enter the date the directors approved the accounts.");
        }
      } catch {
        err("company.accountsApprovedOn", "Enter the date the directors approved the accounts as a day, month and year.");
      }
    }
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
      // Said on Company details the moment the dates make it long (its own
      // slot, always shown). What a long period refuses is said where it is
      // entered, the loans card (scope.long-period.ct600a); the note names it
      // in a clause, so that owner knows before entering the year's figures
      // and no other long-period owner is given a sentence to act on.
      const { ap1, ap2 } = splitFirstPeriod(c.periodStart, c.periodEnd);
      warn(
        "company.period",
        `This period is longer than 12 months, so HMRC needs two returns: ` +
          `${longRange(ap1.start, ap1.end)}, and ${longRange(ap2.start, ap2.end)}. CTY prepares both, ` +
          `unless a director or shareholder owed the company money at the end of the period.`,
      );
    }
    if (start < parseISO(`${EARLIEST_SUPPORTED_FY}-04-01`)) {
      err(
        "company.periodStart",
        `CTY prepares returns for periods starting on or after 1 April ${EARLIEST_SUPPORTED_FY}. ${OTHER_SOFTWARE}`,
        "scope.period.before-2023",
      );
    }
    if (c.periodEnd > LAST_SUPPORTED_PERIOD_END) {
      err(
        "company.periodEnd",
        `This version of CTY has the tax rates for periods ending by ${LAST_SUPPORTED_PERIOD_END}. A newer CTY will file this one.`,
      );
    }
    const outside = taxonomyOutsideWindow(c.periodStart, c.periodEnd);
    if (outside) {
      err(
        "company.periodEnd",
        outside.lastPeriodEnd !== null && c.periodEnd > outside.lastPeriodEnd
          ? `HMRC does not accept this version of CTY's documents for a period ending after ${longDate(outside.lastPeriodEnd)}. A newer CTY will file it.`
          : `HMRC does not accept this version of CTY's documents for a period starting before ${longDate(outside.firstPeriodStart)}.`,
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
    err("company.periodStart", "Enter the period's start and end dates, each as a day, month and year.");
  }

  if (c.associatedCompanies < 0 || !Number.isInteger(c.associatedCompanies)) {
    err("company.associatedCompanies", "The associated-company count must be a whole number.");
  }

  // Micro-entity eligibility (s384A, D35): two of the three limits, the
  // turnover limit adjusted for a period that is not a year. Within them
  // this period, the company is micro: a first year on its own figures
  // (s384A(1)), a later year because the opening list has it within them
  // last year too (s384A(3)). Over them, it is micro only in its first year
  // over, as a micro-entity last year: the register shows micro-entity
  // accounts, and the opening list has last year within the limits.
  // Otherwise refused. Nothing is asked about earlier years.
  const bs = input.balanceSheet.current;
  const micro = microEntityTest(input);
  if (micro.over && !registerLastAccountsMicro(input)) {
    // First accounts only where the register says so; where it cannot say,
    // the owner may not have reached the balance sheet's tick box yet.
    const firstAccounts = input.balanceSheet.prior === undefined && (!privateCompany || registerPriorYear(input) === "none");
    err(
      MICRO_ENTITY_FIELD,
      `${microLimitsPassed(input, micro)} ` +
        // A first year has no year over the limits to allow; a later one is
        // allowed one, after micro-entity accounts the year before.
        (firstAccounts
          ? ""
          // Not read is not "none": reading the register again may serve this company.
          : registerLastAccountsUnread(input)
            ? "If last year's accounts were micro-entity accounts, it can be over the limits for one year: go back to Your company to look them up again. "
            : "Last year's accounts weren't micro-entity accounts, so it can't be over the limits for a year. ") +
        OTHER_SOFTWARE,
      "scope.accounts.micro-size-limits",
    );
  }

  const EXPENSE_ROWS = ["costOfSales", "staffCosts", "premisesCosts", "repairsAndMaintenance", "generalAdmin",
    "motorAndTravel", "advertising", "legalAndProfessional", "bankChargesAndInterest", "otherExpenses"] as const;
  // Per-category sanity
  for (const [key, entry] of Object.entries(input.expenses)) {
    if (key === "notAllowable") continue;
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
  // The list of costs that can't be claimed (D30 as amended 2026-12-07):
  // each is part of the expenses, and together they cannot exceed them.
  const ex = input.expenses;
  const rowsTotal = EXPENSE_ROWS.reduce((sum, key) => sum + ex[key].total, 0);
  const listFields: [string, number][] = [
    ...NOT_ALLOWABLE_KEYS.map((key): [string, number] => [`expenses.notAllowable.${key}`, ex.notAllowable?.[key] ?? 0]),
    ["expenses.motorAndTravel.highEmissionCarHire", ex.motorAndTravel.highEmissionCarHire ?? 0],
    // The donations are asked in the same list (D30 as amended 2026-12-08).
    ...(["charitable", "grassrootsBody", "grassrootsDirect"] as const).map((key): [string, number] => [`donations.${key}`, input.donations?.[key] ?? 0]),
  ];
  let listOk = true;
  for (const [field, v] of listFields) {
    if (v < 0) { err(field, "Amounts cannot be negative."); listOk = false; }
    else if (v > rowsTotal) { err(field, "This is part of the expenses above, so it cannot come to more than their total."); listOk = false; }
  }
  const rowParts = EXPENSE_ROWS.reduce((sum, key) => sum + ex[key].disallowable, 0);
  if (listOk && rowParts < Infinity && rowParts + listFields.reduce((sum, [, v]) => sum + v, 0) > rowsTotal) {
    err("expenses.notAllowable", "These are parts of the expenses above, so together they cannot come to more than their total.");
  }

  const ca = input.capitalAllowances;
  const zeroEmissionCars = ca.zeroEmissionCarAdditions ?? 0;
  const poolCars = ca.carAdditionsToMainPool ?? 0;
  const additions2 = ca.additionsInSecondPeriod ?? 0;
  const disposals2 = ca.disposalsInSecondPeriod ?? 0;
  const zeroEmissionCars2 = ca.zeroEmissionCarsInSecondPeriod ?? 0;
  const poolCars2 = ca.carAdditionsToMainPoolInSecondPeriod ?? 0;
  const specialCars = ca.carAdditionsToSpecialPool ?? 0;
  const specialCars2 = ca.carAdditionsToSpecialPoolInSecondPeriod ?? 0;
  const specialDisposals = ca.specialPoolDisposalProceeds ?? 0;
  const specialDisposals2 = ca.specialPoolDisposalsInSecondPeriod ?? 0;
  const fixtures = ca.fixturesInAdditions ?? 0;
  const fixtures2 = ca.fixturesInSecondPeriod ?? 0;
  const broughtIn = ca.equipmentBroughtIn ?? 0;
  const broughtIn2 = ca.equipmentBroughtInSecondPeriod ?? 0;
  for (const [field, v] of [
    ["mainPoolBroughtForward", ca.mainPoolBroughtForward],
    ["additionsQualifyingForAIA", ca.additionsQualifyingForAIA],
    ["disposalProceeds", ca.disposalProceeds],
    ["zeroEmissionCarAdditions", zeroEmissionCars],
    ["carAdditionsToMainPool", poolCars],
    ["specialPoolBroughtForward", ca.specialPoolBroughtForward ?? 0],
    ["carAdditionsToSpecialPool", specialCars],
    ["specialPoolDisposalProceeds", specialDisposals],
    ["fixturesInAdditions", fixtures],
    ["equipmentBroughtIn", broughtIn],
  ] as const) {
    if (v < 0) err(`capitalAllowances.${field}`, "Amounts cannot be negative.");
  }
  // The fixtures are a part of the equipment bought, not an addition to it (D6).
  if (fixtures > ca.additionsQualifyingForAIA) {
    err(
      "capitalAllowances.fixturesInAdditions",
      "The things built into a building are part of the equipment bought, so they cannot come to more than it.",
    );
  }
  // The second-period figures are only asked for a long period; anywhere
  // else they are a stray value, reported once against the section.
  if (!longPeriodOrFalse(c.periodStart, c.periodEnd)) {
    if (
      additions2 !== 0 || disposals2 !== 0 || zeroEmissionCars2 !== 0 || poolCars2 !== 0
      || specialCars2 !== 0 || specialDisposals2 !== 0 || fixtures2 !== 0 || broughtIn2 !== 0
    ) {
      err("capitalAllowances", "Second-period equipment and car amounts only apply to a period longer than 12 months.");
    }
  } else {
    for (const [field, v] of [
      ["additionsInSecondPeriod", additions2],
      ["disposalsInSecondPeriod", disposals2],
      ["zeroEmissionCarsInSecondPeriod", zeroEmissionCars2],
      ["carAdditionsToMainPoolInSecondPeriod", poolCars2],
      ["carAdditionsToSpecialPoolInSecondPeriod", specialCars2],
      ["specialPoolDisposalsInSecondPeriod", specialDisposals2],
      ["fixturesInSecondPeriod", fixtures2],
      ["equipmentBroughtInSecondPeriod", broughtIn2],
    ] as const) {
      if (v < 0) err(`capitalAllowances.${field}`, "Amounts cannot be negative.");
    }
    if (broughtIn2 > broughtIn) {
      err(
        "capitalAllowances.equipmentBroughtInSecondPeriod",
        "The equipment brought in during the second period cannot exceed the total brought in.",
      );
    }
    if (additions2 > ca.additionsQualifyingForAIA) {
      err(
        "capitalAllowances.additionsInSecondPeriod",
        "The equipment bought in the second period cannot exceed the total equipment bought.",
      );
    }
    if (disposals2 > ca.disposalProceeds) {
      err(
        "capitalAllowances.disposalsInSecondPeriod",
        "The disposal proceeds in the second period cannot exceed the total disposal proceeds.",
      );
    }
    if (zeroEmissionCars2 > zeroEmissionCars) {
      err(
        "capitalAllowances.zeroEmissionCarsInSecondPeriod",
        "The zero-emission cars bought in the second period cannot exceed the total.",
      );
    }
    if (poolCars2 > poolCars) {
      err(
        "capitalAllowances.carAdditionsToMainPoolInSecondPeriod",
        "The other cars bought in the second period cannot exceed the total.",
      );
    }
    if (specialCars2 > specialCars) {
      err(
        "capitalAllowances.carAdditionsToSpecialPoolInSecondPeriod",
        "The cars over 50g/km bought in the second period cannot exceed the total.",
      );
    }
    if (specialDisposals2 > specialDisposals) {
      err(
        "capitalAllowances.specialPoolDisposalsInSecondPeriod",
        "The money for cars over 50g/km or things built into a building sold in the second period cannot exceed the total.",
      );
    }
    if (fixtures2 > fixtures) {
      err(
        "capitalAllowances.fixturesInSecondPeriod",
        "The things built into a building bought in the second period cannot exceed the total.",
      );
    } else if (fixtures2 > additions2) {
      err(
        "capitalAllowances.fixturesInSecondPeriod",
        "The things built into a building bought in the second period are part of the equipment bought then, so they cannot come to more than it.",
      );
    }
  }
  // --- Cars: outside the AIA entirely (s38B CAA 2001); see D6 ---
  // Relieved zero-emission disposals are refused by the eligibility gate
  // from taxPath, their single authority (D12); over-50g/km cars go to the
  // special rate pool (D6).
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
        "The full cost can only be claimed for an electric car that was new and unused when the " +
          `company bought it, on or before ${lastDay}. A second-hand electric car, or one ` +
          "bought after that date, goes in the other-cars box instead.",
      );
    }
  }
  if (input.losses.broughtForward < 0) {
    err("losses.broughtForward", "Amounts cannot be negative.");
  }
  if (input.income.turnover < 0) err("income.turnover", "Amounts cannot be negative.");
  if (input.income.otherIncome < 0) err("income.otherIncome", "Amounts cannot be negative.");

  // --- CATO's incidental UK-property line (D5) ---
  const property = input.property;
  if (property) {
    // Property follow-up answers mean something only while there are
    // property figures (the same rule the form and the eligibility gate use).
    const hasPropertyActivity = property.grossReceipts !== 0 || property.expenses !== 0;
    if (property.grossReceipts < 0 || property.expenses < 0) {
      err("property", "Property amounts cannot be negative.");
    }
    if (property.grossReceipts > CATO_PROPERTY_RECEIPTS_LIMIT) {
      err(
        "property.grossReceipts",
        "Gross property income is over £5,200, the most CTY can prepare a return for. " + OTHER_SOFTWARE,
        "scope.property.beyond-incidental",
      );
    }
    if (property.expenses > property.grossReceipts) {
      err(
        "property.expenses",
        "Property expenses exceed the gross property income, which makes a property loss. " +
          "CTY can't prepare a return with one. " + OTHER_SOFTWARE,
        "scope.property.loss",
      );
    }
    if (hasPropertyActivity && input.income.turnover <= 0) {
      err(
        "property",
        "CTY prepares returns with property income only alongside income from a UK trade, " +
          "not for a company whose only activity is letting property. " + OTHER_SOFTWARE,
        "scope.property.sole-activity",
      );
    }
  }

  // --- Qualifying donations ---
  const don = input.donations;
  if (don) {
    const categories = [
      ["charitable", don.charitable, "charitableInSecondPeriod", don.charitableInSecondPeriod ?? 0],
      ["grassrootsBody", don.grassrootsBody, "grassrootsBodyInSecondPeriod", don.grassrootsBodyInSecondPeriod ?? 0],
      ["grassrootsDirect", don.grassrootsDirect, "grassrootsDirectInSecondPeriod", don.grassrootsDirectInSecondPeriod ?? 0],
    ] as const;
    for (const [, total, secondKey, inSecond] of categories) {
      if (inSecond < 0) err(`donations.${secondKey}`, "Amounts cannot be negative.");
      if (inSecond > total) err(`donations.${secondKey}`, "The amount paid in the second period cannot exceed the total for that category.");
    }
    const second =
      (don.charitableInSecondPeriod ?? 0) +
      (don.grassrootsBodyInSecondPeriod ?? 0) +
      (don.grassrootsDirectInSecondPeriod ?? 0);
    if (second > 0 && !longPeriodOrFalse(c.periodStart, c.periodEnd)) {
      err("donations", "Second-period donation amounts only apply to a period longer than 12 months.");
    }
  }
  // --- Loss relief claims (same period and carry-back) ---
  // An exempt CASC's loss claims, repayment details, loans and schemes are
  // not on screen and not filed (D24): inert, like a dormant tick with figures.
  const cascReturn = privateCompany && c.casc === true;
  const cb = cascReturn ? undefined : input.losses.carryBack;
  if (cb) {
    if (longPeriodOrFalse(c.periodStart, c.periodEnd)) {
      err(
        "losses.carryBack",
        "A period longer than 12 months is filed as two Corporation Tax returns, and a " +
          "carry-back has to be claimed on the one whose loss it is. CTY can't prepare that. " +
          OTHER_SOFTWARE,
        "scope.long-period.carry-back",
      );
    }
    if (cb.priorTaxableProfits < 0) {
      err("losses.carryBack.profits", "Last year's profits chargeable to Corporation Tax cannot be negative.");
    }
    try {
      const priorStart = parseISO(cb.priorPeriodStart);
      const priorEnd = parseISO(cb.priorPeriodEnd);
      const thisStart = parseISO(c.periodStart);
      if (priorEnd < priorStart) {
        err("losses.carryBack.end", "Last year ends before it starts.");
      } else {
        if (priorEnd.getTime() !== thisStart.getTime() - 86_400_000) {
          err(
            "losses.carryBack.end",
            "Last year must end the day before this period starts — carry-back " +
              "goes to the immediately preceding accounting period.",
          );
        }
        if (daysInclusive(cb.priorPeriodStart, cb.priorPeriodEnd) > 366) {
          err(
            "losses.carryBack",
            "Last year is longer than 12 months, which an accounting period cannot be — " +
              "check the dates against the return you filed for it.",
          );
        }
      }
    } catch {
      err("losses.carryBack.start", "Enter last year's start and end dates, each as a day, month and year.");
    }
  }
  // A refused legal form is asked nothing about a repayment: its details
  // are off screen and not read.
  const entityRefused = input.eligibility?.legalEntity !== undefined && !privateCompany;
  const rep = cascReturn || entityRefused ? undefined : input.repayment;
  if (rep) {
    if (rep.bankName.trim().length < 2) err("repayment.bankName", "Enter the bank or building society name.");
    nameCharacters("repayment.bankName", rep.bankName);
    nameCharacters("repayment.accountName", rep.accountName);
    nameLength("repayment.bankName", rep.bankName, "The bank's name", 56);
    nameLength("repayment.accountName", rep.accountName, "The name on the account", 28);
    if (!/^\d{6}$/.test(rep.sortCode.replace(/[-\s]/g, ""))) {
      err("repayment.sortCode", "The sort code must be 6 digits.");
    }
    if (!/^\d{8}$/.test(rep.accountNumber.replace(/\s/g, ""))) {
      err("repayment.accountNumber", "The account number must be 8 digits.");
    }
    if (rep.accountName.trim().length < 2) err("repayment.accountName", "Enter the name on the account.");
  } else if (cb) {
    warn(
      "repayment",
      "A carry-back claim normally produces a repayment for the earlier period — add the " +
        "company's bank details so HMRC can pay it directly rather than by cheque.",
    );
  }

  // --- Loans to participators (CT600A) ---
  const pl = cascReturn ? undefined : input.participatorLoans;
  const longPeriod = longPeriodOrFalse(c.periodStart, c.periodEnd);
  // Part 3 is asked whenever the loans section is open, except in a long
  // period, where loans are refused outright and the question is not shown.
  if (pl && !longPeriod && pl.confirmedNoPart3Claim !== true) {
    err(
      "participatorLoans.confirmedNoPart3Claim",
      "Tick to confirm that none of these applies to the loans.",
      "scope.unanswered.participatorLoans.confirmedNoPart3Claim",
    );
  }
  if (pl && longPeriod) err("participatorLoans", LONG_PERIOD_LOANS_REFUSAL, "scope.long-period.ct600a");
  if (pl && (pl.loans.length > 0 || (pl.outstandingFromEarlierPeriods ?? 0) !== 0 || pl.repayments.length > 0)) {
    if ((pl.outstandingFromEarlierPeriods ?? 0) < 0) {
      err("participatorLoans.earlier", "Amounts cannot be negative.");
    }
    const loanTotals = new Map<string, number>();
    for (const [index, loan] of pl.loans.entries()) {
      const row = `participatorLoans.loans[${index}]`;
      const name = loan.name.trim();
      if (name.length < 2 || name.length > 56) {
        err(row, `The name must be 2 to 56 characters.`);
      }
      nameCharacters(row, name);
      if (loan.amount <= 0) {
        err(row, "Enter the amount owed.");
      } else if (loan.amount < 100) {
        err(
          row,
          "A loan must be at least £1 because CT600A reports each loan in whole pounds.",
        );
      }
      loanTotals.set(name, (loanTotals.get(name) ?? 0) + loan.amount);
    }
    const repaidTotals = new Map<string, number>();
    const cashRepaymentRowTotals = new Map<string, number>();
    for (const [index, r] of pl.repayments.entries()) {
      const row = `participatorLoans.repayments[${index}]`;
      const name = r.name.trim();
      if (!loanTotals.has(name)) {
        err(row, `This name doesn't match any loan above — use exactly the same name.`);
      }
      if (r.amount <= 0) {
        err(row, "Enter the amount.");
      } else if (r.releasedOrWrittenOff && r.amount < 100) {
        err(
          row,
          "A release or write-off must be at least £1 because CT600A reports it as a separate whole-pound row.",
        );
      }
      repaidTotals.set(name, (repaidTotals.get(name) ?? 0) + r.amount);
      // Told where the CT600A is filed; in a long period the loans are refused upstream and the row is not asked.
      if (r.releasedOrWrittenOff && !longPeriod) {
        warn(
          `${row}.releasedOrWrittenOff`,
          `A release or write-off is treated as a distribution: "${name}" is taxed on it like a dividend. ` +
            "Nothing more is filed here for it.",
        );
      }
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
              "relief separately (form L2P, or the next period's return) once it falls due — nine " +
              "months after the end of the period the repayment was made in.",
          );
        }
        // £5,000 within 30 days: s464ZA(1) CTA 2010 (FA 2025, replacing s464C); CTM61630.
        if (r.amount >= FIGURES.bedAndBreakfastingThreshold && !r.releasedOrWrittenOff) {
          warn(
            "participatorLoans",
            `Repayments of £5,000 or more ("${name}"): if a similar amount was re-borrowed within ` +
              "30 days, the repayment doesn't count for relief (the “bed and breakfasting” " +
              "rule). Only enter repayments that genuinely stood.",
          );
        }
      } catch {
        err(row, `Enter the date of the repayment for "${name}" as a day, month and year.`);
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
      if (loan !== undefined && repaid > loan && repaid < Infinity) {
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
  const avoidanceSchemes = cascReturn ? undefined : input.avoidanceSchemes;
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
          `CT600J row ${row}: enter the last day of the earliest accounting period in which the expected advantage arises as a day, month and year.`,
        );
      }
    }
    if (longPeriodOrFalse(c.periodStart, c.periodEnd)) {
      err(
        "avoidanceSchemes",
        "CT600J for a period of account longer than 12 months needs a separate disclosure decision for each of the two Corporation Tax returns. These whole-period rows do not say which return or returns they belong on, so CTY will not duplicate or allocate them. " + OTHER_SOFTWARE,
        "scope.long-period.ct600j",
      );
    }
  }

  // Balance-sheet lines that can never be negative (the reserve can).
  // Each finding is filed against its own cell, so it appears under that cell.
  const columns: [string, typeof bs, "current" | "prior"][] = [["", bs, "current"]];
  if (input.balanceSheet.prior) columns.push([" (last year)", input.balanceSheet.prior, "prior"]);
  for (const [suffix, col, which] of columns) {
    const cell = (field: string) => `balanceSheet.${which}.${field}`;
    // This period's tax never makes up for a negative figure of the owner's own.
    const typed = which === "current" ? input.balanceSheet.otherCreditorsWithinOneYear ?? 0 : 0;
    if (col.cashAtBankAndInHand < 0) {
      err(cell("cashAtBankAndInHand"), `Cash at bank cannot be negative${suffix} — an overdraft belongs in “Money the company owes, due within one year (creditors)”.`);
    }
    for (const [field, label, v] of [
      ["fixedAssets", "Things the company keeps and uses (fixed assets)", col.fixedAssets],
      ["stocks", "Stock", col.stocks],
      ["debtors", "Money owed to the company (debtors)", col.debtors],
      ["creditorsDueWithinOneYear", "Money the company owes, due within one year (creditors)", Math.min(typed, col.creditorsDueWithinOneYear)],
      ["creditorsDueAfterOneYear", "Money the company owes, due after one year (creditors)", col.creditorsDueAfterOneYear],
    ] as const) {
      if (v < 0) err(cell(field), `${label} cannot be negative${suffix}.`);
    }
    if (col.calledUpShareCapital < 0) {
      err(cell("calledUpShareCapital"), `Called-up share capital cannot be negative${suffix}.`);
    }
    const np = col.calledUpShareCapitalNotPaid ?? 0;
    if (np < 0) err(cell("calledUpShareCapitalNotPaid"), `Share capital not paid cannot be negative${suffix}.`);
    if (isGuarantee && (np !== 0 || col.calledUpShareCapital !== 0)) {
      err(
        cell("calledUpShareCapital"),
        `A company limited by guarantee has no share capital${suffix}. Called-up and unpaid share capital must both be zero. The member guarantee is not part of the balance sheet.`,
      );
    } else if (np > col.calledUpShareCapital) {
      err(
        cell("calledUpShareCapitalNotPaid"),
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
      "A CIC limited by guarantee cannot pay owner distributions, so remove the amount. " +
        "If it is something else, CTY can't prepare this return. " + OTHER_SOFTWARE,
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
        "Enter the part of the CIC's dividends paid to shareholders that is subject to the 35% aggregate dividend cap. Enter £0 only when every dividend is exempt. Establish the treatment from the articles, recipient status and any Regulator consent, or ask an accountant.",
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
      "balanceSheet.current.calledUpShareCapital",
      "Called-up share capital is £0 — almost every company has at least £1 of " +
        "share capital. Check your statement of capital.",
    );
  }
  if (input.expenses.depreciationAndDisposalLosses > 0 && bs.fixedAssets === 0 && input.capitalAllowances.disposalProceeds === 0) {
    warn(
      "balanceSheet.current.fixedAssets",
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
      "The company owns residential property. If any UK dwelling it owns is worth over " +
        "£500,000, it may owe the Annual Tax on Enveloped Dwellings (ATED). That is a separate " +
        "return, due every year by 30 April. If the dwelling is let commercially, relief can be " +
        "claimed — but only on the ATED return. If a director or someone connected to them " +
        "lives there, there is no relief and the tax is due. CTY does not prepare the ATED return.",
    );
  }

  if (c.averageEmployees < 0 || !Number.isInteger(c.averageEmployees)) {
    err("company.averageEmployees", "Enter the average number of employees as a whole number.");
  } else if (input.expenses.staffCosts.total > 0 && c.averageEmployees === 0) {
    warn(
      "company.averageEmployees",
      "You entered staff costs but zero average employees — directors count as " +
        "employees for this figure.",
    );
  }

  // The balance sheet must balance, last year's column as much as this
  // year's: the accounts carry both. A guarantee is contingent and never
  // equity: guarantee-company net assets reconcile to reserves alone.
  // The message gives the gap, then what to do. Both sides are on the Balance
  // sheet step, so they are not repeated.
  const paysOut = !(isGuarantee && isCic) && !(cascReturn && dividends === 0);
  const payment = isGuarantee ? "distribution" : "dividend";
  const outBy = (sheet: string, diff: number) =>
    `${sheet} is out by ${sheetGap(Math.abs(diff))}: “Net assets” is ${diff < 0 ? "less" : "more"} than ` +
    `“${isGuarantee ? "Members’ funds" : "Capital and reserves"}”.`;
  const { diff } = balanceSheetSides(bs, isGuarantee);
  if (diff !== 0 && Number.isFinite(diff)) { // a lost figure has its own message, below
    // The tax CTY has added to the owner's own creditors figure, when it has.
    const typed = input.balanceSheet.otherCreditorsWithinOneYear;
    const taxAdded = typed === undefined ? 0 : bs.creditorsDueWithinOneYear - typed;
    // This year's reserve starts from last year's, so an empty one is the
    // likeliest cause when the owner has the prior column but left it blank.
    const emptyOpening = input.balanceSheet.prior !== undefined && input.balanceSheet.prior.profitAndLossReserve === 0;
    let lead = outBy("The balance sheet", diff);
    const checks: string[] = [];
    if (taxAdded > 0 && diff < 0 && typed !== undefined) {
      // The tax may be in the owner's own figure as well, to the penny or as
      // an estimate. That comes before a missing cost: the tax entered as one
      // would balance the sheet and file too little tax. Tax paid before the
      // period ended isn't raised: the opening list has ruled it out.
      const exact = diff === -taxAdded && typed >= taxAdded;
      if (exact) lead = `The balance sheet is out by ${sheetGap(taxAdded)}, exactly this period's Corporation Tax.`;
      checks.push(
        "Check “Money the company owes, due within one year (creditors)”. " + (exact
          ? `If the ${sheetExact(typed)} you entered includes this tax, change it to ${sheetExact(typed - taxAdded)}.`
          : "Exclude this period's Corporation Tax, even an estimated or rounded figure."),
      );
    } else if (diff > 0 && !cascReturn) {
      // The tax in the expenses, and then in what is owed to match, would
      // balance the sheet and file too little tax. Left among the costs HMRC
      // doesn't allow, it would be taxed. Another period's tax can be there
      // when this one has none. A club claiming exemption pays none.
      checks.push("Take any Corporation Tax out of the expenses, and out of “Costs HMRC doesn't allow against tax”." +
        (taxAdded > 0 ? " Don't add this period's tax to what the company owes." : ""));
    }
    if (emptyOpening && diff > 0) {
      checks.push(`The reserve in the “${balanceSheetColumn(input.company, "prior")}” column is £0. If the company kept profits from earlier periods, copy that column from the balance sheet in the last accounts.`);
    }
    const look = checks.length > 0 ? "Otherwise, look" : "Look";
    checks.push(diff < 0
      ? `${look} for something the company owns${paysOut ? `, a cost or a ${payment}` : " or a cost"} that isn't entered.${taxAdded > 0 ? " Corporation Tax isn't a cost." : ""}` +
        ` Check too that ${isGuarantee ? "" : "share capital and "}money owed after one year ${isGuarantee ? "isn't" : "aren't"} too high.`
      : `${look} for something ${taxAdded > 0 ? "else " : ""}the company owes${isGuarantee ? " or" : ", share capital or"} income that isn't entered.`);
    // One thing to do follows on; more are a line each.
    err("balanceSheet", [lead, ...checks].join(checks.length > 1 ? "\n" : " "));
  }
  if (input.balanceSheet.prior) {
    const lastYear = balanceSheetSides(input.balanceSheet.prior, isGuarantee).diff;
    if (lastYear !== 0 && Number.isFinite(lastYear)) {
      err(
        "balanceSheet.prior.profitAndLossReserve",
        `${outBy(`The “${balanceSheetColumn(input.company, "prior")}” column`, lastYear)} ` +
          "Copy it from the balance sheet in the last accounts, as filed.",
      );
    }
  }

  // A lost figure's own message stands alone at its box: any other there was
  // judged on nothing. The reserve, and the creditors total where the owner's
  // own part is kept beside it, are worked out from the rest, never asked.
  const notAsked: readonly string[] = [
    "balanceSheet.current.profitAndLossReserve",
    ...(input.balanceSheet.otherCreditorsWithinOneYear === undefined ? [] : ["balanceSheet.current.creditorsDueWithinOneYear"]),
    ...(isGuarantee
      ? ["current", "prior"].flatMap((year) => [`balanceSheet.${year}.calledUpShareCapital`, `balanceSheet.${year}.calledUpShareCapitalNotPaid`])
      : ["company.guaranteeAmountPerMember"]),
    ...(isGuarantee && isCic ? ["dividendsPaid", "company.cic.dividendsSubjectToCap"] : []),
    // What only a taxed company has is answered by the CASC box (D24).
    ...(cascReturn ? [...CASC_TAX_ONLY_PATHS, ...CASC_INERT_SECTIONS] : []),
    // Loans in a long period are refused at their tick.
    ...(longPeriod ? ["participatorLoans"] : []),
  ];
  const lost = lostFigures(input, (path) => !notAsked.some((not) => path === not || /^[.[]/.test(path.slice(not.length)) && path.startsWith(not))
    && !(cascReturn && path.endsWith(".disallowable"))
    && (longPeriod && !cascReturn || !path.endsWith("InSecondPeriod")));
  if (lost.length > 0) {
    const others = findings.filter((f) => !lost.includes(f.field));
    findings.splice(0, findings.length, ...others);
    for (const field of lost) err(field, FIGURE_LOST);
  } else if (findings.every((f) => f.severity !== "error")
    && [bs, input.balanceSheet.prior ?? bs].some((column) => !Number.isFinite(balanceSheetSides(column, isGuarantee).diff))) {
    err("balanceSheet", FIGURE_LOST); // one CTY works out, or never there at all: an altered file
  }

  // Quarterly instalments (D35), decided per accounting period on CTY's own
  // taxable profits. Said as soon as the profit can be worked out, whatever
  // else is still to do (an unbalanced sheet, an unanswered question): an
  // owner over the line is not sent to fix a return CTY will not prepare.
  // An error in a figure or date the profit is worked out from leaves it
  // unknown, and an entity refused already needs no second refusal.
  const profitKnown = !entityRefused && !findings.some(stopsTax);
  let computed: { long: ReturnType<typeof computeLongPeriod> | undefined; comp: ReturnType<typeof compute> } | undefined;
  if (profitKnown) {
    try {
      const long = isLongPeriod(input) ? computeLongPeriod(input) : undefined;
      const comp = long ? long.combined : compute(input);
      computed = { long, comp };
      const periods = long
        ? long.parts.map((part) => ({ start: part.input.company.periodStart, end: part.input.company.periodEnd, c: part.computation }))
        : [{ start: c.periodStart, end: c.periodEnd, c: comp }];
      for (const ap of periods) {
        const { over, threshold, fullYearLine, reducedForLength } = overInstalmentThreshold(ap.start, ap.end, ap.c.taxableTotalProfits, ap.c.totalTaxPayable, c.associatedCompanies);
        if (over) {
          // Over the line a company can owe its tax in quarterly
          // instalments, which CTY doesn't prepare (D35). The line is reduced
          // for a short period and shared with the associated companies:
          // said, so the owner can see where a figure under £1.5m comes from.
          const others = c.associatedCompanies;
          const sharedWith = `with ${others === 1 ? "one other company" : `${others} other companies`} controlled by the same people`;
          const why = [
            ...(reducedForLength ? [`for a period this short (${pounds(fullYearLine)} for a year)`] : []),
            ...(others > 0 ? [`for a company ${sharedWith}`] : []),
          ].join(" and ");
          err(
            "income",
            `The company's taxable profit for ${longRange(ap.start, ap.end)} is ${pounds(ap.c.taxableTotalProfits)}. ` +
              `CTY prepares returns for taxable profits up to ${pounds(threshold)}${why ? ` ${why}` : ""}. ` + OTHER_SOFTWARE,
            "scope.tax.quarterly-instalments",
          );
          break;
        }
      }
    } catch {
      /* computation not possible yet; the errors above explain why */
    }
  }

  // Cross-checks against the computed tax, only once the input is otherwise
  // sound (computing on broken input would produce noise, not insight) and
  // the return is one CTY prepares: a refused return gets no figure checks.
  if (computed && findings.every((f) => f.severity !== "error")) {
    try {
      const comp = computed.comp;
      if (comp.totalTaxPayable > 0 && bs.creditorsDueWithinOneYear < comp.totalTaxPayable) {
        const s455Note =
          comp.s455TaxPayable > 0
            ? ` That includes ${fmt(comp.s455TaxPayable)} on the loan to a participator, which ` +
              `the company owes at the balance sheet date even though it comes back when the ` +
              `loan is repaid.`
            : "";
        warn(
          "balanceSheet.current.creditorsDueWithinOneYear",
          `“Money the company owes, due within one year (creditors)” (${fmt(bs.creditorsDueWithinOneYear)}) is less than ` +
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
        // Aggregate dividend cap: CIC Regulations 2005 (SI 2005/1788) reg 22, as amended by SI 2014/2483.
        const cicCap = Math.floor(Math.max(0, distributable) * FIGURES.cicDividendCapPercent / 100);
        if (cappedCicDividends > cicCap) {
          warn(
            "company.cic.dividendsSubjectToCap",
            `Capped CIC dividends of ${fmt(cappedCicDividends)} exceed 35% of distributable profits (${fmt(cicCap)}). The excess breaches the CIC aggregate dividend cap; check which dividends are exempt, and ask an accountant before filing the accounts.`,
          );
        }
      }
      if (dividends > Math.max(0, distributable)) {
        warn(
          "dividendsPaid",
          `${isGuarantee ? "Distributions" : "Dividends"} of ${fmt(dividends)} exceed the distributable profits ` +
            `(${fmt(Math.max(0, distributable))}: the opening reserve plus this period's profit ` +
            `after tax). A company cannot lawfully make distributions beyond its distributable ` +
            `profits — check the figure, and ask an accountant if it's right.`,
        );
      }
      const reserveMovement = input.balanceSheet.prior
        ? bs.profitAndLossReserve - input.balanceSheet.prior.profitAndLossReserve
        : bs.profitAndLossReserve;
      if (reserveMovement > comp.profitAfterTax) {
        const scope = input.balanceSheet.prior
          ? "grew this period by more than"
          : "exceeds";
        warn(
          "balanceSheet",
          `The profit and loss reserve ${scope} the period's profit after tax ` +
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
            `${fmt(comp.grassrootsDirectAllowed)} for this ` +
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
      if (input.losses.claimAgainstSamePeriod && comp.tradingLossArising === 0 && !cb && !cascReturn) {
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
            "income, or last year shows no profits chargeable to Corporation Tax.",
        );
      }
      // A loan outstanding at the period end is money owed to the company.
      if (comp.participatorLoans) {
        const outstanding = comp.participatorLoans.totalOutstanding;
        if (outstanding > 0 && bs.debtors < outstanding) {
          warn(
            "balanceSheet.current.debtors",
            `Loans to participators outstanding at the period end (${fmt(outstanding)}) exceed ` +
              `“Money owed to the company (debtors)” (${fmt(bs.debtors)}). A director's loan the company is owed normally ` +
              `appears in debtors — check both figures.`,
          );
        }
      }
    } catch {
      /* computation not possible yet; the errors above explain why */
    }
  }

  // While a refusal stands, nothing is asked about filing the return (D14):
  // the first-return confirmation and the repayment details are off screen
  // and not read.
  const isRefusal = ({ severity, code }: Finding) =>
    severity === "error" && (code ?? "").startsWith("scope.") && !(code ?? "").startsWith("scope.unanswered.");
  if (findings.some(isRefusal)) {
    return findings.filter((f) => isRefusal(f) || (f.field !== "eligibility.returnType" && f.field !== "repayment" && !f.field.startsWith("repayment.")));
  }
  return findings;
}
