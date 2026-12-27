import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepare } from "../prepare.ts";
import { compute } from "../engine/compute.ts";
import { lxmlAvailable, oraclePython } from "../testing/oracles.ts";
import { keptInput } from "../testing/keptInput.ts";
import type { ReturnInput } from "../model/types.ts";

/**
 * Permanent regressions (plan 2.2): one exact input per defect a real
 * oracle found, replayed through the complete prepared document and the
 * oracle that found it — never only the unit test that was written after.
 * Each case also carries a liveness check: the input still has the shape
 * that trips the defect, so the case cannot decay into an ordinary return
 * that would pass with the fix deleted.
 *
 * Replay one by hand: npm run regression -- src/testing/regressions/<id>.json
 */

interface Regression {
  id: string;
  found: string;
  defect: string;
  rules: string[];
  input: ReturnInput;
}

const DIR = new URL("../testing/regressions/", import.meta.url);
const regressions: Regression[] = readdirSync(DIR)
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => JSON.parse(readFileSync(new URL(f, DIR), "utf8")) as Regression)
  .map((r) => ({ ...r, input: keptInput(r.input) }));

const PYTHON = oraclePython("IRMARK_ORACLE");
const oracleAvailable = lxmlAvailable(PYTHON);

/** The shape each case must keep for the defect to be reachable. */
const LIVENESS: Record<string, (input: ReturnInput) => void> = {
  "whole-pound-subtraction": (input) => {
    const c = compute(input);
    const floor = (p: number) => Math.floor(p / 100);
    expect(floor(c.tradingProfit) - floor(c.lossesUsed)).not.toBe(floor(c.tradingProfit - c.lossesUsed));
  },
  "fy-apportionment-rounding": (input) => {
    expect(input.company.periodStart < "2024-04-01" && input.company.periodEnd >= "2024-04-01").toBe(true);
    expect(compute(input).fyParts).toHaveLength(2);
  },
  "box-480-when-s455-nil": (input) => {
    const pl = compute(input).participatorLoans!;
    expect(pl.taxChargeable).toBeGreaterThan(0);
    expect(pl.reliefDue).toBe(pl.taxChargeable);
  },
  "a30-rounded-per-row": (input) => {
    const rows = input.participatorLoans!.repayments;
    expect(rows.length).toBeGreaterThan(1);
    const perRow = rows.reduce((s, r) => s + Math.floor(r.amount / 100), 0);
    expect(perRow).not.toBe(Math.floor(rows.reduce((s, r) => s + r.amount, 0) / 100));
  },
  "interest-and-rent-rounding": (input) => {
    const floor = (p: number) => Math.floor(p / 100);
    const interest = input.income.otherIncome;
    const rent = input.property!.grossReceipts - input.property!.expenses;
    expect(floor(interest) + floor(rent)).toBeLessThan(floor(interest + rent));
    expect(input.losses.broughtForward).toBeGreaterThanOrEqual(interest + rent);
  },
  "nine-month-window-boundary": (input) => {
    const dates = input.participatorLoans!.repayments.map((r) => r.date);
    expect(dates).toContain("2025-12-31");
    expect(dates).toContain("2026-01-01");
    const pl = compute(input).participatorLoans!;
    expect(pl.reliefDue).toBeGreaterThan(0);
    expect(pl.reliefDue).toBeLessThan(pl.taxChargeable);
  },
};

describe("permanent regressions", () => {
  it("every case has a liveness check and every check has a case", () => {
    expect(regressions.map((r) => r.id)).toEqual(Object.keys(LIVENESS).sort());
  });

  for (const regression of regressions) {
    it(`${regression.id} still has the shape that trips the defect (${regression.rules.join(", ")})`, () => {
      LIVENESS[regression.id]!(regression.input);
    });
  }

  // One xmllint and one Schematron compile for every case together: the
  // rule set costs seconds to compile, the documents milliseconds to check.
  it.skipIf(!oracleAvailable)("every case passes HMRC's schema and business rules", { timeout: 120_000 }, async () => {
    const dir = mkdtempSync(join(tmpdir(), "regressions-"));
    const ct600s: string[] = [];
    const submissions = new Map<string, string>();
    for (const regression of regressions) {
      const prepared = await prepare(regression.input, { mode: "test-in-live", vendorId: "0000", productName: "CTY", productVersion: "0.0.1" });
      for (const [index, part] of prepared.parts.entries()) {
        const ct600 = join(dir, `${regression.id}-${index}.ct600.xml`);
        const submission = join(dir, `${regression.id}-${index}.submission.xml`);
        writeFileSync(ct600, part.ct600Xml);
        writeFileSync(submission, part.submissionXml);
        ct600s.push(ct600);
        submissions.set(submission, regression.id);
      }
    }
    execFileSync("xmllint", ["--noout", "--schema", "vendor/hmrc/CT-2014-v1-994.xsd", ...ct600s], { stdio: ["ignore", "ignore", "pipe"] });
    let out = "";
    try {
      execFileSync(PYTHON, ["scripts/schematron-batch.py"], { input: [...submissions.keys()].join("\n"), stdio: ["pipe", "pipe", "pipe"] });
    } catch (e: any) {
      out = (e.stdout?.toString() ?? "").split("\n").filter(Boolean).map((line: string) => {
        const [path, ...rest] = line.split(" :: ");
        return `${submissions.get(path!.trim()) ?? path} :: ${rest.join(" :: ")}`;
      }).join("\n");
    }
    expect(out).toBe("");
  });
});
