/**
 * Loans to participators (CT600A / s455 CTA 2010). Pure computation from
 * the input group to the schedule's figures, mirroring the form's parts:
 *
 * - Part 1 (A15/A20): tax at the s455 rate on loans made in the period and
 *   outstanding at its end.
 * - Part 2 (A30–A45): relief now for amounts repaid, released or written
 *   off after the period end but within nine months and one day of it.
 * - Part 3 is deliberately not prepared: it applies only to returns filed
 *   after relief for a later repayment has already fallen due (broadly,
 *   filing 21+ months late). A repayment outside the part-2 window is
 *   surfaced as a "claim separately under s458 once due" finding instead.
 *
 * Amounts follow the form's whole-pound convention: loan totals round down
 * to whole pounds, and the tax is computed from the rounded totals so the
 * boxes and the tax can never disagree.
 */

import type { ParticipatorLoansInput, ParticipatorRepayment, Pence } from "../model/types.ts";
import { parseISO } from "./dates.ts";

/**
 * s455(2): the rate is the dividend upper rate (s8(2) ITA 2007) for the tax
 * year the loan is made in — 33.75% since 6 April 2022. Every supported
 * accounting period starts on or after 1 April 2023, so all loans in scope
 * carry this rate.
 */
export const S455_RATE = 0.3375;

export interface RepaymentClassified extends ParticipatorRepayment {
  /** Within nine months and one day of the period end: relief due now (part 2) */
  reliefDueNow: boolean;
}

export interface ParticipatorLoansComputation {
  /** A15 — total loans outstanding at the period end, whole pounds (pence value) */
  totalLoans: Pence;
  /** A20 — s455 tax chargeable on A15 */
  taxChargeable: Pence;
  repayments: RepaymentClassified[];
  /** A30 — part-2 amounts repaid, whole pounds */
  totalRepaid: Pence;
  /** A35 — part-2 amounts released or written off, whole pounds */
  totalReleased: Pence;
  /** A40 = A30 + A35 */
  totalRelieved: Pence;
  /** A45 — relief due now */
  reliefDue: Pence;
  /** A75 — all loans (this and earlier periods) still outstanding at the period end */
  totalOutstanding: Pence;
  /** A80 = A20 − A45 — the amount that flows to CT600 box 480 */
  taxPayable: Pence;
}

const wholePounds = (p: Pence): Pence => Math.floor(p / 100) * 100;

/**
 * The part-2 window: after the period end, up to nine months and one day —
 * the same date corporation tax for the period falls due.
 *
 * Adding nine months clamps to the end of the target month before the extra
 * day is added, so a period ending 31 May closes on 1 March, not 4 March:
 * naive month arithmetic would overflow "31 February" into March.
 */
export function withinNineMonths(periodEnd: string, date: string): boolean {
  const end = parseISO(periodEnd);
  const targetMonth = end.getUTCMonth() + 9;
  const lastDayOfTargetMonth = new Date(Date.UTC(end.getUTCFullYear(), targetMonth + 1, 0)).getUTCDate();
  const limit = new Date(
    Date.UTC(end.getUTCFullYear(), targetMonth, Math.min(end.getUTCDate(), lastDayOfTargetMonth) + 1),
  );
  const d = parseISO(date);
  return d > end && d <= limit;
}

export function computeParticipatorLoans(
  input: ParticipatorLoansInput,
  periodEnd: string,
): ParticipatorLoansComputation {
  const totalLoans = wholePounds(input.loans.reduce((a, l) => a + wholePounds(l.amount), 0));
  const taxChargeable = Math.round(totalLoans * S455_RATE);

  const repayments: RepaymentClassified[] = input.repayments.map((r) => ({
    ...r,
    reliefDueNow: withinNineMonths(periodEnd, r.date),
  }));
  const part2 = repayments.filter((r) => r.reliefDueNow);
  const totalRepaid = part2
    .filter((r) => !r.releasedOrWrittenOff)
    .reduce((a, r) => a + wholePounds(r.amount), 0);
  const totalReleased = part2
    .filter((r) => r.releasedOrWrittenOff)
    .reduce((a, r) => a + wholePounds(r.amount), 0);
  const totalRelieved = totalRepaid + totalReleased;
  const reliefDue = Math.min(Math.round(totalRelieved * S455_RATE), taxChargeable);

  // A75 counts every repayment/release after the period end as still
  // outstanding AT the period end — the box is an end-of-period snapshot.
  const totalOutstanding = totalLoans + wholePounds(input.outstandingFromEarlierPeriods ?? 0);

  return {
    totalLoans,
    taxChargeable,
    repayments,
    totalRepaid,
    totalReleased,
    totalRelieved,
    reliefDue,
    totalOutstanding,
    taxPayable: Math.max(0, taxChargeable - reliefDue),
  };
}

/** True when the group carries anything worth filing a CT600A for. */
export function hasParticipatorLoans(input: { participatorLoans?: ParticipatorLoansInput }): boolean {
  const g = input.participatorLoans;
  return !!g && (g.loans.length > 0 || (g.outstandingFromEarlierPeriods ?? 0) > 0);
}
