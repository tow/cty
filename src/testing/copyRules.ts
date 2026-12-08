/**
 * The copy rules (decisions.md D14, wording standard): what the owner reads
 * must be in the owner's words, one idea per sentence, telling them what to
 * do — never the implementer explaining the software. These run over every
 * sentence the form renders across the grid and every finding the validator
 * can raise, so a lapse is caught where it is written, not in review.
 *
 * They catch the class, not the judgment: a banned term, an overlong or
 * over-chained sentence, validator commentary, a vague pointer. Reading well
 * is still a person's job; these stop the known failures coming back.
 */

import { OTHER_SOFTWARE } from "../engine/exclusions.ts";

/** Terms the owner should never have to know to fill a control in. */
export const INPUT_JARGON: readonly string[] = [
  "AIA",
  "written-down value",
  "main pool",
  "special rate pool",
  "loan-relationship",
  "loan relationship",
  "s455",
  "s458",
  "s37",
  "CTA 2010",
  "CAA 2001",
  "first-year allowance",
  "FYA",
  "relieved in full",
  "qualifying for",
  "IRenvelope",
  "iXBRL",
  "GovTalk",
];

/** Phrases that are the software talking about itself, not to the owner. */
export const IMPLEMENTER_VOICE: readonly string[] = [
  "is not treated as",
  "does not treat a missing",
  "refuses rather than",
  "the validator",
  "schema",
  "so they belong here",
  "appear here",
  "will appear",
  "CTY reads",
  "CTY will use",
  "CTY checks",
  "CTY records",
];

/** Asides on why an action is wise: the instruction alone carries it (D14, 2026-12-05). */
export const ASIDES: readonly string[] = [
  "the only place",
  "it's a good idea",
  "it is a good idea",
  "don't forget",
  "do not forget",
  "remember to",
  "to be safe",
  "just in case",
  "for peace of mind",
];

/** A pointer to a place that has a precise name on the form. */
export const VAGUE_POINTERS: readonly string[] = [
  "put it under expenses",
  "put that under expenses",
  "under expenses.",
];

/**
 * Other ways of saying what to do instead of CTY. A refusal closes with the
 * one sentence (OTHER_SOFTWARE); these variants of it must not come back.
 */
export const OTHER_WAYS: readonly string[] = [
  "other software",
  "accounts software",
  "accounts/corporation tax software",
  "corporation tax/accounts software",
  "professional advice",
  "speak to an accountant",
  "use an accountant",
  "file through other",
  "needs other",
];

/** CTY is called CTY, on every screen. */
export const SELF_NAMES: readonly string[] = ["this tool"];

/** A refusal closes with the one sentence that says what to do instead. */
export function refusalClosingViolations(where: string, message: string): string[] {
  const flat = message.replace(/\s+/g, " ").trim();
  const violations: string[] = [];
  if (!flat.endsWith(OTHER_SOFTWARE)) violations.push(`${where}: a refusal must close with "${OTHER_SOFTWARE}": …${flat.slice(-90)}`);
  if (flat.split(OTHER_SOFTWARE).length > 2) violations.push(`${where}: the closing sentence appears twice: ${flat.slice(0, 90)}`);
  return violations;
}

/**
 * A question is asked in full ("Have you been given…?", "Has the company
 * paid…?"), never clipped to its participle ("Been given…?", "Paid…?"):
 * the clipped form is a note-to-self, not a question to the owner.
 */
export const QUESTION_OPENINGS = /^(Is|Are|Has|Have|Does|Do|Did|Was|Were|Can|Could|Should|Will|Would|What|Which|When|Who|Whose|How|Why|Where)\b/;

export const MAX_SENTENCE_WORDS = 32;
export const MAX_DASH_CLAUSES = 1;

function sentences(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+(?=[A-Z£“"(])/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/** Violations in one piece of owner-facing text; `where` names its home. */
export function copyViolations(where: string, text: string, options: { jargonAllowed?: boolean; voiceAllowed?: boolean } = {}): string[] {
  const violations: string[] = [];
  const flat = text.replace(/\s+/g, " ").trim();
  if (!flat) return violations;
  if (!options.jargonAllowed) {
    // A line's name quoted from a document the owner holds, such as last
    // year's computation, is how they find the figure there (D14: a form
    // name only after the answer, in the explanation).
    const unquoted = flat.replace(/“[^”]*”/g, "“”");
    for (const term of INPUT_JARGON) {
      if (new RegExp(`(^|[^A-Za-z])${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^A-Za-z]|$)`, "i").test(unquoted)) {
        violations.push(`${where}: jargon "${term}" in: ${flat.slice(0, 90)}`);
      }
    }
  }
  // Help is where saying what the software does belongs; the form is not.
  if (!options.voiceAllowed) {
    for (const phrase of IMPLEMENTER_VOICE) {
      if (flat.toLowerCase().includes(phrase.toLowerCase())) violations.push(`${where}: implementer voice "${phrase}" in: ${flat.slice(0, 90)}`);
    }
  }
  for (const aside of ASIDES) {
    if (flat.toLowerCase().includes(aside)) violations.push(`${where}: aside "${aside}" in: ${flat.slice(0, 90)}`);
  }
  // The closing sentence is the one way to say it: strip it, then no variant may remain.
  const rest = flat.split(OTHER_SOFTWARE).join(" ").toLowerCase();
  for (const way of OTHER_WAYS) {
    if (rest.includes(way)) violations.push(`${where}: say "${OTHER_SOFTWARE}", not "${way}", in: ${flat.slice(0, 90)}`);
  }
  for (const name of SELF_NAMES) {
    if (rest.includes(name)) violations.push(`${where}: call it CTY, not "${name}", in: ${flat.slice(0, 90)}`);
  }
  for (const pointer of VAGUE_POINTERS) {
    if (flat.toLowerCase().includes(pointer.toLowerCase())) violations.push(`${where}: vague pointer "${pointer}" in: ${flat.slice(0, 90)}`);
  }
  for (const sentence of sentences(flat)) {
    const words = sentence.split(" ").length;
    if (words > MAX_SENTENCE_WORDS) violations.push(`${where}: ${words}-word sentence: ${sentence.slice(0, 90)}…`);
    const dashes = (sentence.match(/ — /g) ?? []).length;
    if (dashes > MAX_DASH_CLAUSES * 2) violations.push(`${where}: sentence chains ${dashes} dashes: ${sentence.slice(0, 90)}…`);
    if (sentence.includes(";")) violations.push(`${where}: semicolon: ${sentence.slice(0, 90)}…`);
    // An instruction names the action on the control: enter, choose, tick.
    if (/^(?:Then )?Say\b/i.test(sentence)) violations.push(`${where}: say what to do with the control (enter, choose, tick), not "Say": ${sentence.slice(0, 90)}`);
    if (sentence.endsWith("?") && !QUESTION_OPENINGS.test(sentence)) {
      violations.push(`${where}: clipped question, ask it in full: ${sentence.slice(0, 90)}`);
    }
    // Two negations of ability in one sentence ("can't tell … can't handle") always read as a spec.
    if ((sentence.match(/\b(can't|cannot|can not)\b/gi) ?? []).length > 1) {
      violations.push(`${where}: two "can't"s in one sentence: ${sentence.slice(0, 90)}…`);
    }
  }
  return violations;
}

/**
 * A one-item signpost list is two controls doing one sentence's job: the
 * item must be folded into its confirmation. Detected as a list of one under
 * a "can't … if" lead-in.
 */
export function signpostShapeViolations(where: string, lists: readonly { lead: string; items: number }[]): string[] {
  return lists
    .filter((list) => list.items === 1 && /can't|cannot/i.test(list.lead))
    .map((list) => `${where}: a one-item signpost ("${list.lead.slice(0, 60)}…") must be a single confirmation sentence`);
}

/**
 * A box or card is named by its label as the form shows it, in curly quotes
 * (D34). Returns each quoted name in `text` that `formText` does not contain.
 */
export function quotedNames(text: string): string[] {
  return [...text.matchAll(/“([^”]+)”/g)].map((m) => m[1]!);
}
export function unknownBoxNames(text: string, formText: string): string[] {
  return quotedNames(text).filter((name) => !formText.includes(name));
}
