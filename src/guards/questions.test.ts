// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import type { ReturnInput } from "../model/types.ts";
import { QUESTION_CONTRACTS } from "../testing/questionContracts.ts";
import { questionContexts } from "../testing/questionContexts.ts";
import {
  displayViolations,
  inventoryViolations,
  modelObserver,
  renderedViolations,
  type RenderedControl,
} from "../testing/questionChecks.ts";
import {
  localityFindingFields,
  modelLeafDomains,
  NON_QUESTIONS,
  scanControlCreation,
} from "./questionInventory.ts";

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
  await import("../ui/main.ts");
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





describe("question rules in the rendered form", () => {
  it("rule 1 and rule 4: every grid context shows exactly the contracted questions, and each stored state behaves like what its control displays", async () => {
    const violations: string[] = [];
    const rendered = new Set<string>();
    for (const [index, context] of contexts.entries()) {
      await breathe(index);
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
});

describe("planted defects in the rendered form", () => {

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
