/**
 * Date arithmetic for accounting periods and financial years. All dates are
 * ISO "YYYY-MM-DD" strings handled as UTC; periods are inclusive of both ends.
 */

import type { ISODate } from "../model/types.ts";

export function parseISO(d: ISODate): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (!m) throw new Error(`Bad date: ${d}`);
  const date = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!));
  if (
    date.getUTCFullYear() !== +m[1]! ||
    date.getUTCMonth() !== +m[2]! - 1 ||
    date.getUTCDate() !== +m[3]!
  ) {
    throw new Error(`Bad date: ${d}`);
  }
  return date;
}

const DAY_MS = 86_400_000;

/** Days in [start, end] inclusive. */
export function daysInclusive(start: ISODate, end: ISODate): number {
  return Math.round((parseISO(end).getTime() - parseISO(start).getTime()) / DAY_MS) + 1;
}

/** The financial year (1 Apr – 31 Mar) containing the given date. */
export function fyOf(d: ISODate): number {
  const date = parseISO(d);
  const y = date.getUTCFullYear();
  return date.getUTCMonth() >= 3 ? y : y - 1;
}

export interface FYSlice {
  fy: number;
  start: ISODate;
  end: ISODate;
  days: number;
}

function iso(date: Date): ISODate {
  return date.toISOString().slice(0, 10);
}

/** Split an accounting period into its financial-year slices, in order. */
export function fySlices(periodStart: ISODate, periodEnd: ISODate): FYSlice[] {
  if (parseISO(periodEnd) < parseISO(periodStart)) {
    throw new Error("Period end before period start");
  }
  const slices: FYSlice[] = [];
  let cursor = periodStart;
  while (true) {
    const fy = fyOf(cursor);
    const fyEnd = `${fy + 1}-03-31`;
    const sliceEnd = parseISO(fyEnd) < parseISO(periodEnd) ? fyEnd : periodEnd;
    slices.push({ fy, start: cursor, end: sliceEnd, days: daysInclusive(cursor, sliceEnd) });
    if (sliceEnd === periodEnd) return slices;
    cursor = iso(new Date(parseISO(sliceEnd).getTime() + DAY_MS));
  }
}

/**
 * The proportion of a year a period of 12 months or less makes, for the
 * limits and allowances the law "proportionately reduces" for a shorter
 * one (D27): its days over the days in the 12 months from its start —
 * 365, or 366 when those months include a 29 February, as HMRC counts
 * in CTM03955 (275/366 in FY2023). A full 12 months is 1.
 */
export function yearFraction(start: ISODate, end: ISODate): number {
  return Math.min(1, daysInclusive(start, end) / daysInYearFrom(start));
}

/** Days in the 12 calendar months beginning on `start`: 365 or 366. */
export function daysInYearFrom(start: ISODate): number {
  const s = parseISO(start);
  const anniversary = new Date(Date.UTC(s.getUTCFullYear() + 1, s.getUTCMonth(), s.getUTCDate()));
  return Math.round((anniversary.getTime() - s.getTime()) / DAY_MS);
}

/** True if [start, end] is longer than twelve calendar months. */
export function longerThanTwelveMonths(start: ISODate, end: ISODate): boolean {
  const s = parseISO(start);
  const limit = new Date(Date.UTC(s.getUTCFullYear() + 1, s.getUTCMonth(), s.getUTCDate()));
  // A 12-month period ending the day before the anniversary is the maximum.
  return parseISO(end).getTime() >= limit.getTime();
}

/** True if [start, end] is longer than eighteen calendar months. */
export function longerThanEighteenMonths(start: ISODate, end: ISODate): boolean {
  const s = parseISO(start);
  const limit = new Date(Date.UTC(s.getUTCFullYear() + 1, s.getUTCMonth() + 6, s.getUTCDate()));
  return parseISO(end).getTime() >= limit.getTime();
}

export interface DateRange {
  start: ISODate;
  end: ISODate;
}

/**
 * Split a long period of account (over 12, up to 18 months) into its two CT
 * accounting periods: the first exactly 12 calendar months, the second the
 * remainder. Uses the same anniversary rule as longerThanTwelveMonths, so a
 * period is long exactly when it splits.
 */
export function splitFirstPeriod(start: ISODate, end: ISODate): { ap1: DateRange; ap2: DateRange } {
  if (!longerThanTwelveMonths(start, end)) {
    throw new Error("Period is not longer than 12 months");
  }
  const s = parseISO(start);
  const anniversary = new Date(Date.UTC(s.getUTCFullYear() + 1, s.getUTCMonth(), s.getUTCDate()));
  const ap1End = iso(new Date(anniversary.getTime() - DAY_MS));
  return {
    ap1: { start, end: ap1End },
    ap2: { start: iso(anniversary), end },
  };
}

/**
 * The date a balance sheet's figures are at, as the accounts print it: the
 * period end, or for the earlier column the day before the period starts.
 * Undefined before the dates are known.
 */
export function balanceSheetDate(c: { periodStart: ISODate; periodEnd: ISODate }, which: "current" | "prior"): string | undefined {
  try {
    const at = which === "current" ? parseISO(c.periodEnd) : new Date(parseISO(c.periodStart).getTime() - DAY_MS);
    return longDate(at.toISOString().slice(0, 10));
  } catch {
    return undefined;
  }
}

/** A balance-sheet column's heading; before the dates are known, it is called by its period. */
export function balanceSheetColumn(c: { periodStart: ISODate; periodEnd: ISODate }, which: "current" | "prior"): string {
  const at = balanceSheetDate(c, which);
  return at ? `At ${at} (£)` : which === "current" ? "This period (£)" : "Previous period (£)";
}

/** An ISO date as an owner writes it, e.g. "31 March 2026". */
export function longDate(d: ISODate): string {
  return parseISO(d).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/**
 * A range as an owner says it: "10 June 2025 to 9 June 2026", "1 April to
 * 30 September 2025" within one year, "10 to 30 June 2026" within a month.
 */
export function longRange(start: ISODate, end: ISODate): string {
  const s = parseISO(start);
  const e = parseISO(end);
  if (s.getUTCFullYear() !== e.getUTCFullYear()) return `${longDate(start)} to ${longDate(end)}`;
  if (s.getUTCMonth() !== e.getUTCMonth()) {
    const dayMonth = s.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
    return `${dayMonth} to ${longDate(end)}`;
  }
  return `${s.getUTCDate()} to ${longDate(end)}`;
}
