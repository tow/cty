/**
 * What the Companies House register settles about the return (D14), judged
 * from the register's own words stored beside the facts read from them. The
 * form adopts the register's reading when a lookup lands; the validator holds
 * a stored return to the same reading, so a hand-edited save cannot carry
 * register provenance for facts the register did not give.
 */

import type { ReturnInput } from "../model/types.ts";
import { identityFromProfile } from "../ch/lookup.ts";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const WELL_FORMED_CRN = /^(\d{8}|[A-Z]{2}\d{6})$/;

/**
 * How register-sourced identity facts disagree with the register, if they
 * do: read for another registration number, or not what the stored type and
 * subtype strings map to. An unanswered fact is not a contradiction: it is
 * refused as unanswered. A number still being typed is not judged: it has
 * its own finding.
 */
export function registerContradiction(input: ReturnInput): "number" | "identity" | undefined {
  const e = input.eligibility;
  const identity = e?.identity;
  if (identity?.source !== "register") return undefined;
  const crn = input.company.registrationNumber.trim().toUpperCase();
  if (identity.registerNumber !== undefined && WELL_FORMED_CRN.test(crn) && identity.registerNumber !== crn) return "number";
  if (e!.legalEntity === undefined) return undefined;
  const register = identityFromProfile({
    name: "",
    ...(identity.registerType !== undefined ? { type: identity.registerType } : {}),
    ...(identity.registerSubtype !== undefined ? { subtype: identity.registerSubtype } : {}),
  });
  if (register === null || register.legalEntity !== e!.legalEntity) return "identity";
  // Legal form and CIC status are read only for a private company.
  if (register.legalEntity !== "uk-private-company") return undefined;
  const c = input.company;
  if (c.legalForm !== undefined && c.legalForm !== register.legalForm) return "identity";
  if (c.status !== undefined && (c.status === "cic") !== register.cic) return "identity";
  return undefined;
}

/**
 * Whether the register settles that these accounts carry a prior-year
 * column (D14): "required" when it lists accounts made up to a date before
 * this period starts; "none" when this period starts at incorporation, or
 * when it lists no accounts at all (the first accounts are still to come).
 * Undefined when it cannot say — its latest accounts are this period's or
 * later, it gave no dates, or its facts are not this company's — and the
 * owner is asked.
 */
export function registerPriorYear(input: ReturnInput): "required" | "none" | undefined {
  const identity = input.eligibility?.identity;
  if (identity?.source !== "register" || registerContradiction(input) !== undefined) return undefined;
  const start = input.company.periodStart;
  if (!ISO_DATE.test(start)) return undefined;
  const last = identity.registerLastAccountsMadeUpTo;
  const incorporated = identity.registerIncorporated;
  if (last !== undefined && last < start) return "required";
  if (incorporated !== undefined && (periodStartsAtIncorporation(input) || last === undefined)) return "none";
  return undefined;
}

/**
 * The register says this period starts when the company was incorporated,
 * so there is no earlier period: nothing carried forward from a last
 * computation, and no prior-year column (D14). False when it cannot say.
 */
export function periodStartsAtIncorporation(input: ReturnInput): boolean {
  const identity = input.eligibility?.identity;
  if (identity?.source !== "register" || registerContradiction(input) !== undefined) return false;
  const start = input.company.periodStart;
  const incorporated = identity.registerIncorporated;
  return ISO_DATE.test(start) && incorporated !== undefined && start <= incorporated;
}

/** The stored prior-year column disagrees with what the register settles. */
export function priorYearContradictsRegister(input: ReturnInput): boolean {
  const settled = registerPriorYear(input);
  return settled !== undefined && (settled === "required") !== (input.balanceSheet.prior !== undefined);
}

/**
 * The register shows the company was a micro-entity last year (D35): its
 * filing history describes as micro company accounts the latest accounts
 * made up to a date before this period starts, and the year after them
 * could have run to the day before this period (a financial year is at
 * most 18 months). Those are last year's accounts, or the year before's
 * with last year's still to file: micro then, and within the limits last
 * year, it was micro last year too (s384A(3)). This period's own accounts,
 * filed before the tax return, are passed over for the ones before them.
 * Older accounts leave room for two years over the limits since, and
 * settle nothing. False when the register cannot say, and a company over
 * the limits this year is then refused.
 */
export function registerLastAccountsMicro(input: ReturnInput): boolean {
  const identity = input.eligibility?.identity;
  if (identity?.source !== "register" || registerContradiction(input) !== undefined) return false;
  const start = input.company.periodStart;
  if (!ISO_DATE.test(start)) return false;
  const filed = Array.isArray(identity.registerEarlierAccounts) ? [...identity.registerEarlierAccounts] : [];
  if (identity.registerLastAccountsMadeUpTo !== undefined) {
    filed.push({ madeUpTo: identity.registerLastAccountsMadeUpTo, type: identity.registerLastAccountsType ?? "" });
  }
  const before = filed.filter((a) => ISO_DATE.test(a.madeUpTo) && a.madeUpTo < start).sort((a, b) => (a.madeUpTo < b.madeUpTo ? 1 : -1))[0];
  if (before === undefined) return false;
  // The year after those accounts, at its longest, reaches this period.
  const [y, m, d] = before.madeUpTo.split("-").map(Number) as [number, number, number];
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  const day = next.getUTCDate();
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + 18);
  next.setUTCDate(Math.min(day, new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate()));
  if (next.toISOString().slice(0, 10) < start) return false;
  return /^(amended )?micro company accounts$/i.test(before.type);
}

/**
 * CTY has not read what the register says of the last accounts: the facts
 * are not from the register (or not this company's), or it lists accounts
 * whose type the filing history did not give. Reading it again may settle
 * what `registerLastAccountsMicro` could not, so the refusal says that and
 * not that the register has no micro company accounts (D35).
 */
export function registerLastAccountsUnread(input: ReturnInput): boolean {
  const identity = input.eligibility?.identity;
  if (identity?.source !== "register" || registerContradiction(input) !== undefined) return true;
  return identity.registerLastAccountsMadeUpTo !== undefined && identity.registerLastAccountsType === undefined;
}
