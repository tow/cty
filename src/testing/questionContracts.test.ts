import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { QUESTION_CONTRACTS } from "./questionContracts.ts";
import { questionContexts } from "./questionContexts.ts";
import {
  domainViolations,
  hiddenEffectViolations,
  modelObserver,
  policyViolations,
  meaningViolations,
  readPath,
} from "./questionChecks.ts";
import { contractDomains } from "../guards/questionInventory.ts";
import { ledger, SCOPE_FACTS } from "../guards/questionPlacement.ts";
import { materializeFilingCase, type FilingStructuralCase } from "./filingCase.ts";
import { placementViolations } from "../guards/questionPlacement.ts";

/**
 * Paths the eligibility validator reads that the grid deliberately does not
 * vary, with the reason. Anything else in the locality report must differ
 * between some two grid contexts, or the grid is a sample, not a proof.
 */
const UNVARIED_DEPENDENCIES: Readonly<Record<string, string>> = {
  eligibility: "group presence; every grid context carries the declaration (older saves are migration tests)",
  "expenses.bankChargesAndInterest.total": "a figure, not a question; drives only a CIC34 warning",
};

/**
 * The model-level question locks of testing.md, over the
 * whole context grid. The rendered-form locks are in src/ui/questions.test.ts
 * and the planted-defect controls in questionMutations.test.ts.
 */
describe("question contracts in the model", () => {
  const contexts = questionContexts();
  const observe = modelObserver(QUESTION_CONTRACTS);

  it("rule 2: wherever a question is shown and the return could be filed, every answer changes something observable, as declared", () => {
    expect(meaningViolations(QUESTION_CONTRACTS, contexts, observe)).toEqual([]);
  }, 300_000);

  it("rule 3: wherever a question is not shown, a stored answer changes nothing observable", () => {
    expect(hiddenEffectViolations(QUESTION_CONTRACTS, contexts, observe)).toEqual([]);
  }, 300_000);

  it("contracts exactly the answers each field's type allows", () => {
    expect(domainViolations(QUESTION_CONTRACTS, contractDomains(QUESTION_CONTRACTS.map((c) => c.key)))).toEqual([]);
  }, 60_000);

  it("varies every path the eligibility validator reads, so rules 2 and 3 are complete over its declared dependencies", () => {
    const report = JSON.parse(readFileSync("src/guards/eligibility-locality.json", "utf8")) as {
      behaviours: { dependencies: string[] }[];
    };
    // A question's own path is flipped by the rules, not varied by the grid.
    const excluded = new Set(QUESTION_CONTRACTS.map((c) => c.key));
    const dependencies = new Set(report.behaviours.flatMap((b) => b.dependencies).filter((p) => !excluded.has(p)));
    const unvaried = [...dependencies].filter((path) => {
      const values = new Set(contexts.map((c) => JSON.stringify(readPath(c.input, path)[0])));
      return values.size < 2 && !(path in UNVARIED_DEPENDENCIES);
    });
    expect(unvaried).toEqual([]);
    for (const path of Object.keys(UNVARIED_DEPENDENCIES)) {
      expect(dependencies.has(path), `${path}: declared unvaried but not a validator dependency`).toBe(true);
    }
  });

  it("sits where the cost model places its fact (D14)", () => {
    expect(placementViolations(QUESTION_CONTRACTS, ledger(SCOPE_FACTS))).toEqual([]);
  });

  it("cites a recorded decision for every question", () => {
    expect(policyViolations(QUESTION_CONTRACTS, readFileSync("decisions.md", "utf8"))).toEqual([]);
  });
});

/**
 * The situations list is read top to bottom by an owner deciding whether any
 * line is theirs, so it is ordered as they think — what the company is, how
 * its accounts are prepared, what happened this period, the catch-all — and
 * within each, the line most owners will need first. The kinds are declared
 * on the lines; the frequencies are the cost model's. Neither order is
 * remembered: this holds the list to both.
 */
describe("the situations list order", () => {
  it("follows kind, then the model's prevalence", async () => {
    const { SITUATION_EXCLUSIONS, EXCLUSION_KIND_ORDER } = await import("../engine/exclusions.ts");
    const prevalence = new Map(SCOPE_FACTS.map((f) => [f.id, f.prevalence]));
    const expected = [...SITUATION_EXCLUSIONS]
      .map((x) => ({ id: x.id, kind: EXCLUSION_KIND_ORDER.indexOf(x.kind ?? "other"), p: prevalence.get(x.id) ?? 0 }))
      .sort((a, b) => a.kind - b.kind || b.p - a.p)
      .map((x) => x.id);
    for (const line of SITUATION_EXCLUSIONS) expect(prevalence.has(line.id), `${line.id} has no fact in the model`).toBe(true);
    expect(SITUATION_EXCLUSIONS.map((x) => x.id)).toEqual(expected);
  });
});

/**
 * Plan 2.7, the document side: the same two model rules over the filing
 * universe's covering set — the structures that reach every rule-input
 * combination and every factor value — so the rules are judged on the
 * return shapes the product actually files, not only the hand-built grid.
 */
describe("question contracts over the filing universe's covering set", () => {
  const covering = JSON.parse(readFileSync("src/guards/covering-set.json", "utf8")) as { cases: FilingStructuralCase[] };
  const contexts = covering.cases.map((record) => ({ id: `universe:${record.id}`, input: materializeFilingCase(record) }));
  const observe = modelObserver(QUESTION_CONTRACTS);

  it("rule 2 holds on every covering structure", () => {
    expect(meaningViolations(QUESTION_CONTRACTS, contexts, observe, false)).toEqual([]);
  }, 300_000);

  it("rule 3 holds on every covering structure", () => {
    expect(hiddenEffectViolations(QUESTION_CONTRACTS, contexts, observe)).toEqual([]);
  }, 300_000);
});
