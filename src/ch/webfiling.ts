/**
 * WebFiling co-pilot (v1.1 plan §3.4): the reviewed figures presented in the
 * order and language of Companies House WebFiling's micro-entity accounts
 * screens, so filing there with the user's existing sign-in is transcription
 * rather than re-derivation. No automation, no credentials — the user drives.
 *
 * The screen order and labels follow the statutory micro-entity balance
 * sheet (Companies Act 2006 s.396 / the micro-entity provisions), which is
 * what WebFiling's screens implement; calibrate wording against a real
 * walkthrough at the pilot filing (plan milestone 6).
 */

import type { BalanceSheetColumn, CompanyLegalForm, Pence, ReturnInput } from "../model/types.ts";
import { wholePoundBalanceSheet } from "../engine/balanceSheet.ts";
import { balanceSheetDate, longDate } from "../engine/dates.ts";

/** A stored date as the owner reads it; anything unparseable as typed. */
function ownerDate(iso: string): string {
  try {
    return longDate(iso);
  } catch {
    return iso;
  }
}

export interface CopilotRow {
  label: string;
  /** A money value to type, in whole pounds (absent for instructions/statements) */
  pence?: Pence;
  /** Free-text guidance instead of, or alongside, a value */
  note?: string;
  /** The note is itself the value to copy into WebFiling, shown as the figures are */
  copy?: true;
}

/** Rows whose note says what the owner does in WebFiling: body text, not grey. */
export const WALK_INSTRUCTIONS: ReadonlySet<string> = new Set([
  "Provisions for liabilities", "Accruals and deferred income",
  "Annual CIC report", "Accounts service", "Asset lock", "Audit exemption",
]);

export interface CopilotGroup {
  screen: string;
  rows: CopilotRow[];
}

/**
 * WebFiling's boxes take whole pounds: the same figures, rounded by the same
 * rule, as the accounts print (engine/balanceSheet.ts).
 */
function balanceSheetRows(col: BalanceSheetColumn, legalForm: CompanyLegalForm, taxAdded = false): CopilotRow[] {
  const isGuarantee = legalForm === "guarantee";
  const bs = wholePoundBalanceSheet(col, isGuarantee);
  return [
    ...(!isGuarantee ? [{ label: "Called up share capital not paid", pence: bs.calledUpShareCapitalNotPaid }] : []),
    { label: "Fixed assets", pence: bs.fixedAssets },
    { label: "Current assets", pence: bs.currentAssets, note: "stock plus debtors plus cash at bank and in hand" },
    { label: "Creditors: amounts falling due within one year", pence: bs.creditorsDueWithinOneYear, ...(taxAdded ? { note: "includes this period's Corporation Tax" } : {}) },
    { label: "Net current assets (liabilities)", pence: bs.netCurrentAssets },
    { label: "Total assets less current liabilities", pence: bs.totalAssetsLessCurrentLiabilities },
    { label: "Creditors: amounts falling due after more than one year", pence: bs.creditorsDueAfterOneYear },
    { label: "Provisions for liabilities", pence: 0, note: "Enter 0. These accounts have none." },
    { label: "Accruals and deferred income", pence: 0, note: "Enter 0. These are already inside the creditors figures above." },
    { label: "Total net assets (liabilities)", pence: bs.netAssets },
    isGuarantee
      ? { label: "Members' funds", pence: bs.equity, note: "reserves alone; the member guarantee is contingent and is not balance-sheet equity" }
      : { label: "Capital and reserves", pence: bs.equity, note: "called-up share capital plus the profit and loss reserve; must equal total net assets" },
  ];
}

export function webfilingFigures(input: ReturnInput): CopilotGroup[] {
  const legalForm = input.company.legalForm;
  // No screens until the legal form is known: the balance sheet's rows
  // depend on it, and a shares company is never assumed.
  if (!legalForm) return [];
  const isCic = (input.company.status ?? "ordinary") === "cic";
  // Each balance sheet is named by the date its figures are at, as the form's columns are.
  const sheetAt = (which: "current" | "prior") => {
    const at = balanceSheetDate(input.company, which);
    return at ? `Balance sheet at ${at}` : which === "current" ? "Balance sheet" : "Balance sheet — previous period";
  };
  const { current, otherCreditorsWithinOneYear } = input.balanceSheet;
  const groups: CopilotGroup[] = [
    {
      screen: "Before you sign in, have ready",
      rows: [
        { label: "Companies House sign-in", note: isCic ? "the email and password for the Companies House CIC accounts service; CIC accounts cannot be filed through WebFiling" : "the email and password you use for WebFiling" },
        { label: "Company number", note: input.company.registrationNumber, copy: true },
        { label: "Company authentication code", note: "the 6-character code posted to the registered office — the same one used for any online filing. Allow up to 10 working days if you need to request it" },
      ],
    },
    ...(isCic
      ? [{
          screen: "CIC filing route",
          rows: [
            { label: "Annual CIC report", note: "Fill in form CIC34 yourself, for the same accounting date, and file it together with the accounts. Companies House publishes the form." },
            { label: "Accounts service", note: "File through the Companies House CIC accounts service, not WebFiling." },
            { label: "Asset lock", note: "Review the CIC34 disclosures for community benefit, stakeholder engagement, directors' remuneration, asset transfers, dividends and any capped interest." },
          ],
        }]
      : []),
    {
      screen: "Accounts type and date",
      rows: [
        input.company.dormant
          ? { label: "Type of accounts", note: "Dormant company accounts if the company has never traded, otherwise micro-entity accounts" }
          : { label: "Type of accounts", note: "Micro-entity accounts", copy: true },
        { label: "Company status", note: isCic ? "Community Interest Company (CIC)" : "Ordinary company", copy: true },
        { label: "Company type", note: legalForm === "guarantee" ? "Private company limited by guarantee without share capital" : "Private company limited by shares", copy: true },
        { label: "Accounts made up to", note: ownerDate(input.company.periodEnd), copy: true },
      ],
    },
    // The tax CTY added is in no box the owner typed, so the figure says so.
    { screen: sheetAt("current"), rows: balanceSheetRows(input.balanceSheet.current, legalForm,
      current.creditorsDueWithinOneYear > (otherCreditorsWithinOneYear ?? current.creditorsDueWithinOneYear)) },
  ];

  // The earlier column on the form's balance sheet. First accounts have none, and
  // say so on the balance sheet itself.
  if (input.balanceSheet.prior) {
    groups.push({
      screen: sheetAt("prior"),
      rows: balanceSheetRows(input.balanceSheet.prior, legalForm),
    });
  } else {
    groups.at(-1)!.rows.push({ label: "Comparatives", note: "These are the company's first accounts, so there are no earlier figures to enter." });
  }

  groups.push(
    {
      screen: "Employees",
      rows: [
        { label: "Average number of employees", note: String(input.company.averageEmployees), copy: true },
      ],
    },
    {
      screen: "Statements and approval",
      rows: [
        { label: "Audit exemption", note: "In WebFiling, tick the statements that these are micro-entity accounts and that the company is exempt from audit." },
        ...(input.company.legalForm === "guarantee"
          ? [{
              label: "Guarantee note",
              note: `The company is limited by guarantee and has no share capital. Each member's liability is limited to £${((input.company.guaranteeAmountPerMember ?? 0) / 100).toLocaleString("en-GB", { minimumFractionDigits: 2 })} if the company is wound up.`,
            }]
          : []),
        { label: "Approved by", note: input.company.directorName, copy: true },
        // The same date the accounts filed with HMRC state (D32).
        input.company.accountsApprovedOn
          ? { label: "Date of approval", note: ownerDate(input.company.accountsApprovedOn), copy: true }
          : {
            label: "Date of approval",
            // A dormant company is not asked for the date (D15), so there is
            // nowhere on Company details to point.
            note: input.company.dormant
              ? "the date the directors approved the accounts you are filing at Companies House"
              : "the date the directors approved the accounts, entered on Company details",
          },
      ],
    },
  );

  return groups;
}
