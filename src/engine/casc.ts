/**
 * The exempt Community Amateur Sports Club (D24, design/casc.md milestone 1).
 * A CASC registered with HMRC whose income is all exempt files a nil CT600
 * with a CT600E claiming exemption on everything (box E20), its accounts,
 * and a note in place of a computation, which HMRC does not require when
 * the CT600E confirms all income and gains are exempt (COM60040).
 *
 * A partly taxable CASC (box E25) is milestone 2, not built: its income
 * over the limits below is refused, by figure where CTY has the figure and
 * by confirmation where it does not.
 */

import type { CascInput, ReturnInput } from "../model/types.ts";
import { daysInclusive, daysInYearFrom, longRange } from "./dates.ts";
import { FIGURES } from "./statutoryFigures.ts";

/** Gross property income a CASC may have exempt in a 12-month period (s663(5) CTA 2010; GOV.UK "Work out taxable income for a CASC"). */
export const CASC_PROPERTY_LIMIT = FIGURES.cascPropertyLimit;
/** Gross trading receipts exempt in a 12-month period (s662(5) CTA 2010, £50,000 since 1 April 2015 by SI 2014/3327; GOV.UK "Work out taxable income for a CASC"). */
export const CASC_TRADING_LIMIT = FIGURES.cascTradingLimit;

/** An exempt CASC's return: a private company with the CASC box ticked. Any other entity is refused upstream, and the tick is inert. */
export function isCasc(input: ReturnInput): boolean {
  return input.eligibility?.legalEntity === "uk-private-company" && input.company.casc === true;
}

/**
 * The limit for the period: a period under 12 months gets the proportion
 * its days bear to a year (ss662(5)(b), 663(5)(b) CTA 2010; D27).
 */
export function proratedCascLimit(limit: number, periodStart: string, periodEnd: string): number {
  const days = daysInclusive(periodStart, periodEnd);
  const year = daysInYearFrom(periodStart);
  return days >= year ? limit : Math.floor((limit * days) / year);
}

/**
 * The figures that only a taxed company has: allowances, losses, reliefs,
 * loans to participators and avoidance schemes. Nothing of an exempt CASC's
 * is taxed, so none is asked, and one entered is refused by name. Rent
 * goes on the CT600E (E60) and in the accounts' other income, not in the
 * incidental-property figures.
 */
export const CASC_TAX_ONLY_PATHS: readonly string[] = [
  "property.grossReceipts",
  "property.expenses",
  "expenses.motorAndTravel.highEmissionCarHire",
  "expenses.notAllowable.entertaining",
  "expenses.notAllowable.finesAndPenalties",
  "expenses.notAllowable.buildingOrLandFees",
  "expenses.notAllowable.unpaidPay",
  "expenses.notAllowable.other",
  "capitalAllowances.mainPoolBroughtForward",
  "capitalAllowances.additionsQualifyingForAIA",
  "capitalAllowances.fixturesInAdditions",
  "capitalAllowances.disposalProceeds",
  "capitalAllowances.zeroEmissionCarAdditions",
  "capitalAllowances.carAdditionsToMainPool",
  "capitalAllowances.equipmentBroughtIn",
  "capitalAllowances.carAdditionsToSpecialPool",
  "capitalAllowances.specialPoolBroughtForward",
  "capitalAllowances.specialPoolDisposalProceeds",
  "losses.broughtForward",
  "donations.charitable",
  "donations.grassrootsBody",
  "donations.grassrootsDirect",
];

/**
 * The sections a taxed company opens — loss claims, repayment details,
 * loans to participators, avoidance schemes. A CASC has none on screen, so
 * one kept in a saved return is inert: not checked and not filed.
 */
export const CASC_INERT_SECTIONS: readonly string[] = [
  "losses.carryBack",
  "losses.claimAgainstSamePeriod",
  "repayment",
  "participatorLoans",
  "avoidanceSchemes",
];

/**
 * Ticking CASC takes out what only a taxed company has: none of it is
 * filed for a CASC, and kept hidden it would block the return.
 */
export function clearTaxOnlyFigures(input: ReturnInput): void {
  for (const path of [...CASC_TAX_ONLY_PATHS, ...CASC_INERT_SECTIONS]) {
    const segments = path.split(".");
    const last = segments.pop()!;
    let parent: Record<string, unknown> | undefined = input as unknown as Record<string, unknown>;
    for (const s of segments) parent = parent?.[s] as Record<string, unknown> | undefined;
    if (parent === undefined || parent === null || !(last in parent)) continue;
    if (typeof parent[last] === "number" || parent[last] === null) parent[last] = 0;
    else if (path === "losses.claimAgainstSamePeriod") delete parent[last];
    else delete parent[last];
  }
}

/** Every CT600E figure, by its box. */
export const CASC_INCOME_BOXES = [
  ["trading", "E50"],
  ["investment", "E55"],
  ["property", "E60"],
  ["giftAid", "E65"],
  ["otherSources", "E85"],
] as const;
export const CASC_EXPENDITURE_BOXES = [
  ["trading", "E95"],
  ["property", "E100"],
  ["generalAdmin", "E105"],
  ["other", "E120"],
] as const;

/** Whole pounds, rounded down: the CT600E's boxes are whole pounds, and its totals sum what is filed. */
const floorPounds = (pence: number) => Math.floor(pence / 100) * 100;

export interface Ct600eFigures {
  income: Record<(typeof CASC_INCOME_BOXES)[number][0], number>;
  incomeTotal: number;
  expenditure: Record<(typeof CASC_EXPENDITURE_BOXES)[number][0], number>;
  expenditureTotal: number;
  tangibleDisposals: number;
  tangibleAddedOrHeld: number;
}

/** The CT600E's boxes in whole pounds (as pence), with E90 and E125 the sums of the filed boxes. */
export function ct600eFigures(casc: CascInput): Ct600eFigures {
  const income = Object.fromEntries(CASC_INCOME_BOXES.map(([k]) => [k, floorPounds(casc.income[k])])) as Ct600eFigures["income"];
  const expenditure = Object.fromEntries(CASC_EXPENDITURE_BOXES.map(([k]) => [k, floorPounds(casc.expenditure[k])])) as Ct600eFigures["expenditure"];
  return {
    income,
    incomeTotal: Object.values(income).reduce((a, b) => a + b, 0),
    expenditure,
    expenditureTotal: Object.values(expenditure).reduce((a, b) => a + b, 0),
    tangibleDisposals: floorPounds(casc.assets.tangibleDisposals),
    tangibleAddedOrHeld: floorPounds(casc.assets.tangibleAddedOrHeld),
  };
}

/** From this period start, E135 reports assets added in the period rather than held at its end. */
export const CT600E_ASSETS_ADDED_FROM = "2026-04-01";

/** An empty CT600E, for a newly ticked CASC. */
export function emptyCasc(): CascInput {
  return {
    income: { trading: 0, investment: 0, property: 0, giftAid: 0, otherSources: 0 },
    expenditure: { trading: 0, property: 0, generalAdmin: 0, other: 0 },
    assets: { tangibleDisposals: 0, tangibleAddedOrHeld: 0 },
  };
}

/** The note filed in place of a computation (HMRC's reason "Other - PDF attached with explanation"). */
export function exemptionNote(input: ReturnInput): string[] {
  const c = input.company;
  return [
    `${c.name} (UTR ${c.utr}): Company Tax Return for the period ${longRange(c.periodStart, c.periodEnd)}.`,
    "No tax computation is attached. The company is a Community Amateur Sports Club registered with HMRC. " +
      "Its supplementary page CT600E, box E20, confirms that all its income and gains are exempt from tax " +
      "and have been, or will be, applied for qualifying purposes only.",
    "HMRC's Company Taxation Manual (COM60040) says no computation is required in that case.",
  ];
}
