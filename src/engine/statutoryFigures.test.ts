import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { fyParams } from "./financialYears.ts";
import { STATUTORY_FIGURES } from "./statutoryFigures.ts";

/**
 * The last financial year whose figures statutoryFigures.json records as
 * checked against HMRC's published rates. Raising it is the release step in
 * testing.md ("Statutory figures"), never a way to make this test pass.
 */
const CHECKED_THROUGH_FY = 2027;

describe("statutory figures", () => {
  it("table no financial year beyond the last one checked against its source", () => {
    expect(
      () => fyParams(CHECKED_THROUGH_FY + 1),
      `FY${CHECKED_THROUGH_FY + 1} is tabled: check its row against OOTLAR Annex A, update statutoryFigures.json's sources and dates, then raise CHECKED_THROUGH_FY`,
    ).toThrow();
  });

  it("give every figure in the file a sourced, dated row", () => {
    const stated = new Set(STATUTORY_FIGURES.table.flatMap((r) => r.figures ?? []));
    const params = Object.keys(fyParams(2023)).filter((k) => k !== "year").map((k) => `financialYears.${k}`);
    const values = Object.keys(STATUTORY_FIGURES.values);
    expect([...params, ...values].filter((k) => !stated.has(k))).toEqual([]);
    for (const row of STATUTORY_FIGURES.table) {
      expect(row.checked, row.constant).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(row.source, row.constant).not.toBe("");
      for (const figure of row.figures ?? []) {
        const known = figure.startsWith("financialYears.") ? params.includes(figure) : values.includes(figure);
        expect(known, `${row.constant} states ${figure}, which the file does not hold`).toBe(true);
      }
      for (const [, name] of row.source.matchAll(/\[([^\]]+)\]/g)) {
        expect(STATUTORY_FIGURES.sources, `${row.constant} cites [${name}]`).toHaveProperty([name!]);
      }
    }
  });

  it("every tabled year has every parameter", () => {
    const params = Object.keys(fyParams(2023)).filter((k) => k !== "year").sort();
    for (const [year, row] of Object.entries(STATUTORY_FIGURES.financialYears)) {
      expect(Object.keys(row).sort(), `FY${year}`).toEqual(params);
    }
  });

  it("architecture.md's table is the one generated from the file", () => {
    expect(() => execFileSync(process.execPath, ["scripts/gen-statutory-table.mjs", "--check"], { stdio: "pipe" })).not.toThrow();
  });
});
