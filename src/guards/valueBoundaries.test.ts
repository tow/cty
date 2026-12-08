import { describe, expect, it } from "vitest";
import { isLegalStructuralSignature, REVIEWED_OBLIGATIONS } from "./filingUniverse.ts";
import { SIDES, VALUE_BOUNDARIES } from "../testing/valueBoundaries.ts";




describe("named value boundaries", () => {
  it("are declared once, on legal structures, with three sides each", () => {
    expect(new Set(VALUE_BOUNDARIES.map((b) => b.id)).size).toBe(VALUE_BOUNDARIES.length);
    for (const boundary of VALUE_BOUNDARIES) {
      expect(isLegalStructuralSignature(boundary.structure), boundary.id).toBe(true);
      for (const side of SIDES) expect(boundary.expect[side], `${boundary.id} ${side}`).toBeDefined();
    }
  });

  it("the reviewed value obligations point at boundaries that exist", () => {
    const ids = new Set(VALUE_BOUNDARIES.map((b) => b.id));
    for (const obligation of REVIEWED_OBLIGATIONS) {
      const match = /valueBoundaries\.test\.ts: ([a-z0-9-]+)/.exec(obligation.witness);
      if (match) expect(ids.has(match[1]!), `${obligation.id} cites boundary ${match[1]}`).toBe(true);
    }
  });
});
