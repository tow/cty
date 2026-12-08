import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(process.argv[2] ?? "");
if (!process.argv[2]) throw new Error("usage: node scripts/check-filing-universe-coverage.mjs <summary-directory>");

function filesBelow(directory) {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? filesBelow(path) : [path];
  });
}

const summaryPaths = filesBelow(root).filter((path) => path.endsWith("summary.json"));
const summaries = summaryPaths.map((path) => JSON.parse(readFileSync(path, "utf8")));
if (!summaries.length) throw new Error(`no shard summaries found below ${root}`);

const report = JSON.parse(readFileSync(
  new URL("../src/testing/filing-universe-report.json", import.meta.url),
  "utf8",
));
const expectedShapes = report.submissionStructureModel.individualShapes;
// --rehearsal: batches sampled their slices; the slices must still add up to
// the denominator. A rehearsal never writes a certificate, and a real
// certificate never counts a rehearsal batch.
const rehearsal = process.argv.includes("--rehearsal");
const shardCount = summaries[0].shardCount;
const indexes = new Set();
let testedShapes = 0;
let sampledShapes = 0;
let batchElapsedSeconds = 0;
for (const summary of summaries) {
  if (summary.individualShapeUniverse !== expectedShapes) {
    throw new Error(`shard ${summary.shardIndex} used denominator ${summary.individualShapeUniverse}; expected ${expectedShapes}`);
  }
  if (summary.shardCount !== shardCount) {
    throw new Error(`shard ${summary.shardIndex} declares ${summary.shardCount} shards; expected ${shardCount}`);
  }
  if (Boolean(summary.rehearsal) !== rehearsal) {
    throw new Error(`shard ${summary.shardIndex} is ${summary.rehearsal ? "a rehearsal" : "a real"} batch in a ${rehearsal ? "rehearsal" : "real"} certification`);
  }
  if (indexes.has(summary.shardIndex)) throw new Error(`duplicate summary for shard ${summary.shardIndex}`);
  indexes.add(summary.shardIndex);
  testedShapes += rehearsal ? summary.sliceShapes : summary.testedShapes;
  sampledShapes += summary.testedShapes;
  batchElapsedSeconds += summary.elapsedSeconds;
}
if (summaries.length !== shardCount || indexes.size !== shardCount) {
  throw new Error(`found ${indexes.size}/${shardCount} distinct shard summaries`);
}
for (let index = 0; index < shardCount; index++) {
  if (!indexes.has(index)) throw new Error(`missing summary for shard ${index}`);
}
if (testedShapes !== expectedShapes) {
  throw new Error(`shards tested ${testedShapes}/${expectedShapes} submission shapes`);
}

const certificate = {
  version: 1,
  result: rehearsal ? "rehearsal" : "pass",
  structuralCoverage: rehearsal ? `${sampledShapes} sampled; slices ${testedShapes}/${expectedShapes}` : `${testedShapes}/${expectedShapes}`,
  individualSubmissionShapes: testedShapes,
  shardCount,
  failures: 0,
  oracles: [
    "HMRC CT600 v1.994 XSD",
    "independent IRmark recomputation",
    "HMRC CT v1.994 Schematron",
  ],
  validatedCommit: process.env.FILING_UNIVERSE_VALIDATED_COMMIT
    ?? execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  completedAt: new Date(Math.max(...summaryPaths.map((path) => statSync(path).mtimeMs))).toISOString(),
  batchElapsedSeconds: Number(batchElapsedSeconds.toFixed(3)),
};
const writeIndex = process.argv.indexOf("--write");
if (rehearsal && writeIndex >= 0) throw new Error("a rehearsal never writes a certificate");
if (writeIndex >= 0) {
  const outputPath = process.argv[writeIndex + 1];
  if (!outputPath) throw new Error("--write requires an output path");
  writeFileSync(resolve(outputPath), `${JSON.stringify(certificate, null, 2)}\n`);
}
process.stdout.write(`${JSON.stringify(certificate)}\n`);
