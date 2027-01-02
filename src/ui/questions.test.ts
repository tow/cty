// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import type { ReturnInput } from "../model/types.ts";
import { QUESTION_CONTRACTS } from "../testing/questionContracts.ts";
import { questionContexts, type QuestionContext } from "../testing/questionContexts.ts";
import {
  displayViolations,
  fileableFor,
  modelObserver,
  renderedViolations,
  shown,
  type AnswerContract,
  type Observer,
  type QuestionContract,
  type RenderedControl,
} from "../testing/questionChecks.ts";

/**
 * The question rules that need the real form (testing.md):
 * rule 1, shown exactly where the contract says, and rule 4, honest controls.
 * Rules 2 and 3 are in src/testing/questionContracts.test.ts. The closed
 * inventory runs here because only the rendered form can say which controls
 * exist.
 */

interface TestApi {
  load: (text: string) => boolean;
  save: () => string;
  state: () => ReturnInput;
  showStep: (index: number) => void;
}

/** The return-input steps plus the review step, which asks original-or-amended (D14). */
const RETURN_STEPS = [0, 1, 2, 3, 4, 5];
let api: TestApi;

beforeAll(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  localStorage.setItem("cty-notice-accepted", "1");
  await import("./main.ts");
  api = (globalThis as { __ctyTest?: TestApi }).__ctyTest!;
});

function loadContext(input: ReturnInput): void {
  expect(api.load(JSON.stringify({ input }))).toBe(true);
}

interface Rendered extends RenderedControl {
  displayed: string;
}

function renderedControls(step: number): Rendered[] {
  api.showStep(step);
  const app = document.getElementById("app")!;
  // Declared non-return controls (submission declarations, the mode toggle) carry data-non-return.
  return [...app.querySelectorAll<HTMLElement>("select:not([data-non-return]), input[type=checkbox]:not([data-non-return])")].map((element) => ({
    key: element.getAttribute("data-field-control"),
    step,
    control: element.tagName === "SELECT" ? "select" : "checkbox",
    options: element.tagName === "SELECT"
      ? [...(element as HTMLSelectElement).options].map((option) => option.value).filter((value) => value !== "")
      : ["false", "true"],
    displayed: element.tagName === "SELECT" ? (element as HTMLSelectElement).value : String((element as HTMLInputElement).checked),
  }));
}

function displayedAnswers(controls: readonly Rendered[]): Map<string, string> {
  const displayed = new Map<string, string>();
  for (const control of controls) if (control.key && !displayed.has(control.key)) displayed.set(control.key, control.displayed);
  return displayed;
}

function controlFor(contract: QuestionContract): HTMLSelectElement | HTMLInputElement | null {
  api.showStep(contract.step);
  return document.querySelector(`[data-field-control="${contract.key}"]:is(select, input[type=checkbox])`);
}

function answerThroughControl(control: HTMLSelectElement | HTMLInputElement, answer: AnswerContract): void {
  if (control instanceof HTMLSelectElement) control.value = String(answer.ui);
  else control.checked = answer.ui === true;
  control.dispatchEvent(new Event("change", { bubbles: true }));
}

/**
 * Figures the form recalculates from other figures after any change
 * (types.ts: the closing reserve is derived, dividends inferred on load,
 * and this year's creditors are the owner's own figure plus the tax). They
 * are not answers, so a setter is not judged on them. The figure the owner
 * typed for creditors is one, and is.
 */
const DERIVED_PATHS = ["balanceSheet.current.profitAndLossReserve", "balanceSheet.current.creditorsDueWithinOneYear", "dividendsPaid"];

function leaves(value: unknown, path = "", out = new Map<string, string>()): Map<string, string> {
  if (value !== null && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) leaves(item, path ? `${path}.${key}` : key, out);
  } else {
    out.set(path, JSON.stringify(value));
  }
  return out;
}

function setterViolations(where: string, expected: ReturnInput, actual: ReturnInput): string[] {
  const a = leaves(expected);
  const b = leaves(actual);
  const differing = [...new Set([...a.keys(), ...b.keys()])]
    .filter((path) => !DERIVED_PATHS.includes(path) && a.get(path) !== b.get(path))
    .map((path) => `${path}: expected ${a.get(path) ?? "absent"}, stored ${b.get(path) ?? "absent"}`);
  return differing.length === 0 ? [] : [`${where}: ${differing.join("; ")}`];
}

const contexts = questionContexts();
const observe = modelObserver(QUESTION_CONTRACTS);

/**
 * happy-dom holds nodes through WeakRefs, and V8 keeps every dereferenced
 * WeakRef target alive until the current job ends. A loop that renders
 * thousands of contexts without yielding therefore retains every DOM tree
 * it built; a periodic turn of the event loop lets them go.
 */
async function breathe(index: number): Promise<void> {
  if (index % 16 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
}

/** The first grid context where a question is shown and the return could otherwise be filed. */
function fileableContext(contract: QuestionContract, extra: (context: QuestionContext) => boolean = () => true): QuestionContext {
  const found = contexts.find((context) =>
    shown(contract, context.input) && fileableFor(contract, observe(context.input)) && extra(context));
  if (!found) throw new Error(`${contract.key}: never shown in a fileable context`);
  return found;
}

const sectionToggles = QUESTION_CONTRACTS.filter((c) => c.answers.some((a) => "present" in a.stored));

describe("question rules in the rendered form", () => {

  it("rule 1: opening a section shows its inputs", () => {
    for (const contract of sectionToggles) {
      const closed = contract.answers.find((a) => "present" in a.stored && !a.stored.present)!;
      const open = contract.answers.find((a) => "present" in a.stored && a.stored.present)!;
      const context = fileableContext(contract, (candidate) => {
        const shut = structuredClone(candidate.input);
        closed.write(shut);
        return shown(contract, shut) && candidate.factors.period !== "long";
      });
      const shut = structuredClone(context.input);
      closed.write(shut);
      loadContext(shut);
      const inputs = () => {
        api.showStep(contract.step);
        return [...document.querySelectorAll("[data-field-control]")]
          .filter((element) => element.getAttribute("data-field-control")!.startsWith(`${contract.key}.`)).length;
      };
      const before = inputs();
      answerThroughControl(controlFor(contract)!, open);
      expect(inputs(), `${contract.key} in ${context.id}`).toBeGreaterThan(before);
    }
  }, 120_000);

  it("rule 4: every real control stores exactly its contracted answer and keeps it through save and load", async () => {
    const violations: string[] = [];
    let loads = 0;
    for (const contract of QUESTION_CONTRACTS) {
      const context = fileableContext(contract);
      for (const answer of contract.answers) {
        await breathe(loads++);
        loadContext(context.input);
        const control = controlFor(contract); // rendering the step may fill empty groups
        const before = structuredClone(api.state());
        if (!control) {
          violations.push(`${contract.key} in ${context.id}: no control rendered`);
          continue;
        }
        answerThroughControl(control, answer);
        const expected = structuredClone(before);
        answer.write(expected);
        answer.uiAlso?.(expected);
        const where = `${contract.key}=${String(answer.ui)} in ${context.id}`;
        violations.push(...setterViolations(where, expected, api.state()));
        loadContext(JSON.parse(api.save()).input);
        violations.push(...setterViolations(`${where} after save and load`, expected, api.state()));
      }
    }
    expect(violations).toEqual([]);
  }, 300_000);
});

/** What the owner reads as a control's label: its <label for>, or the label wrapping it less the control's own text. */
function renderedLabel(control: HTMLSelectElement | HTMLInputElement): string | undefined {
  const own = control.id ? document.querySelector(`label[for="${CSS.escape(control.id)}"]`) : null;
  if (own) return own.textContent!.trim();
  const wrapping = control.closest("label");
  if (!wrapping) return undefined;
  return wrapping.textContent!.replace(control.textContent ?? "", "").trim();
}

/** A context that renders the question, with a row to render a per-row question on. */
function copyContext(contract: QuestionContract): QuestionContext {
  return fileableContext(contract, (context) =>
    !contract.key.includes("[]") || (context.input.participatorLoans?.repayments.length ?? 0) > 0);
}

/**
 * The words on the form are the contract's words (D14: each contract carries
 * its label and help text, and the ledger prints them for review). Each
 * signpost line is help on its confirmation, so this also holds every
 * excluded situation to the screen its confirmation sits on.
 */
describe("the question copy", () => {
  it("every question renders with its contracted label, help and option text", () => {
    const violations: string[] = [];
    for (const contract of QUESTION_CONTRACTS) {
      const context = copyContext(contract);
      loadContext(context.input);
      const control = controlFor(contract);
      const where = `${contract.key} in ${context.id}`;
      if (!control) {
        violations.push(`${where}: no control rendered`);
        continue;
      }
      const label = renderedLabel(control);
      if (label !== contract.copy.label) violations.push(`${where}: label ${JSON.stringify(label)}, contract ${JSON.stringify(contract.copy.label)}`);
      const text = document.getElementById("app")!.textContent!;
      for (const line of contract.copy.help ?? []) if (!text.includes(line)) violations.push(`${where}: help not on the step: ${line}`);
      if (control instanceof HTMLSelectElement) {
        const rendered = Object.fromEntries([...control.options].filter((o) => o.value !== "").map((o) => [o.value, o.textContent!.trim()]));
        if (JSON.stringify(rendered) !== JSON.stringify(contract.copy.options ?? {})) {
          violations.push(`${where}: options ${JSON.stringify(rendered)}, contract ${JSON.stringify(contract.copy.options)}`);
        }
      } else if (contract.copy.options) {
        violations.push(`${where}: a checkbox has no options`);
      }
    }
    expect(violations).toEqual([]);
  });
});

describe("planted defects in the rendered form", () => {
  it("rule 1: detects a question rendered where it should not be shown", () => {
    const context = contexts.find((c) => c.factors.entity === "partnership")!;
    loadContext(context.input);
    const controls = RETURN_STEPS.flatMap(renderedControls);
    controls.push({ key: "eligibility.confirmedNoSituations", step: 0, control: "checkbox", options: ["false", "true"], displayed: "false" });
    // The checker's own diagnostic, not owner text: the key and context, and the rule that caught it.
    expect(renderedViolations(QUESTION_CONTRACTS, context.id, api.state(), controls)
      .filter((v) => v.startsWith(`eligibility.confirmedNoSituations in ${context.id}`)))
      .toEqual([expect.stringContaining("should not be shown")]);
  });

  it("rule 4: detects a control whose setter is disconnected", () => {
    const contract = QUESTION_CONTRACTS.find((c) => c.key === "taxPath.confirmedNoExclusions")!;
    const context = fileableContext(contract);
    const untouched = structuredClone(context.input);
    delete untouched.taxPath!.confirmedNoExclusions;
    loadContext(untouched);
    const live = controlFor(contract)!;
    const before = structuredClone(api.state());
    const disconnected = live.cloneNode(true) as HTMLInputElement; // a clone carries no listeners
    live.replaceWith(disconnected);
    const answer = contract.answers.find((a) => a.ui === true)!;
    answerThroughControl(disconnected, answer);
    const expected = structuredClone(before);
    answer.write(expected);
    expect(setterViolations("disconnected", expected, api.state())).not.toEqual([]);
  });

  it("rule 4: detects a stored state that does not behave like what its control displays", () => {
    const context = contexts[0]!;
    loadContext(context.input);
    const state = structuredClone(api.state());
    const controls = RETURN_STEPS.flatMap(renderedControls);
    const divergent: Observer = (input) => {
      const seen = observe(input);
      if (input.balanceSheet.ownsResidentialProperty !== undefined) return seen;
      return { ...seen, findings: [...seen.findings, "warning|balanceSheet.ownsResidentialProperty|absent"].sort() };
    };
    expect(displayViolations(QUESTION_CONTRACTS, context.id, state, displayedAnswers(controls), divergent)
      .filter((v) => v.startsWith(`balanceSheet.ownsResidentialProperty in ${context.id}`)))
      .toEqual([expect.stringContaining("displayed answer false")]);
  });
});
