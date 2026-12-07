/**
 * The document corpus: hundreds of randomised returns generated, prepared,
 * and put through the two validators that judge a real submission — HMRC's
 * CT600 schema and HMRC's published business rules.
 *
 * This exists because the fixture-driven document tests missed four real
 * defects (see `src/testing/corpus.ts`). The engine was property-tested;
 * the documents were not, and every one of those defects lived in the
 * translation from computed pence to whole-pound boxes, where the engine
 * tests cannot see.
 *
 * Size and seed are settable so CI can run a big corpus without making the
 * everyday `npm test` slow:
 *   CORPUS_SIZE=2000 CORPUS_SEED=7 npx vitest run corpus
 *
 * The batch validator spreads work across processes, so give this file the
 * machine to itself rather than running it alongside the Arelle suite,
 * which is why CI runs it as its own step.
 */

import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepare, RefusalError } from "../prepare.ts";
import { corpusCases } from "../testing/corpus.ts";
import { oraclePython } from "../testing/oracles.ts";

const PYTHON = oraclePython("IRMARK_ORACLE");
const SIZE = Number(process.env["CORPUS_SIZE"] ?? 300);
const SEED = Number(process.env["CORPUS_SEED"] ?? 20260824);
/**
 * Opt-in: generating and validating hundreds of submissions uses every core,
 * and sharing a machine with the Arelle suite makes both crawl. Setting
 * CORPUS_SIZE runs it; CI does that in a step of its own.
 */
const ENABLED = process.env["CORPUS_SIZE"] !== undefined;

function oracleAvailable(): boolean {
  try {
    execFileSync(PYTHON, ["-c", "import lxml"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

interface Prepared {
  /** Which corpus case produced this, for reproducing a failure */
  index: number;
  label: string;
  ct600Path: string;
  submissionPath: string;
}

describe.skipIf(!ENABLED || !oracleAvailable())("generated document corpus", () => {
  // CORPUS_OUT: a known directory, so a CI run can keep a failure's documents.
  const dir = process.env["CORPUS_OUT"] ? (mkdirSync(process.env["CORPUS_OUT"], { recursive: true }), process.env["CORPUS_OUT"]) : mkdtempSync(join(tmpdir(), "corpus-"));
  const prepared: Prepared[] = [];
  const refused: string[] = [];

  it(
    `prepares ${SIZE} randomised returns (seed ${SEED})`,
    { timeout: 600_000 },
    async () => {
      const cases = corpusCases(SIZE, SEED);
      for (let i = 0; i < cases.length; i++) {
        const { input, label } = cases[i]!;
        try {
          const out = await prepare(input, {
            mode: "test-in-live",
            vendorId: "0000",
            productName: "CTY",
            productVersion: "0.0.1",
          });
          out.parts.forEach((part, p) => {
            const stem = `case-${i}-${p}`;
            const ct600Path = join(dir, `${stem}.ct600.xml`);
            const submissionPath = join(dir, `${stem}.submission.xml`);
            writeFileSync(ct600Path, part.ct600Xml);
            writeFileSync(submissionPath, part.submissionXml);
            // The input alongside it, so a failure can be replayed by hand.
            writeFileSync(join(dir, `${stem}.input.json`), JSON.stringify(input, null, 2));
            prepared.push({ index: i, label, ct600Path, submissionPath });
          });
        } catch (e) {
          if (e instanceof RefusalError) {
            refused.push(`case ${i} (${label}): ${e.findings.filter((f) => f.severity === "error").map((f) => f.message).join(" ")}`);
          } else {
            throw new Error(`case ${i} (${label}) threw: ${String(e)}`);
          }
        }
      }

      // A generator that mostly produces refused input would validate
      // nothing while still passing, so hold it to a floor.
      const refusalRate = refused.length / cases.length;
      if (refusalRate > 0.25) {
        throw new Error(
          `${refused.length}/${cases.length} corpus cases were refused — the generator has ` +
            `drifted away from valid input. First few:\n${refused.slice(0, 5).join("\n")}`,
        );
      }
      expect(prepared.length).toBeGreaterThan(cases.length * 0.7);
    },
  );

  it("every CT600 validates against the HMRC v1.994 schema", { timeout: 600_000 }, () => {
    expect(prepared.length).toBeGreaterThan(0);
    // xmllint parses the schema once per invocation, so validate in chunks
    // rather than one process per document.
    const failures: string[] = [];
    const CHUNK = 150;
    for (let i = 0; i < prepared.length; i += CHUNK) {
      const slice = prepared.slice(i, i + CHUNK);
      try {
        execFileSync(
          "xmllint",
          ["--noout", "--schema", "vendor/hmrc/CT-2014-v1-994.xsd", ...slice.map((p) => p.ct600Path)],
          { stdio: ["ignore", "ignore", "pipe"] },
        );
      } catch (e: any) {
        const stderr = (e.stderr?.toString() ?? "")
          .split("\n")
          .filter((l: string) => l.includes("fails to validate") || l.includes("Schemas validity error"))
          .slice(0, 10);
        failures.push(...stderr);
      }
    }
    expect(failures.join("\n")).toBe("");
  });

  it("the corpus exercises the features it claims to", () => {
    // A generator that quietly stopped producing loss claims or loans would
    // leave every test here green while checking nothing interesting.
    const labels = prepared.map((p) => p.label).join(" ");
    for (const feature of [
      "donations",
      "carry-back",
      "same-period-claim",
      "loans",
      "loans-earlier-only",
      "long-period",
      "limited-by-guarantee",
      "cic-shares",
      "cic-guarantee",
    ]) {
      expect(labels, `corpus contains no ${feature} case`).toContain(feature);
    }
  });

  it("the business-rules check actually fails on a bad document", { timeout: 300_000 }, () => {
    // Negative control for the batch runner: without this, a broken oracle
    // (or an empty file list) would report success for everything.
    const bad = join(dir, "negative-control.xml");
    writeFileSync(
      bad,
      readFileSync(prepared[0]!.submissionPath, "utf8").replace(
        /<ct:ChargeableProfits>[^<]+<\/ct:ChargeableProfits>/,
        "<ct:ChargeableProfits>999999.00</ct:ChargeableProfits>",
      ),
    );
    let failed = "";
    try {
      execFileSync(PYTHON, ["scripts/schematron-batch.py", bad], { stdio: ["ignore", "pipe", "pipe"] });
    } catch (e: any) {
      failed = e.stdout?.toString() ?? "";
    }
    expect(failed).toContain("[315]");
  });

  it("every submission passes HMRC's business rules", { timeout: 2_700_000 }, () => {
    expect(prepared.length).toBeGreaterThan(0);
    const list = prepared.map((p) => p.submissionPath).join("\n");
    let out = "";
    try {
      execFileSync(PYTHON, ["scripts/schematron-batch.py"], { input: list, stdio: ["pipe", "pipe", "pipe"] });
    } catch (e: any) {
      // Name the case that failed, not just the temp path.
      const byPath = new Map(prepared.map((p) => [p.submissionPath, p]));
      out = (e.stdout?.toString() ?? "")
        .split("\n")
        .filter(Boolean)
        .slice(0, 15)
        .map((line: string) => {
          const [path, ...rest] = line.split(" :: ");
          const c = byPath.get(path!.trim());
          return c ? `case ${c.index} (${c.label}) :: ${rest.join(" :: ")}` : line;
        })
        .join("\n");
    }
    expect(out).toBe("");
  });
});
