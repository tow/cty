import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fyParams } from "./financialYears.ts";

/**
 * The last financial year whose figures architecture.md's "Statutory
 * figures" table records as checked against HMRC's published rates. Raising
 * it is the release step in testing.md ("Statutory figures"), never a way to
 * make this test pass.
 */
const CHECKED_THROUGH_FY = 2027;

describe("statutory figures", () => {
  it("table no financial year beyond the last one checked against its source", () => {
    expect(
      () => fyParams(CHECKED_THROUGH_FY + 1),
      `FY${CHECKED_THROUGH_FY + 1} is tabled: check its row against OOTLAR Annex A, update architecture.md's "Statutory figures", then raise CHECKED_THROUGH_FY`,
    ).toThrow();
  });

  it("give every per-financial-year parameter a sourced row", () => {
    const architecture = readFileSync("architecture.md", "utf8");
    const sourced = new Set([...architecture.matchAll(/`fyParams\(\)\.(\w+)`(?:, `\.(\w+)`)?/g)].flatMap((m) => m.slice(1).filter(Boolean)));
    const params = Object.keys(fyParams(2023)).filter((k) => k !== "year");
    expect(params.filter((k) => !sourced.has(k))).toEqual([]);
  });
});
