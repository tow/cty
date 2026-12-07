/**
 * Per-financial-year parameter tables (plan §3.1). A Financial Year runs
 * 1 April to 31 March and is named for the calendar year it starts in.
 * Rates and limits are annual; the engine prorates them per accounting
 * period and financial year.
 */

import { FIGURES, STATUTORY_FIGURES, type FinancialYearFigures } from "./statutoryFigures.ts";

export interface FYParams extends FinancialYearFigures {
  /** e.g. 2023 = FY2023, 1 Apr 2023 – 31 Mar 2024 */
  year: number;
}

// The rows, their sources and the dates they were checked are in
// statutoryFigures.json (architecture.md §3.1 is generated from it). A row
// applies to its year and every later one until the next row: FY2023's to
// FY2024 and FY2025; FY2026's differs only in the main-pool rate (Finance
// Act 2026 s28: 14% for chargeable periods beginning on or after 1 April
// 2026, a straddling period taking the s28(3)-(6) hybrid rate).
const FY_TABLE = STATUTORY_FIGURES.financialYears;
const TABLED_YEARS = Object.keys(FY_TABLE).map(Number).sort((a, b) => a - b);

const LATEST_TABLED_FY = STATUTORY_FIGURES.lastTabledFinancialYear;

export const EARLIEST_SUPPORTED_FY = 2023;

/**
 * The last period end the tables cover. A later one is refused by
 * `validate()` until its FY row is tabled; the engine never guesses a rate.
 * Budget 2026 announced a 12% main-pool rate from 1 April 2027 (OOTLAR
 * annex A); FY2027 is tabled once that is enacted (plan item 1.8), and
 * `mainPoolWdaRateFor` already takes a period straddling the change.
 */
export const LAST_SUPPORTED_PERIOD_END = `${LATEST_TABLED_FY + 1}-03-31`;

/**
 * Last day of expenditure qualifying for the 100% first-year allowance on
 * new, unused zero-emission cars (s45D(1B)(a) CAA 2001, as amended by FA 2026
 * s30), following the extension announced at Budget 2025. GOV.UK policy
 * paper "Capital allowances: extension of first-year allowances for
 * zero-emission cars and electric vehicle charging points".
 */
export const ZERO_EMISSION_CAR_FYA_LAST_DAY = FIGURES.zeroEmissionCarFyaLastDay;

/**
 * HMRC's current online service still closes dedicated box 726 for periods
 * beginning here (a_F252.0). Until its April 2027 update, HMRC directs an
 * in-trade claim for the extended year to other-allowances box 725.
 */
export const ZERO_EMISSION_CAR_OTHER_ALLOWANCES_FROM = "2026-04-01";

export function fyParams(year: number): FYParams {
  if (year < EARLIEST_SUPPORTED_FY || year > LATEST_TABLED_FY) {
    throw new Error(`Financial year ${year} is outside the supported range`);
  }
  const row = TABLED_YEARS.filter((y) => y <= year).at(-1)!;
  return { year, ...FY_TABLE[String(row)]! };
}
