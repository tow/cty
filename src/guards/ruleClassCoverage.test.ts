import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SINGLE_STATE_ASSERTS } from "./ruleClassCoverage.ts";
import { materializeFilingCase, structuralCaseId, type FilingStructuralCase } from "../testing/filingCase.ts";
import { isLegalStructuralSignature, observeFiling, ruleInputTuples, ruleInputs } from "./filingUniverse.ts";

/**
 * The coverage count: combinations of rule-input sign classes our documents
 * have shown each reachable HMRC assert. Held in three ways: every reachable
 * assert has been shown at least one; every assert shown only one has a
 * reviewed reason; no reason is stale.
 */
interface PerAssert { context: string; id: string; code: string; boxes: string[]; combinations: number; tuples: string[] }
const report = JSON.parse(readFileSync(new URL("./filing-universe-report.json", import.meta.url), "utf8")) as {
  ruleClassCoverage: { asserts: number; combinationsExercised: number; singleState: number; perAssert: PerAssert[] };
  schematronRuleCoverage: { reachable: number; unreachableContexts: string[]; emittedElementPathList: string[] };
};
const index = JSON.parse(readFileSync(new URL("../testing/schematron-rules.json", import.meta.url), "utf8")) as {
  rules: { context: string; asserts: { id: string; code: string | null; message: string; references: string[] }[] }[];
};
const covering = JSON.parse(readFileSync(new URL("./covering-set.json", import.meta.url), "utf8")) as {
  cases: FilingStructuralCase[];
  targets: { ruleInputCombinations: number; factorValues: number };
};
const coverage = report.ruleClassCoverage;

describe("rule-input class coverage", () => {
  it("covers exactly the asserts of the reachable rules", () => {
    const unreachable = new Set(report.schematronRuleCoverage.unreachableContexts);
    const expected = index.rules.filter((r) => !unreachable.has(r.context)).reduce((n, r) => n + r.asserts.length, 0);
    expect(coverage.asserts).toBe(expected);
    expect(coverage.perAssert).toHaveLength(expected);
    expect(coverage.combinationsExercised).toBe(coverage.perAssert.reduce((n, a) => n + a.combinations, 0));
  });

  it("every reachable assert has been shown at least one combination", () => {
    expect(coverage.perAssert.filter((a) => a.combinations === 0).map((a) => a.code)).toEqual([]);
  });

  it("every assert shown only one combination has a reviewed reason, and no reason is stale", () => {
    const single = coverage.perAssert.filter((a) => a.combinations === 1).map((a) => a.code).sort();
    const reviewed = SINGLE_STATE_ASSERTS.map((r) => r.code).sort();
    expect(single, "single-state asserts without a reason (a rule the universe exercises one way — a factor gap?)").toEqual(reviewed);
    expect(coverage.singleState).toBe(single.length);
  });

  it("the covering set reaches every rule-input combination and every factor value the universe reaches", { timeout: 120_000 }, () => {
    const emitted = new Set(report.schematronRuleCoverage.emittedElementPathList);
    const inputs = ruleInputs(index, emitted);
    const reached = new Set<string>();
    const values = new Set<string>();
    for (const record of covering.cases) {
      expect(isLegalStructuralSignature(record.signature) && structuralCaseId(record.signature) === record.id, `covering set names ${record.id}, which the universe no longer has`).toBe(true);
      for (const submission of observeFiling(materializeFilingCase(record)).submissions) for (const t of ruleInputTuples(submission, inputs)) reached.add(t);
      for (const [f, v] of Object.entries(record.signature)) values.add(`${f}=${v}`);
    }
    expect(reached.size).toBe(coverage.combinationsExercised);
    expect(values.size).toBe(covering.targets.factorValues);
    expect(covering.cases.length).toBeLessThan(200);
  });
});
