import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepare } from "../prepare.ts";
import { oraclePython } from "../testing/oracles.ts";
import { createHash } from "node:crypto";
import {
  PENCE_PROFILES,
  enumerateFilingStructuralUniverse,
  materializeFilingCase,
  observeFiling,
  type FilingStructuralCase,
} from "../testing/filingUniverse.ts";
import { valueBoundaryInputs } from "../testing/valueBoundaries.ts";
import type { ReturnInput } from "../model/types.ts";

/**
 * The deterministic PR corpus (plan 2.3): the covering set — the structures
 * the report chose so that every rule-input class combination HMRC's
 * reachable asserts can be shown, and every factor value, is reached at
 * least once (src/testing/covering-set.json) — each under all six pence
 * profiles (the valued layer, plan 2.6), plus every side of every named
 * value boundary and every permanent regression, all prepared and put
 * through HMRC's schema and business rules. Byte-identical on rerun; the
 * log line states what it reached. Exploration with a rotating seed lives in
 * the scheduled explore workflow.
 *
 *   DETERMINISTIC_CORPUS=1 npx vitest run deterministicCorpus
 */
const ENABLED_FLAG = process.env["DETERMINISTIC_CORPUS"] === "1" || Number(process.env["DETERMINISTIC_CORPUS_SIZE"] ?? 0) > 0;
const PYTHON = oraclePython("IRMARK_ORACLE");
const OUT = process.env["CORPUS_OUT"];

function oracleAvailable(): boolean {
  try {
    execFileSync(PYTHON, ["-c", "import lxml"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

interface Prepared { label: string; ct600Path: string; submissionPath: string }

const ENABLED = ENABLED_FLAG && oracleAvailable();

describe.skipIf(!ENABLED)("deterministic document corpus", () => {
  const dir = OUT ? (mkdirSync(OUT, { recursive: true }), OUT) : mkdtempSync(join(tmpdir(), "deterministic-corpus-"));
  // Enumerating the universe is tens of seconds; a skipped run must not pay it.
  const universe = ENABLED ? enumerateFilingStructuralUniverse() : [];
  const byId = new Map(universe.map((record) => [record.id, record]));
  const covering = JSON.parse(readFileSync(new URL("../testing/covering-set.json", import.meta.url), "utf8")) as { cases: string[]; targets: { ruleInputCombinations: number; factorValues: number } };
  const structures: FilingStructuralCase[] = ENABLED ? covering.cases.map((id) => {
    const record = byId.get(id);
    if (!record) throw new Error(`covering set names a structure the universe no longer has: ${id} — run npm run filing:universe -- --write`);
    return record;
  }) : [];
  const denominator = (JSON.parse(readFileSync(new URL("../testing/filing-universe-report.json", import.meta.url), "utf8")) as { submissionStructureModel: { individualShapes: number } }).submissionStructureModel.individualShapes;
  const regressions = readdirSync(new URL("../testing/regressions/", import.meta.url))
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => JSON.parse(readFileSync(new URL(`../testing/regressions/${f}`, import.meta.url), "utf8")) as { id: string; input: ReturnInput });
  const prepared: Prepared[] = [];

  it(`prepares the covering set under every pence profile, the value boundaries and ${regressions.length} regressions`, { timeout: 900_000 }, async () => {
    const boundaries = ENABLED ? valueBoundaryInputs() : [];
    const cases: { label: string; input: ReturnInput }[] = [
      ...structures.flatMap((record) => PENCE_PROFILES.map((pence) => ({
        label: `${record.id}@${pence}`,
        input: materializeFilingCase(record, { pence }),
      }))),
      ...boundaries,
      ...regressions.map((r) => ({ label: `regression:${r.id}`, input: r.input })),
    ];
    for (const [index, { input, label }] of cases.entries()) {
      const out = await prepare(input, { mode: "test-in-live", vendorId: "0000", productName: "CTY", productVersion: "0.0.1" });
      out.parts.forEach((part, p) => {
        const stem = `case-${index}-${p}`;
        const ct600Path = join(dir, `${stem}.ct600.xml`);
        const submissionPath = join(dir, `${stem}.submission.xml`);
        writeFileSync(ct600Path, part.ct600Xml);
        writeFileSync(submissionPath, part.submissionXml);
        writeFileSync(join(dir, `${stem}.input.json`), JSON.stringify({ label, input }, null, 2));
        prepared.push({ label, ct600Path, submissionPath });
      });
    }
    // The line a reviewer reads: distinct submission structures covered, against the committed denominator.
    const shapes = new Set<string>();
    for (const record of structures) {
      for (const submission of observeFiling(materializeFilingCase(record)).submissions) {
        shapes.add(createHash("sha256").update(submission.submissionStructureKey).digest("hex"));
      }
    }
    process.stdout.write(`deterministic corpus: the covering set — ${structures.length} structures reaching all ${covering.targets.ruleInputCombinations} rule-input combinations and ${covering.targets.factorValues} factor values — ${shapes.size} of ${denominator} submission structures × ${PENCE_PROFILES.length} pence profiles, ${boundaries.length} value-boundary sides, ${regressions.length} regressions: ${prepared.length} documents\n`);
  });

  it("the subset exercises every factor the universe declares", () => {
    const seen = new Map<string, Set<string>>();
    for (const { signature } of structures) {
      for (const [dimension, value] of Object.entries(signature)) {
        (seen.get(dimension) ?? seen.set(dimension, new Set()).get(dimension)!).add(String(value));
      }
    }
    const declared = new Map<string, Set<string>>();
    for (const { signature } of universe) {
      for (const [dimension, value] of Object.entries(signature)) {
        (declared.get(dimension) ?? declared.set(dimension, new Set()).get(dimension)!).add(String(value));
      }
    }
    const missing = [...declared].flatMap(([dimension, values]) => [...values].filter((v) => !seen.get(dimension)?.has(v)).map((v) => `${dimension}=${v}`));
    expect(missing, "factor values the fixed subset never reaches").toEqual([]);
  });

  it("every CT600 validates against the HMRC v1.994 schema", { timeout: 600_000 }, () => {
    expect(prepared.length).toBeGreaterThan(0);
    const failures: string[] = [];
    const CHUNK = 150;
    for (let i = 0; i < prepared.length; i += CHUNK) {
      const slice = prepared.slice(i, i + CHUNK);
      try {
        execFileSync("xmllint", ["--noout", "--schema", "vendor/hmrc/CT-2014-v1-994.xsd", ...slice.map((p) => p.ct600Path)], { stdio: ["ignore", "ignore", "pipe"] });
      } catch (e: any) {
        failures.push(...(e.stderr?.toString() ?? "").split("\n").filter((l: string) => l.includes("fails to validate") || l.includes("Schemas validity error")).slice(0, 10));
      }
    }
    expect(failures.join("\n")).toBe("");
  });

  it("every submission passes HMRC's business rules", { timeout: 900_000 }, () => {
    expect(prepared.length).toBeGreaterThan(0);
    let out = "";
    try {
      execFileSync(PYTHON, ["scripts/schematron-batch.py"], { input: prepared.map((p) => p.submissionPath).join("\n"), stdio: ["pipe", "pipe", "pipe"] });
    } catch (e: any) {
      const byPath = new Map(prepared.map((p) => [p.submissionPath, p]));
      out = (e.stdout?.toString() ?? "").split("\n").filter(Boolean).slice(0, 15).map((line: string) => {
        const [path, ...rest] = line.split(" :: ");
        const c = byPath.get(path!.trim());
        return c ? `${c.label} :: ${rest.join(" :: ")}` : line;
      }).join("\n");
    }
    expect(out).toBe("");
  });
});
