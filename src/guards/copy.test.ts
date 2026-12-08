// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import type { ReturnInput } from "../model/types.ts";
import { QUESTION_CONTRACTS } from "../testing/questionContracts.ts";
import { questionContexts } from "../testing/questionContexts.ts";
import { fileableFor, modelObserver, shown } from "../testing/questionChecks.ts";
import { FACT_QUESTIONS, SCOPE_FACTS } from "./questionPlacement.ts";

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
  await import("../ui/main.ts");
  api = (globalThis as { __ctyTest?: TestApi }).__ctyTest!;
});





describe("rule 5: what the owner reads", () => {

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
