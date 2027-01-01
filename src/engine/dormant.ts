/**
 * Dormant for Corporation Tax (decisions.md D15): no trade and no income of
 * any kind in the period. The company files a CT600 alone, giving HMRC's
 * "Company dormant" reason for attaching neither accounts nor computation.
 *
 * Dormancy is confirmed, never derived: an all-zero return could also be a
 * company that traded and simply had nothing to report, which attaches
 * zero accounts. The confirmation is asked only once nothing is entered,
 * and it counts only while nothing is: a stored tick with a figure entered
 * since is inert (the question is off screen, so its answer changes nothing
 * — testing.md rule 3), and the company files as trading.
 */

import type { ReturnInput } from "../model/types.ts";
import { isCasc } from "./casc.ts";

/** Every figure or section that is a trade, an income, a claim or a loan. */
export const DORMANT_FIGURE_PATHS: readonly string[] = [
  "income.turnover",
  "income.otherIncome",
  "property.grossReceipts",
  "property.expenses",
  "expenses.costOfSales.total",
  "expenses.staffCosts.total",
  "expenses.premisesCosts.total",
  "expenses.repairsAndMaintenance.total",
  "expenses.generalAdmin.total",
  "expenses.motorAndTravel.total",
  "expenses.advertising.total",
  "expenses.legalAndProfessional.total",
  "expenses.bankChargesAndInterest.total",
  "expenses.otherExpenses.total",
  "expenses.depreciationAndDisposalLosses",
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
  "participatorLoans",
  "avoidanceSchemes",
];

function read(input: ReturnInput, path: string): unknown {
  let value: unknown = input;
  for (const segment of path.split(".")) {
    if (value === null || typeof value !== "object") return undefined;
    value = (value as Record<string, unknown>)[segment];
  }
  return value;
}

/** The figure paths that hold something: non-zero numbers, a figure that was lost (null), or a section present. */
export function figuresEntered(input: ReturnInput, paths: readonly string[] = DORMANT_FIGURE_PATHS): string[] {
  return paths.filter((path) => {
    const value = read(input, path);
    if (typeof value === "number") return value !== 0;
    if (Array.isArray(value)) return value.length > 0;
    return value !== undefined;
  });
}

/** Nothing entered anywhere a trade, an income, a claim or a loan would show. */
export function noFiguresEntered(input: ReturnInput): boolean {
  return figuresEntered(input).length === 0;
}

/**
 * The stored answer. A tick alongside figures is a contradiction the
 * validator refuses (D15). An exempt CASC files its accounts, and its
 * dormant box is off screen and inert (D24).
 */
export function isDormant(input: ReturnInput): boolean {
  return input.company.dormant === true && !isCasc(input);
}
