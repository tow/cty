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
import { contractDomains } from "./questionInventory.ts";
import { REMOVED_SCHEMA_9_FIELDS } from "../engine/eligibility.ts";

/**
 * Paths the eligibility validator reads that the grid deliberately does not
 * vary, with the reason. Anything else in the locality report must differ
 * between some two grid contexts, or the grid is a sample, not a proof.
 */
const UNVARIED_DEPENDENCIES: Readonly<Record<string, string>> = {
  eligibility: "group presence; every grid context carries the declaration (older saves are migration tests)",
  taxPath: "group presence; as above",
  "expenses.bankChargesAndInterest.total": "a figure, not a question; drives only a CIC34 warning",
  "company.cic.hasExcludedActivities": "deprecated schema-8 field, read only for old saves (D10)",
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
    const report = JSON.parse(readFileSync("src/testing/eligibility-locality.json", "utf8")) as {
      behaviours: { dependencies: string[] }[];
    };
    // A question's own path is flipped by the rules, not varied by the grid.
    const excluded = new Set([
      ...REMOVED_SCHEMA_9_FIELDS.map(([group, key]) => `${group}.${key}`),
      ...QUESTION_CONTRACTS.map((c) => c.key),
    ]);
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

  it("cites a recorded decision for every question", () => {
    expect(policyViolations(QUESTION_CONTRACTS, readFileSync("decisions.md", "utf8"))).toEqual([]);
  });
});
