import { describe, expect, it } from "vitest";
import { daysToDeadline, stepCode, turnoverBand } from "./telemetry.ts";
import { validate } from "../engine/refusals.ts";
import { questionContexts } from "../testing/questionContexts.ts";
import { readFileSync, readdirSync } from "node:fs";
import { REFUSED_ENTITY_LABELS } from "../engine/eligibility.ts";

/**
 * Every refusal or finding code the engine can raise: the literal codes in
 * its source, and one per refused legal entity (built from the entity).
 */
function engineCodes(): string[] {
  const dir = new URL("../engine/", import.meta.url);
  const literals = readdirSync(dir).filter((f) => f.endsWith(".ts") && !f.includes(".test."))
    .flatMap((f) => [...readFileSync(new URL(f, dir), "utf8").matchAll(/["'`](scope\.[A-Za-z0-9._,-]+)["'`]/g)].map((m) => m[1]!));
  const entities = Object.keys(REFUSED_ENTITY_LABELS).map((entity) => `scope.entity.${entity}`);
  return [...new Set([...literals, ...entities])];
}

/** What the Rust core accepts as a code (`reports.rs`, Kind::Code). */
const CODE = /^[A-Za-z0-9._,-]{1,120}$/;

describe("statistics values (D25)", () => {
  it("bands turnover", () => {
    expect([0, 9_999_99, 10_000_00, 84_999_99, 85_000_00, 1_000_000_00, 1_000_000_01].map(turnoverBand))
      .toEqual(["nil", "under_10k", "10k_85k", "10k_85k", "85k_250k", "250k_1m", "over_1m"]);
  });

  it("counts the days to the filing deadline, twelve months after the period ends", () => {
    expect(daysToDeadline("2026-03-31", new Date("2026-12-07T10:00:00Z"))).toBe(114);
    expect(daysToDeadline("2025-03-31", new Date("2026-12-07T10:00:00Z"))).toBe(0);
  });

  it("names steps as codes", () => {
    expect(stepCode("Income & expenses")).toBe("income-expenses");
    expect(stepCode("Review & file")).toBe("review-file");
  });

  it("every refusal and finding code CTY can raise is one the Rust core accepts", () => {
    const codes = engineCodes();
    expect(codes.length).toBeGreaterThan(0);
    for (const code of codes) expect(code, code).toMatch(CODE);
    for (const context of questionContexts()) {
      for (const f of validate(context.input)) if (f.code) expect(f.code, f.code).toMatch(CODE);
    }
  });
});
