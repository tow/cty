/**
 * What the company owes for an accounting period, and by when (plan 1.8).
 * A company that does not pay by quarterly instalments pays its Corporation
 * Tax (with any CT600A charge) nine months and one day after the accounting
 * period ends (s59D(1) TMA 1970). Every return CTY prepares is for such a
 * company: one whose profits could put it in instalments is refused
 * (`overInstalmentThreshold`, D35).
 */

import type { ISODate, Pence } from "../model/types.ts";
import { FIGURES } from "./statutoryFigures.ts";
import { longerThanTwelveMonths, yearFraction } from "./dates.ts";

/**
 * Whether an accounting period's profits and tax reach the line where a
 * company that was also over it in the previous 12 months pays by quarterly
 * instalments (SI 1998/3175 reg 3(1), (4)): profits over £1.5m and tax over
 * £10,000, both reduced by days for a period under 12 months (reg 3(10),
 * D27). The £1.5m is divided by one plus the company's associated
 * companies (reg 3(6)-(8), for periods beginning on or after 1 April 2023,
 * which every period CTY prepares is; HMRC's CTM92520); the £10,000 is not.
 * The regulation counts the associated companies at the end of the previous
 * accounting period, or at the start of this one where there was none (reg
 * 3(7)). CTY divides by the count Company details asks for the rate limits,
 * every company associated at any time in the period (CTA 2010 s18E): that
 * count is never the smaller, so the line is never set too high and the
 * difference only refuses (D35). Whether the company was over the line last
 * year is not asked: the period is refused either way (D35).
 */
export function overInstalmentThreshold(
  periodStart: ISODate,
  periodEnd: ISODate,
  profits: Pence,
  liability: Pence,
  associatedCompanies: number,
): { over: boolean; threshold: Pence; fullYearLine: Pence; reducedForLength: boolean } {
  const fraction = yearFraction(periodStart, periodEnd);
  const { profitsThreshold, liabilityDeMinimis } = FIGURES.quarterlyInstalments;
  const threshold = Math.floor((profitsThreshold * fraction) / (1 + associatedCompanies));
  return {
    over: profits > threshold && liability > Math.floor(liabilityDeMinimis * fraction),
    threshold,
    // What the refusal says the line comes from, when it is not the £1.5m itself.
    fullYearLine: profitsThreshold,
    reducedForLength: fraction < 1,
  };
}

/**
 * Nine months and a day after the period ends. A period ending on a month's
 * last day is due on the first of the tenth month after (31 March → 1
 * January, 30 June → 1 April, as HMRC's examples give); any other day, the
 * same day nine months on (or that month's last day, if it is shorter), plus one.
 */
export function paymentDueDate(periodEnd: ISODate): ISODate {
  const [y, m, d] = periodEnd.split("-").map(Number) as [number, number, number];
  const lastOfMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const { months, days } = FIGURES.paymentDue;
  const due = d === lastOfMonth
    ? new Date(Date.UTC(y, m - 1 + months + 1, days))
    : (() => {
        // Nine months on keeps the day where that month has it, else its last
        // day (29 or 30 May → 28 or 29 February); then one day more.
        const daysThere = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
        return new Date(Date.UTC(y, m - 1 + months, Math.min(d, daysThere) + days));
      })();
  return due.toISOString().slice(0, 10);
}

function pounds(pence: Pence): string {
  return "£" + (pence / 100).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function longDate(iso: ISODate): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/** The owner's line: the amount and the date, or plainly that nothing is due. */
export function taxToPayLine(totalTaxPayable: Pence, periodEnd: ISODate): string {
  if (totalTaxPayable <= 0) return "No Corporation Tax to pay for this period.";
  return `Corporation Tax to pay: ${pounds(totalTaxPayable)} by ${longDate(paymentDueDate(periodEnd))}.`;
}

/**
 * A date some months on, by the corresponding-date rule Companies House uses
 * (Companies Act 2006 s443): the same day of the month, or the last day of
 * the month when the start is a month's last day or the day does not exist.
 */
function monthsAfter(iso: ISODate, months: number): ISODate {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const lastOfStart = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lastOfTarget = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  const day = d === lastOfStart ? lastOfTarget : Math.min(d, lastOfTarget);
  return new Date(Date.UTC(y, m - 1 + months, day)).toISOString().slice(0, 10);
}

/**
 * When a private company's accounts for this period are due at Companies
 * House (Companies Act 2006 s442): nine months after the period ends; for a
 * first period longer than 12 months, 21 months after incorporation or three
 * months after the period ends, whichever is later. A period longer than 12
 * months is treated as a first period, as splitFirstPeriod does, so without the register's
 * incorporation date its start stands in for it.
 */
export function accountsDueDate(periodStart: ISODate, periodEnd: ISODate, incorporated?: ISODate): ISODate {
  const nine = monthsAfter(periodEnd, 9);
  if (!longerThanTwelveMonths(periodStart, periodEnd)) return nine;
  const first = monthsAfter(incorporated ?? periodStart, 21);
  const three = monthsAfter(periodEnd, 3);
  return first > three ? first : three;
}
