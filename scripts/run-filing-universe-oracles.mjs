import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { prepare } from "../src/prepare.ts";
import { materializeFilingCase } from "../src/testing/filingCase.ts";
import { iterateFilingStructuralUniverse, observeFiling } from "../src/testing/filingUniverse.ts";
import { oraclePython } from "../src/testing/oracles.ts";

const shardCount = Number(process.env.FILING_UNIVERSE_SHARD_COUNT ?? "1");
const shardIndex = Number(process.env.FILING_UNIVERSE_SHARD_INDEX ?? "0");
const python = oraclePython("IRMARK_ORACLE");
if (!Number.isInteger(shardCount) || shardCount < 1) throw new Error("FILING_UNIVERSE_SHARD_COUNT must be a positive integer");
if (!Number.isInteger(shardIndex) || shardIndex < 0 || shardIndex >= shardCount) throw new Error("FILING_UNIVERSE_SHARD_INDEX is outside the shard range");
const manifestPath = process.env.FILING_UNIVERSE_MANIFEST;
if (!manifestPath) throw new Error("FILING_UNIVERSE_MANIFEST must point to a canonical shape manifest");

const canonical = JSON.parse(readFileSync(resolve(manifestPath), "utf8"));
const expectedReport = JSON.parse(readFileSync(
  new URL("../src/testing/filing-universe-report.json", import.meta.url),
  "utf8",
));
if (canonical.version !== 1 || !Array.isArray(canonical.entries)) {
  throw new Error("unsupported filing-universe manifest format");
}
if (
  canonical.individualShapes !== canonical.entries.length
  || canonical.individualShapes !== expectedReport.submissionStructureModel.individualShapes
) {
  throw new Error(
    `manifest has ${canonical.entries.length} entries for ${canonical.individualShapes} declared shapes; report requires ${expectedReport.submissionStructureModel.individualShapes}`,
  );
}
if (new Set(canonical.entries.map(({ shapeId }) => shapeId)).size !== canonical.entries.length) {
  throw new Error("canonical filing-universe manifest contains duplicate shape IDs");
}

const root = process.env.FILING_UNIVERSE_OUTPUT_DIR
  ? resolve(process.env.FILING_UNIVERSE_OUTPUT_DIR)
  : mkdtempSync(join(tmpdir(), `filing-universe-${shardIndex}-`));
const documentsDir = join(root, "documents");
mkdirSync(documentsDir, { recursive: true });

const selected = canonical.entries
  .map((entry, manifestIndex) => ({ ...entry, manifestIndex }))
  .filter(({ manifestIndex }) => manifestIndex % shardCount === shardIndex);
// A rehearsal validates only the first FILING_UNIVERSE_SAMPLE shapes of the
// batch and records the batch's full size, so every count is still checked.
const sliceShapes = selected.length;
const sample = Number(process.env.FILING_UNIVERSE_SAMPLE ?? "0");
if (sample > 0) selected.splice(sample);
const selectedBySourceState = new Map();
for (const entry of selected) {
  const entries = selectedBySourceState.get(entry.sourceStateIndex) ?? [];
  entries.push(entry);
  selectedBySourceState.set(entry.sourceStateIndex, entries);
}
const manifest = [];
const ct600Paths = [];
const submissionPaths = [];
const started = Date.now();
const shapeDigest = (value) => createHash("sha256").update(value).digest("hex");

writeFileSync(join(root, "manifest.json"), JSON.stringify({
  individualShapeUniverse: canonical.individualShapes,
  shardCount,
  shardIndex,
  selectedShapes: selected,
}, null, 2));

let sourceStateIndex = 0;
for (const record of iterateFilingStructuralUniverse()) {
  const shapeEntries = selectedBySourceState.get(sourceStateIndex);
  sourceStateIndex++;
  if (!shapeEntries) continue;
  const input = materializeFilingCase(record);
  const observation = observeFiling(input);
  const prepared = await prepare(input, {
    mode: "test-in-live",
    vendorId: "0000",
    productName: "CTY",
    productVersion: "0.0.1",
  });
  for (const entry of shapeEntries) {
    const observed = observation.submissions[entry.partIndex];
    const part = prepared.parts[entry.partIndex];
    if (!observed || !part) {
      throw new Error(`${record.id} has no part ${entry.partIndex} required by ${entry.shapeId}`);
    }
    const actualShapeId = shapeDigest(observed.submissionStructureKey);
    if (actualShapeId !== entry.shapeId || observed.role !== entry.role) {
      throw new Error(
        `${record.id} part ${entry.partIndex} no longer matches canonical shape ${entry.shapeId}`,
      );
    }
    const stem = String(entry.manifestIndex).padStart(6, "0");
    const ct600Path = join(documentsDir, `${stem}.ct600.xml`);
    const submissionPath = join(documentsDir, `${stem}.submission.xml`);
    writeFileSync(ct600Path, part.ct600Xml);
    writeFileSync(submissionPath, part.submissionXml);
    ct600Paths.push(ct600Path);
    submissionPaths.push(submissionPath);
    manifest.push({
      shapeId: entry.shapeId,
      manifestIndex: entry.manifestIndex,
      role: entry.role,
      sourceStateIndex: entry.sourceStateIndex,
      sourceCaseId: record.id,
      partIndex: entry.partIndex,
      ct600Path,
      submissionPath,
    });
  }
}

if (sourceStateIndex !== canonical.sourceStateAssignments) {
  throw new Error(`enumerated ${sourceStateIndex} source states; manifest declares ${canonical.sourceStateAssignments}`);
}
if (manifest.length !== selected.length) {
  throw new Error(`materialized ${manifest.length} of ${selected.length} selected canonical shapes`);
}

writeFileSync(join(root, "manifest.json"), JSON.stringify({
  individualShapeUniverse: canonical.individualShapes,
  shardCount,
  shardIndex,
  selectedShapes: selected.length,
  documents: submissionPaths.length,
  shapes: manifest,
}, null, 2));

function run(label, command, args, options = {}) {
  const stepStarted = Date.now();
  try {
    execFileSync(command, args, { ...options, encoding: "utf8", stdio: options.input ? ["pipe", "pipe", "pipe"] : ["ignore", "pipe", "pipe"] });
  } catch (error) {
    const output = `${error.stdout ?? ""}${error.stderr ?? ""}`;
    writeFileSync(join(root, `${label}-failure.txt`), output);
    throw new Error(`${label} failed; details: ${join(root, `${label}-failure.txt`)}\n${output.slice(0, 4000)}`);
  }
  process.stdout.write(`${label}: ${((Date.now() - stepStarted) / 1000).toFixed(1)}s\n`);
}

const chunkSize = 150;
for (let index = 0; index < ct600Paths.length; index += chunkSize) {
  run(`xsd-${String(index / chunkSize).padStart(3, "0")}`, "xmllint", [
    "--noout",
    "--schema",
    "vendor/hmrc/CT-2014-v1-994.xsd",
    ...ct600Paths.slice(index, index + chunkSize),
  ]);
}

const pathList = submissionPaths.join("\n") + "\n";
run("irmark", python, ["scripts/irmark-batch.py"], { input: pathList });
run("schematron", python, ["scripts/schematron-batch.py"], { input: pathList });

const elapsedSeconds = (Date.now() - started) / 1000;
const summary = {
  individualShapeUniverse: canonical.individualShapes,
  shardCount,
  shardIndex,
  testedShapes: selected.length,
  sliceShapes,
  rehearsal: sample > 0,
  structuralCoverage: `${selected.length}/${canonical.individualShapes}`,
  documents: submissionPaths.length,
  elapsedSeconds,
};
writeFileSync(join(root, "summary.json"), JSON.stringify(summary, null, 2));
if (process.env.FILING_UNIVERSE_KEEP_DOCUMENTS === "0") {
  rmSync(documentsDir, { recursive: true, force: true });
}
process.stdout.write(`${JSON.stringify(summary)}\n`);
