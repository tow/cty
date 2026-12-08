import { describe, expect, it } from "vitest";
import { QUESTION_CONTRACTS } from "./questionContracts.ts";
import { questionContexts } from "./questionContexts.ts";
import {
  hiddenEffectViolations,
  modelObserver,
  meaningViolations,
} from "./questionChecks.ts";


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
});
