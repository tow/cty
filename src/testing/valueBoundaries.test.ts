import { describe, expect, it } from "vitest";
import { validate } from "../engine/refusals.ts";
import { buildIRenvelope, type Attachments } from "../docs/ct600.ts";
import { filingPlan } from "../docs/filingPlan.ts";
import { extractBoxes } from "../docs/boxes.ts";
import { balanceInput, materializeFilingCase } from "./filingCase.ts";
import { isLegalStructuralSignature, REVIEWED_OBLIGATIONS } from "../guards/filingUniverse.ts";
import { SIDES, VALUE_BOUNDARIES, valueBoundaryInputs, withinNineMonths, type BoxExpectation } from "./valueBoundaries.ts";

/**
 * Plan 2.6: every named value boundary, one pound (or one day) below, at and
 * above the limit, shows the boxes it is declared to show — at the document
 * level, from the same emitter that files. The deterministic corpus puts the
 * same documents through HMRC's schema and business rules.
 */
const ATTACHMENTS: Attachments = { computationsBase64: "eA==", accountsBase64: "eA==" };

function boxesOf(input: ReturnType<typeof materializeFilingCase>): Map<string, string> {
  const plan = filingPlan(input);
  expect(plan.parts, "boundaries are placed on single-return periods").toHaveLength(1);
  const spec = plan.parts[0]!;
  return new Map(extractBoxes(buildIRenvelope(spec.input, spec.computation, ATTACHMENTS, undefined, spec.options)).map((b) => [b.box, b.value]));
}

function holds(boxes: Map<string, string>, expectation: BoxExpectation): string | undefined {
  const value = boxes.get(expectation.box);
  if ("text" in expectation) return value === expectation.text ? undefined : `box ${expectation.box} is ${value ?? "absent"}, expected ${expectation.text}`;
  const actual = value === undefined ? "absent" : Number(value) === 0 ? "zero" : Number(value) > 0 ? "positive" : "negative";
  return actual === expectation.is ? undefined : `box ${expectation.box} is ${actual}${value === undefined ? "" : ` (${value})`}, expected ${expectation.is}`;
}

describe("named value boundaries", () => {
  it("are declared once, on legal structures, with three sides each", () => {
    expect(new Set(VALUE_BOUNDARIES.map((b) => b.id)).size).toBe(VALUE_BOUNDARIES.length);
    for (const boundary of VALUE_BOUNDARIES) {
      expect(isLegalStructuralSignature(boundary.structure), boundary.id).toBe(true);
      for (const side of SIDES) expect(boundary.expect[side], `${boundary.id} ${side}`).toBeDefined();
    }
  });

  for (const boundary of VALUE_BOUNDARIES) {
    it(`${boundary.id}: below, at and above show what the limit prescribes`, () => {
      const failures: string[] = [];
      for (const side of SIDES) {
        const input = materializeFilingCase(boundary.structure);
        boundary.place(input, side);
        balanceInput(input);
        const errors = validate(input).filter((f) => f.severity === "error");
        const expected = boundary.expect[side];
        if ("refused" in expected) {
          if (!errors.some((e) => e.code === expected.refused)) failures.push(`${side}: expected refusal ${expected.refused}, got ${errors.map((e) => e.code ?? e.message).join("; ") || "acceptance"}`);
          continue;
        }
        if (errors.length) {
          failures.push(`${side}: refused — ${errors.map((e) => e.message).join(" ")}`);
          continue;
        }
        const boxes = boxesOf(input);
        for (const expectation of expected) {
          const problem = holds(boxes, expectation);
          if (problem) failures.push(`${side}: ${problem}`);
        }
      }
      expect(failures).toEqual([]);
    });
  }

  it("the s455 window sides agree with the engine's own window test", () => {
    const boundary = VALUE_BOUNDARIES.find((b) => b.id === "s455-relief-window")!;
    const dates = (side: (typeof SIDES)[number]) => {
      const input = materializeFilingCase(boundary.structure);
      boundary.place(input, side);
      return { end: input.company.periodEnd, date: input.participatorLoans!.repayments[0]!.date };
    };
    expect(withinNineMonths(dates("at").end, dates("at").date)).toBe(true);
    expect(withinNineMonths(dates("above").end, dates("above").date)).toBe(false);
  });

  it("the reviewed value obligations point at boundaries that exist", () => {
    const ids = new Set(VALUE_BOUNDARIES.map((b) => b.id));
    for (const obligation of REVIEWED_OBLIGATIONS) {
      const match = /valueBoundaries\.test\.ts: ([a-z0-9-]+)/.exec(obligation.witness);
      if (match) expect(ids.has(match[1]!), `${obligation.id} cites boundary ${match[1]}`).toBe(true);
    }
  });

  it("every accepted side materialises for the corpus", () => {
    const inputs = valueBoundaryInputs();
    expect(inputs.length).toBe(VALUE_BOUNDARIES.length * 3 - VALUE_BOUNDARIES.flatMap((b) => SIDES.filter((s) => "refused" in b.expect[s])).length);
    for (const { label, input } of inputs) expect(validate(input).filter((f) => f.severity === "error"), label).toEqual([]);
  });
});
