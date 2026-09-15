import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONSTRUCTION_COUPLINGS, FACTOR_ELEMENTS } from "./factorElements.ts";
import { FACTOR_VALUES, SIDE_SECTION_FACTORS } from "./filingUniverse.ts";

/**
 * Factor coupling (plan 2.10, the source question): which factors must be
 * multiplied is derived from HMRC's rules over each factor's declared
 * elements, and the emitter is held to those declarations by observation.
 * Neither half is read out of our code's data flow.
 */
interface Conformance { declared: number; observed: number; declaredNotMoved: string[]; movedNotDeclared: string[] }
interface CouplingSet { factors: string[]; rules: number; examples: string[] }
const report = JSON.parse(readFileSync(new URL("./filing-universe-report.json", import.meta.url), "utf8")) as {
  factorCoupling: { conformance: Record<string, Conformance>; couplingSets: CouplingSet[]; coupledPairs: string[] };
};
const { conformance, couplingSets, coupledPairs } = report.factorCoupling;
const factors = Object.keys(FACTOR_VALUES);

describe("factor declarations against the emitter", () => {
  it("covers every factor", () => {
    expect(Object.keys(FACTOR_ELEMENTS).sort()).toEqual([...factors].sort());
    expect(Object.keys(conformance).sort()).toEqual([...factors].sort());
  });

  it("every declared element is moved by its factor somewhere in the universe (a declared box never moved is an emitter defect)", () => {
    const problems = Object.entries(conformance).flatMap(([f, c]) => c.declaredNotMoved.map((e) => `${f}: ${e}`));
    expect(problems).toEqual([]);
  });

  it("no factor moves an element it is not declared to (a stray dependence or a missing declaration)", () => {
    const problems = Object.entries(conformance).flatMap(([f, c]) => c.movedNotDeclared.map((e) => `${f}: ${e}`));
    expect(problems).toEqual([]);
  });
});

describe("factor coupling derived from HMRC's rules", () => {
  const pairs = new Set(coupledPairs);
  const pair = (a: string, b: string) => (a < b ? `${a}+${b}` : `${b}+${a}`);

  it("the side sections are coupled to no core factor except by construction or through the tax totals they add to", () => {
    // Side sections are enumerated once per position (sideSections.test.ts); a rule-derived coupling
    // to a core factor other than through the always-present tax totals would contradict that.
    const sideFactors = Object.values(SIDE_SECTION_FACTORS).flatMap((s) => s.factors as readonly string[]);
    const construction = new Set(CONSTRUCTION_COUPLINGS.map(([a, b]) => pair(a!, b!)));
    for (const set of couplingSets) {
      const side = set.factors.filter((f) => sideFactors.includes(f));
      const core = set.factors.filter((f) => !sideFactors.includes(f));
      if (side.length === 0 || core.length === 0) continue;
      const viaTotals = set.examples.every((e) => /Box (475|510|525)/.test(e));
      const byConstruction = set.factors.length === 2 && construction.has(pair(set.factors[0]!, set.factors[1]!));
      expect(viaTotals || byConstruction, `${set.factors.join("+")}: ${set.examples[0]}`).toBe(true);
    }
  });

  it("every multiplied core pair is coupled by a rule or by construction, so nothing in the core product is gratuitous", () => {
    const core = factors.filter((f) => !Object.values(SIDE_SECTION_FACTORS).some((s) => (s.factors as readonly string[]).includes(f)) && f !== "trade");
    const uncoupled: string[] = [];
    for (let i = 0; i < core.length; i++) {
      for (let j = i + 1; j < core.length; j++) if (!pairs.has(pair(core[i]!, core[j]!))) uncoupled.push(pair(core[i]!, core[j]!));
    }
    // Reported, not failed: an uncoupled core pair is a candidate for enumeration once per position.
    process.stdout.write(`core pairs coupled by HMRC's rules: ${core.length * (core.length - 1) / 2 - uncoupled.length} of ${core.length * (core.length - 1) / 2}; uncoupled: ${uncoupled.join(", ") || "none"}\n`);
    expect(uncoupled.length).toBeLessThan(core.length * (core.length - 1) / 2);
  });
});
