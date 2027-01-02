/**
 * The test kit for filing cases: a structural signature — the state of each
 * part of a return a test can ask for — and the one canonical ReturnInput
 * that witnesses it, with value profiles that move pence without moving the
 * structure. Release tests build their returns here (value boundaries, the
 * question contracts, the regressions' neighbours).
 *
 * Which signatures exist, which are legal, and what counts as a distinct
 * filing are the filing universe's business (filingUniverse.ts), not this
 * file's: this one only builds what it is asked for.
 */

import type { ReturnInput } from "../model/types.ts";
import { compute, type Computation } from "../engine/compute.ts";
import { computeLongPeriod, isLongPeriod } from "../engine/longPeriod.ts";
import { validate } from "../engine/refusals.ts";
import { answeredSupportedScope } from "./eligibility.ts";
import { approvedAfter } from "./return.ts";
import { keptInput } from "./keptInput.ts";

export const PERIOD_STATES = [
  "short-one-fy",
  "short-two-fy",
  "ordinary-one-fy",
  "ordinary-two-fy",
  "long-one-one-fy",
  "long-two-one-fy",
  "long-two-two-fy",
] as const;
export type PeriodState = (typeof PERIOD_STATES)[number];

export const PROFIT_PATHS = [
  "nil",
  "loss-unclaimed",
  "loss-unclaimed-with-other-income",
  "loss-same-period",
  "loss-same-period-partial",
  "loss-carry-back",
  "loss-carry-back-no-current-profits",
  "loss-carry-back-prior-smaller",
  "loss-carry-back-prior-equal",
  "loss-carry-back-no-relief",
  "profit-trade-only",
  "profit-mixed-income",
  "profit-brought-forward-against-trade",
  "profit-brought-forward-against-other-income",
  "profit-brought-forward-against-trade-and-other-income",
] as const;
export type ProfitPath = (typeof PROFIT_PATHS)[number];

export const RATE_BANDS = ["none", "small", "marginal", "main"] as const;
export type RateBand = (typeof RATE_BANDS)[number];

export const TIMING_STATES = ["absent", "single", "first", "second", "both"] as const;
export type TimingState = (typeof TIMING_STATES)[number];

export const DONATION_RELIEF_STATES = ["absent", "partial", "exact"] as const;
export type DonationReliefState = (typeof DONATION_RELIEF_STATES)[number];

export const POOL_STATES = [
  "none",
  "wda",
  "wda-second",
  "balancing-single",
  "balancing-first",
  "balancing-second",
  "balancing-both",
  // The special rate pool (cars over 50g/km, D6; boxes 695/700). Its own
  // states sit in this factor rather than multiplying it: no HMRC rule reads
  // either pool's boxes, the two meet only as siblings in one sequence
  // (both-wda) and as one sum into the trading result, which the main
  // pool's states already carry through every other factor. Each return
  // sees each special-pool class — allowance, charge — in both positions of
  // a long period: special-wda writes a brought-forward pool down in both
  // returns, special-balancing has a disposal in each part, and both-wda
  // buys the car (in a long period's second part, so its first return has
  // the main pool alone).
  "special-wda",
  "special-balancing",
  "both-wda",
] as const;
export type PoolState = (typeof POOL_STATES)[number];

export const LOAN_STATES = [
  "absent",
  "earlier-only",
  "current-one",
  "current-many",
  "repaid-within-window",
  "repaid-outside-window",
  "released-within-window",
  "mixed-relief",
  "current-and-earlier",
  "repaid-within-window-full",
  "repaid-within-window-aggregated",
  "released-within-window-full",
  "mixed-relief-full",
  "released-within-window-many",
  "current-many-same-name",
] as const;
export type LoanState = (typeof LOAN_STATES)[number];

export const AVOIDANCE_SCHEME_STATES = ["absent", "one", "many", "maximum"] as const;
export type AvoidanceSchemeState = (typeof AVOIDANCE_SCHEME_STATES)[number];

export type AssociatedState = "zero" | "positive";
/**
 * Dormant (D15) is a CT600 factor: the return declares HMRC's "Company
 * dormant" reason for both attachments and carries no AttachedFiles. It is
 * legal only on the nil, zero-turnover, no-claims, no-loans structure.
 */
/**
 * An exempt CASC (D24) is the third: a nil CT600 with box 115, a CT600E
 * claiming exemption on everything, and HMRC's "Other - PDF attached with
 * explanation" in place of computations. Legal only on a period of at most
 * 12 months, with turnover (exempt, filed on the CT600E), and nothing only
 * a taxed company has.
 */
export const TRADE_STATES = ["trading", "dormant", "casc"] as const;
export type TradeState = (typeof TRADE_STATES)[number];
/**
 * Incidental UK property income (D5, plan 2.11): rent up to £5,200 with
 * expenses no greater than the rent, alongside the trade. A core factor: it
 * fills box 190 and moves the total profits, so it is coupled to the profit
 * path and the rate band. Legal only with a trade (turnover positive, not
 * dormant) and on a path that either taxes the extra profit within its
 * declared band or absorbs it with a claimed loss — nil and an unclaimed
 * loss would be taxed by it and so misdescribe their band.
 */
export const PROPERTY_STATES = ["none", "incidental"] as const;
export type PropertyState = (typeof PROPERTY_STATES)[number];
const PROPERTY_RECEIPTS = 1_000_00;
const PROPERTY_EXPENSES = 200_00;
const PROPERTY_PROFIT = PROPERTY_RECEIPTS - PROPERTY_EXPENSES;
export type LoansBeforeEndState = "no" | "yes";
export type TurnoverState = "zero" | "positive";
export type RepaymentBankState = "absent" | "present";


export interface FilingStructuralSignature {
  period: PeriodState;
  turnover: TurnoverState;
  profitPath: ProfitPath;
  rateBand: RateBand;
  donationRelief: DonationReliefState;
  donations: TimingState;
  pool: PoolState;
  aia: TimingState;
  zeroEmissionCar: TimingState;
  loans: LoanState;
  loansBeforeEnd: LoansBeforeEndState;
  avoidanceSchemes: AvoidanceSchemeState;
  repaymentBank: RepaymentBankState;
  associatedCompanies: AssociatedState;
  trade: TradeState;
  property: PropertyState;
}

export interface FilingValueProfile {
  /** Pence ending put on a neutral turnover/expense pair. */
  pence: number;
  /** Interior whole-pound variation, applied neutrally to turnover and cost. */
  neutralDeltaPounds?: number;
  /** Exact last day of the part-2 s455 relief window, where applicable. */
  repaymentWindow?: "interior" | "last-day";
}

export interface FilingStructuralCase {
  id: string;
  signature: FilingStructuralSignature;
}

export function structuralCaseId(s: FilingStructuralSignature): string {
  return [
    s.period,
    `turnover-${s.turnover}`,
    s.profitPath,
    s.rateBand,
    `don-${s.donationRelief}-${s.donations}`,
    `pool-${s.pool}`,
    `aia-${s.aia}`,
    `zec-${s.zeroEmissionCar}`,
    `loans-${s.loans}`,
    `loans-before-end-${s.loansBeforeEnd}`,
    `ct600j-${s.avoidanceSchemes}`,
    `repayment-bank-${s.repaymentBank}`,
    `assoc-${s.associatedCompanies}`,
    // Trading and no property are the historical defaults; only the other states name themselves.
    ...(s.trade === "dormant" ? ["dormant"] : s.trade === "casc" ? ["casc"] : []),
    ...(s.property === "incidental" ? ["property"] : []),
  ].join("__");
}

function periodDates(period: PeriodState): { periodStart: string; periodEnd: string } {
  switch (period) {
    case "short-one-fy": return { periodStart: "2025-04-01", periodEnd: "2025-09-30" };
    case "short-two-fy": return { periodStart: "2024-10-01", periodEnd: "2025-04-30" };
    case "ordinary-one-fy": return { periodStart: "2024-04-01", periodEnd: "2025-03-31" };
    case "ordinary-two-fy": return { periodStart: "2024-07-01", periodEnd: "2025-06-30" };
    case "long-one-one-fy": return { periodStart: "2024-04-01", periodEnd: "2025-04-30" };
    case "long-two-one-fy": return { periodStart: "2024-01-01", periodEnd: "2025-03-31" };
    case "long-two-two-fy": return { periodStart: "2024-01-01", periodEnd: "2025-06-30" };
  }
}

const DAY_MS = 86_400_000;
const iso = (date: Date): string => date.toISOString().slice(0, 10);
const parseDate = (date: string): Date => new Date(`${date}T00:00:00Z`);

function addMonthsClamped(date: string, months: number): string {
  const source = parseDate(date);
  const targetMonth = source.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(source.getUTCFullYear(), targetMonth + 1, 0)).getUTCDate();
  return iso(new Date(Date.UTC(source.getUTCFullYear(), targetMonth, Math.min(source.getUTCDate(), lastDay))));
}

function dayAfter(date: string): string {
  return iso(new Date(parseDate(date).getTime() + DAY_MS));
}

function priorPeriod(periodStart: string): { priorPeriodStart: string; priorPeriodEnd: string } {
  const start = parseDate(periodStart);
  return {
    priorPeriodStart: iso(new Date(Date.UTC(start.getUTCFullYear() - 1, start.getUTCMonth(), start.getUTCDate()))),
    priorPeriodEnd: iso(new Date(start.getTime() - DAY_MS)),
  };
}

function splitAmount(total: number, timing: TimingState): number | undefined {
  if (timing === "single" || timing === "absent") return undefined;
  if (timing === "first") return 0;
  if (timing === "second") return total;
  return Math.floor(total / 2);
}

function annualFraction(period: PeriodState): number {
  const dates = periodDates(period);
  return ((parseDate(dates.periodEnd).getTime() - parseDate(dates.periodStart).getTime()) / DAY_MS + 1) / 365;
}

function targetTaxableProfit(s: FilingStructuralSignature): number {
  const divisor = s.associatedCompanies === "positive" ? 2 : 1;
  const fraction = annualFraction(s.period);
  const annual = s.rateBand === "marginal" ? 100_000_00 : s.rateBand === "main" ? 300_000_00 : 20_000_00;
  return Math.round((annual * fraction) / divisor / 100) * 100;
}

function baseInput(s: FilingStructuralSignature): ReturnInput {
  const dates = periodDates(s.period);
  const zero = { total: 0, disallowable: 0 };
  const cost = 400_000_00;
  const aiaTotal = s.aia === "absent" ? 0 : 8_000_00;
  const zeroCarTotal = s.zeroEmissionCar === "absent" ? 0 : 6_000_00;
  const balancing = s.pool.startsWith("balancing");
  const disposalTotal = balancing ? 5_000_00 : 0;
  const poolBf = s.pool === "wda" || s.pool === "both-wda" ? 10_000_00 : 0;
  // special-wda writes down a brought-forward pool; both-wda's special pool
  // is a car over 50g/km bought this period, in a long period in the second
  // part (the special pool's own wda-second: its first return has the main
  // pool alone).
  const specialPoolBf = s.pool === "special-wda" ? 8_000_00 : 0;
  const specialCarTotal = s.pool === "both-wda" ? 8_000_00 : 0;
  const specialDisposalTotal = s.pool === "special-balancing" ? 3_000_00 : 0;
  const specialPool = specialPoolBf > 0 || specialCarTotal > 0 || specialDisposalTotal > 0;
  const mainPoolCarTotal = s.pool === "wda-second" ? 10_000_00 : 0;
  const broughtInTotal = s.pool === "wda-second" ? 2_000_00 : 0;
  const aiaSecond = splitAmount(aiaTotal, s.aia);
  // special-wda's equipment includes fixtures (D6): their AIA moves from
  // box 705 to 695, and box 770 appears, where equipment was bought.
  const fixturesTotal = s.pool === "special-wda" ? Math.min(2_000_00, aiaTotal) : 0;
  const zeroCarSecond = splitAmount(zeroCarTotal, s.zeroEmissionCar);
  const disposalSecond = balancing && s.pool !== "balancing-single"
    ? splitAmount(disposalTotal, s.pool.replace("balancing-", "") as TimingState)
    : undefined;

  const input: ReturnInput = keptInput({
    schemaVersion: 2,
    ...answeredSupportedScope(),
    company: {
      status: "ordinary",
      legalForm: "shares",
      name: "Structural Corpus Ltd",
      registrationNumber: "12345678",
      utr: "1234567890",
      ...dates,
      associatedCompanies: s.associatedCompanies === "positive" ? 1 : 0,
      directorName: "Jane Doe",
      accountsApprovedOn: approvedAfter(dates.periodEnd),
      averageEmployees: 1,
      principalActivity: "Software development",
      ...(s.trade === "dormant" ? { dormant: true as const } : {}),
      ...(s.trade === "casc" ? { casc: true as const } : {}),
    },
    // Every CT600E box filled, so each element is emitted (D24).
    ...(s.trade === "casc"
      ? {
          casc: {
            income: { trading: 30_000_00, investment: 100_00, property: 2_000_00, giftAid: 500_00, otherSources: 5_000_00 },
            expenditure: { trading: 4_000_00, property: 300_00, generalAdmin: 3_000_00, other: 2_000_00 },
            assets: { tangibleDisposals: 1_000_00, tangibleAddedOrHeld: 2_000_00 },
            confirmedAllExempt: true as const,
          },
        }
      : {}),
    income: { turnover: 0, otherIncome: 0 },
    ...(s.property === "incidental"
      ? { property: { grossReceipts: PROPERTY_RECEIPTS, expenses: PROPERTY_EXPENSES, confirmedIncidental: true as const } }
      : {}),
    expenses: {
      costOfSales: { total: cost, disallowable: 0 },
      staffCosts: { ...zero },
      premisesCosts: { ...zero },
      repairsAndMaintenance: { ...zero },
      generalAdmin: { ...zero },
      motorAndTravel: { ...zero },
      advertising: { ...zero },
      legalAndProfessional: { ...zero },
      bankChargesAndInterest: { ...zero },
      depreciationAndDisposalLosses: 0,
      otherExpenses: { ...zero },
    },
    capitalAllowances: {
      mainPoolBroughtForward: poolBf,
      additionsQualifyingForAIA: aiaTotal,
      ...(aiaSecond !== undefined ? { additionsInSecondPeriod: aiaSecond } : {}),
      ...(specialPool
        ? {
            fixturesInAdditions: fixturesTotal,
            ...(isLongPeriodState(s.period) ? { fixturesInSecondPeriod: Math.min(fixturesTotal, aiaSecond ?? 0) } : {}),
          }
        : {}),
      zeroEmissionCarAdditions: zeroCarTotal,
      ...(zeroCarSecond !== undefined
        ? { zeroEmissionCarsInSecondPeriod: zeroCarSecond }
        : {}),
      // wda-second's £10,000 second-part main-pool addition is £8,000 of car
      // and £2,000 of equipment brought in (D28). Both join the main pool with
      // no AIA and fill the same boxes; keeping the sum at £10,000 keeps every
      // allowance, and so every box's sign, as the car alone gave. A larger
      // sum is not the same structure: the extra allowance turns the second
      // return's taxable profit and tax from positive to zero.
      carAdditionsToMainPool: mainPoolCarTotal - broughtInTotal,
      ...(s.pool === "wda-second"
        ? {
            carAdditionsToMainPoolInSecondPeriod: mainPoolCarTotal - broughtInTotal,
            equipmentBroughtIn: broughtInTotal,
            equipmentBroughtInSecondPeriod: broughtInTotal,
          }
        : {}),
      disposalProceeds: disposalTotal,
      ...(disposalSecond !== undefined
        ? { disposalsInSecondPeriod: disposalSecond }
        : {}),
      ...(specialPool
        ? {
            specialPoolBroughtForward: specialPoolBf,
            carAdditionsToSpecialPool: specialCarTotal,
            ...(isLongPeriodState(s.period) && specialCarTotal > 0
              ? { carAdditionsToSpecialPoolInSecondPeriod: specialCarTotal }
              : {}),
            specialPoolDisposalProceeds: specialDisposalTotal,
            // A disposal in each part of a long period: a charge in each return.
            ...(isLongPeriodState(s.period) && specialDisposalTotal > 0
              ? { specialPoolDisposalsInSecondPeriod: specialDisposalTotal / 2 }
              : {}),
          }
        : {}),
    },
    losses: { broughtForward: 0 },
    balanceSheet: {
      current: {
        fixedAssets: 10_000_00,
        stocks: 0,
        debtors: 10_000_00,
        cashAtBankAndInHand: 100_000_00,
        creditorsDueWithinOneYear: 0,
        creditorsDueAfterOneYear: 0,
        calledUpShareCapital: 100,
        profitAndLossReserve: 119_999_00,
      },
    },
  });

  const donationRelief = s.donationRelief === "partial" ? 1_000_00 : 0;
  if (PROFITS_BEFORE_DONATIONS.has(s.profitPath)) {
    const target = targetTaxableProfit(s) + donationRelief;
    if (s.profitPath === "profit-mixed-income") {
      input.income.otherIncome = 1_000_00;
    } else if (s.profitPath === "profit-brought-forward-against-trade") {
      input.losses.broughtForward = 1_000_00;
    } else if (s.profitPath === "profit-brought-forward-against-other-income") {
      input.income.otherIncome = target + 1_000_00;
      input.losses.broughtForward = 1_000_00;
    } else if (s.profitPath === "profit-brought-forward-against-trade-and-other-income") {
      input.income.otherIncome = target + 1_000_00;
      input.losses.broughtForward = 3_000_00;
    } else if (s.profitPath === "loss-unclaimed-with-other-income") {
      input.income.otherIncome = target;
    } else if (s.profitPath === "loss-same-period-partial") {
      input.income.otherIncome = target + 20_000_00;
      input.losses.claimAgainstSamePeriod = true;
    }
  } else if (s.profitPath === "loss-same-period" || s.profitPath === "loss-carry-back") {
    input.income.otherIncome = 5_000_00;
    if (s.profitPath === "loss-same-period") input.losses.claimAgainstSamePeriod = true;
    if (s.profitPath === "loss-carry-back") {
      const prior = priorPeriod(input.company.periodStart);
      input.losses.carryBack = {
        ...prior,
        priorTaxableProfits: 30_000_00,
      };
    }
  } else if (s.profitPath.startsWith("loss-carry-back")) {
    const prior = priorPeriod(input.company.periodStart);
    const priorTaxableProfits = s.profitPath === "loss-carry-back-prior-smaller"
      ? 10_000_00
      : s.profitPath === "loss-carry-back-prior-equal"
        ? 20_000_00
        : s.profitPath === "loss-carry-back-no-relief"
          ? 0
          : 30_000_00;
    input.losses.carryBack = {
      ...prior,
      priorTaxableProfits,
    };
  }
  if (s.repaymentBank === "present") {
    input.repayment = {
      bankName: "Example Bank",
      sortCode: "123456",
      accountNumber: "12345678",
      accountName: "Structural Corpus Ltd",
    };
  }

  addLoans(input, s.loans, s.loansBeforeEnd);
  addAvoidanceSchemes(input, s.avoidanceSchemes);

  // Capital allowances do not depend on turnover.  Measure them once, then
  // choose turnover to place the trading result in the requested structural
  // class.  Long-period timing can make the two parts differ; the combined
  // observed structure records that rather than hiding it.
  const preliminary = computationFor(input);
  let desiredTradingResult: number;
  if (PROFITS_BEFORE_DONATIONS.has(s.profitPath)) {
    const target = targetTaxableProfit(s) + donationRelief;
    if (s.profitPath === "profit-brought-forward-against-trade-and-other-income") {
      desiredTradingResult = 2_000_00;
    } else if (s.profitPath === "profit-brought-forward-against-other-income") {
      desiredTradingResult = 0;
    } else if (s.profitPath === "loss-unclaimed-with-other-income") {
      desiredTradingResult = -20_000_00;
    } else if (s.profitPath === "loss-same-period-partial") {
      desiredTradingResult = -20_000_00;
    } else {
      // Property profit is taxed like other income, so the trade makes that much less.
      desiredTradingResult = target + input.losses.broughtForward - input.income.otherIncome
        - (s.property === "incidental" ? PROPERTY_PROFIT : 0);
    }
  } else if (s.profitPath === "nil") {
    desiredTradingResult = 0;
  } else {
    desiredTradingResult = -20_000_00;
  }
  if (s.turnover === "zero") {
    input.income.turnover = 0;
    input.expenses.costOfSales.total = -desiredTradingResult - preliminary.totalCapitalAllowances;
  } else {
    input.income.turnover = cost + preliminary.totalCapitalAllowances + desiredTradingResult;
  }
  applyDonations(input, s);
  finalizeBalanceSheet(input);
  return input;
}

function addAvoidanceSchemes(input: ReturnInput, state: AvoidanceSchemeState): void {
  const count = state === "one" ? 1 : state === "many" ? 2 : state === "maximum" ? 10 : 0;
  if (count === 0) return;
  input.avoidanceSchemes = Array.from({ length: count }, (_, index) => ({
    referenceNumber: String(index + 1).padStart(8, "0"),
    accountingPeriodEnd: input.company.periodEnd,
  }));
}

function applyDonations(input: ReturnInput, s: FilingStructuralSignature): void {
  if (s.donationRelief === "absent") return;
  // A donation is within the accounts' expenses (D30 as amended 2026-12-08),
  // under Other expenses here; a re-anchor first takes out the one it replaces.
  const don = input.donations;
  const previous = don ? don.charitable + don.grassrootsBody + don.grassrootsDirect : 0;

  let first = 0;
  let second = 0;
  if (s.donationRelief === "partial") {
    const total = 1_000_00;
    const secondShare = splitAmount(total, s.donations);
    second = secondShare ?? 0;
    first = total - second;
  } else if (isLongPeriodState(s.period)) {
    const parts = computeLongPeriod(input).parts;
    if (s.donations === "first" || s.donations === "both") {
      first = parts[0].computation.profitsBeforeDonations;
    }
    if (s.donations === "second" || s.donations === "both") {
      second = parts[1].computation.profitsBeforeDonations;
    }
  } else {
    first = compute(input).profitsBeforeDonations;
  }

  input.donations = {
    charitable: first + second,
    grassrootsBody: 0,
    grassrootsDirect: 0,
    ...(isLongPeriodState(s.period) ? { charitableInSecondPeriod: second } : {}),
  };
  input.expenses.otherExpenses.total += first + second - previous;
}

function addLoans(input: ReturnInput, state: LoanState, beforeEnd: LoansBeforeEndState): void {
  if (state === "absent") return;
  if (state === "earlier-only") {
    input.participatorLoans = {
      repaidBeforePeriodEnd: beforeEnd === "yes",
      confirmedNoPart3Claim: true,
      loans: [],
      repayments: [],
      outstandingFromEarlierPeriods: 2_000_00,
    };
    return;
  }
  const many = state === "current-many" || state === "mixed-relief" || state === "mixed-relief-full";
  const loans = many
    ? [{ name: "Jane Doe", amount: 10_000_00 }, { name: "John Doe", amount: 5_000_00 }]
    : state === "current-many-same-name"
      ? [{ name: "Jane Doe", amount: 10_000_00 }, { name: "Jane Doe", amount: 5_000_00 }]
    : [{ name: "Jane Doe", amount: 10_000_00 }];
  const repayments = [] as NonNullable<ReturnInput["participatorLoans"]>["repayments"];
  const inside = addMonthsClamped(input.company.periodEnd, 6);
  const releaseInside = addMonthsClamped(input.company.periodEnd, 5);
  const outside = dayAfter(addMonthsClamped(input.company.periodEnd, 9));
  if (state === "repaid-within-window" || state === "mixed-relief") {
    repayments.push({ name: "Jane Doe", amount: 2_000_00, date: inside });
  }
  if (state === "repaid-within-window-full") {
    repayments.push({ name: "Jane Doe", amount: 10_000_00, date: inside });
  }
  if (state === "repaid-within-window-aggregated") {
    repayments.push(
      { name: "Jane Doe", amount: 1_000_00, date: addMonthsClamped(input.company.periodEnd, 5) },
      { name: "Jane Doe", amount: 2_000_00, date: inside },
    );
  }
  if (state === "repaid-outside-window") {
    repayments.push({ name: "Jane Doe", amount: 2_000_00, date: outside });
  }
  if (state === "released-within-window" || state === "mixed-relief") {
    repayments.push({ name: many ? "John Doe" : "Jane Doe", amount: 1_000_00, date: releaseInside, releasedOrWrittenOff: true });
  }
  if (state === "released-within-window-full") {
    repayments.push({ name: "Jane Doe", amount: 10_000_00, date: releaseInside, releasedOrWrittenOff: true });
  }
  if (state === "mixed-relief-full") {
    repayments.push(
      { name: "Jane Doe", amount: 10_000_00, date: inside },
      { name: "John Doe", amount: 5_000_00, date: releaseInside, releasedOrWrittenOff: true },
    );
  }
  if (state === "released-within-window-many") {
    repayments.push(
      { name: "Jane Doe", amount: 1_000_00, date: addMonthsClamped(input.company.periodEnd, 4), releasedOrWrittenOff: true },
      { name: "Jane Doe", amount: 2_000_00, date: releaseInside, releasedOrWrittenOff: true },
    );
  }
  input.participatorLoans = {
    repaidBeforePeriodEnd: beforeEnd === "yes",
    confirmedNoPart3Claim: true,
    loans,
    repayments,
    ...(state === "current-and-earlier" ? { outstandingFromEarlierPeriods: 2_000_00 } : {}),
  };
}

function computationFor(input: ReturnInput): Computation {
  return isLongPeriod(input) ? computeLongPeriod(input).combined : compute(input);
}

/** Re-balance an input after its figures were moved: tax into creditors, the reserve to whatever balances. */
export function balanceInput(input: ReturnInput): void {
  finalizeBalanceSheet(input);
}

function finalizeBalanceSheet(input: ReturnInput): void {
  const comp = computationFor(input);
  const current = input.balanceSheet.current;
  const loans = comp.participatorLoans?.totalOutstanding ?? 0;
  current.debtors = Math.max(10_000_00, loans);
  current.creditorsDueWithinOneYear = comp.totalTaxPayable;
  const assets = (current.calledUpShareCapitalNotPaid ?? 0) + current.fixedAssets + current.debtors + current.cashAtBankAndInHand;
  const netAssets = assets - current.creditorsDueWithinOneYear - current.creditorsDueAfterOneYear;
  current.profitAndLossReserve = netAssets - current.calledUpShareCapital;
}

/** Materialize one exact concrete input for a structural signature. */
export function materializeFilingCase(
  structural: FilingStructuralCase | FilingStructuralSignature,
  profile: FilingValueProfile = { pence: 0 },
): ReturnInput {
  const signature = "signature" in structural ? structural.signature : structural;
  const input = baseInput(signature);
  const neutralDelta = (profile.neutralDeltaPounds ?? 0) * 100 + profile.pence;
  // A dormant company has no figures: a penny of turnover alongside the tick
  // is the contradiction D15 refuses. The profiles have nothing to move there
  // and leave it at zero.
  if (neutralDelta !== 0 && signature.trade !== "dormant") {
    // Equal movement on turnover and an allowable expense preserves every
    // computed profit/relief branch while exercising the requested pence.
    input.income.turnover += neutralDelta;
    input.expenses.costOfSales.total += neutralDelta;
  }
  // Long-period splitting rounds each apportioned flow independently. A
  // neutral whole-period pence movement can therefore move one penny between
  // the two CT accounting periods. Re-anchor an exact-donation witness after
  // that movement so it remains in the declared zero-after-donation cell.
  if (signature.donationRelief === "exact") applyDonations(input, signature);
  if (profile.repaymentWindow === "last-day" && input.participatorLoans) {
    const limit = addMonthsClamped(input.company.periodEnd, 9);
    for (const repayment of input.participatorLoans.repayments) {
      if (!repayment.releasedOrWrittenOff && signature.loans !== "repaid-outside-window") {
        repayment.date = limit;
      }
    }
  }
  finalizeBalanceSheet(input);
  const errors = validate(input).filter((finding) => finding.severity === "error");
  if (errors.length) {
    throw new Error(`${structuralCaseId(signature)} did not materialize: ${errors.map((error) => error.message).join(" ")}`);
  }
  return input;
}

/** The materialised input before validation, for diagnosing a case that will not materialize. */
export function materializeUnchecked(signature: FilingStructuralSignature): ReturnInput {
  return baseInput(signature);
}

export const PROFITS_BEFORE_DONATIONS = new Set<ProfitPath>([
  "loss-unclaimed-with-other-income",
  "loss-same-period-partial",
  "profit-trade-only",
  "profit-mixed-income",
  "profit-brought-forward-against-trade",
  "profit-brought-forward-against-other-income",
  "profit-brought-forward-against-trade-and-other-income",
]);

export function isLongPeriodState(period: PeriodState): boolean {
  return period.startsWith("long-");
}
