/**
 * Per-financial-year parameter tables (plan §3.1). A Financial Year runs
 * 1 April to 31 March and is named for the calendar year it starts in.
 * Rates and limits are annual; the engine prorates them per accounting
 * period and financial year.
 */

export interface FYParams {
  /** e.g. 2023 = FY2023, 1 Apr 2023 – 31 Mar 2024 */
  year: number;
  smallProfitsRate: number;
  mainRate: number;
  /** Annual lower limit for the small profits rate, in pence */
  lowerLimit: number;
  /** Annual upper limit above which the main rate applies throughout, in pence */
  upperLimit: number;
  /** Marginal relief standard fraction, e.g. 3/200 */
  marginalReliefFraction: number;
  /** Annual Investment Allowance cap, in pence */
  aiaCap: number;
  /** Main pool writing-down allowance rate */
  mainPoolWdaRate: number;
}

// Sources (architecture.md §3.1, "Statutory figures"; re-checked per
// testing.md "Statutory figures"): rates, limits and fraction from HMRC's
// "Rates and allowances: Corporation Tax" and the Budget OOTLAR Annex A
// (CTA 2010 Part 3A, ss18A–18N); AIA from GOV.UK "Work out capital
// allowances" and OOTLAR (CAA 2001 s51A); main-pool WDA from the same
// (CAA 2001 s56(1)).
const FY_TABLE: Record<number, Omit<FYParams, "year">> = {
  2023: {
    smallProfitsRate: 0.19,
    mainRate: 0.25,
    lowerLimit: 50_000_00,
    upperLimit: 250_000_00,
    marginalReliefFraction: 3 / 200,
    aiaCap: 1_000_000_00,
    mainPoolWdaRate: 0.18,
  },
};

/** FY2023 parameters have applied unchanged since 1 April 2023. */
const LATEST_TABLED_FY = 2026;

export const EARLIEST_SUPPORTED_FY = 2023;

/**
 * Last day of expenditure qualifying for the 100% first-year allowance on
 * new, unused zero-emission cars (s45D(1B)(a) CAA 2001, as amended by FA 2026
 * s30), following the extension announced at Budget 2025. GOV.UK policy
 * paper "Capital allowances: extension of first-year allowances for
 * zero-emission cars and electric vehicle charging points".
 */
export const ZERO_EMISSION_CAR_FYA_LAST_DAY = "2027-03-31";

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
  const base = FY_TABLE[year] ?? FY_TABLE[2023]!;
  return { year, ...base };
}
