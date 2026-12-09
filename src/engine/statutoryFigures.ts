/**
 * The statutory figures, read from `statutoryFigures.json`: every rate,
 * limit and date the engine uses, each with its source and the date it was
 * last checked. The file is the one place they live; architecture.md §3.1's
 * table is generated from it (`npm run statutory:table`), and
 * `statutoryFigures.test.ts` holds the file to the engine. Product limits
 * (CATO's £5,200, the earliest supported year) and HMRC's form dates are not
 * statutory and stay in the code that uses them.
 */

import data from "./statutoryFigures.json" with { type: "json" };

export interface FinancialYearFigures {
  smallProfitsRate: number;
  mainRate: number;
  /** Annual lower limit for the small profits rate, in pence */
  lowerLimit: number;
  /** Annual upper limit above which the main rate applies throughout, in pence */
  upperLimit: number;
  /** Marginal relief standard fraction (3/200) */
  marginalReliefFraction: number;
  /** Annual Investment Allowance cap, in pence */
  aiaCap: number;
  /** Main pool writing-down allowance rate (s56(1) CAA 2001) */
  mainPoolWdaRate: number;
  /** Special rate pool writing-down allowance rate (s104D CAA 2001) */
  specialPoolWdaRate: number;
}

export interface StatutoryTableRow {
  constant: string;
  value: string;
  source: string;
  checked: string;
  /** The values of this file the row states: keys of `values`, or `financialYears.<parameter>`. */
  figures?: string[];
}

export const STATUTORY_FIGURES: {
  financialYears: Record<string, FinancialYearFigures>;
  lastTabledFinancialYear: number;
  values: {
    zeroEmissionCarFyaLastDay: string;
    s455Rate: number;
    s455ReliefWindowMonths: number;
    paymentDue: { months: number; days: number };
    bedAndBreakfastingThreshold: number;
    grassrootsDirectCap: number;
    cascTradingLimit: number;
    cascPropertyLimit: number;
    microEntity: {
      turnoverBefore: number;
      balanceSheetBefore: number;
      turnoverFrom: number;
      balanceSheetFrom: number;
      changeFrom: string;
      employees: number;
    };
    /** SI 1998/3175 reg 3: a large company pays by instalments; in pence */
    quarterlyInstalments: { profitsThreshold: number; liabilityDeMinimis: number };
    cicDividendCapPercent: number;
    carHireDisallowedFraction: number;
    /** Long-life asset spending in a year at or below this, in pence, is ordinary plant (CAA 2001 s99) */
    longLifeDeMinimis: number;
  };
  table: StatutoryTableRow[];
  sources: Record<string, string>;
} = data;

export const FIGURES = STATUTORY_FIGURES.values;
