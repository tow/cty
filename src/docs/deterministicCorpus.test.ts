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
  seededStructuralPermutation,
  type FilingStructuralCase,
} from "../testing/filingUniverse.ts";
import type { ReturnInput } from "../model/types.ts";

/**
 * The deterministic PR corpus (plan 2.3): a fixed subset of the filing
 * universe — the first N assignments of one seeded permutation, each with a
 * pence profile chosen by position, topped up so every value of every factor
 * appears at least once — plus every permanent regression, all prepared and
 * put through HMRC's schema and business rules. Rerunning a commit runs
 * byte-identical inputs; the report line says exactly how many distinct
 * submission structures it covered, against the committed denominator.
 * Exploration with a rotating seed lives in the scheduled explore workflow.
 *
 *   DETERMINISTIC_CORPUS_SIZE=2000 npx vitest run deterministicCorpus
 */
const SIZE = Number(process.env["DETERMINISTIC_CORPUS_SIZE"] ?? 0);
const SEED = 20260915;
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

const ENABLED = SIZE > 0 && oracleAvailable();

describe.skipIf(!ENABLED)("deterministic document corpus", () => {
  const dir = OUT ? (mkdirSync(OUT, { recursive: true }), OUT) : mkdtempSync(join(tmpdir(), "deterministic-corpus-"));
  // Enumerating the universe (1.9M signatures) is tens of seconds; materialising it
  // is the twenty-minute job the report does. A skipped run must pay neither.
  const universe = ENABLED ? enumerateFilingStructuralUniverse() : [];
  const permutation = ENABLED ? seededStructuralPermutation(SEED, universe) : [];
  const structures: FilingStructuralCase[] = permutation.slice(0, SIZE);
  // Top up: the first assignment in the permutation carrying each factor
  // value the head missed (nil paths and dormant are rare in 1.9M).
  const covered = new Set(structures.flatMap(({ signature }) => Object.entries(signature).map(([d, v]) => `${d}=${v}`)));
  for (const record of permutation) {
    const values = Object.entries(record.signature).map(([d, v]) => `${d}=${v}`);
    if (values.some((v) => !covered.has(v))) {
      structures.push(record);
      for (const v of values) covered.add(v);
    }
  }
  const denominator = (JSON.parse(readFileSync(new URL("../testing/filing-universe-report.json", import.meta.url), "utf8")) as { submissionStructureModel: { individualShapes: number } }).submissionStructureModel.individualShapes;
  const regressions = readdirSync(new URL("../testing/regressions/", import.meta.url))
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => JSON.parse(readFileSync(new URL(`../testing/regressions/${f}`, import.meta.url), "utf8")) as { id: string; input: ReturnInput });
  const prepared: Prepared[] = [];

  it(`prepares ${SIZE} structures of ${universe.length} (seed ${SEED}) plus ${regressions.length} regressions`, { timeout: 900_000 }, async () => {
    const cases: { label: string; input: ReturnInput }[] = [
      ...structures.map((record, index) => ({
        label: record.id,
        input: materializeFilingCase(record, { pence: PENCE_PROFILES[index % PENCE_PROFILES.length]! }),
      })),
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
    process.stdout.write(`deterministic corpus: tested ${shapes.size} of ${denominator} submission structures (${(100 * shapes.size / denominator).toFixed(2)}%) from ${structures.length} assignments, ${prepared.length} documents, ${regressions.length} regressions\n`);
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
