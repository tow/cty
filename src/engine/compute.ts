/**
 * The tax engine (plan §3.1). Pure function (inputs) → (computation), every
 * intermediate figure exposed so the computations document and the CT600
 * boxes derive from one source of truth. Integer pence throughout; rounding
 * happens only where noted. Whole-pound box rounding is the renderer's job.
 */

import type { Pence, ReturnInput, ExpensesInput } from "../model/types.ts";
import { fyParams } from "./financialYears.ts";
import { daysInclusive, fySlices } from "./dates.ts";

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

export interface Computation {
  periodDays: number;

  // Profit and loss per accounts (before tax)
  turnover: Pence;
  otherIncome: Pence;
  totalExpenses: Pence;
  profitPerAccountsBeforeTax: Pence;

  // Adjustments
  depreciationAddedBack: Pence;
  otherDisallowables: Pence;
  totalAddBacks: Pence;
  nonTradeIncomeDeducted: Pence;
  tradingProfitBeforeCapitalAllowances: Pence;

  // Capital allowances
  aiaClaimed: Pence;
  mainPoolAfterAdditionsAndDisposals: Pence;
  balancingCharge: Pence;
  wdaClaimed: Pence;
  totalCapitalAllowances: Pence;
  mainPoolCarriedForward: Pence;

  // Result of the trade
  tradingProfit: Pence;
  /** Loss arising this period (0 if profitable) */
  tradingLossArising: Pence;

  // Loss relief
  lossesBroughtForward: Pence;
  lossesUsed: Pence;
  lossesCarriedForward: Pence;

  // Chargeable profits
  nonTradingProfits: Pence;
  taxableTotalProfits: Pence;

  // Tax
  fyParts: FYTaxPart[];
  totalMarginalRelief: Pence;
  corporationTaxDue: Pence;

  // Accounts P&L completion
  profitAfterTax: Pence;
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
  return { total: total + e.depreciationAndDisposalLosses, disallowable };
}

export function compute(input: ReturnInput): Computation {
  const { periodStart, periodEnd, associatedCompanies } = input.company;
  const periodDays = daysInclusive(periodStart, periodEnd);
  // A full 12-month period (365 or 366 days) gets whole-year allowances and
  // limits; only genuinely short periods are proportionately reduced.
  const apFraction = periodDays >= 365 ? 1 : periodDays / 365;

  // --- Profit per accounts ---
  const { total: totalExpenses, disallowable: otherDisallowables } = sumExpenses(input.expenses);
  const turnover = input.income.turnover;
  const otherIncome = input.income.otherIncome;
  const profitPerAccountsBeforeTax = turnover + otherIncome - totalExpenses;

  // --- Adjust to trading result ---
  const depreciationAddedBack = input.expenses.depreciationAndDisposalLosses;
  const totalAddBacks = depreciationAddedBack + otherDisallowables;
  const tradingProfitBeforeCapitalAllowances =
    profitPerAccountsBeforeTax - otherIncome + totalAddBacks;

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
  const additionsToPool = ca.additionsQualifyingForAIA - aiaClaimed;
  const poolBeforeWda = ca.mainPoolBroughtForward + additionsToPool - ca.disposalProceeds;
  const balancingCharge = poolBeforeWda < 0 ? -poolBeforeWda : 0;
  const wdaRate = fyParams(slices[0]!.fy).mainPoolWdaRate;
  const wdaClaimed =
    poolBeforeWda > 0 ? Math.round(poolBeforeWda * wdaRate * apFraction) : 0;
  const mainPoolCarriedForward = poolBeforeWda > 0 ? poolBeforeWda - wdaClaimed : 0;
  const totalCapitalAllowances = aiaClaimed + wdaClaimed - balancingCharge;

  // --- Trading result ---
  const tradingResult = tradingProfitBeforeCapitalAllowances - totalCapitalAllowances;
  const tradingProfit = Math.max(0, tradingResult);
  const tradingLossArising = Math.max(0, -tradingResult);

  // --- Loss relief (post-2017 rules: carried-forward trading losses may be
  // set against total profits; deductions allowance is far above micro scale) ---
  const nonTradingProfits = otherIncome;
  const profitsBeforeLossRelief = tradingProfit + nonTradingProfits;
  const lossesBroughtForward = input.losses.broughtForward;
  const lossesUsed = Math.min(lossesBroughtForward, profitsBeforeLossRelief);
  const lossesCarriedForward = lossesBroughtForward - lossesUsed + tradingLossArising;

  const taxableTotalProfits = profitsBeforeLossRelief - lossesUsed;

  // --- Corporation tax, per financial year ---
  // Tax is computed on whole-pound amounts (the CT600 boxes are whole pounds,
  // and HMRC's calculator works from box values), time-apportioned to each FY
  // slice; each FY's limits are prorated by slice length and divided by
  // (1 + associated companies). With no distributions received, augmented
  // profits equal taxable profits.
  const ttpForTax = Math.floor(taxableTotalProfits / 100) * 100;
  const divisor = 1 + associatedCompanies;
  const fyParts: FYTaxPart[] = [];
  let apportioned = 0;
  for (let i = 0; i < slices.length; i++) {
    const s = slices[i]!;
    const p = fyParams(s.fy);
    const profits =
      i === slices.length - 1
        ? ttpForTax - apportioned
        : Math.floor((ttpForTax * s.days) / periodDays / 100) * 100;
    apportioned += profits;

    const sliceShare = s.days / periodDays;
    const proratedLowerLimit = Math.round((p.lowerLimit * apFraction * sliceShare) / divisor);
    const proratedUpperLimit = Math.round((p.upperLimit * apFraction * sliceShare) / divisor);

    let rateApplied: number;
    let marginalRelief = 0;
    if (ttpForTax === 0) {
      rateApplied = 0;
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

  const totalMarginalRelief = fyParts.reduce((a, f) => a + f.marginalRelief, 0);
  const corporationTaxDue = fyParts.reduce((a, f) => a + f.tax, 0);

  return {
    periodDays,
    turnover,
    otherIncome,
    totalExpenses,
    profitPerAccountsBeforeTax,
    depreciationAddedBack,
    otherDisallowables,
    totalAddBacks,
    nonTradeIncomeDeducted: otherIncome,
    tradingProfitBeforeCapitalAllowances,
    aiaClaimed,
    mainPoolAfterAdditionsAndDisposals: Math.max(0, poolBeforeWda),
    balancingCharge,
    wdaClaimed,
    totalCapitalAllowances,
    mainPoolCarriedForward,
    tradingProfit,
    tradingLossArising,
    lossesBroughtForward,
    lossesUsed,
    lossesCarriedForward,
    nonTradingProfits,
    taxableTotalProfits,
    fyParts,
    totalMarginalRelief,
    corporationTaxDue,
    profitAfterTax: profitPerAccountsBeforeTax - corporationTaxDue,
  };
}
