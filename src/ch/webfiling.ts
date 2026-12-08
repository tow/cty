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
import { longDate } from "../engine/dates.ts";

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
  /** A money value to type (absent for instructions/statements) */
  pence?: Pence;
  /** Free-text guidance instead of, or alongside, a value */
  note?: string;
}

export interface CopilotGroup {
  screen: string;
  rows: CopilotRow[];
}

function balanceSheetRows(col: BalanceSheetColumn, legalForm: CompanyLegalForm): CopilotRow[] {
  const isGuarantee = legalForm === "guarantee";
  const notPaid = col.calledUpShareCapitalNotPaid ?? 0;
  const currentAssets = col.debtors + col.cashAtBankAndInHand;
  const netCurrentAssets = currentAssets - col.creditorsDueWithinOneYear;
  const totalLessCurrentLiabilities = notPaid + col.fixedAssets + netCurrentAssets;
  const netAssets = totalLessCurrentLiabilities - col.creditorsDueAfterOneYear;
  return [
    ...(!isGuarantee ? [{ label: "Called up share capital not paid", pence: notPaid }] : []),
    { label: "Fixed assets", pence: col.fixedAssets },
    { label: "Current assets", pence: currentAssets, note: "debtors plus cash at bank and in hand" },
    { label: "Creditors: amounts falling due within one year", pence: col.creditorsDueWithinOneYear },
    { label: "Net current assets (liabilities)", pence: netCurrentAssets },
    { label: "Total assets less current liabilities", pence: totalLessCurrentLiabilities },
    { label: "Creditors: amounts falling due after more than one year", pence: col.creditorsDueAfterOneYear },
    { label: "Provisions for liabilities", pence: 0, note: "not captured by CTY" },
    { label: "Accruals and deferred income", pence: 0, note: "not captured by CTY — CTY's creditors figures include these" },
    { label: "Total net assets (liabilities)", pence: netAssets },
    isGuarantee
      ? { label: "Members' funds", pence: col.profitAndLossReserve, note: "reserves alone; the member guarantee is contingent and is not balance-sheet equity" }
      : { label: "Capital and reserves", pence: col.calledUpShareCapital + col.profitAndLossReserve, note: "called-up share capital plus the profit and loss reserve; must equal total net assets" },
  ];
}

export function webfilingFigures(input: ReturnInput): CopilotGroup[] {
  const legalForm = input.company.legalForm;
  if (!legalForm) {
    return [{
      screen: "Complete eligibility first",
      rows: [{
        label: "Company legal form",
        note: "Choose whether the company is limited by shares or by guarantee in the Eligibility step before using the Companies House filing guide.",
      }],
    }];
  }
  const isCic = (input.company.status ?? "ordinary") === "cic";
  const groups: CopilotGroup[] = [
    {
      screen: "Before you sign in, have ready",
      rows: [
        { label: "Companies House sign-in", note: isCic ? "the email and password for the Companies House CIC accounts service; CIC accounts cannot be filed through WebFiling" : "the email and password you use for WebFiling" },
        { label: "Company number", note: input.company.registrationNumber },
        { label: "Company authentication code", note: "the 6-character code posted to the registered office — the same one used for any online filing. Allow up to 10 working days if you need to request it" },
      ],
    },
    ...(isCic
      ? [{
          screen: "CIC filing route",
          rows: [
            { label: "Annual CIC report", note: "Prepare form CIC34 for the same accounting date and file it with the accounts. CTY does not prepare or file CIC34." },
            { label: "Accounts service", note: "Use the Companies House CIC accounts service or a supported iXBRL package filing route; do not use WebFiling." },
            { label: "Asset lock", note: "Review the CIC34 disclosures for community benefit, stakeholder engagement, directors' remuneration, asset transfers, dividends and any capped interest." },
          ],
        }]
      : []),
    {
      screen: "Accounts type and date",
      rows: [
        { label: "Type of accounts", note: input.company.dormant ? "Dormant company accounts if the company has never traded, otherwise micro-entity accounts" : "Micro-entity accounts" },
        { label: "Company status", note: isCic ? "Community Interest Company (CIC)" : "Ordinary company" },
        { label: "Company type", note: legalForm === "guarantee" ? "Private company limited by guarantee without share capital" : "Private company limited by shares" },
        { label: "Accounts made up to", note: ownerDate(input.company.periodEnd) },
      ],
    },
    { screen: "Balance sheet", rows: balanceSheetRows(input.balanceSheet.current, legalForm) },
  ];

  if (input.balanceSheet.prior) {
    groups.push({
      screen: "Balance sheet — previous year",
      rows: balanceSheetRows(input.balanceSheet.prior, legalForm),
    });
  } else {
    groups.push({
      screen: "Balance sheet — previous year",
      rows: [{ label: "Comparatives", note: "first year — there are no previous-year figures to enter" }],
    });
  }

  groups.push(
    {
      screen: "Employees",
      rows: [
        { label: "Average number of employees", note: String(input.company.averageEmployees) },
      ],
    },
    {
      screen: "Statements and approval",
      rows: [
        { label: "Audit exemption", note: "the accounts are prepared under the micro-entity provisions and the company claims exemption from audit — WebFiling presents these statements as tick boxes" },
        ...(input.company.legalForm === "guarantee"
          ? [{
              label: "Guarantee note",
              note: `The company is limited by guarantee and has no share capital. Each member's liability is limited to £${((input.company.guaranteeAmountPerMember ?? 0) / 100).toLocaleString("en-GB", { minimumFractionDigits: 2 })} if the company is wound up.`,
            }]
          : []),
        { label: "Approved by", note: input.company.directorName },
        // The same date the accounts filed with HMRC state (D32).
        {
          label: "Date of approval",
          note: input.company.accountsApprovedOn
            ? ownerDate(input.company.accountsApprovedOn)
            : "the date the directors approved the accounts, entered on Company details",
        },
      ],
    },
  );

  return groups;
}
