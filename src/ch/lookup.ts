/**
 * Companies House check: parse the company's public web page (the same one a
 * browser shows — no API, no key). The register is authoritative for who the
 * company is — entity type, legal form, CIC status (D14) — and those three
 * facts are adopted into the return with their provenance. Its name, nature of
 * business and accounts dates fill fields the owner has not typed, as defaults
 * they can change; status and officers stay advisory and never feed the return.
 *
 * The authoritative check for the CT600's accounting period is HMRC's own
 * record, exercised by Test in Live; Companies House dates concern the
 * statutory accounts and can legitimately differ.
 */

import type { CompanyLegalForm, CompanyStatus, EligibilityLegalEntity } from "../model/types.ts";
import { longDate } from "../engine/dates.ts";

/** The identity facts the register settles (D14). */
export interface RegisterIdentity {
  legalEntity: EligibilityLegalEntity;
  /** Present for a UK private company. */
  legalForm?: CompanyLegalForm;
  cic: boolean;
}

/** The register's word as a default for what the owner would otherwise type (D14). */
export interface RegisterDefaults {
  principalActivity?: string;
  periodStart?: string;
  periodEnd?: string;
}

function dayAfter(iso: string): string {
  const time = Date.parse(`${iso}T00:00:00Z`);
  return new Date(time + 86_400_000).toISOString().slice(0, 10);
}

/**
 * Defaults the register supplies: the first nature-of-business line as the
 * principal activity, and the accounting period from the accounts dates —
 * ending at the next accounts made-up-to date, starting the day after the
 * last one (or at incorporation for a first period). Each is offered only
 * where the owner has not typed something, and stays theirs to change.
 * Whether the accounts carry a prior-year column is not a default: it is
 * settled from the stored dates (`registerPriorYear`).
 */
export function registerDefaults(profile: CompanyProfile): RegisterDefaults {
  const defaults: RegisterDefaults = {};
  const activity = profile.natureOfBusiness?.[0];
  // Lower-case each capitalised word ("Dormant Company" reads "dormant
  // company"); a word in capitals, such as "IT", keeps them.
  if (activity) defaults.principalActivity = activity.replace(/\b[A-Z][a-z]+\b/g, (w) => w.toLowerCase());
  if (profile.nextAccountsMadeUpTo) defaults.periodEnd = profile.nextAccountsMadeUpTo;
  const start = profile.lastAccountsMadeUpTo ? dayAfter(profile.lastAccountsMadeUpTo) : profile.incorporated;
  if (start) defaults.periodStart = start;
  return defaults;
}

/**
 * Map the register's company type string to CTY's identity facts; null when
 * the string is one CTY does not recognise, in which case the facts are asked.
 */
export function identityFromProfile(profile: CompanyProfile): RegisterIdentity | null {
  const type = (profile.type ?? "").toLowerCase();
  const cic = /community interest company/i.test(profile.subtype ?? "");
  if (/^private limited company$/.test(type)) return { legalEntity: "uk-private-company", legalForm: "shares", cic };
  if (/private company limited by guarantee/.test(type)) return { legalEntity: "uk-private-company", legalForm: "guarantee", cic };
  if (/^public limited company/.test(type)) return { legalEntity: "public-limited-company", cic };
  if (/limited liability partnership/.test(type)) return { legalEntity: "llp", cic };
  if (/unlimited/.test(type)) return { legalEntity: "unlimited-company", cic };
  if (/registered society|industrial and provident/.test(type)) return { legalEntity: "registered-society", cic };
  if (/overseas|branch/.test(type)) return { legalEntity: "overseas-company", cic };
  return null;
}

export interface CompanyProfile {
  name: string;
  type?: string;
  subtype?: string;
  status?: string;
  incorporated?: string; // ISO date
  nextAccountsMadeUpTo?: string;
  nextAccountsDueBy?: string;
  lastAccountsMadeUpTo?: string;
  /** "Nature of business" descriptions, without their SIC code numbers. */
  natureOfBusiness?: string[];
  /**
   * The register's description of the last accounts, from its filing
   * history ("Micro company accounts", "Total exemption full accounts"):
   * `lastAccountsType`. Absent when the history could not be read.
   */
  lastAccountsType?: string;
  /** The accounts that history lists for earlier dates: `accountsFiled`. */
  earlierAccounts?: FiledAccounts[];
}

/** Accounts in the filing history: the date made up to and the register's description. */
export interface FiledAccounts {
  madeUpTo: string; // ISO date
  type: string;
}

export interface ChNote {
  level: "ok" | "warning" | "error";
  message: string;
  /**
   * Which box the note is about, where it is one: the name entered, the
   * period's start or end, or the approving director's name.
   */
  kind?: "name-mismatch" | "period-start" | "period-end" | "director";
}

const MONTHS: Record<string, string> = {
  January: "01", February: "02", March: "03", April: "04", May: "05", June: "06",
  July: "07", August: "08", September: "09", October: "10", November: "11", December: "12",
};

function toIso(long: string): string | undefined {
  const m = /^(\d{1,2})\s+([A-Z][a-z]+)\s+(\d{4})$/.exec(long.trim());
  if (!m || !MONTHS[m[2]!]) return undefined;
  return `${m[3]}-${MONTHS[m[2]!]}-${m[1]!.padStart(2, "0")}`;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, " ");
}

function clean(s: string): string {
  return decodeEntities(s).replace(/\s+/g, " ").trim();
}

/** Parse the public company page; null if it doesn't look like one. */
export function parseCompanyPage(html: string): CompanyProfile | null {
  const name = /<h1[^>]*class="heading-xlarge"[^>]*>([^<]+)<\/h1>/.exec(html);
  if (!name) return null;
  const profile: CompanyProfile = { name: clean(name[1]!) };

  const status = /id="company-status"[^>]*>\s*([^<]+?)\s*</.exec(html);
  if (status) profile.status = clean(status[1]!);

  const type = /id="company-type-value"[^>]*>\s*([^<]+?)\s*</.exec(html);
  if (type) profile.type = clean(type[1]!);

  const nature = [...html.matchAll(/id="sic\d+"[^>]*>\s*([^<]+?)\s*</g)]
    .map((m) => clean(m[1]!).replace(/^\d{4,5}\s*-\s*/, ""))
    .filter(Boolean);
  if (nature.length > 0) profile.natureOfBusiness = nature;

  const subtype = /id="company_subtype"[^>]*>\s*([^<]+?)\s*</.exec(html);
  if (subtype) profile.subtype = clean(subtype[1]!);

  const created = /id="company-creation-date"[^>]*>\s*([^<]+?)\s*</.exec(html);
  if (created) {
    const iso = toIso(clean(created[1]!));
    if (iso) profile.incorporated = iso;
  }

  const next = /Next accounts made up to\s*<strong>([^<]+)<\/strong>([\s\S]{0,200}?due by\s*<strong>([^<]+)<\/strong>)?/.exec(html);
  if (next) {
    const madeUp = toIso(clean(next[1]!));
    if (madeUp) profile.nextAccountsMadeUpTo = madeUp;
    if (next[3]) {
      const due = toIso(clean(next[3]));
      if (due) profile.nextAccountsDueBy = due;
    }
  }
  const last = /Last accounts made up to\s*(?:<\/?[a-z]+[^>]*>\s*)*([0-9]{1,2}\s+[A-Z][a-z]+\s+[0-9]{4})/.exec(html);
  if (last) {
    const iso = toIso(clean(last[1]!));
    if (iso) profile.lastAccountsMadeUpTo = iso;
  }
  return profile;
}

/**
 * The accounts the public filing history page lists
 * ("/company/<CRN>/filing-history"), latest date first: for each date made
 * up to, the words the page puts in bold before "made up to", as "Micro
 * company accounts". The most recently filed wins, so amended accounts
 * replace the ones they amend. The page shows the latest 25 filings.
 */
export function accountsFiled(html: string): FiledAccounts[] {
  const filed: FiledAccounts[] = [];
  for (const m of html.matchAll(/<strong>([^<]*accounts[^<]*)<\/strong>\s*made up to\s+([0-9]{1,2}\s+[A-Z][a-z]+\s+[0-9]{4})/gi)) {
    const madeUpTo = toIso(clean(m[2]!));
    if (madeUpTo && !filed.some((a) => a.madeUpTo === madeUpTo)) filed.push({ madeUpTo, type: clean(m[1]!) });
  }
  return filed.sort((a, b) => (a.madeUpTo < b.madeUpTo ? 1 : -1));
}

/**
 * The register's description of the accounts made up to `madeUpTo`.
 * Undefined when the page lists no accounts for that date, and the company
 * is then refused as not read (D35).
 */
export function lastAccountsType(html: string, madeUpTo: string): string | undefined {
  return accountsFiled(html).find((a) => a.madeUpTo === madeUpTo)?.type;
}

/** Company-name comparison that ignores case, punctuation and LTD/LIMITED. */
export function namesMatch(a: string, b: string): boolean {
  return normalizeName(a) === normalizeName(b);
}

function normalizeName(name: string): string {
  return name
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, " ")
    .replace(/\bLIMITED\b/g, "LTD")
    .replace(/\s+/g, " ")
    .trim();
}

/** The register's description of a private company, as an owner says it. */
function registeredAs(profile: CompanyProfile): string | undefined {
  const type = profile.type ?? "";
  const form = /limited by guarantee/i.test(type)
    ? "limited by guarantee"
    : /^private limited company$/i.test(type)
      ? "limited by shares"
      : undefined;
  if (!form) return undefined;
  // Whether it is active is its own warning (compareWithInput).
  return /community interest company/i.test(profile.subtype ?? "")
    ? `a community interest company ${form}`
    : `a private company ${form}`;
}

/** A register date as the owner reads it; the raw text if it doesn't parse. */
function owner(iso: string): string {
  try {
    return longDate(iso);
  } catch {
    return iso;
  }
}

/**
 * What the register says about the company, against what the return holds:
 * one line saying what was found, then a line for each thing that disagrees.
 * Nothing that agrees is listed.
 */
export function compareWithInput(
  profile: CompanyProfile,
  input: {
    name: string;
    periodEnd: string;
    periodStart?: string;
    legalForm?: CompanyLegalForm;
    companyStatus?: CompanyStatus;
    /** Sum of anything claimed as brought forward (losses, pool) */
    broughtForward?: number;
  },
): ChNote[] {
  const described = registeredAs(profile);
  const notes: ChNote[] = [{
    level: "ok",
    message: `Companies House: ${profile.name}${described ? `, ${described}` : ""}.`,
  }];

  if (normalizeName(profile.name) !== normalizeName(input.name) && input.name.trim() !== "") {
    notes.push({
      level: "warning",
      kind: "name-mismatch",
      message:
        `Companies House has this number registered to “${profile.name}”, but you entered ` +
        `“${input.name}”. Make sure you have the right company number.`,
    });
  }

  if (profile.status && profile.status !== "Active") {
    notes.push({
      level: "warning",
      message: `Companies House lists this company as “${profile.status}”, not Active.`,
    });
  }

  if (profile.type && input.legalForm) {
    const registeredForm = /limited by guarantee/i.test(profile.type)
      ? "guarantee"
      : /^private limited company$/i.test(profile.type)
        ? "shares"
        : undefined;
    if (!registeredForm) {
      notes.push({
        level: "warning",
        message: `Companies House describes the company type as “${profile.type}”. CTY only prepares accounts for a private company limited by shares or a private company limited by guarantee without share capital.`,
      });
    } else if (registeredForm !== input.legalForm) {
      notes.push({
        level: "warning",
        message: `Companies House describes the company as “${profile.type}”, but CTY is set to limited by ${input.legalForm}. Change the legal form or check the registration number before filing.`,
      });
    }
  }

  if (input.companyStatus) {
    const registeredStatus = /community interest company/i.test(profile.subtype ?? "")
      ? "cic"
      : "ordinary";
    if (registeredStatus !== input.companyStatus) {
      notes.push({
        level: "warning",
        message: registeredStatus === "cic"
          ? "Companies House identifies this company as a Community Interest Company (CIC), but CTY is set to an ordinary company."
          : "Companies House does not identify this company as a Community Interest Company (CIC), but CTY is set to CIC.",
      });
    }
  }

  if (profile.incorporated && input.periodStart) {
    if (input.periodStart < profile.incorporated) {
      notes.push({
        level: "warning",
        kind: "period-start",
        message:
          `Your period starts ${owner(input.periodStart)}, but Companies House shows the company ` +
          `was only incorporated on ${owner(profile.incorporated)}. A period cannot start before ` +
          `the company existed.`,
      });
    } else if (
      profile.incorporated >= input.periodStart &&
      profile.incorporated <= input.periodEnd &&
      (input.broughtForward ?? 0) > 0
    ) {
      notes.push({
        level: "warning",
        kind: "period-start",
        message:
          `Companies House shows the company was incorporated during this period ` +
          `(${owner(profile.incorporated)}), so this is its first period. There is no earlier ` +
          `period for losses or a capital-allowance pool to be brought forward from.`,
      });
    }
  }

  if (profile.nextAccountsMadeUpTo && input.periodEnd && profile.nextAccountsMadeUpTo !== input.periodEnd) {
    // Shown under the period end box, so it says what was entered there.
    notes.push({
      level: "warning",
      kind: "period-end",
      message:
        `Companies House expects accounts made up to ${owner(profile.nextAccountsMadeUpTo)}, ` +
        `but you entered ${owner(input.periodEnd)}. Make sure the dates are right.`,
    });
  }

  return notes;
}

// ---------------------------------------------------------------- officers

export interface Officer {
  /** As Companies House shows it: "SURNAME, Forenames" (or a corporate name) */
  name: string;
  role: string;
  active: boolean;
}

/** Parse the public officers page ("/company/<CRN>/officers"). */
export function parseOfficersPage(html: string): Officer[] {
  const officers: Officer[] = [];
  for (const m of html.matchAll(
    /id="officer-name-(\d+)">\s*<a[^>]*>([^<]+)<\/a>/g,
  )) {
    const idx = m[1]!;
    const name = clean(m[2]!);
    const status = new RegExp(`id="officer-status-tag-${idx}"[^>]*>\\s*([^<]+?)\\s*<`).exec(html);
    const role = new RegExp(`id="officer-role-${idx}"[^>]*>\\s*([^<]+?)\\s*<`).exec(html);
    officers.push({
      name,
      role: role ? clean(role[1]!) : "",
      active: status ? clean(status[1]!) === "Active" : true,
    });
  }
  return officers;
}

/** "BOHAN, Valentine Anthony" → "Valentine Anthony Bohan". */
export function officerDisplayName(chName: string): string {
  const m = /^([^,]+),\s*(.+)$/.exec(chName);
  const title = (s: string) =>
    s.toLowerCase().replace(/(^|[\s\-'])([a-z])/g, (_, sep, ch) => sep + ch.toUpperCase());
  if (!m) return title(chName);
  return `${m[2]!.trim()} ${title(m[1]!.trim())}`;
}

/**
 * Does a typed name ("Jane Doe", "J. Doe") plausibly identify this officer?
 * Tolerant of middle names and initials; surname must match exactly.
 */
function nameMatchesOfficer(typed: string, chName: string): boolean {
  const m = /^([^,]+),\s*(.+)$/.exec(chName);
  if (!m) return false; // corporate officer
  const surname = m[1]!.trim().toUpperCase();
  const forenames = m[2]!.trim().toUpperCase().split(/\s+/);
  const tokens = typed.trim().toUpperCase().replace(/\./g, "").split(/\s+/);
  if (tokens.length < 2) return false;
  const typedSurname = tokens[tokens.length - 1]!;
  if (typedSurname !== surname) return false;
  const typedFirst = tokens[0]!;
  return forenames.some(
    (f) => f === typedFirst || (typedFirst.length === 1 && f.startsWith(typedFirst)),
  );
}

/**
 * Advisory note for the approving director's name: a warning when it
 * matches no active director, otherwise null (nothing disagrees, or the
 * register can't say).
 */
export function directorNote(officers: Officer[], typedName: string): ChNote | null {
  const name = typedName.trim();
  if (name === "" || officers.length === 0) return null;
  const activeDirectors = officers.filter((o) => o.active && /director/i.test(o.role));
  if (activeDirectors.length === 0) return null;
  if (activeDirectors.some((o) => nameMatchesOfficer(name, o.name))) return null;
  const listed = activeDirectors.map((o) => officerDisplayName(o.name)).join("; ");
  return {
    level: "warning",
    kind: "director",
    message:
      `“${name}” doesn't match any active director on the Companies House register. ` +
      `Active directors: ${listed}. The return and accounts must be approved by a ` +
      `current director — check the spelling.`,
  };
}

/** Full evaluation of a fetched page against the form. */
export function evaluateChPage(
  httpStatus: number,
  html: string,
  input: { name: string; periodEnd: string },
): { profile: CompanyProfile | null; notes: ChNote[] } {
  if (httpStatus === 404) {
    return {
      profile: null,
      notes: [{
        level: "error",
        message: "Companies House has no company with this registration number — check it for typos.",
      }],
    };
  }
  if (httpStatus !== 200) {
    return {
      profile: null,
      notes: [{ level: "warning", message: `Companies House returned an unexpected response (HTTP ${httpStatus}) — try again later.` }],
    };
  }
  const profile = parseCompanyPage(html);
  if (!profile) {
    return {
      profile: null,
      notes: [{ level: "warning", message: "Could not read the Companies House page — its layout may have changed. This check is advisory only." }],
    };
  }
  return { profile, notes: compareWithInput(profile, input) };
}
