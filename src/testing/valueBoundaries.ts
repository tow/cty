/**
 * The named value boundaries (plan 2.6): the money and date limits the
 * legislation states and the engine carries, each placed one pound (or one
 * day) below, at, and above the limit on a declared structure, with the CT600
 * boxes each side must show. `valueBoundaries.test.ts` materialises every
 * side and checks the boxes in every `npm test`; the deterministic corpus
 * puts the same documents through HMRC's schema and business rules.
 *
 * The limits are read from the engine's constants, so a change to a table
 * moves the witnesses with it; the structures are declared signatures, so
 * no enumeration is needed to find them.
 */
import type { ReturnInput } from "../model/types.ts";
import { compute, GRASSROOTS_DIRECT_CAP } from "../engine/compute.ts";
import { daysInclusive, fySlices, fyOf, parseISO } from "../engine/dates.ts";
import { fyParams } from "../engine/financialYears.ts";
import { CATO_PROPERTY_RECEIPTS_LIMIT } from "../engine/refusals.ts";
import { withinNineMonths } from "../engine/participatorLoans.ts";
import { balanceInput, materializeFilingCase, type FilingStructuralSignature } from "./filingUniverse.ts";

export type Side = "below" | "at" | "above";
export const SIDES: readonly Side[] = ["below", "at", "above"];

/** What a box must show: absent, zero, positive, or an exact text. */
export type BoxExpectation =
  | { box: string; is: "absent" | "zero" | "positive" }
  | { box: string; text: string };

export interface ValueBoundary {
  id: string;
  /** Where the limit comes from, and the engine constant that carries it. */
  source: string;
  /** The structure the boundary is placed on (a declared, legal signature). */
  structure: FilingStructuralSignature;
  /** Move the materialised input to one side of the limit. */
  place(input: ReturnInput, side: Side): void;
  /** Per side: the boxes the CT600 must show, or the refusal code the validator must raise. */
  expect: Record<Side, BoxExpectation[] | { refused: string }>;
}

const POUND = 100;
const STEP: Record<Side, number> = { below: -1, at: 0, above: 1 };

const ONE_FY: FilingStructuralSignature = {
  period: "ordinary-one-fy", turnover: "positive", profitPath: "profit-trade-only", rateBand: "small",
  donationRelief: "absent", donations: "absent", pool: "none", aia: "absent", zeroEmissionCar: "absent",
  loans: "absent", loansBeforeEnd: "no", avoidanceSchemes: "absent", repaymentBank: "absent",
  associatedCompanies: "zero", trade: "trading", property: "none",
};

/** The structure's trading profit is turnover less cost of sales; set it exactly. */
function setTradingProfit(input: ReturnInput, pence: number): void {
  input.income.turnover = input.expenses.costOfSales.total + pence;
}

/** The largest whole number of pounds not above a pence amount. */
const wholePoundsBelow = (pence: number): number => Math.floor(pence / POUND) * POUND;

function lowerLimit(input: ReturnInput): number {
  const { periodStart, periodEnd, associatedCompanies } = input.company;
  const days = daysInclusive(periodStart, periodEnd);
  const apFraction = days >= 365 ? 1 : days / 365;
  return Math.round((fyParams(fyOf(periodStart)).lowerLimit * apFraction) / (1 + associatedCompanies));
}

function nineMonthsAfter(periodEnd: string): string {
  const end = parseISO(periodEnd);
  const targetMonth = end.getUTCMonth() + 9;
  const lastDay = new Date(Date.UTC(end.getUTCFullYear(), targetMonth + 1, 0)).getUTCDate();
  return new Date(Date.UTC(end.getUTCFullYear(), targetMonth, Math.min(end.getUTCDate(), lastDay))).toISOString().slice(0, 10);
}

const shiftDays = (date: string, days: number): string => new Date(parseISO(date).getTime() + days * 86_400_000).toISOString().slice(0, 10);

const smallRate: BoxExpectation[] = [{ box: "340", text: "19.00" }, { box: "435", is: "absent" }];
const mainRateWithRelief: BoxExpectation[] = [{ box: "340", text: "25.00" }, { box: "435", is: "positive" }];
const mainRateNoRelief: BoxExpectation[] = [{ box: "340", text: "25.00" }, { box: "435", is: "absent" }];

/**
 * The half-pound apportionment witness: whole-pound profits P such that
 * P × (days in the first financial year) ÷ (days in the period) lands exactly
 * on a half, so the rounding HMRC's rule F032.4 prescribes for box 335 is
 * exercised on the half itself and one pound either side of it.
 */
export function halfPoundApportionmentProfit(periodStart: string, periodEnd: string, atLeastPounds: number): number {
  const total = daysInclusive(periodStart, periodEnd);
  const first = fySlices(periodStart, periodEnd)[0]!.days;
  for (let pounds = atLeastPounds; pounds < atLeastPounds + 100_000; pounds++) {
    if ((2 * pounds * first) % (2 * total) === total) return pounds * POUND;
  }
  throw new Error(`no half-pound apportionment for ${periodStart}..${periodEnd}`);
}

export const VALUE_BOUNDARIES: readonly ValueBoundary[] = [
  {
    id: "small-profits-lower-limit",
    source: "CTA 2010 Part 3A: the small profits rate applies up to the lower limit (fyParams().lowerLimit, £50,000); above it the main rate with marginal relief",
    structure: ONE_FY,
    place: (input, side) => setTradingProfit(input, lowerLimit(input) + STEP[side] * POUND),
    expect: { below: smallRate, at: smallRate, above: mainRateWithRelief },
  },
  {
    id: "small-profits-upper-limit",
    source: "CTA 2010 Part 3A: marginal relief runs out at the upper limit (fyParams().upperLimit, £250,000); 3/200 × (U − A) is zero at U",
    structure: ONE_FY,
    place: (input, side) => setTradingProfit(input, fyParams(fyOf(input.company.periodStart)).upperLimit + STEP[side] * POUND),
    expect: { below: mainRateWithRelief, at: mainRateNoRelief, above: mainRateNoRelief },
  },
  {
    id: "lower-limit-divided-by-associated-companies",
    source: "CTA 2010 Part 3A: the limits are divided by one plus the number of associated companies",
    structure: { ...ONE_FY, associatedCompanies: "positive" },
    place: (input, side) => setTradingProfit(input, lowerLimit(input) + STEP[side] * POUND),
    expect: { below: smallRate, at: smallRate, above: mainRateWithRelief },
  },
  {
    id: "lower-limit-prorated-for-short-period",
    source: "CTA 2010 Part 3A: the limits are proportionately reduced for an accounting period shorter than twelve months; profits are whole pounds, the limit need not be",
    structure: { ...ONE_FY, period: "short-one-fy" },
    place: (input, side) => setTradingProfit(input, wholePoundsBelow(lowerLimit(input)) + STEP[side] * POUND),
    expect: { below: smallRate, at: smallRate, above: mainRateWithRelief },
  },
  {
    id: "aia-cap",
    source: "CAA 2001 s51A: the annual investment allowance is capped (fyParams().aiaCap, £1,000,000); the excess joins the main pool. Above is £100 over, so the pool's writing-down allowance is a whole pound",
    structure: { ...ONE_FY, aia: "single" },
    place: (input, side) => {
      const cap = fyParams(fyOf(input.company.periodStart)).aiaCap;
      const additions = cap + STEP[side] * (side === "above" ? 100 * POUND : POUND);
      input.capitalAllowances.additionsQualifyingForAIA = additions;
      // Keep the trade in profit so only the allowance boxes move.
      setTradingProfit(input, 20_000_00 + additions);
    },
    expect: {
      // Box 705 includes the AIA claimed for the main pool (CT600 guide).
      below: [{ box: "690", text: "999999.00" }, { box: "705", text: "999999.00" }],
      at: [{ box: "690", text: "1000000.00" }, { box: "705", text: "1000000.00" }],
      above: [{ box: "690", text: "1000000.00" }, { box: "705", text: "1000018.00" }],
    },
  },
  {
    id: "aia-cap-prorated-for-short-period",
    source: "CAA 2001 s51A: the cap is proportionately reduced for a short accounting period; additions are whole pounds, the reduced cap need not be",
    structure: { ...ONE_FY, period: "short-one-fy", aia: "single" },
    place: (input, side) => {
      const { periodStart, periodEnd } = input.company;
      const cap = Math.round((fyParams(fyOf(periodStart)).aiaCap * daysInclusive(periodStart, periodEnd)) / 365);
      const additions = wholePoundsBelow(cap) + STEP[side] * (side === "above" ? 100 * POUND : POUND);
      input.capitalAllowances.additionsQualifyingForAIA = additions;
      setTradingProfit(input, 20_000_00 + additions);
    },
    expect: {
      below: [{ box: "690", text: "501368.00" }, { box: "705", text: "501368.00" }],
      at: [{ box: "690", text: "501369.00" }, { box: "705", text: "501369.00" }],
      above: [{ box: "690", text: "501369.00" }, { box: "705", is: "positive" }],
    },
  },
  {
    id: "disposal-proceeds-against-pool",
    source: "CAA 2001 Part 2 Chapter 5: proceeds up to the pool reduce it; proceeds beyond it are a balancing charge. Below is £100 under, so the remaining pool's allowance is a whole pound",
    structure: { ...ONE_FY, pool: "wda" },
    place: (input, side) => {
      const pool = input.capitalAllowances.mainPoolBroughtForward;
      input.capitalAllowances.disposalProceeds = pool + STEP[side] * (side === "below" ? 100 * POUND : POUND);
    },
    expect: {
      below: [{ box: "705", text: "18.00" }, { box: "710", is: "absent" }],
      at: [{ box: "705", is: "absent" }, { box: "710", is: "absent" }],
      above: [{ box: "705", is: "absent" }, { box: "710", text: "1.00" }],
    },
  },
  {
    id: "grassroots-direct-cap",
    source: "CTA 2010 Part 6 Chapter 2A: direct payments to grassroots sport are relieved up to £2,500 per period (GRASSROOTS_DIRECT_CAP); the excess relieves nothing",
    structure: ONE_FY,
    place: (input, side) => {
      const paid = GRASSROOTS_DIRECT_CAP + STEP[side] * POUND;
      input.donations = { charitable: 0, grassrootsBody: 0, grassrootsDirect: paid };
      input.expenses.otherExpenses.total += paid;
      setTradingProfit(input, 20_000_00);
    },
    expect: {
      below: [{ box: "305", text: "2499.00" }],
      at: [{ box: "305", text: "2500.00" }],
      above: [{ box: "305", text: "2500.00" }],
    },
  },
  {
    id: "donations-exhaust-profits",
    source: "CTA 2010 s189: qualifying donations are deducted from total profits and cannot exceed them; a pound more relieves nothing and box 315 stays at zero",
    structure: ONE_FY,
    place: (input, side) => {
      const profits = compute(input).profitsBeforeDonations;
      input.donations = { charitable: profits + STEP[side] * POUND, grassrootsBody: 0, grassrootsDirect: 0 };
      input.expenses.otherExpenses.total += profits + STEP[side] * POUND;
    },
    expect: {
      below: [{ box: "305", text: "19999.00" }, { box: "315", text: "1.00" }],
      at: [{ box: "305", text: "20000.00" }, { box: "315", is: "zero" }],
      above: [{ box: "305", text: "20000.00" }, { box: "315", is: "zero" }],
    },
  },
  {
    id: "s455-relief-window",
    source: "CTA 2010 s458 and HMRC rule 9406: relief in this return for a repayment made within nine months of the period end; a day later the s455 tax stands and the relief is claimed separately",
    structure: { ...ONE_FY, loans: "repaid-within-window" },
    place: (input, side) => {
      const limit = nineMonthsAfter(input.company.periodEnd);
      for (const repayment of input.participatorLoans!.repayments) repayment.date = shiftDays(limit, STEP[side]);
    },
    expect: {
      below: [{ box: "A30", text: "2000.00" }, { box: "A45", is: "positive" }],
      at: [{ box: "A30", text: "2000.00" }, { box: "A45", is: "positive" }],
      above: [{ box: "A30", is: "absent" }, { box: "A45", is: "absent" }, { box: "480", is: "positive" }],
    },
  },
  {
    id: "property-receipts-limit",
    source: "D5: incidental property income up to CATO's £5,200 line (CATO_PROPERTY_RECEIPTS_LIMIT); a pound more is a valid case outside the product",
    structure: { ...ONE_FY, property: "incidental" },
    place: (input, side) => {
      input.property!.grossReceipts = CATO_PROPERTY_RECEIPTS_LIMIT + STEP[side] * POUND;
    },
    expect: {
      below: [{ box: "190", text: "4999.00" }],
      at: [{ box: "190", text: "5000.00" }],
      above: { refused: "scope.property.beyond-incidental" },
    },
  },
  {
    id: "financial-year-apportionment-at-a-half-pound",
    source: "HMRC rule F032.4: box 335 is round(315 × days in the first financial year ÷ days in the period); a half rounds up, and the second year takes the remainder. £10,017 over 212 days, 182 of them in the first year, is 8,599.5",
    structure: { ...ONE_FY, period: "short-two-fy" },
    place: (input, side) => {
      const { periodStart, periodEnd } = input.company;
      setTradingProfit(input, halfPoundApportionmentProfit(periodStart, periodEnd, 10_000) + STEP[side] * POUND);
    },
    expect: {
      below: [{ box: "335", text: "8599.00" }, { box: "385", text: "1417.00" }],
      at: [{ box: "335", text: "8600.00" }, { box: "385", text: "1417.00" }],
      above: [{ box: "335", text: "8600.00" }, { box: "385", text: "1418.00" }],
    },
  },
];

/** Every accepted side of every boundary, materialised: the inputs the corpus puts through HMRC's rules. */
export function valueBoundaryInputs(): { label: string; input: ReturnInput }[] {
  const out: { label: string; input: ReturnInput }[] = [];
  for (const boundary of VALUE_BOUNDARIES) {
    for (const side of SIDES) {
      if ("refused" in boundary.expect[side]) continue;
      const input = materializeFilingCase(boundary.structure);
      boundary.place(input, side);
      balanceInput(input);
      out.push({ label: `boundary:${boundary.id}:${side}`, input });
    }
  }
  return out;
}

/** The window helper the engine uses, for the test's own consistency check. */
export { withinNineMonths };
