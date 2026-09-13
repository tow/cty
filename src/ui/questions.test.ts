// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import type { ReturnInput } from "../model/types.ts";
import { QUESTION_CONTRACTS } from "../testing/questionContracts.ts";
import { questionContexts, type QuestionContext } from "../testing/questionContexts.ts";
import {
  displayViolations,
  fileableFor,
  inventoryViolations,
  modelObserver,
  renderedViolations,
  shown,
  type AnswerContract,
  type Observer,
  type QuestionContract,
  type RenderedControl,
} from "../testing/questionChecks.ts";
import {
  localityFindingFields,
  modelLeafDomains,
  NON_QUESTIONS,
  scanControlCreation,
} from "../testing/questionInventory.ts";

/**
 * The question rules that need the real form (plan-eligibility-semantics.md):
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

const RETURN_STEPS = [0, 1, 2, 3, 4];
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
  return [...app.querySelectorAll<HTMLElement>("select, input[type=checkbox]")].map((element) => ({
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
 * (types.ts: the closing reserve is derived, dividends inferred on load).
 * They are not answers, so a setter is not judged on them.
 */
const DERIVED_PATHS = ["balanceSheet.current.profitAndLossReserve", "dividendsPaid"];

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

/** The first grid context where a question is shown and the return could otherwise be filed. */
function fileableContext(contract: QuestionContract, extra: (context: QuestionContext) => boolean = () => true): QuestionContext {
  const found = contexts.find((context) =>
    shown(contract, context.input) && fileableFor(contract, observe(context.input)) && extra(context));
  if (!found) throw new Error(`${contract.key}: never shown in a fileable context`);
  return found;
}

const sectionToggles = QUESTION_CONTRACTS.filter((c) => c.answers.some((a) => "present" in a.stored));

describe("question rules in the rendered form", () => {
  it("rule 1 and rule 4: every grid context shows exactly the contracted questions, and each stored state behaves like what its control displays", () => {
    const violations: string[] = [];
    const rendered = new Set<string>();
    for (const context of contexts) {
      loadContext(context.input);
      const controls = RETURN_STEPS.flatMap(renderedControls);
      for (const control of controls) if (control.key) rendered.add(control.key);
      const state = structuredClone(api.state());
      violations.push(...renderedViolations(QUESTION_CONTRACTS, context.id, state, controls));
      violations.push(...displayViolations(QUESTION_CONTRACTS, context.id, state, displayedAnswers(controls), observe));
    }
    expect(violations).toEqual([]);

    const scan = scanControlCreation();
    expect(scan.violations).toEqual([]);
    expect(inventoryViolations(QUESTION_CONTRACTS, {
      rendered,
      created: scan.keys,
      modelLeaves: new Set(modelLeafDomains().keys()),
      findingFields: localityFindingFields(),
    }, NON_QUESTIONS)).toEqual([]);
  }, 600_000);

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

  it("rule 4: every real control stores exactly its contracted answer and keeps it through save and load", () => {
    const violations: string[] = [];
    for (const contract of QUESTION_CONTRACTS) {
      const context = fileableContext(contract);
      for (const answer of contract.answers) {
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

describe("planted defects in the rendered form", () => {
  it("rule 1: detects a question rendered where it should not be shown", () => {
    const context = contexts.find((c) => c.factors.entity === "partnership")!;
    loadContext(context.input);
    const controls = RETURN_STEPS.flatMap(renderedControls);
    controls.push({ key: "eligibility.mutualTradingIncome", step: 0, control: "select", options: ["no", "yes"], displayed: "" });
    expect(renderedViolations(QUESTION_CONTRACTS, context.id, api.state(), controls))
      .toContain(`eligibility.mutualTradingIncome in ${context.id}: rendered although it should not be shown`);
  });

  it("rule 4: detects a control whose setter is disconnected", () => {
    const contract = QUESTION_CONTRACTS.find((c) => c.key === "taxPath.chargeableGains")!;
    loadContext(fileableContext(contract).input);
    const live = controlFor(contract)!;
    const before = structuredClone(api.state());
    const disconnected = live.cloneNode(true) as HTMLSelectElement; // a clone carries no listeners
    live.replaceWith(disconnected);
    const answer = contract.answers.find((a) => a.ui === "yes")!;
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
    expect(displayViolations(QUESTION_CONTRACTS, context.id, state, displayedAnswers(controls), divergent))
      .toContain(`balanceSheet.ownsResidentialProperty in ${context.id}: the stored state does not behave like the displayed answer false`);
  });

  it("inventory: detects an unkeyed control, a keyed control with no contract, and a non-return control that writes the return", () => {
    const context = contexts[0]!;
    loadContext(context.input);
    const controls = renderedControls(0);
    controls.push({ key: null, step: 0, control: "select", options: [], displayed: "" });
    expect(renderedViolations(QUESTION_CONTRACTS, context.id, api.state(), controls).some((v) => v.includes("no data-field-control")))
      .toBe(true);

    const scan = scanControlCreation(`
      function renderExtra() {
        return labelled("A new question?", yesNoSelect(() => undefined, () => {}), "eligibility.newQuestion");
      }
      function renderHidden() {
        const box = h("input", { type: "checkbox", id: "x" });
        box.addEventListener("change", () => { state.eligibility = {}; });
      }
      function renderReview() { const box = h("input", { type: "checkbox" }); box.addEventListener("change", () => { state.x = 1; }); }
    `);
    expect(scan.keys.has("eligibility.newQuestion")).toBe(true);
    expect(scan.violations.some((v) => v.includes("renderHidden/box"))).toBe(true);
    expect(scan.violations.some((v) => v.includes("renderReview/box has a change handler that touches state"))).toBe(true);
    expect(inventoryViolations(QUESTION_CONTRACTS, {
      rendered: new Set(["eligibility.newQuestion"]),
      created: scan.keys,
      modelLeaves: new Set(),
      findingFields: new Set(),
    }, { modelLeaves: {}, findingFields: {} })).toContain("eligibility.newQuestion: rendered control has no contract");
  });
});
