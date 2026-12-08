/**
 * Long first accounting period (plan §1 stretch goal): a period of account
 * over 12 months (up to 18) is one set of accounts but TWO Corporation Tax
 * accounting periods — the first exactly 12 months, the second the
 * remainder. Each AP gets its own CT600 and computations.
 *
 * Apportionment follows standard practice:
 * - P&L items (income, expenses, depreciation) are time-apportioned by days,
 *   pence-exact (AP1 rounds, AP2 takes the remainder);
 * - capital allowances are computed separately per AP: additions and
 *   disposals fall in the AP they actually occurred in (user-allocated),
 *   AIA and WDA prorate per AP length inside compute(), and the pool's
 *   written-down value chains AP1 → AP2;
 * - losses brought forward apply in AP1 first; AP1's carry-forward becomes
 *   AP2's brought-forward.
 */

import type { Pence, ReturnInput } from "../model/types.ts";
import { compute, type Computation } from "./compute.ts";
import { daysInclusive, longerThanTwelveMonths, longRange, splitFirstPeriod } from "./dates.ts";

export interface PeriodPart {
  label: string;
  /** Synthetic per-AP input the computation was produced from */
  input: ReturnInput;
  computation: Computation;
}

export interface LongPeriodComputation {
  parts: [PeriodPart, PeriodPart];
  totalCorporationTaxDue: Pence;
  /** Pool and losses leaving the second period, for next year */
  mainPoolCarriedForward: Pence;
  specialPoolCarriedForward: Pence;
  lossesCarriedForward: Pence;
  /**
   * Whole-period view for the (single) accounts document and summary
   * display: flow figures summed across the two APs, opening positions from
   * AP1, closing positions from AP2.
   */
  combined: Computation;
}

function combine(a: Computation, b: Computation): Computation {
  return {
    periodDays: a.periodDays + b.periodDays,
    turnover: a.turnover + b.turnover,
    otherIncome: a.otherIncome + b.otherIncome,
    propertyReceipts: a.propertyReceipts + b.propertyReceipts,
    propertyExpenses: a.propertyExpenses + b.propertyExpenses,
    propertyBusinessProfit: a.propertyBusinessProfit + b.propertyBusinessProfit,
    totalExpenses: a.totalExpenses + b.totalExpenses,
    profitPerAccountsBeforeTax: a.profitPerAccountsBeforeTax + b.profitPerAccountsBeforeTax,
    depreciationAddedBack: a.depreciationAddedBack + b.depreciationAddedBack,
    otherDisallowables: a.otherDisallowables + b.otherDisallowables,
    donationsAddedBack: a.donationsAddedBack + b.donationsAddedBack,
    totalAddBacks: a.totalAddBacks + b.totalAddBacks,
    nonTradeIncomeDeducted: a.nonTradeIncomeDeducted + b.nonTradeIncomeDeducted,
    tradingProfitBeforeCapitalAllowances:
      a.tradingProfitBeforeCapitalAllowances + b.tradingProfitBeforeCapitalAllowances,
    aiaClaimed: a.aiaClaimed + b.aiaClaimed,
    aiaOnFixtures: a.aiaOnFixtures + b.aiaOnFixtures,
    zeroEmissionCarFyaClaimed: a.zeroEmissionCarFyaClaimed + b.zeroEmissionCarFyaClaimed,
    mainPoolAfterAdditionsAndDisposals:
      a.mainPoolAfterAdditionsAndDisposals + b.mainPoolAfterAdditionsAndDisposals,
    balancingCharge: a.balancingCharge + b.balancingCharge,
    wdaClaimed: a.wdaClaimed + b.wdaClaimed,
    // A display figure only: the two APs can sit in different FYs, so the
    // whole-period view shows the day-weighted rate across both.
    mainPoolWdaRate:
      (a.mainPoolWdaRate * a.periodDays + b.mainPoolWdaRate * b.periodDays) /
      (a.periodDays + b.periodDays),
    totalCapitalAllowances: a.totalCapitalAllowances + b.totalCapitalAllowances,
    mainPoolCarriedForward: b.mainPoolCarriedForward,
    specialPoolAfterAdditionsAndDisposals:
      a.specialPoolAfterAdditionsAndDisposals + b.specialPoolAfterAdditionsAndDisposals,
    specialPoolBalancingCharge: a.specialPoolBalancingCharge + b.specialPoolBalancingCharge,
    specialPoolWdaClaimed: a.specialPoolWdaClaimed + b.specialPoolWdaClaimed,
    specialPoolWdaRate:
      (a.specialPoolWdaRate * a.periodDays + b.specialPoolWdaRate * b.periodDays) /
      (a.periodDays + b.periodDays),
    specialPoolCarriedForward: b.specialPoolCarriedForward,
    tradingProfit: a.tradingProfit + b.tradingProfit,
    tradingLossArising: a.tradingLossArising + b.tradingLossArising,
    lossesBroughtForward: a.lossesBroughtForward,
    lossesUsedAgainstTrading: a.lossesUsedAgainstTrading + b.lossesUsedAgainstTrading,
    lossesUsedAgainstOtherProfits:
      a.lossesUsedAgainstOtherProfits + b.lossesUsedAgainstOtherProfits,
    lossesUsed: a.lossesUsed + b.lossesUsed,
    // A same-period claim is applied independently in each CT accounting
    // period. Carry-back is refused for a long period because its prior-period
    // relationship cannot be inferred from one whole-period input.
    lossSetAgainstSamePeriod: a.lossSetAgainstSamePeriod + b.lossSetAgainstSamePeriod,
    lossCarriedBack: a.lossCarriedBack + b.lossCarriedBack,
    lossesCarriedForward: b.lossesCarriedForward,
    nonTradingProfits: a.nonTradingProfits + b.nonTradingProfits,
    profitsBeforeDonations: a.profitsBeforeDonations + b.profitsBeforeDonations,
    donationsPaid: a.donationsPaid + b.donationsPaid,
    grassrootsDirectAllowed: a.grassrootsDirectAllowed + b.grassrootsDirectAllowed,
    qualifyingDonationsEligible:
      a.qualifyingDonationsEligible + b.qualifyingDonationsEligible,
    qualifyingDonationsUsed: a.qualifyingDonationsUsed + b.qualifyingDonationsUsed,
    donationsUnrelieved: a.donationsUnrelieved + b.donationsUnrelieved,
    taxableTotalProfits: a.taxableTotalProfits + b.taxableTotalProfits,
    // Each return carries its own whole-pound boxes; the combined view is
    // for the accounts and the summary display, so summing is right here —
    // no CT600 is ever generated from it.
    wholePounds: {
      tradingProfit: a.wholePounds.tradingProfit + b.wholePounds.tradingProfit,
      lossesUsedAgainstTrading:
        a.wholePounds.lossesUsedAgainstTrading + b.wholePounds.lossesUsedAgainstTrading,
      netTradingProfits: a.wholePounds.netTradingProfits + b.wholePounds.netTradingProfits,
      nonTradingLoanProfits:
        a.wholePounds.nonTradingLoanProfits + b.wholePounds.nonTradingLoanProfits,
      propertyBusinessIncome:
        a.wholePounds.propertyBusinessIncome + b.wholePounds.propertyBusinessIncome,
      nonTradingProfits: a.wholePounds.nonTradingProfits + b.wholePounds.nonTradingProfits,
      profitsBeforeOtherDeductions:
        a.wholePounds.profitsBeforeOtherDeductions + b.wholePounds.profitsBeforeOtherDeductions,
      lossSetAgainstSamePeriod:
        a.wholePounds.lossSetAgainstSamePeriod + b.wholePounds.lossSetAgainstSamePeriod,
      lossesUsedAgainstOtherProfits:
        a.wholePounds.lossesUsedAgainstOtherProfits + b.wholePounds.lossesUsedAgainstOtherProfits,
      deductionsTotal: a.wholePounds.deductionsTotal + b.wholePounds.deductionsTotal,
      profitsBeforeDonations:
        a.wholePounds.profitsBeforeDonations + b.wholePounds.profitsBeforeDonations,
      qualifyingDonationsUsed:
        a.wholePounds.qualifyingDonationsUsed + b.wholePounds.qualifyingDonationsUsed,
      taxableTotalProfits: a.wholePounds.taxableTotalProfits + b.wholePounds.taxableTotalProfits,
    },
    fyParts: [...a.fyParts, ...b.fyParts],
    totalMarginalRelief: a.totalMarginalRelief + b.totalMarginalRelief,
    corporationTaxDue: a.corporationTaxDue + b.corporationTaxDue,
    s455TaxPayable: a.s455TaxPayable + b.s455TaxPayable,
    totalTaxPayable: a.totalTaxPayable + b.totalTaxPayable,
    profitAfterTax: a.profitAfterTax + b.profitAfterTax,
  };
}

export function isLongPeriod(input: ReturnInput): boolean {
  return longerThanTwelveMonths(input.company.periodStart, input.company.periodEnd);
}

export function computeLongPeriod(input: ReturnInput): LongPeriodComputation {
  const { ap1, ap2 } = splitFirstPeriod(input.company.periodStart, input.company.periodEnd);
  const totalDays = daysInclusive(input.company.periodStart, input.company.periodEnd);
  const ap1Days = daysInclusive(ap1.start, ap1.end);
  const f = ap1Days / totalDays;

  // Pence-exact day apportionment: AP1 rounds, AP2 takes the remainder.
  const ap1Share = (v: Pence): Pence => Math.round(v * f);
  const split = (v: Pence): [Pence, Pence] => {
    const a = ap1Share(v);
    return [a, v - a];
  };
  const splitEntry = (e: { total: Pence; disallowable: Pence }, idx: 0 | 1) => ({
    total: split(e.total)[idx],
    disallowable: split(e.disallowable)[idx],
  });

  const ca = input.capitalAllowances;
  const additions2 = ca.additionsInSecondPeriod ?? 0;
  const disposals2 = ca.disposalsInSecondPeriod ?? 0;
  const zeroEmissionCars2 = ca.zeroEmissionCarsInSecondPeriod ?? 0;
  const poolCars2 = ca.carAdditionsToMainPoolInSecondPeriod ?? 0;
  const specialCars2 = ca.carAdditionsToSpecialPoolInSecondPeriod ?? 0;
  const specialDisposals2 = ca.specialPoolDisposalsInSecondPeriod ?? 0;
  const fixtures2 = ca.fixturesInSecondPeriod ?? 0;
  const broughtIn2 = ca.equipmentBroughtInSecondPeriod ?? 0;
  // The special pool's fields stay absent when the input has none, so a
  // part's input is what the same company would have entered for it.
  const specialPool = ca.specialPoolBroughtForward !== undefined
    || ca.carAdditionsToSpecialPool !== undefined || ca.specialPoolDisposalProceeds !== undefined
    || ca.fixturesInAdditions !== undefined;

  // Donations are relieved in the AP they were paid in (like capital
  // allowances): the user allocates the second period's portion.
  const don = input.donations;
  const donationsFor = (idx: 0 | 1) =>
    don
      ? {
          donations: {
            charitable: idx === 0 ? don.charitable - (don.charitableInSecondPeriod ?? 0) : (don.charitableInSecondPeriod ?? 0),
            grassrootsBody: idx === 0 ? don.grassrootsBody - (don.grassrootsBodyInSecondPeriod ?? 0) : (don.grassrootsBodyInSecondPeriod ?? 0),
            grassrootsDirect: idx === 0 ? don.grassrootsDirect - (don.grassrootsDirectInSecondPeriod ?? 0) : (don.grassrootsDirectInSecondPeriod ?? 0),
          },
        }
      : {};

  // Loans to participators and CT600J are refused for long periods
  // (refusals.ts). Strip both here too: callers of this pure splitter must
  // never silently copy one whole-period disclosure into both CT returns.
  const {
    participatorLoans: _strippedLoans,
    avoidanceSchemes: _strippedAvoidanceSchemes,
    ...base
  } = input;
  const partInput = (idx: 0 | 1, dates: { start: string; end: string }): ReturnInput => ({
    ...base,
    ...donationsFor(idx),
    company: { ...input.company, periodStart: dates.start, periodEnd: dates.end },
    income: {
      turnover: split(input.income.turnover)[idx],
      otherIncome: split(input.income.otherIncome)[idx],
    },
    ...(input.property
      ? {
          property: {
            ...input.property,
            grossReceipts: split(input.property.grossReceipts)[idx],
            expenses: split(input.property.expenses)[idx],
          },
        }
      : {}),
    expenses: {
      costOfSales: splitEntry(input.expenses.costOfSales, idx),
      staffCosts: splitEntry(input.expenses.staffCosts, idx),
      premisesCosts: splitEntry(input.expenses.premisesCosts, idx),
      repairsAndMaintenance: splitEntry(input.expenses.repairsAndMaintenance, idx),
      generalAdmin: splitEntry(input.expenses.generalAdmin, idx),
      motorAndTravel: {
        ...splitEntry(input.expenses.motorAndTravel, idx),
        // The car hire within it is apportioned with it (D30).
        ...(input.expenses.motorAndTravel.highEmissionCarHire !== undefined
          ? { highEmissionCarHire: split(input.expenses.motorAndTravel.highEmissionCarHire)[idx] }
          : {}),
      },
      advertising: splitEntry(input.expenses.advertising, idx),
      legalAndProfessional: splitEntry(input.expenses.legalAndProfessional, idx),
      bankChargesAndInterest: splitEntry(input.expenses.bankChargesAndInterest, idx),
      depreciationAndDisposalLosses: split(input.expenses.depreciationAndDisposalLosses)[idx],
      otherExpenses: splitEntry(input.expenses.otherExpenses, idx),
      // The list's figures are apportioned with the expenses they are part of.
      ...(input.expenses.notAllowable
        ? { notAllowable: Object.fromEntries(Object.entries(input.expenses.notAllowable).map(([k, v]) => [k, split(v)[idx]])) }
        : {}),
    },
    capitalAllowances:
      idx === 0
        ? {
            mainPoolBroughtForward: ca.mainPoolBroughtForward,
            additionsQualifyingForAIA: ca.additionsQualifyingForAIA - additions2,
            ...(ca.fixturesInAdditions !== undefined ? { fixturesInAdditions: ca.fixturesInAdditions - fixtures2 } : {}),
            zeroEmissionCarAdditions: (ca.zeroEmissionCarAdditions ?? 0) - zeroEmissionCars2,
            carAdditionsToMainPool: (ca.carAdditionsToMainPool ?? 0) - poolCars2,
            ...(ca.equipmentBroughtIn !== undefined ? { equipmentBroughtIn: ca.equipmentBroughtIn - broughtIn2 } : {}),
            disposalProceeds: ca.disposalProceeds - disposals2,
            ...(specialPool
              ? {
                  specialPoolBroughtForward: ca.specialPoolBroughtForward ?? 0,
                  carAdditionsToSpecialPool: (ca.carAdditionsToSpecialPool ?? 0) - specialCars2,
                  specialPoolDisposalProceeds: (ca.specialPoolDisposalProceeds ?? 0) - specialDisposals2,
                }
              : {}),
          }
        : {
            // Brought-forward pool is patched in below once AP1 is computed.
            mainPoolBroughtForward: 0,
            additionsQualifyingForAIA: additions2,
            ...(ca.fixturesInAdditions !== undefined ? { fixturesInAdditions: fixtures2 } : {}),
            zeroEmissionCarAdditions: zeroEmissionCars2,
            carAdditionsToMainPool: poolCars2,
            ...(ca.equipmentBroughtIn !== undefined ? { equipmentBroughtIn: broughtIn2 } : {}),
            disposalProceeds: disposals2,
            ...(specialPool
              ? {
                  specialPoolBroughtForward: 0,
                  carAdditionsToSpecialPool: specialCars2,
                  specialPoolDisposalProceeds: specialDisposals2,
                }
              : {}),
          },
    losses: {
      broughtForward: idx === 0 ? input.losses.broughtForward : 0,
      ...(input.losses.claimAgainstSamePeriod ? { claimAgainstSamePeriod: true } : {}),
    },
  });

  // The donations are within the expenses (D30 as amended 2026-12-08), so
  // each part adds back its day-share of them, with the expenses; relief
  // follows when each was paid (donationsFor).
  const donationsInExpenses = split(don ? don.charitable + don.grassrootsBody + don.grassrootsDirect : 0);
  const input1 = partInput(0, ap1);
  const comp1 = compute(input1, donationsInExpenses[0]);

  const input2 = partInput(1, ap2);
  input2.capitalAllowances.mainPoolBroughtForward = comp1.mainPoolCarriedForward;
  if (specialPool) input2.capitalAllowances.specialPoolBroughtForward = comp1.specialPoolCarriedForward;
  input2.losses.broughtForward = comp1.lossesCarriedForward;
  const comp2 = compute(input2, donationsInExpenses[1]);

  return {
    parts: [
      { label: `First period (${longRange(ap1.start, ap1.end)})`, input: input1, computation: comp1 },
      { label: `Second period (${longRange(ap2.start, ap2.end)})`, input: input2, computation: comp2 },
    ],
    totalCorporationTaxDue: comp1.corporationTaxDue + comp2.corporationTaxDue,
    mainPoolCarriedForward: comp2.mainPoolCarriedForward,
    specialPoolCarriedForward: comp2.specialPoolCarriedForward,
    lossesCarriedForward: comp2.lossesCarriedForward,
    combined: combine(comp1, comp2),
  };
}
