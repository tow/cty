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
} from "./questionChecks.ts";
import { contractDomains } from "./questionInventory.ts";

/**
 * The model-level question locks of plan-eligibility-semantics.md, over the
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

  it("cites a recorded decision for every question", () => {
    expect(policyViolations(QUESTION_CONTRACTS, readFileSync("decisions.md", "utf8"))).toEqual([]);
  });
});
