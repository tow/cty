import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { prepare } from "../src/prepare.ts";
import {
  enumerateFilingStructuralUniverse,
  materializeFilingCase,
} from "../src/testing/filingUniverse.ts";

const shardCount = Number(process.env.FILING_UNIVERSE_SHARD_COUNT ?? "1");
const shardIndex = Number(process.env.FILING_UNIVERSE_SHARD_INDEX ?? "0");
const python = process.env.IRMARK_ORACLE ?? "python3";
if (!Number.isInteger(shardCount) || shardCount < 1) throw new Error("FILING_UNIVERSE_SHARD_COUNT must be a positive integer");
if (!Number.isInteger(shardIndex) || shardIndex < 0 || shardIndex >= shardCount) throw new Error("FILING_UNIVERSE_SHARD_INDEX is outside the shard range");

const root = process.env.FILING_UNIVERSE_OUTPUT_DIR
  ? resolve(process.env.FILING_UNIVERSE_OUTPUT_DIR)
  : mkdtempSync(join(tmpdir(), `filing-universe-${shardIndex}-`));
const documentsDir = join(root, "documents");
mkdirSync(documentsDir, { recursive: true });

const universe = enumerateFilingStructuralUniverse();
const selected = universe.filter((_record, index) => index % shardCount === shardIndex);
const manifest = [];
const ct600Paths = [];
const submissionPaths = [];
const started = Date.now();

for (const [localIndex, record] of selected.entries()) {
  const input = materializeFilingCase(record);
  const prepared = await prepare(input, {
    mode: "test-in-live",
    vendorId: "0000",
    productName: "CTY",
    productVersion: "0.0.1",
  });
  const files = [];
  for (const [partIndex, part] of prepared.parts.entries()) {
    const stem = `${String(localIndex).padStart(5, "0")}-${partIndex}`;
    const ct600Path = join(documentsDir, `${stem}.ct600.xml`);
    const submissionPath = join(documentsDir, `${stem}.submission.xml`);
    writeFileSync(ct600Path, part.ct600Xml);
    writeFileSync(submissionPath, part.submissionXml);
    ct600Paths.push(ct600Path);
    submissionPaths.push(submissionPath);
    files.push({ partIndex, ct600Path, submissionPath });
  }
  manifest.push({ id: record.id, files });
}

writeFileSync(join(root, "manifest.json"), JSON.stringify({
  structuralUniverse: universe.length,
  shardCount,
  shardIndex,
  structuralCases: selected.length,
  documents: submissionPaths.length,
  cases: manifest,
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
  structuralUniverse: universe.length,
  shardCount,
  shardIndex,
  structuralCases: selected.length,
  structuralCoverage: `${selected.length}/${universe.length}`,
  documents: submissionPaths.length,
  elapsedSeconds,
};
writeFileSync(join(root, "summary.json"), JSON.stringify(summary, null, 2));
process.stdout.write(`${JSON.stringify(summary)}\n`);
