/**
 * Companies House advisory check: parse the company's public web page (the
 * same one a browser shows — no API, no key) and compare what it says with
 * what the user typed. Purely advisory: results never feed into the return.
 *
 * The authoritative check for the CT600's accounting period is HMRC's own
 * record, exercised by Test in Live; Companies House dates concern the
 * statutory accounts and can legitimately differ.
 */

export interface CompanyProfile {
  name: string;
  status?: string;
  incorporated?: string; // ISO date
  nextAccountsMadeUpTo?: string;
  nextAccountsDueBy?: string;
  lastAccountsMadeUpTo?: string;
}

export interface ChNote {
  level: "ok" | "warning" | "error";
  message: string;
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

/** Company-name comparison that ignores case, punctuation and LTD/LIMITED. */
function normalizeName(name: string): string {
  return name
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, " ")
    .replace(/\bLIMITED\b/g, "LTD")
    .replace(/\s+/g, " ")
    .trim();
}

export function compareWithInput(
  profile: CompanyProfile,
  input: { name: string; periodEnd: string },
): ChNote[] {
  const notes: ChNote[] = [];

  if (normalizeName(profile.name) === normalizeName(input.name)) {
    notes.push({ level: "ok", message: `Company name matches: ${profile.name}.` });
  } else {
    notes.push({
      level: "warning",
      message:
        `Companies House has this number registered to “${profile.name}”, but you entered ` +
        `“${input.name}” — check you have the right company number.`,
    });
  }

  if (profile.status && profile.status !== "Active") {
    notes.push({
      level: "warning",
      message: `Companies House lists this company as “${profile.status}”, not Active.`,
    });
  } else if (profile.status === "Active") {
    notes.push({ level: "ok", message: "Company status: Active." });
  }

  if (profile.nextAccountsMadeUpTo) {
    if (profile.nextAccountsMadeUpTo === input.periodEnd) {
      notes.push({
        level: "ok",
        message: `Your period end matches the next accounts date Companies House expects (${profile.nextAccountsMadeUpTo}).`,
      });
    } else {
      notes.push({
        level: "warning",
        message:
          `Companies House expects the next accounts made up to ${profile.nextAccountsMadeUpTo}; ` +
          `your period ends ${input.periodEnd}. These can differ legitimately (HMRC's Corporation Tax ` +
          `period is what matters here, and Test in Live checks it against HMRC's records) — but if ` +
          `you expected them to match, double-check your dates.`,
      });
    }
  }

  return notes;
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
