import type { ReturnInput } from "../model/types.ts";
import { validate } from "../engine/refusals.ts";
import { compute } from "../engine/compute.ts";
import { computeLongPeriod, isLongPeriod } from "../engine/longPeriod.ts";
import { buildAccounts } from "../docs/accounts.ts";
import { buildComputations } from "../docs/computations.ts";
import { buildIRenvelope, type Attachments } from "../docs/ct600.ts";
import { filingPlan, placeholderAttachments } from "../docs/filingPlan.ts";
import { DORMANT_FIGURE_PATHS, noFiguresEntered } from "../engine/dormant.ts";
import { withinNineMonths } from "../engine/participatorLoans.ts";
import { registerPriorYear } from "../engine/register.ts";
import { serializeDocument } from "../xml/builder.ts";

/** Empty stand-ins: the fingerprint is the CT600's shape, not the documents' bytes twice over. */



/**
 * The question checks (testing.md) are four rules, all
 * judged on what a user can observe — the findings, the questions and
 * sections on screen, and the documents that would be filed:
 *
 * 1. Shown: the form shows a question exactly where its contract says.
 * 2. Meaning: wherever a question is shown and the return could otherwise be
 *    filed, any two answers change something observable, in the way the
 *    contract declares.
 * 3. No hidden effect: wherever a question is not shown, a stored answer
 *    changes nothing observable.
 * 4. Honest controls: a control stores the answer it displays, keeps it
 *    through save and load, and a stored state behaves like what it displays.
 *
 * Every function returns violations; the tests assert none, and the
 * planted-defect tests assert each rule still reports its failure.
 */

// ---------- contract language ----------

/** Declarative applicability: no callbacks, so every read is visible. */
export type Predicate =
  | { always: true }
  | { eq: [path: string, value: string | number | boolean] }
  | { present: string }
  | { nonzero: string }
  /** Nothing entered anywhere a trade, income, claim or loan would show (D15). */
  | { noFigures: true }
  | { longPeriod: true }
  | { tradingLoss: true }
  /** Non-trading profits the loss could be set against this period. */
  | { nonTradingProfits: true }
  /** Some repayment dated within nine months of the period end, so its relief lands in this return. */
  | { repaymentInWindow: true }
  /** What the register settles about the prior-year column (D14): `registerPriorYear`. */
  | { registerPriorYear: "required" | "none" }
  /** A refusal stands: the validator raises a scope code that is not a question still to answer (D14). */
  | { refused: true }
  | { and: Predicate[] }
  | { or: Predicate[] }
  | { not: Predicate };

export type Effect =
  | "accepted"
  | "output"
  /** Leaves the question unanswered: its scope.unanswered code is raised. */
  | "unanswered"
  | { refuses: string }
  | { warns: true }
  /** Named follow-up questions come on screen. */
  | { reveals: string[] }
  /** The section of this key comes on screen (a section toggle). */
  | "opens"
  /** Effects that hold only in contexts matching the predicate. */
  | { when: Predicate; then: Effect[] };

export interface AnswerContract {
  /** The select option value, or the checkbox's checked state. */
  ui: string | boolean;
  /** The stored answer: a value at the key (undefined = unanswered), or presence of a section object. */
  stored: { value: unknown } | { present: boolean };
  /** Writes the stored answer (and any object it structurally requires). */
  write: (input: ReturnInput) => void;
  /** Further writes the UI setter makes as a convenience, declared openly. */
  uiAlso?: (input: ReturnInput) => void;
  effects: Effect[];
}

/**
 * The words the owner reads to answer a question (D14): the review artefact
 * the ledger prints, held to the rendered form by test.
 */
export interface QuestionCopy {
  /** The control's label, exactly. */
  label: string;
  /** Text shown with the question, each line exactly as it appears on its step. */
  help?: readonly string[];
  /** A select's option text, by option value. */
  options?: Readonly<Record<string, string>>;
}

export interface QuestionContract {
  /** Model path and `data-field-control` key; `[]` addresses every row. */
  key: string;
  step: number;
  control: "select" | "checkbox";
  copy: QuestionCopy;
  /** Where the question is shown. */
  shownWhen: Predicate;
  /** Required whenever shown; unanswered gives scope.unanswered.<key>. */
  required: boolean;
  /** Removes a compound answer; defaults to deleting the key. */
  clear?: (input: ReturnInput) => void;
  answers: AnswerContract[];
  /**
   * Where an opened section is on screen. By default wherever it is
   * present; a step that is not rendered at all (an exempt CASC's tax
   * step, D24) keeps its sections off screen.
   */
  sectionShownWhen?: Predicate;
  /** Members of the field's type no control offers, with the reason (e.g. register-derived only). */
  notOffered?: { values: readonly (string | boolean)[]; reason: string };
  /** decisions.md entries (e.g. "D12") or sources quoted in decisions.md. */
  policy: string[];
}

function effectsIn(effects: readonly Effect[], input: ReturnInput): Effect[] {
  return effects.flatMap((effect) =>
    typeof effect === "object" && "when" in effect ? (holds(effect.when, input) ? effectsIn(effect.then, input) : []) : [effect],
  );
}

function declaredRefusals(effects: readonly Effect[]): string[] {
  return effects.flatMap((effect) =>
    typeof effect !== "object" ? [] : "refuses" in effect ? [effect.refuses] : "when" in effect ? declaredRefusals(effect.then) : [],
  );
}

// ---------- paths and predicates ----------

export function readPath(input: unknown, path: string): unknown[] {
  let values: unknown[] = [input];
  for (const segment of path.split(".")) {
    const rows = segment.endsWith("[]");
    const name = rows ? segment.slice(0, -2) : segment;
    values = values.flatMap((value) => {
      const next = value === null || typeof value !== "object" ? undefined : (value as Record<string, unknown>)[name];
      return rows ? (Array.isArray(next) ? next : []) : [next];
    });
  }
  return values;
}

export function writePath(input: unknown, path: string, value: unknown): void {
  const segments = path.split(".");
  const last = segments.pop()!;
  const parents = segments.length === 0 ? [input] : readPath(input, segments.join("."));
  for (const parent of parents) {
    if (parent === null || typeof parent !== "object") continue;
    if (value === undefined) delete (parent as Record<string, unknown>)[last];
    else (parent as Record<string, unknown>)[last] = structuredClone(value);
  }
}

/** Paths a predicate reads, for deciding which errors a context may carry. */
export function predicatePaths(predicate: Predicate): string[] {
  if ("eq" in predicate) return [predicate.eq[0]];
  if ("present" in predicate) return [predicate.present];
  if ("nonzero" in predicate) return [predicate.nonzero];
  if ("noFigures" in predicate) return [...DORMANT_FIGURE_PATHS];
  if ("repaymentInWindow" in predicate) return ["participatorLoans.repayments", "company.periodEnd"];
  if ("registerPriorYear" in predicate) {
    return [
      "eligibility.identity.source", "eligibility.identity.registerIncorporated",
      "eligibility.identity.registerLastAccountsMadeUpTo", "company.periodStart",
    ];
  }
  if ("and" in predicate) return predicate.and.flatMap(predicatePaths);
  if ("or" in predicate) return predicate.or.flatMap(predicatePaths);
  if ("not" in predicate) return predicatePaths(predicate.not);
  return [];
}

export function holds(predicate: Predicate, input: ReturnInput): boolean {
  if ("always" in predicate) return true;
  if ("eq" in predicate) return readPath(input, predicate.eq[0]).some((value) => value === predicate.eq[1]);
  if ("present" in predicate) {
    return readPath(input, predicate.present).some((value) => value !== undefined && (!Array.isArray(value) || value.length > 0));
  }
  if ("nonzero" in predicate) return readPath(input, predicate.nonzero).some((value) => typeof value === "number" && value !== 0);
  if ("noFigures" in predicate) return noFiguresEntered(input);
  // An engine throw is a test failure naming the context, never "hidden".
  if ("longPeriod" in predicate) return isLongPeriod(input);
  if ("tradingLoss" in predicate) return wholePeriod(input).tradingLossArising > 0;
  if ("nonTradingProfits" in predicate) return wholePeriod(input).nonTradingProfits > 0;
  if ("repaymentInWindow" in predicate) {
    return (input.participatorLoans?.repayments ?? []).some((r) => {
      try { return withinNineMonths(input.company.periodEnd, r.date); } catch { return false; }
    });
  }
  if ("registerPriorYear" in predicate) return registerPriorYear(input) === predicate.registerPriorYear;
  if ("refused" in predicate) {
    return validate(input).some(({ severity, code }) =>
      severity === "error" && (code ?? "").startsWith("scope.") && !(code ?? "").startsWith("scope.unanswered."));
  }
  if ("and" in predicate) return predicate.and.every((item) => holds(item, input));
  if ("or" in predicate) return predicate.or.some((item) => holds(item, input));
  return !holds(predicate.not, input);
}

function wholePeriod(input: ReturnInput) {
  return isLongPeriod(input) ? computeLongPeriod(input).combined : compute(input);
}

export function shown(contract: QuestionContract, input: ReturnInput): boolean {
  return holds(contract.shownWhen, input);
}

// ---------- what a user can observe ----------

export interface Observation {
  findings: string[];
  errors: { field: string; code: string | undefined }[];
  warnings: { field: string; code: string | undefined }[];
  /** Questions shown, plus sections open. */
  onScreen: string[];
  /** The documents that would be filed; computed only when needed. */
  output: () => string;
}

export type Observer = (input: ReturnInput) => Observation;

export function documentFingerprint(input: ReturnInput): string {
  try {
    const plan = filingPlan(input);
    return JSON.stringify([
      plan.accounts ? buildAccounts(input, plan.wholePeriod) : null,
      plan.parts.map((part) => [
        part.attachments === "none" || part.attachments === "accounts-and-exemption-note" ? null : buildComputations(part.input, part.computation),
        serializeDocument(buildIRenvelope(part.input, part.computation, placeholderAttachments(part.attachments, ""), undefined, part.options)),
      ]),
    ]);
  } catch (error) {
    return `throws:${(error as Error).message}`;
  }
}

export function modelObserver(contracts: readonly QuestionContract[]): Observer {
  return (input) => {
    const all = validate(input);
    let output: string | undefined;
    const questions = contracts.filter((c) => shown(c, input)).map((c) => c.key);
    const sections = contracts
      .filter((c) => c.answers.some((a) => "present" in a.stored) && holds({ present: c.key }, input)
        && (c.sectionShownWhen === undefined || holds(c.sectionShownWhen, input)))
      .map((c) => `section:${c.key}`);
    return {
      findings: all.map((f) => `${f.severity}|${f.field}|${f.code ?? f.message}`).sort(),
      errors: all.filter((f) => f.severity === "error").map((f) => ({ field: f.field, code: f.code })),
      warnings: all.filter((f) => f.severity === "warning").map((f) => ({ field: f.field, code: f.code })),
      onScreen: [...questions, ...sections].sort(),
      output: () => (output ??= documentFingerprint(input)),
    };
  };
}

function sameOnScreenAndFindings(a: Observation, b: Observation): boolean {
  return a.findings.join("\n") === b.findings.join("\n") && a.onScreen.join("\n") === b.onScreen.join("\n");
}

function distinguishable(a: Observation, b: Observation): boolean {
  return !sameOnScreenAndFindings(a, b) || a.output() !== b.output();
}

function owned(contract: QuestionContract, field: string): boolean {
  const base = contract.key.replace(/\[\]/g, "");
  const key = field.replace(/\[\d+\]/g, "");
  return key === base || key.startsWith(`${base}.`);
}

function answered(context: ReturnInput, answer: AnswerContract): ReturnInput {
  const input = structuredClone(context);
  answer.write(input);
  return input;
}

function cleared(contract: QuestionContract, context: ReturnInput): ReturnInput {
  const input = structuredClone(context);
  if (contract.clear) contract.clear(input);
  else writePath(input, contract.key, undefined);
  return input;
}

/**
 * The return could otherwise be filed: its only errors are on this question
 * or on the facts that bring it on screen.
 */
export function fileableFor(contract: QuestionContract, observation: Observation): boolean {
  const parents = predicatePaths(contract.shownWhen);
  return observation.errors.every((error) =>
    owned(contract, error.field) || parents.some((path) => error.field === path || error.field.startsWith(`${path}.`)),
  );
}

// ---------- rule 2: meaning ----------

/**
 * Two limits of this rule, deliberate and worth knowing:
 * - Only an "accepted" effect forbids errors on the question. An error with
 *   no code (an ordinary input error) on a non-accepted answer is tolerated,
 *   and only coded refusals are matched against the declared set.
 * - A question whose own stored answer satisfies `shownWhen` (a section
 *   present, a claim set) is never hidden once answered, so rule 3 cannot
 *   judge it; this rule is its only guard.
 */
/** A context the rules judge: the grid's, or a filing-universe structure. */
export interface RuleContext { id: string; input: ReturnInput }

export function meaningViolations(
  contracts: readonly QuestionContract[],
  contexts: readonly RuleContext[],
  observe: Observer,
  /** Whether the context set must show every question and observe every declared refusal (the grid); a universe pass judges only what it reaches. */
  coverage = true,
): string[] {
  const violations: string[] = [];
  for (const contract of contracts) {
    const observedCodes = new Set<string>();
    const declaredCodes = new Set(contract.answers.flatMap((a) => declaredRefusals(a.effects)));
    let judged = 0;
    for (const context of contexts) {
      if (!shown(contract, context.input) || !fileableFor(contract, observe(context.input))) continue;
      judged++;
      const observations = contract.answers.map((answer) => observe(answered(context.input, answer)));
      contract.answers.forEach((answer, index) => {
        const seen = observations[index]!;
        const where = `${contract.key}=${String(answer.ui)} in ${context.id}`;
        for (const error of seen.errors) {
          // Unanswered codes belong to whichever question is unanswered.
          if (owned(contract, error.field) && error.code && !error.code.startsWith("scope.unanswered.")) observedCodes.add(error.code);
        }
        for (const effect of effectsIn(answer.effects, context.input)) {
          if (effect === "accepted") {
            const own = seen.errors.filter((e) => owned(contract, e.field));
            if (own.length > 0) violations.push(`${where}: declared accepted but has ${own.map((e) => e.code ?? e.field).join(", ")}`);
          } else if (effect === "output") {
            if (!observations.some((other, i) => i !== index && other.output() !== seen.output())) {
              violations.push(`${where}: declared to change the filed documents, but they do not change`);
            }
          } else if (effect === "unanswered") {
            if (!seen.errors.some((e) => e.code === `scope.unanswered.${contract.key}`)) violations.push(`${where}: declared unanswered, but not refused as such`);
          } else if (effect === "opens") {
            if (!seen.onScreen.includes(`section:${contract.key}`)) violations.push(`${where}: declared to open its section, but it is not open`);
          } else if ("refuses" in effect) {
            if (!seen.errors.some((e) => e.code === effect.refuses)) violations.push(`${where}: declared refusal ${effect.refuses} not raised`);
          } else if ("warns" in effect) {
            if (!seen.warnings.some((w) => owned(contract, w.field))) violations.push(`${where}: declared warning not raised`);
          } else if ("reveals" in effect) {
            for (const key of effect.reveals) {
              if (!seen.onScreen.includes(key)) violations.push(`${where}: declared follow-up ${key} is not shown`);
            }
          }
        }
      });
      for (let a = 0; a < observations.length; a++) {
        for (let b = a + 1; b < observations.length; b++) {
          if (!distinguishable(observations[a]!, observations[b]!)) {
            violations.push(`${contract.key} in ${context.id}: answers ${String(contract.answers[a]!.ui)} and ${String(contract.answers[b]!.ui)} change nothing observable (inert)`);
          }
        }
      }
      if (contract.required && !observe(cleared(contract, context.input)).errors.some((e) => e.code === `scope.unanswered.${contract.key}`)) {
        violations.push(`${contract.key} in ${context.id}: required but an unanswered state is not refused`);
      }
    }
    if (coverage && judged === 0) violations.push(`${contract.key}: never shown in a fileable grid context`);
    for (const code of observedCodes) if (!declaredCodes.has(code)) violations.push(`${contract.key}: raises undeclared refusal ${code}`);
    if (coverage) for (const code of declaredCodes) if (!observedCodes.has(code)) violations.push(`${contract.key}: declared refusal ${code} never observed`);
  }
  return violations;
}

// ---------- rule 3: no hidden effect ----------

export function hiddenEffectViolations(
  contracts: readonly QuestionContract[],
  contexts: readonly RuleContext[],
  observe: Observer,
): string[] {
  const violations: string[] = [];
  for (const contract of contracts) {
    for (const context of contexts) {
      const blankInput = cleared(contract, context.input);
      if (shown(contract, blankInput)) continue;
      const blank = observe(blankInput);
      if (blank.errors.some((e) => e.code === `scope.unanswered.${contract.key}`)) {
        violations.push(`${contract.key} in ${context.id}: required although not shown`);
      }
      const fileable = blank.errors.length === 0;
      for (const answer of contract.answers) {
        const storedInput = answered(blankInput, answer);
        if (shown(contract, storedInput)) continue; // the answer brings it on screen: rule 2 applies
        const stored = observe(storedInput);
        if (!sameOnScreenAndFindings(stored, blank) || (fileable && stored.output() !== blank.output())) {
          violations.push(`${contract.key}=${String(answer.ui)} in ${context.id}: a hidden answer still changes the ${sameOnScreenAndFindings(stored, blank) ? "filed documents" : "findings or screen"}`);
        }
      }
    }
  }
  return violations;
}

// ---------- rule 4: honest controls ----------

/**
 * A stored state must behave like the answer its control displays: the
 * context as stored and the context with the displayed answer written are
 * indistinguishable. Covers an unanswered checkbox shown unticked, and any
 * answer implied by another stored fact.
 */
export function displayViolations(
  contracts: readonly QuestionContract[],
  contextId: string,
  input: ReturnInput,
  displayed: ReadonlyMap<string, string>,
  observe: Observer,
): string[] {
  const violations: string[] = [];
  for (const contract of contracts) {
    const value = displayed.get(contract.key);
    if (value === undefined || value === "") continue; // not shown, or shown unanswered
    const answer = contract.answers.find((a) => String(a.ui) === value);
    if (!answer) {
      violations.push(`${contract.key} in ${contextId}: displays ${value}, which is not a contracted answer`);
      continue;
    }
    if (distinguishable(observe(input), observe(answered(input, answer)))) {
      violations.push(`${contract.key} in ${contextId}: the stored state does not behave like the displayed answer ${value}`);
    }
  }
  return violations;
}

// ---------- supporting guards: answer domains ----------

export type TypeDomain = { literals: readonly (string | boolean)[] } | { presence: true };

export function domainViolations(
  contracts: readonly QuestionContract[],
  domains: ReadonlyMap<string, TypeDomain>,
): string[] {
  const violations: string[] = [];
  for (const contract of contracts) {
    const domain = domains.get(contract.key);
    if (!domain) {
      violations.push(`${contract.key}: not a finite-answer path in ReturnInput`);
      continue;
    }
    if ("presence" in domain) {
      const stored = contract.answers.map((a) => ("present" in a.stored ? a.stored.present : undefined));
      if (stored.includes(undefined) || new Set(stored).size !== 2) {
        violations.push(`${contract.key}: a section toggle must declare exactly present and absent answers`);
      }
      continue;
    }
    const stored = contract.answers
      .map((a) => ("value" in a.stored ? a.stored.value : Symbol("presence")))
      .filter((value) => value !== undefined);
    const offered = domain.literals.filter((literal) => !contract.notOffered?.values.includes(literal));
    const expected = [...offered].map(String).sort().join("|");
    const actual = stored.map(String).sort().join("|");
    if (expected !== actual) violations.push(`${contract.key}: answers [${actual}] do not match its type [${expected}]`);
  }
  return violations;
}

// ---------- supporting guards: closed inventory ----------

export interface Inventory {
  /** Keys rendered on the return-input steps across the grid. */
  rendered: ReadonlySet<string>;
  /** Keys wired at control creation sites in main.ts. */
  created: ReadonlySet<string>;
  /** Finite-answer leaf paths of ReturnInput. */
  modelLeaves: ReadonlySet<string>;
  /** Finding fields in the eligibility locality report. */
  findingFields: ReadonlySet<string>;
}

export interface NonQuestions {
  modelLeaves: Readonly<Record<string, string>>;
  findingFields: Readonly<Record<string, string>>;
}

export function inventoryViolations(
  contracts: readonly QuestionContract[],
  inventory: Inventory,
  nonQuestions: NonQuestions,
): string[] {
  const violations: string[] = [];
  const keys = new Map<string, number>();
  for (const contract of contracts) keys.set(contract.key, (keys.get(contract.key) ?? 0) + 1);
  for (const [key, count] of keys) if (count > 1) violations.push(`${key}: ${count} contracts`);
  for (const key of inventory.rendered) if (!keys.has(key)) violations.push(`${key}: rendered control has no contract`);
  for (const key of inventory.created) if (!keys.has(key)) violations.push(`${key}: control created in main.ts has no contract`);
  for (const key of keys.keys()) {
    if (!inventory.rendered.has(key)) violations.push(`${key}: contract matches no rendered control in any grid context`);
    if (!inventory.created.has(key)) violations.push(`${key}: contract matches no control creation site in main.ts`);
  }
  for (const leaf of inventory.modelLeaves) {
    if (!keys.has(leaf) && !(leaf in nonQuestions.modelLeaves)) {
      violations.push(`${leaf}: finite-answer model field is neither a contracted question nor a declared non-question`);
    }
  }
  for (const leaf of Object.keys(nonQuestions.modelLeaves)) {
    if (!inventory.modelLeaves.has(leaf)) violations.push(`${leaf}: declared non-question is not a model field`);
  }
  for (const field of inventory.findingFields) {
    const questionField = [...keys.keys()].some((key) => key === field);
    if (!questionField && !(field in nonQuestions.findingFields)) {
      violations.push(`${field}: eligibility finding is neither a question nor a declared non-question finding`);
    }
  }
  for (const field of Object.keys(nonQuestions.findingFields)) {
    if (!inventory.findingFields.has(field)) violations.push(`${field}: declared non-question finding is not in the locality report`);
  }
  return violations;
}

export function policyViolations(contracts: readonly QuestionContract[], decisionsText: string): string[] {
  const violations: string[] = [];
  for (const contract of contracts) {
    if (contract.policy.length === 0) violations.push(`${contract.key}: no policy reference`);
    for (const reference of contract.policy) {
      const found = /^D\d+$/.test(reference)
        ? new RegExp(`^## ${reference} `, "m").test(decisionsText)
        : decisionsText.includes(reference);
      if (!found) violations.push(`${contract.key}: policy reference ${reference} is not in decisions.md`);
    }
  }
  return violations;
}

// ---------- rule 1: shown exactly where the contract says ----------

export interface RenderedControl {
  key: string | null;
  step: number;
  control: "select" | "checkbox";
  options: string[];
}

export function renderedViolations(
  contracts: readonly QuestionContract[],
  contextId: string,
  state: ReturnInput,
  controls: readonly RenderedControl[],
): string[] {
  const violations: string[] = [];
  const byKey = new Map(contracts.map((contract) => [contract.key, contract]));
  const rendered = new Set<string>();
  for (const control of controls) {
    if (control.key === null) {
      violations.push(`step ${control.step} in ${contextId}: a ${control.control} with no data-field-control`);
      continue;
    }
    rendered.add(control.key);
    const contract = byKey.get(control.key);
    if (!contract) continue; // reported once by the inventory lock
    if (contract.step !== control.step) violations.push(`${control.key} in ${contextId}: rendered on step ${control.step}, contract says ${contract.step}`);
    if (contract.control !== control.control) violations.push(`${control.key} in ${contextId}: rendered as ${control.control}`);
    const expected = contract.answers.map((a) => String(a.ui)).sort().join("|");
    if (control.options.slice().sort().join("|") !== expected) {
      violations.push(`${control.key} in ${contextId}: options [${control.options.join("|")}] do not match the contract [${expected}]`);
    }
  }
  for (const contract of contracts) {
    const expectedOnScreen = shown(contract, state);
    if (expectedOnScreen && !rendered.has(contract.key)) violations.push(`${contract.key} in ${contextId}: should be shown but is not rendered`);
    if (!expectedOnScreen && rendered.has(contract.key)) violations.push(`${contract.key} in ${contextId}: rendered although it should not be shown`);
  }
  return violations;
}
