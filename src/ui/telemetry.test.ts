import { describe, expect, it } from "vitest";
import { daysToDeadline, stepCode, turnoverBand } from "./telemetry.ts";
import { validate } from "../engine/refusals.ts";
import { questionContexts } from "../testing/questionContexts.ts";
import { SCOPE_REFUSAL_CLASS_IDS } from "../testing/scopeRefusalClasses.ts";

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
    for (const id of SCOPE_REFUSAL_CLASS_IDS) expect(id, id).toMatch(CODE);
    for (const context of questionContexts()) {
      for (const f of validate(context.input)) if (f.code) expect(f.code, f.code).toMatch(CODE);
    }
  });
});
