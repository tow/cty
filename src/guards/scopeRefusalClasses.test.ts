import { describe, expect, it } from "vitest";
import { COMPLETENESS_REFUSAL_MATRIX, SCOPE_REFUSAL_MATRIX } from "../testing/refusalWitnesses.ts";
import { SCOPE_COMPLETENESS_CLASS_IDS, SCOPE_REFUSAL_CLASS_IDS } from "./scopeRefusalClasses.ts";

/**
 * The witnesses (CTY's refusalWitnesses.ts, each proved refused by
 * eligibility.test.ts) name exactly the declared classes: a class cannot
 * disappear from either side unnoticed.
 */
describe("refusal witnesses against the declared classes", () => {
  it("one witness for every declared unsupported class, and no other", () => {
    expect([...SCOPE_REFUSAL_MATRIX.map(({ id }) => id)].sort()).toEqual([...SCOPE_REFUSAL_CLASS_IDS].sort());
  });

  it("one witness for every declared completeness class, and no other", () => {
    expect(COMPLETENESS_REFUSAL_MATRIX.map(({ id }) => id).sort()).toEqual([...SCOPE_COMPLETENESS_CLASS_IDS].sort());
  });
});
