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
