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

import { paymentDueDate } from "./payment.ts";
import { FIGURES } from "./statutoryFigures.ts";
import type {
  ISODate,
  ParticipatorLoansInput,
  ParticipatorRepayment,
  Pence,
} from "../model/types.ts";
import { parseISO } from "./dates.ts";

/**
 * s455(2): the rate is the dividend upper rate (s8(2) ITA 2007) for the tax
 * year the loan is made in: 33.75% from 6 April 2022, 35.75% from 6 April
 * 2026 (FA 2026). A loan made from 6 April 2026 is refused by the loan
 * confirmation (D23), so every loan CTY files carries 33.75%. HMRC's
 * Company Taxation Manual CTM61505 tables the rate by loan date; OOTLAR
 * Annex A gives the dividend upper rate.
 */
export const S455_RATE = FIGURES.s455Rate;

export interface RepaymentClassified extends ParticipatorRepayment {
  /** Within nine months and one day of the period end: relief due now (part 2) */
  reliefDueNow: boolean;
}

/**
 * One row of part 2 exactly as the schedule states it. HMRC's rule 9407
 * requires box A30 to equal the sum of the row amounts, so the rows are
 * whole-pounded here and the totals derived from them — summing the raw
 * amounts and rounding afterwards gives a different answer whenever pence
 * are involved.
 *
 * Repayments on one participator's account are a single row totalling them,
 * dated by the last, per HMRC's guide; each release or write-off is its own.
 */
export interface ReliefRow {
  name: string;
  /** Whole pounds; exactly one of these two is set */
  repaid?: Pence;
  releasedOrWrittenOff?: Pence;
  date: ISODate;
}

export interface ParticipatorLoansComputation {
  /** A15 — total loans outstanding at the period end, whole pounds (pence value) */
  totalLoans: Pence;
  /** A20 — s455 tax chargeable on A15 */
  taxChargeable: Pence;
  repayments: RepaymentClassified[];
  /** Part-2 rows as the schedule states them; the totals below sum these */
  reliefRows: ReliefRow[];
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
 * The part-2 window: after the period end, and *before* nine months and one
 * day after it — that is, up to and including nine months after the period
 * end. Nine months and one day is the date the tax falls due; the repayment
 * has to beat it, not land on it (HMRC's rule 9406, which states the same
 * bound a second way: for a period ending on the last day of a month, the
 * repayment must be before the first day of the month ten months later).
 *
 * Adding nine months clamps to the end of the target month, so a period
 * ending 31 May closes on 28 February: naive month arithmetic would
 * overflow "31 February" into March and buy the user days they don't have.
 */
export function withinNineMonths(periodEnd: string, date: string): boolean {
  const d = parseISO(date);
  return d > parseISO(periodEnd) && d <= reliefWindowLastDay(periodEnd);
}

/** The last day a repayment after the period end is relieved in this return. */
export function reliefWindowLastDay(periodEnd: string): Date {
  // The day before the tax falls due (s458): a period ending on a month's
  // last day runs to the last day of the ninth month after (30 June → 31
  // March, as rule 9406 puts it), not the same date nine months on.
  const due = parseISO(paymentDueDate(periodEnd));
  return new Date(due.getTime() - 86_400_000);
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

  // Repayments on one account become one row, totalled and dated by the
  // last of them; releases and write-offs stay separate.
  const repaidByName = new Map<string, ParticipatorRepayment[]>();
  for (const r of part2.filter((r) => !r.releasedOrWrittenOff)) {
    const key = r.name.trim();
    repaidByName.set(key, [...(repaidByName.get(key) ?? []), r]);
  }
  const reliefRows: ReliefRow[] = [];
  for (const [name, rs] of repaidByName) {
    reliefRows.push({
      name,
      repaid: wholePounds(rs.reduce((a, r) => a + r.amount, 0)),
      date: rs.map((r) => r.date).sort().at(-1)!,
    });
  }
  for (const r of part2.filter((r) => r.releasedOrWrittenOff)) {
    reliefRows.push({
      name: r.name.trim(),
      releasedOrWrittenOff: wholePounds(r.amount),
      date: r.date,
    });
  }

  // A30 and A35 sum the stated rows, not the raw amounts (rule 9407).
  const totalRepaid = reliefRows.reduce((a, row) => a + (row.repaid ?? 0), 0);
  const totalReleased = reliefRows.reduce((a, row) => a + (row.releasedOrWrittenOff ?? 0), 0);
  const totalRelieved = totalRepaid + totalReleased;
  const reliefDue = Math.min(Math.round(totalRelieved * S455_RATE), taxChargeable);

  // A75 counts every repayment/release after the period end as still
  // outstanding AT the period end — the box is an end-of-period snapshot.
  const totalOutstanding = totalLoans + wholePounds(input.outstandingFromEarlierPeriods ?? 0);

  return {
    totalLoans,
    taxChargeable,
    repayments,
    reliefRows,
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
