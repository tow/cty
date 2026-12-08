// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import type { ReturnInput } from "../model/types.ts";
import { validate } from "../engine/refusals.ts";
import { QUESTION_CONTRACTS } from "../testing/questionContracts.ts";
import { questionContexts, type QuestionContext } from "../testing/questionContexts.ts";
import { fileableFor, modelObserver, shown } from "../testing/questionChecks.ts";
import { copyViolations, refusalClosingViolations, signpostShapeViolations } from "../testing/copyRules.ts";
import { OTHER_SOFTWARE } from "../engine/exclusions.ts";
import { FACT_QUESTIONS, SCOPE_FACTS } from "../testing/questionPlacement.ts";

/**
 * Rule 5: what the owner reads (D14 wording standard). Every label, note and
 * list line the return-input steps render, in every context where a control
 * can appear, and every finding the validator can raise across the grid, is
 * held to the copy rules; and a confirmation that covers one fact is a single
 * sentence, never a one-item list with a separate tick.
 */

interface TestApi {
  load: (text: string) => boolean;
  state: () => ReturnInput;
  showStep: (index: number) => void;
  view: (name: "help" | "about" | "notice" | "reports") => HTMLElement;
  setErrorReports: (on: boolean) => void;
  clearReportsChoice: () => void;
  setUpdating: (u: { version: string; percent: number | null } | null) => void;
  setTipUrl: (url: string | null) => void;
  tip: (where: "about" | "afterFiling") => HTMLElement | null;
}

let api: TestApi;
const contexts = questionContexts();
const observe = modelObserver(QUESTION_CONTRACTS);

beforeAll(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  localStorage.setItem("cty-notice-accepted", "1");
  await import("./main.ts");
  api = (globalThis as { __ctyTest?: TestApi }).__ctyTest!;
});

/** One context per contract where it is shown and fileable, plus the corners. */
function sampleContexts(): QuestionContext[] {
  const picked = new Map<string, QuestionContext>();
  for (const contract of QUESTION_CONTRACTS) {
    const found = contexts.find((c) => shown(contract, c.input) && fileableFor(contract, observe(c.input)));
    if (found) picked.set(found.id, found);
  }
  for (const corner of ["partnership", "unavailable", "register-contradicted"]) {
    const found = contexts.find((c) => c.factors.entity === corner);
    if (found) picked.set(found.id, found);
  }
  const long = contexts.find((c) => c.factors.period === "long" && c.factors.loans === "with-repayment");
  if (long) picked.set(long.id, long);
  return [...picked.values()];
}

function textOf(root: HTMLElement, where: string): { where: string; text: string }[] {
  const out: { where: string; text: string }[] = [];
  for (const el of root.querySelectorAll<HTMLElement>("label, p, li, h2, h3, .field-finding, option, button")) {
    const text = (el.childNodes.length ? [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(" ") : el.textContent) ?? "";
    if (text.trim()) out.push({ where: `${where} <${el.tagName.toLowerCase()}>`, text });
  }
  return out;
}

function renderedText(step: number): { where: string; text: string }[] {
  api.showStep(step);
  const app = document.getElementById("app")!;
  const out: { where: string; text: string }[] = [];
  for (const el of app.querySelectorAll<HTMLElement>("label, p, li, h2, h3, .field-finding, option")) {
    const text = (el.childNodes.length ? [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(" ") : el.textContent) ?? "";
    if (text.trim()) out.push({ where: `step ${step} <${el.tagName.toLowerCase()}>`, text });
  }
  return out;
}

function renderedLists(step: number): { lead: string; items: number }[] {
  api.showStep(step);
  return [...document.getElementById("app")!.querySelectorAll("ul")].map((ul) => ({
    lead: ul.previousElementSibling?.textContent ?? "",
    items: ul.querySelectorAll("li").length,
  }));
}

describe("rule 5: what the owner reads", () => {
  it("every label, note and list line on the return-input steps is in the owner's words", () => {
    const violations = new Set<string>();
    for (const context of sampleContexts()) {
      expect(api.load(JSON.stringify({ input: context.input }))).toBe(true);
      for (const step of [0, 1, 2, 3, 4]) {
        for (const { where, text } of renderedText(step)) for (const v of copyViolations(where, text)) violations.add(v);
        for (const v of signpostShapeViolations(`step ${step}`, renderedLists(step))) violations.add(v);
      }
    }
    expect([...violations].sort()).toEqual([]);
  }, 300_000);

  it("the review and Companies House steps, the help and the first-run notice are in the owner's words", () => {
    const violations = new Set<string>();
    const context = sampleContexts()[0]!;
    expect(api.load(JSON.stringify({ input: context.input }))).toBe(true);
    // The review shows the tax working, where the statutory names are the point.
    for (const { where, text } of renderedText(5)) for (const v of copyViolations(where, text, { jargonAllowed: true })) violations.add(v);
    for (const { where, text } of renderedText(6)) for (const v of copyViolations(where, text)) violations.add(v);
    for (const { where, text } of textOf(api.view("help"), "help")) for (const v of copyViolations(where, text, { voiceAllowed: true })) violations.add(v);
    for (const { where, text } of textOf(api.view("notice"), "notice")) for (const v of copyViolations(where, text)) violations.add(v);
    // The About names the protocol modules it credits; otherwise the owner's words.
    for (const { where, text } of textOf(api.view("about"), "about")) for (const v of copyViolations(where, text, { voiceAllowed: true, jargonAllowed: true })) violations.add(v);
    // The error-report question, and the same choice in the About (strict rules there too).
    api.setErrorReports(true);
    api.clearReportsChoice();
    for (const { where, text } of textOf(api.view("reports"), "error reports")) for (const v of copyViolations(where, text)) violations.add(v);
    for (const { where, text } of textOf(api.view("about"), "about")) {
      if (text.includes("rror report")) for (const v of copyViolations(where, text)) violations.add(v);
    }
    api.setErrorReports(false);
    // The tip ask, wherever it shows: held to the strict rules even on the About.
    api.setTipUrl("https://example.com/tip");
    for (const at of ["about", "afterFiling"] as const) {
      for (const { where, text } of textOf(api.tip(at)!, `tip (${at})`)) for (const v of copyViolations(where, text)) violations.add(v);
    }
    api.setTipUrl(null);
    // The Updating screen.
    api.setUpdating({ version: "9.9.9", percent: 42 });
    for (const { where, text } of textOf(document.querySelector(".updating")!, "updating")) for (const v of copyViolations(where, text)) violations.add(v);
    api.setUpdating(null);
    expect([...violations].sort()).toEqual([]);
  }, 120_000);

  it("every finding the validator can raise is in the owner's words", () => {
    const violations = new Set<string>();
    for (const context of contexts) {
      for (const finding of validate(context.input)) {
        for (const v of copyViolations(`finding ${finding.code ?? finding.field}`, finding.message)) violations.add(v);
      }
      // Each contract's answers, so refusal and unanswered messages are seen too.
      for (const contract of QUESTION_CONTRACTS) {
        for (const answer of contract.answers) {
          const input = structuredClone(context.input);
          answer.write(input);
          for (const finding of validate(input)) {
            for (const v of copyViolations(`finding ${finding.code ?? finding.field}`, finding.message)) violations.add(v);
          }
        }
      }
    }
    expect([...violations].sort()).toEqual([]);
  }, 300_000);

  it("every refusal closes with one sentence, and CTY is called CTY", () => {
    expect(OTHER_SOFTWARE).toBe("Use other Corporation Tax software or an accountant.");
    // The rules catch the variants they replace (negative controls).
    for (const variant of [
      "Speak to an accountant, or file through other software.",
      "Use other Corporation Tax/accounts software or get professional advice.",
      "A company on that list needs other Corporation Tax software or an accountant.",
      "The limit this tool supports.",
    ]) expect(copyViolations("control", variant), variant).not.toEqual([]);
    expect(copyViolations("control", `CTY can't prepare that. ${OTHER_SOFTWARE}`)).toEqual([]);
    const violations = new Set<string>();
    for (const context of contexts) {
      const inputs = [context.input];
      for (const contract of QUESTION_CONTRACTS) {
        for (const answer of contract.answers) {
          const input = structuredClone(context.input);
          answer.write(input);
          inputs.push(input);
        }
      }
      for (const input of inputs) {
        for (const finding of validate(input)) {
          const code = finding.code ?? "";
          if (finding.severity !== "error" || !code.startsWith("scope.") || code.startsWith("scope.unanswered.")) continue;
          for (const v of refusalClosingViolations(`finding ${code}`, finding.message)) violations.add(v);
        }
      }
    }
    expect([...violations].sort()).toEqual([]);
  }, 300_000);

  it("lets a line's name be quoted from a document the owner holds, and nowhere else", () => {
    expect(copyViolations("t", "On last year's tax computation from CTY, this is “Main pool written down value carried forward”.")).toEqual([]);
    expect(copyViolations("t", "Enter the main pool value carried forward.")).not.toEqual([]);
  });

  it("a confirmation covering one fact is one sentence, not a one-item list", () => {
    // Facts sharing a situation share a line (D14), so count situations, not facts.
    const situationOf = new Map(SCOPE_FACTS.map((f) => [f.id, f.situation]));
    const perKey = new Map<string, Set<string>>();
    for (const [fact, keys] of Object.entries(FACT_QUESTIONS)) {
      for (const key of keys) (perKey.get(key) ?? perKey.set(key, new Set()).get(key)!).add(situationOf.get(fact)!);
    }
    for (const [key, situations] of perKey) {
      const facts = situations.size;
      const contract = QUESTION_CONTRACTS.find((c) => c.key === key)!;
      if (contract.control !== "checkbox" || !contract.required) continue;
      const context = contexts.find((c) => shown(contract, c.input) && fileableFor(contract, observe(c.input)))!;
      expect(api.load(JSON.stringify({ input: context.input }))).toBe(true);
      api.showStep(contract.step);
      const box = document.querySelector(`[data-field-control="${key}"]`)!;
      const card = box.closest(".card") ?? document.getElementById("app")!;
      const list = [...card.querySelectorAll("ul")].find((ul) => ul.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING);
      if (facts === 1) expect(list, `${key}: one fact, so no list`).toBeUndefined();
      else expect(list?.querySelectorAll("li").length, `${key}: the list names every fact`).toBe(facts);
    }
  }, 120_000);
});
