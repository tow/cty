/**
 * The tax engine (plan §3.1). Pure function (inputs) → (computation), every
 * intermediate figure exposed so the computations document and the CT600
 * boxes derive from one source of truth. Integer pence throughout; rounding
 * happens only where noted. Whole-pound box rounding is the renderer's job.
 */

import { FIGURES } from "./statutoryFigures.ts";
import { isCasc } from "./casc.ts";
import type { Pence, ReturnInput, ExpensesInput, DonationsInput } from "../model/types.ts";
import { fyParams } from "./financialYears.ts";
import { daysInclusive, fySlices, yearFraction, type FYSlice } from "./dates.ts";
import {
  computeParticipatorLoans,
  hasParticipatorLoans,
  type ParticipatorLoansComputation,
} from "./participatorLoans.ts";

export interface FYTaxPart {
  fy: number;
  days: number;
  /** Taxable total profits apportioned to this FY */
  profits: Pence;
  /** Lower/upper limits prorated for this slice and divided for associates */
  proratedLowerLimit: Pence;
  proratedUpperLimit: Pence;
  rateApplied: number;
  taxBeforeMarginalRelief: Pence;
  marginalRelief: Pence;
  tax: Pence;
}

/**
 * Grassroots sport relief on DIRECT payments (not via a qualifying sport
 * governing body) is capped at £2,500 a year, proportionately reduced for a
 * short period (s217A(9) CTA 2010). Payments to a governing body are uncapped.
 */
export const GRASSROOTS_DIRECT_CAP = FIGURES.grassrootsDirectCap;

/** Whole-pound (but pence-denominated) CT600 box values; see Computation. */
export interface WholePoundBoxes {
  /** Box 155 */
  tradingProfit: Pence;
  /** Box 160 */
  lossesUsedAgainstTrading: Pence;
  /** Box 165 = 155 − 160 */
  netTradingProfits: Pence;
  /** Box 170 */
  nonTradingLoanProfits: Pence;
  /** Box 190 */
  propertyBusinessIncome: Pence;
  /** Boxes 170 + 190; retained as the engine's aggregate relief stream. */
  nonTradingProfits: Pence;
  /** Box 235 = 165 + 170 + 190 */
  profitsBeforeOtherDeductions: Pence;
  /** Box 275 */
  lossSetAgainstSamePeriod: Pence;
  /** Box 285 */
  lossesUsedAgainstOtherProfits: Pence;
  /** Box 295 = 275 + 285 */
  deductionsTotal: Pence;
  /** Box 300 = 235 − 295 */
  profitsBeforeDonations: Pence;
  /** Box 305 */
  qualifyingDonationsUsed: Pence;
  /** Box 315 = 300 − 305 — the figure the tax is computed on */
  taxableTotalProfits: Pence;
}

/** Round down to a whole number of pounds, staying in pence. */
const floorToPounds = (p: Pence): Pence => Math.floor(p / 100) * 100;

export interface Computation {
  periodDays: number;

  // Profit and loss per accounts (before tax)
  turnover: Pence;
  otherIncome: Pence;
  propertyReceipts: Pence;
  propertyExpenses: Pence;
  propertyBusinessProfit: Pence;
  totalExpenses: Pence;
  profitPerAccountsBeforeTax: Pence;

  // Adjustments
  depreciationAddedBack: Pence;
  otherDisallowables: Pence;
  /** Donations expensed in the accounts, added back in full (not a trading deduction) */
  donationsAddedBack: Pence;
  totalAddBacks: Pence;
  nonTradeIncomeDeducted: Pence;
  tradingProfitBeforeCapitalAllowances: Pence;

  // Capital allowances
  aiaClaimed: Pence;
  /** Of aiaClaimed, the part on fixtures: special-rate expenditure, in box 695 (D6) */
  aiaOnFixtures: Pence;
  /** 100% first-year allowance on new, unused zero-emission cars */
  zeroEmissionCarFyaClaimed: Pence;
  mainPoolAfterAdditionsAndDisposals: Pence;
  balancingCharge: Pence;
  wdaClaimed: Pence;
  /** The main-pool WDA rate actually applied, weighted across FY slices */
  mainPoolWdaRate: number;
  totalCapitalAllowances: Pence;
  mainPoolCarriedForward: Pence;
  /** Special rate pool (cars over 50g/km, D6): after additions and disposals, floored at 0 */
  specialPoolAfterAdditionsAndDisposals: Pence;
  specialPoolBalancingCharge: Pence;
  specialPoolWdaClaimed: Pence;
  specialPoolWdaRate: number;
  specialPoolCarriedForward: Pence;

  // Result of the trade
  tradingProfit: Pence;
  /** Loss arising this period (0 if profitable) */
  tradingLossArising: Pence;

  // Loss relief
  lossesBroughtForward: Pence;
  /** Brought-forward losses set against trading profits (CT600 box 160) */
  lossesUsedAgainstTrading: Pence;
  /** Brought-forward losses set against other profits (CT600 box 285) */
  lossesUsedAgainstOtherProfits: Pence;
  /** Total brought-forward losses used this period */
  lossesUsed: Pence;
  /** s37(3)(a): this period's loss set against this period's other profits (box 275) */
  lossSetAgainstSamePeriod: Pence;
  /** s37(3)(b): this period's loss carried back to the previous period */
  lossCarriedBack: Pence;
  /**
   * Estimated CT repayment the carry-back produces for the earlier period,
   * recomputed from that period's rates. An estimate: HMRC recalculates the
   * earlier period authoritatively. Absent when no carry-back is claimed or
   * the earlier period predates the supported rate tables.
   */
  carryBackRepaymentEstimate?: Pence;
  lossesCarriedForward: Pence;

  // Chargeable profits
  nonTradingProfits: Pence;
  /** Total profits after loss reliefs, before donations (CT600 box 300) */
  profitsBeforeDonations: Pence;

  // Qualifying donations (deducted from total profits, after losses)
  donationsPaid: Pence;
  /** Direct grassroots payments within the £2,500 (prorated) cap */
  grassrootsDirectAllowed: Pence;
  /** Donations eligible for relief (charitable + body + capped direct) */
  qualifyingDonationsEligible: Pence;
  /** Relief actually given — never more than the remaining profits (box 305) */
  qualifyingDonationsUsed: Pence;
  /** Paid but relieving nothing: over the cap, or beyond remaining profits */
  donationsUnrelieved: Pence;

  taxableTotalProfits: Pence;

  /**
   * The CT600's whole-pound view of the chain above. HMRC's business rules
   * demand exact arithmetic between boxes — box 165 = 155 − 160, box 315 =
   * 300 − 305, and so on — but rounding each box down independently breaks
   * that as soon as figures carry pence, because floor(a − b) is not
   * floor(a) − floor(b). So the leaves are rounded down once here and every
   * total is derived from the rounded leaves. The tax is computed from this
   * taxableTotalProfits, so the boxes and the tax cannot drift apart.
   *
   * Still in pence, but every value is a whole number of pounds.
   */
  wholePounds: WholePoundBoxes;

  // Tax
  fyParts: FYTaxPart[];
  totalMarginalRelief: Pence;
  corporationTaxDue: Pence;

  // Loans to participators (CT600A); absent when there are none
  participatorLoans?: ParticipatorLoansComputation;
  /** s455 tax payable with this return (CT600 box 480; 0 without a CT600A) */
  s455TaxPayable: Pence;
  /** Corporation tax plus s455 — CT600 boxes 510 and 525 */
  totalTaxPayable: Pence;

  // Accounts P&L completion
  profitAfterTax: Pence;
}

/** The part of a car's lease or hire payments disallowed for a car over 50g/km (CTA 2009 s56; short hires excepted, s58A; D30). */
export const CAR_HIRE_DISALLOWED_FRACTION = FIGURES.carHireDisallowedFraction;

/**
 * What a line totalling the donations is called: the form's own label when
 * the charity line is the only one used, and both kinds named otherwise.
 */
export function donationsName(don: DonationsInput | undefined): string {
  const sport = (don?.grassrootsBody ?? 0) + (don?.grassrootsDirect ?? 0);
  return (don?.charitable ?? 0) > 0 && sport === 0
    ? "donations to charities and CASCs"
    : "donations and grassroots sport payments";
}

/** The add-back for leased or hired cars over 50g/km, in pence (D30). */
export function carHireAddBack(e: ExpensesInput): Pence {
  return Math.round((e.motorAndTravel.highEmissionCarHire ?? 0) * CAR_HIRE_DISALLOWED_FRACTION);
}

/** A row's disallowable part: the owner's column, and for motor and travel the car-hire add-back. */
export function disallowableOf(e: ExpensesInput, key: Exclude<keyof ExpensesInput, "depreciationAndDisposalLosses" | "notAllowable">): Pence {
  return e[key].disallowable + (key === "motorAndTravel" ? carHireAddBack(e) : 0);
}

/** The list of costs that can't be claimed, under the grid (D30 as amended 2026-12-07); the car hire is the seventh. */
export const NOT_ALLOWABLE_KEYS = ["entertaining", "finesAndPenalties", "buildingOrLandFees", "unpaidPay", "other"] as const;

/** The list's figures, added back in full. */
export function notAllowableTotal(e: ExpensesInput): Pence {
  return NOT_ALLOWABLE_KEYS.reduce((sum, key) => sum + (e.notAllowable?.[key] ?? 0), 0);
}

function sumExpenses(e: ExpensesInput): { total: Pence; disallowable: Pence } {
  const entries = [
    e.costOfSales,
    e.staffCosts,
    e.premisesCosts,
    e.repairsAndMaintenance,
    e.generalAdmin,
    e.motorAndTravel,
    e.advertising,
    e.legalAndProfessional,
    e.bankChargesAndInterest,
    e.otherExpenses,
  ];
  let total = 0;
  let disallowable = 0;
  for (const entry of entries) {
    total += entry.total;
    disallowable += entry.disallowable;
  }
  return { total: total + e.depreciationAndDisposalLosses, disallowable: disallowable + carHireAddBack(e) + notAllowableTotal(e) };
}

/**
 * Corporation tax on whole-pound taxable profits for a period, per financial
 * year. Extracted so a carry-back claim can re-price the earlier period with
 * that period's own parameters. Tax is computed on whole-pound amounts (the
 * CT600 boxes are whole pounds, and HMRC's calculator works from box
 * values), time-apportioned to each FY slice; each FY's limits are prorated
 * by slice length and divided by (1 + associated companies). With no
 * distributions received, augmented profits equal taxable profits.
 */
export function taxOnProfits(
  periodStart: string,
  periodEnd: string,
  taxableTotalProfits: Pence,
  associatedCompanies: number,
): { fyParts: FYTaxPart[]; totalMarginalRelief: Pence; corporationTaxDue: Pence } {
  const periodDays = daysInclusive(periodStart, periodEnd);
  const apFraction = yearFraction(periodStart, periodEnd);
  const slices = fySlices(periodStart, periodEnd);
  // Already whole pounds when it comes from wholePounds.taxableTotalProfits;
  // floored anyway so a carry-back's re-pricing of an earlier period behaves
  // identically.
  const ttpForTax = Math.floor(taxableTotalProfits / 100) * 100;
  const divisor = 1 + associatedCompanies;
  const fyParts: FYTaxPart[] = [];
  let apportioned = 0;
  for (let i = 0; i < slices.length; i++) {
    const s = slices[i]!;
    const p = fyParams(s.fy);
    // HMRC's rule F032.4 fixes box 335 at round(315 × days-to-the-end-of-FY1
    // ÷ days-in-period) — round to nearest, NOT down: flooring here is a
    // pound out roughly half the time, and rejects the return. The final
    // slice takes the remainder, which is what the companion rule
    // ("315 = sum of 335 plus sum of 385") asks for.
    // Multiply before dividing, matching the rule's own evaluation order
    // (XPath's `round(CP * days div total)` is left-associative). Computing
    // the day fraction first is the same sum in exact arithmetic but a
    // different one in floating point, and the two disagree on which side
    // of x.5 a borderline case falls.
    const profits =
      i === slices.length - 1
        ? ttpForTax - apportioned
        : Math.round(((ttpForTax / 100) * s.days) / periodDays) * 100;
    apportioned += profits;

    const sliceShare = s.days / periodDays;
    const proratedLowerLimit = Math.round((p.lowerLimit * apFraction * sliceShare) / divisor);
    const proratedUpperLimit = Math.round((p.upperLimit * apFraction * sliceShare) / divisor);

    let rateApplied: number;
    let marginalRelief = 0;
    if (ttpForTax === 0) {
      // Nil profits still need an applicable rate in box 340: HMRC's rule
      // 9200 rejects a 0.00 rate for an ordinary company. Nil is chargeable
      // at the small profits rate, and 19% of nothing is still nothing.
      rateApplied = p.smallProfitsRate;
    } else if (profits <= proratedLowerLimit) {
      rateApplied = p.smallProfitsRate;
    } else {
      rateApplied = p.mainRate;
      if (profits <= proratedUpperLimit) {
        // 3/200 × (U − A) × N/A; N = A with no exempt distributions.
        marginalRelief = Math.round(p.marginalReliefFraction * (proratedUpperLimit - profits));
      }
    }
    const taxBeforeMarginalRelief = Math.round(profits * rateApplied);
    fyParts.push({
      fy: s.fy,
      days: s.days,
      profits,
      proratedLowerLimit,
      proratedUpperLimit,
      rateApplied,
      taxBeforeMarginalRelief,
      marginalRelief,
      tax: taxBeforeMarginalRelief - marginalRelief,
    });
  }
  return {
    fyParts,
    totalMarginalRelief: fyParts.reduce((a, f) => a + f.marginalRelief, 0),
    corporationTaxDue: fyParts.reduce((a, f) => a + f.tax, 0),
  };
}

/**
 * The main-pool writing-down rate for one chargeable period (s56(1) CAA 2001).
 * A period straddling a change of rate takes a single hybrid rate (Finance
 * Act 2026 s28(3)-(6), GOV.UK "Calculate your hybrid rate of writing down
 * allowance"): each rate weighted by the period's days before and from the
 * change, rounded UP to two decimal places of a percent. The whole pool is
 * written down at that one rate; any short-period reduction applies after.
 * A change always falls on 1 April, so the FY slices are the split.
 * Computed in hundredths of a percent so the rounding is exact.
 */
export function mainPoolWdaRateFor(slices: readonly FYSlice[], periodDays: number): number {
  return hybridRate(slices, periodDays, (p) => p.mainPoolWdaRate);
}

/** The special rate pool's 6% (s104D CAA 2001), by the same rule should it ever change. */
export function specialPoolWdaRateFor(slices: readonly FYSlice[], periodDays: number): number {
  return hybridRate(slices, periodDays, (p) => p.specialPoolWdaRate);
}

function hybridRate(
  slices: readonly FYSlice[],
  periodDays: number,
  rate: (p: ReturnType<typeof fyParams>) => number,
): number {
  const weighted = slices.reduce(
    (acc, s) => acc + Math.round(rate(fyParams(s.fy)) * 10_000) * s.days,
    0,
  );
  return Math.ceil(weighted / periodDays) / 10_000;
}

/** The accounts' profit before tax: every income less every expense. It needs no period, so the form shows it from the first figure. */
export function profitBeforeTax(input: ReturnInput): Pence {
  const { turnover, otherIncome } = input.income;
  const { grossReceipts = 0, expenses = 0 } = input.property ?? {};
  return turnover + otherIncome + grossReceipts - sumExpenses(input.expenses).total - expenses;
}

/**
 * `donationsInExpenses` is how much of the expense totals is donations, when
 * that differs from the donations relieved: a long period's part holds its
 * day-share of the expenses, donations included, but relieves the donations
 * paid in it (computeLongPeriod).
 */
export function compute(input: ReturnInput, donationsInExpenses?: Pence): Computation {
  const { periodStart, periodEnd, associatedCompanies } = input.company;
  const periodDays = daysInclusive(periodStart, periodEnd);
  // A full 12-month period gets whole-year allowances and limits; a shorter
  // one is proportionately reduced, by days over the days in the 12 months
  // from its start (D27).
  const apFraction = yearFraction(periodStart, periodEnd);

  // --- Profit per accounts ---
  const { total: categoryExpenses, disallowable: otherDisallowables } = sumExpenses(input.expenses);
  const don = input.donations;
  const donationsPaid = don ? don.charitable + don.grassrootsBody + don.grassrootsDirect : 0;
  const propertyReceipts = input.property?.grossReceipts ?? 0;
  const propertyExpenses = input.property?.expenses ?? 0;
  const propertyBusinessProfit = propertyReceipts - propertyExpenses;
  // The donations are within the category totals (D30 as amended 2026-12-08).
  const totalExpenses = categoryExpenses + propertyExpenses;
  const turnover = input.income.turnover;
  const otherIncome = input.income.otherIncome;
  const profitPerAccountsBeforeTax = profitBeforeTax(input);

  // --- Adjust to trading result ---
  const depreciationAddedBack = input.expenses.depreciationAndDisposalLosses;
  const donationsAddedBack = donationsInExpenses ?? donationsPaid;
  const totalAddBacks = depreciationAddedBack + otherDisallowables + donationsAddedBack;
  const tradingProfitBeforeCapitalAllowances =
    profitPerAccountsBeforeTax - otherIncome - propertyBusinessProfit + totalAddBacks;

  // --- Capital allowances (main pool only in v1) ---
  const ca = input.capitalAllowances;
  const slices = fySlices(periodStart, periodEnd);
  // AIA cap: annual cap weighted across FY slices (identical under FY2023+
  // params, but computed per-slice so a future cap change lands correctly),
  // then reduced for a short period.
  const aiaCap = Math.round(
    apFraction *
      slices.reduce((acc, s) => acc + fyParams(s.fy).aiaCap * (s.days / periodDays), 0),
  );
  const aiaClaimed = Math.min(ca.additionsQualifyingForAIA, aiaCap);
  // Cars never get the AIA (s38B CAA 2001): a new zero-emission one takes a
  // 100% FYA and skips the pool, any other joins the pool with no FYA.
  const zeroEmissionCarFyaClaimed = ca.zeroEmissionCarAdditions ?? 0;
  // Fixtures are special-rate expenditure inside the AIA additions (D6).
  // The AIA goes to them first, which leaves any excess over the cap in the
  // faster main pool, as a company may choose (s51A allocates nothing).
  const fixtures = ca.fixturesInAdditions ?? 0;
  const aiaOnFixtures = Math.min(fixtures, aiaClaimed);
  const aiaOnMainRate = aiaClaimed - aiaOnFixtures;
  const additionsToPool =
    ca.additionsQualifyingForAIA - fixtures - aiaOnMainRate + (ca.carAdditionsToMainPool ?? 0)
    // Equipment owned before or brought in joins the pool with no AIA (s38B, D28).
    + (ca.equipmentBroughtIn ?? 0);
  const poolBeforeWda = ca.mainPoolBroughtForward + additionsToPool - ca.disposalProceeds;
  const balancingCharge = poolBeforeWda < 0 ? -poolBeforeWda : 0;
  const wdaRate = mainPoolWdaRateFor(slices, periodDays);
  const wdaClaimed =
    poolBeforeWda > 0 ? Math.round(poolBeforeWda * wdaRate * apFraction) : 0;
  const mainPoolCarriedForward = poolBeforeWda > 0 ? poolBeforeWda - wdaClaimed : 0;
  // Cars over 50g/km go to the special rate pool (s104A CAA 2001, D6),
  // written down at 6% with the same short-period reduction; disposal
  // proceeds of those cars come out of it, not the main pool.
  const specialPoolBeforeWda = (ca.specialPoolBroughtForward ?? 0)
    + (ca.carAdditionsToSpecialPool ?? 0) + (fixtures - aiaOnFixtures)
    - (ca.specialPoolDisposalProceeds ?? 0);
  const specialPoolBalancingCharge = specialPoolBeforeWda < 0 ? -specialPoolBeforeWda : 0;
  const specialPoolWdaRate = specialPoolWdaRateFor(slices, periodDays);
  const specialPoolWdaClaimed = specialPoolBeforeWda > 0
    ? Math.round(specialPoolBeforeWda * specialPoolWdaRate * apFraction)
    : 0;
  const specialPoolCarriedForward = specialPoolBeforeWda > 0 ? specialPoolBeforeWda - specialPoolWdaClaimed : 0;
  const totalCapitalAllowances =
    aiaClaimed + zeroEmissionCarFyaClaimed + wdaClaimed - balancingCharge
    + specialPoolWdaClaimed - specialPoolBalancingCharge;

  // --- Trading result ---
  // An exempt CASC (D24) is taxed on nothing: the accounts keep their
  // figures and every profit the CT600 reports is nil.
  const exempt = isCasc(input);
  const tradingResult = exempt ? 0 : tradingProfitBeforeCapitalAllowances - totalCapitalAllowances;
  const tradingProfit = Math.max(0, tradingResult);
  const tradingLossArising = Math.max(0, -tradingResult);

  // --- Loss relief ---
  // Brought-forward trading losses (post-2017 rules: usable against total
  // profits; deductions allowance is far above micro scale). Set against
  // trading profits first (box 160), then other profits (box 285).
  const nonTradingProfits = exempt ? 0 : otherIncome + propertyBusinessProfit;
  const lossesBroughtForward = input.losses.broughtForward;
  const lossesUsedAgainstTrading = Math.min(lossesBroughtForward, tradingProfit);

  // s37(3)(a): this period's loss against this period's other profits —
  // claimed explicitly, or implied by a carry-back claim (the Act requires
  // the same-period claim before any carry-back).
  const currentClaim = !!input.losses.claimAgainstSamePeriod || !!input.losses.carryBack;
  const lossSetAgainstSamePeriod = currentClaim
    ? Math.min(tradingLossArising, nonTradingProfits)
    : 0;

  const lossesUsedAgainstOtherProfits = Math.min(
    lossesBroughtForward - lossesUsedAgainstTrading,
    nonTradingProfits - lossSetAgainstSamePeriod,
  );
  const lossesUsed = lossesUsedAgainstTrading + lossesUsedAgainstOtherProfits;

  // s37(3)(b): carry the remainder back. Relief under s37 is all-or-nothing
  // per period, so the claim is for the maximum the earlier period can bear.
  const cb = input.losses.carryBack;
  const lossRemaining = tradingLossArising - lossSetAgainstSamePeriod;
  const lossCarriedBack = cb ? Math.min(lossRemaining, Math.max(0, cb.priorTaxableProfits)) : 0;
  let carryBackRepaymentEstimate: Pence | undefined;
  if (cb && lossCarriedBack > 0) {
    try {
      // Rates are tabled from FY2023 only, so a prior period starting before
      // 1 April 2023 throws here: the claim still stands, it just gets no
      // estimate rather than a wrong one.
      const before = taxOnProfits(cb.priorPeriodStart, cb.priorPeriodEnd, cb.priorTaxableProfits, associatedCompanies);
      const after = taxOnProfits(cb.priorPeriodStart, cb.priorPeriodEnd, cb.priorTaxableProfits - lossCarriedBack, associatedCompanies);
      carryBackRepaymentEstimate = before.corporationTaxDue - after.corporationTaxDue;
    } catch {
      carryBackRepaymentEstimate = undefined;
    }
  }

  const lossesCarriedForward =
    lossesBroughtForward - lossesUsed + tradingLossArising - lossSetAgainstSamePeriod - lossCarriedBack;

  const profitsBeforeDonations =
    tradingProfit - lossesUsedAgainstTrading + nonTradingProfits - lossSetAgainstSamePeriod - lossesUsedAgainstOtherProfits;

  // --- Qualifying donations (after losses; cannot create or augment a loss) ---
  const grassrootsDirectCap = Math.round(GRASSROOTS_DIRECT_CAP * apFraction);
  const grassrootsDirectAllowed = don ? Math.min(don.grassrootsDirect, grassrootsDirectCap) : 0;
  const qualifyingDonationsEligible = don
    ? don.charitable + don.grassrootsBody + grassrootsDirectAllowed
    : 0;
  const qualifyingDonationsUsed = Math.min(qualifyingDonationsEligible, profitsBeforeDonations);
  const donationsUnrelieved = donationsPaid - qualifyingDonationsUsed;

  const taxableTotalProfits = profitsBeforeDonations - qualifyingDonationsUsed;

  // --- The CT600's whole-pound chain ---
  // Round the leaves down once, then derive every total from the rounded
  // leaves, so each box equals the arithmetic HMRC's rules demand of it.
  // A relief is capped at the rounded profits it is set against. Rounding
  // each leaf down can leave the sum of two incomes (interest and rent) a
  // pound below the rounded loss that relieved their pence total, which
  // would take box 300 negative and the tax with it.
  const wpTradingProfit = floorToPounds(tradingProfit);
  const wpLossesAgainstTrading = Math.min(floorToPounds(lossesUsedAgainstTrading), wpTradingProfit);
  const wpNetTrading = wpTradingProfit - wpLossesAgainstTrading;
  const wpNonTradingLoan = exempt ? 0 : floorToPounds(otherIncome);
  const wpPropertyBusiness = exempt ? 0 : floorToPounds(propertyBusinessProfit);
  const wpNonTrading = wpNonTradingLoan + wpPropertyBusiness;
  const wpProfitsBeforeDeductions = wpNetTrading + wpNonTrading;
  const wpLossSamePeriod = Math.min(floorToPounds(lossSetAgainstSamePeriod), wpProfitsBeforeDeductions);
  const wpLossesOtherProfits = Math.min(
    floorToPounds(lossesUsedAgainstOtherProfits),
    wpProfitsBeforeDeductions - wpLossSamePeriod,
  );
  const wpDeductionsTotal = wpLossSamePeriod + wpLossesOtherProfits;
  const wpProfitsBeforeDonations = wpProfitsBeforeDeductions - wpDeductionsTotal;
  // Relief still cannot exceed the profits it is set against, now that both
  // are whole pounds.
  const wpDonations = Math.min(
    floorToPounds(qualifyingDonationsUsed),
    Math.max(0, wpProfitsBeforeDonations),
  );
  const wholePounds: WholePoundBoxes = {
    tradingProfit: wpTradingProfit,
    lossesUsedAgainstTrading: wpLossesAgainstTrading,
    netTradingProfits: wpNetTrading,
    nonTradingLoanProfits: wpNonTradingLoan,
    propertyBusinessIncome: wpPropertyBusiness,
    nonTradingProfits: wpNonTrading,
    profitsBeforeOtherDeductions: wpProfitsBeforeDeductions,
    lossSetAgainstSamePeriod: wpLossSamePeriod,
    lossesUsedAgainstOtherProfits: wpLossesOtherProfits,
    deductionsTotal: wpDeductionsTotal,
    profitsBeforeDonations: wpProfitsBeforeDonations,
    qualifyingDonationsUsed: wpDonations,
    taxableTotalProfits: wpProfitsBeforeDonations - wpDonations,
  };

  // --- Corporation tax, per financial year ---
  // Computed on the box-315 figure, so the tax can never disagree with the
  // boxes it is derived from.
  const { fyParts, totalMarginalRelief, corporationTaxDue } = taxOnProfits(
    periodStart,
    periodEnd,
    wholePounds.taxableTotalProfits,
    associatedCompanies,
  );

  // --- Loans to participators (CT600A) ---
  const participatorLoans = hasParticipatorLoans(input) && !exempt
    ? computeParticipatorLoans(input.participatorLoans!, periodEnd)
    : undefined;
  const s455TaxPayable = participatorLoans?.taxPayable ?? 0;

  return {
    periodDays,
    turnover,
    otherIncome,
    propertyReceipts,
    propertyExpenses,
    propertyBusinessProfit,
    totalExpenses,
    profitPerAccountsBeforeTax,
    depreciationAddedBack,
    otherDisallowables,
    donationsAddedBack,
    totalAddBacks,
    nonTradeIncomeDeducted: otherIncome + propertyBusinessProfit,
    tradingProfitBeforeCapitalAllowances,
    aiaClaimed,
    aiaOnFixtures,
    zeroEmissionCarFyaClaimed,
    mainPoolAfterAdditionsAndDisposals: Math.max(0, poolBeforeWda),
    balancingCharge,
    wdaClaimed,
    mainPoolWdaRate: wdaRate,
    totalCapitalAllowances,
    mainPoolCarriedForward,
    specialPoolAfterAdditionsAndDisposals: Math.max(0, specialPoolBeforeWda),
    specialPoolBalancingCharge,
    specialPoolWdaClaimed,
    specialPoolWdaRate,
    specialPoolCarriedForward,
    tradingProfit,
    tradingLossArising,
    lossesBroughtForward,
    lossesUsedAgainstTrading,
    lossesUsedAgainstOtherProfits,
    lossesUsed,
    lossSetAgainstSamePeriod,
    lossCarriedBack,
    ...(carryBackRepaymentEstimate !== undefined ? { carryBackRepaymentEstimate } : {}),
    lossesCarriedForward,
    nonTradingProfits,
    profitsBeforeDonations,
    donationsPaid,
    grassrootsDirectAllowed,
    qualifyingDonationsEligible,
    qualifyingDonationsUsed,
    donationsUnrelieved,
    taxableTotalProfits,
    wholePounds,
    fyParts,
    totalMarginalRelief,
    corporationTaxDue,
    ...(participatorLoans ? { participatorLoans } : {}),
    s455TaxPayable,
    totalTaxPayable: corporationTaxDue + s455TaxPayable,
    // The s455 charge is a tax the company owes at the balance sheet date,
    // so it belongs in the accounts' tax line and in creditors — even
    // though it comes back when the loan is repaid. Excluding it would put
    // the derived profit and loss reserve at odds with a correctly prepared
    // balance sheet, and the balancing check would then fail on figures
    // that were right.
    profitAfterTax: profitPerAccountsBeforeTax - corporationTaxDue - s455TaxPayable,
  };
}
