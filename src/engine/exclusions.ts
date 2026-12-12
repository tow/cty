/**
 * The situations CTY cannot prepare a return for, as the owner reads them
 * (D14). Each list is a signpost on the form — "CTY can't prepare the return
 * if any of these apply" — followed by one stored confirmation that none
 * does. CTY never asks which applies: the signposting is the same for all
 * of them, so a stored answer per line would be an internal need leaking
 * into the owner's task. The refusal itself is the screen; the gate is the
 * confirmation the validator requires.
 */

import { FIGURES } from "./statutoryFigures.ts";
import { longDate } from "./dates.ts";

export interface Exclusion {
  id: string;
  text: string;
  /**
   * What kind of fact the line states, which sets its place in the list:
   * what the company is, how its accounts are prepared, what happened this
   * period, then the catch-all. Within a kind the more common line comes
   * first; a test holds the order to the cost model's prevalences.
   */
  kind?: "company" | "accounts" | "period" | "other";
}

export const EXCLUSION_KIND_ORDER = ["company", "accounts", "period", "other"] as const;

/**
 * The one closing sentence of every refusal, wherever it is shown (D14
 * wording standard): what to do instead, said the same way every time.
 */
export const OTHER_SOFTWARE = "Use other Corporation Tax software or an accountant.";

const MICRO_LINE = "was over two of the micro-entity limits last year: ";

function poundsOf(pence: number): string {
  return `£${(pence / 100).toLocaleString("en-GB")}`;
}

/** The three micro-entity limits in force for a period, new or old (D35). */
function limits(usesNew: boolean): string {
  const m = FIGURES.microEntity;
  // The assets limit is one sum, so it comes last, its parts read as one;
  // a second sentence names its parts by the balance sheet's labels (D34, D35).
  const assets = poundsOf(usesNew ? m.balanceSheetFrom : m.balanceSheetBefore);
  return `${poundsOf(usesNew ? m.turnoverFrom : m.turnoverBefore)} turnover, ${m.employees} employees, ` +
    `and ${assets} of assets. That ${assets} is “Things the company keeps and uses (fixed assets)”, “Stock”, “Money owed to the company (debtors)” and “Cash at bank and in hand” added together`;
}

/**
 * The scope screen's lines for a period starting on `start`: the
 * micro-entity line gives only the limits in force for it (D35 as amended).
 * With no start known, both sets, as SITUATION_EXCLUSIONS has them.
 */
export function situationExclusionsFor(start: string | undefined): readonly Exclusion[] {
  if (start === undefined || !/^\d{4}-\d{2}-\d{2}$/.test(start)) return SITUATION_EXCLUSIONS;
  const line = `${MICRO_LINE}${limits(start >= FIGURES.microEntity.changeFrom)}`;
  return SITUATION_EXCLUSIONS.map((x) => (x.id === "overMicroLimitsLastYear" ? { ...x, text: line } : x));
}

/**
 * The company as a whole (the one scope screen), in the owner's reading
 * order. Each line completes "CTY can't prepare the return for a company
 * that…", so every line is a verb phrase with the company as its subject.
 */
export const SITUATION_EXCLUSIONS: readonly Exclusion[] = [
  // What the company is
  { id: "group", kind: "company", text: "is a parent or subsidiary — owns more than half of another company, or is more than half owned by another company" },
  { id: "charity", kind: "company", text: "is a registered charity" },
  { id: "financialCompany", kind: "company", text: "is an investment, insurance or financial company, or manages a building for its owners or leaseholders" },
  { id: "mutualIncome", kind: "company", text: "is a members' club, other than a Community Amateur Sports Club (CASC), whose money comes from its own members — subscriptions, bar or catering" },
  { id: "nonUkResident", kind: "company", text: "has been told by HMRC or another country's tax authority that it is tax-resident outside the UK" },
  // How its accounts are prepared
  { id: "frs102", kind: "accounts", text: "has fuller accounts prepared by an accountant (FRS 102, not micro-entity accounts)" },
  { id: "audited", kind: "accounts", text: "has audited accounts" },
  // Last year's size, for the two-year rule (s384A(3), D35). Both sets of
  // limits while the period's start is not known: a period that began
  // before 6 April 2025 tests every year at the old ones (SI 2024/1303
  // reg 3). Once it is known, microLimitsLine gives the one set. The
  // balance sheet limit is named by its figures, in the owner's words: it
  // is tested on the assets, not on the net assets at the foot of a balance sheet.
  { id: "overMicroLimitsLastYear", kind: "accounts", text: `${MICRO_LINE}${limits(true)}. For a period that began before ${longDate(FIGURES.microEntity.changeFrom)}, the money limits are ${poundsOf(FIGURES.microEntity.turnoverBefore)} and ${poundsOf(FIGURES.microEntity.balanceSheetBefore)}` },
  // What happened this period
  { id: "multipleTrades", kind: "period", text: "runs two separate businesses, each with its own books, such as a café and a consultancy" },
  { id: "gains", kind: "period", text: "sold property, shares or another investment this period for more than it paid" },
  { id: "rAndD", kind: "period", text: "is claiming Research and Development tax relief" },
  // The catch-all
  { id: "extraPages", kind: "other", text: "has been told by HMRC or an accountant that the return needs supplementary pages, other than for a director's loan" },
];

/** Beside the property income figures. */
export const PROPERTY_EXCLUSIONS: readonly Exclusion[] = [
  { id: "overseas", text: "Any of the property is outside the UK" },
  { id: "furnishedHolidayLetting", text: "The figures include a furnished holiday let from before April 2025" },
  { id: "borrowingInterest", text: "There is interest on borrowing used to buy or improve the property" },
];

/**
 * Beside the car figures. Things built into a building are served since
 * 2026-12-07 (D6): they are a figure within the equipment, not a refusal.
 */
export const EQUIPMENT_EXCLUSIONS: readonly Exclusion[] = [
  { id: "carDisposal", text: "It sold or scrapped an electric car it bought new" },
];
/** The one line left, so confirmed as a single sentence (D14), as RETURN_CONFIRMATION is. */
export const EQUIPMENT_CONFIRMATION = "The company has not sold or scrapped an electric car it bought new";

/**
 * Inside the loans-to-participators section. Each line completes "CTY can't
 * prepare the return for a company that…", as the scope screen's lines do,
 * and ends as its own refusal ends: one no CTY serves, one a newer CTY will
 * (D23, D26).
 */
export const LOAN_EXCLUSIONS: readonly Exclusion[] = [
  { id: "part3", text: `is claiming back tax on an earlier year's director's loan that has now been repaid. ${OTHER_SOFTWARE}` },
  // s455 is charged at 35.75% on a loan made from 6 April 2026 (FA 2026);
  // CTY charges 33.75%, and HMRC's rules accept only that until CT600
  // V1.995 (plan 1.7, D23).
  { id: "loanFromApril2026", text: "has a loan still owed at the end of the period that was made on or after 6 April 2026. A newer CTY will prepare its return from 6 April 2027." },
];
export const LOAN_SIGNPOST = "CTY can't prepare the return for a company that:";

/** At the point of filing; one item, confirmed as a single sentence. */
export const RETURN_EXCLUSIONS: readonly Exclusion[] = [
  { id: "amended", text: "This return replaces one already filed for the period" },
];
export const RETURN_CONFIRMATION =
  "No Corporation Tax return has been filed for this period yet";

/**
 * Inside the CASC section (D24): the cases that make some of a CASC's
 * income taxable, which CTY does not prepare (design/casc.md, milestone 2).
 * The property limit is also checked against the figure entered.
 */
export const CASC_EXCLUSIONS: readonly Exclusion[] = [
  { id: "nonMemberTrading", text: "Its sales to people who aren't members — bar, catering, events, sponsorship — came to more than £50,000 (less for a period under 12 months)" },
  { id: "nonQualifyingSpending", text: "Some of its money was spent on something other than the club and its sport" },
  { id: "gainsNotApplied", text: "It sold land, buildings or investments and the money wasn't kept for the club" },
];
export const CASC_SIGNPOST = "CTY can't prepare the return if any of these apply to the club:";

/** The balance sheet's first-year tick box (D14): its label, and its name where a refusal turns on it. */
export const PRIOR_YEAR_LABEL = "This isn't the company's first period of accounts";
