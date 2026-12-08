import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SIDE_SECTION_FACTORS } from "./filingUniverse.ts";

/**
 * The side-section partition (plan 2.10) is checked, not remembered. Our side
 * is the builders' signatures in ct600.ts. HMRC's side is here: the report
 * resolves every business rule's XPaths and classifies each one crossing a
 * section's boundary; a co-presence crossing means an element on one side
 * exists or vanishes with the other, and the factor must go back into the
 * multiplied core.
 */
interface Crossing { context: string; references: string[]; kind: string; message: string }
interface Section { factors: string[]; controlledElementPaths: string[]; crossings: Crossing[]; coPresence: number }

const report = JSON.parse(readFileSync(new URL("./filing-universe-report.json", import.meta.url), "utf8")) as {
  sideSections: { sections: Record<string, Section> };
};
const sections = report.sideSections.sections;

describe("side sections", () => {
  it("the report derives a section for exactly the declared side factors", () => {
    expect(Object.keys(sections).sort()).toEqual(Object.keys(SIDE_SECTION_FACTORS).sort());
    for (const [name, section] of Object.entries(sections)) {
      expect(section.factors).toEqual(SIDE_SECTION_FACTORS[name as keyof typeof SIDE_SECTION_FACTORS].factors);
      expect(section.controlledElementPaths.length, `${name} controls no elements`).toBeGreaterThan(0);
    }
  });

  it("no HMRC rule makes an element inside a side section depend on one outside, or the reverse", () => {
    const coPresences = Object.entries(sections).flatMap(([name, section]) =>
      section.crossings.filter((c) => c.kind === "co-presence").map((c) => `${name}: ${c.context} — ${c.message}`));
    expect(coPresences).toEqual([]);
    for (const section of Object.values(sections)) expect(section.coPresence).toBe(0);
  });

  it("every crossing that remains is arithmetic, a date against the period, an implication on an always-present element, or the root constant", () => {
    const kinds = new Set(Object.values(sections).flatMap((s) => s.crossings.map((c) => c.kind)));
    for (const kind of kinds) {
      expect(["arithmetic", "date-against-period", "implication-on-always-present", "root-constant"]).toContain(kind);
    }
  });
});
