import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  iterateFilingStructuralUniverse,
  materializeFilingCase,
  observeFiling,
} from "../src/testing/filingUniverse.ts";

const outputArgument = process.argv.indexOf("--output");
const outputPath = outputArgument >= 0 ? process.argv[outputArgument + 1] : undefined;
if (!outputPath) {
  throw new Error("usage: node --experimental-transform-types scripts/build-filing-universe-manifest.mjs --output <path>");
}

const digest = (value) => createHash("sha256").update(value).digest("hex");
const report = JSON.parse(readFileSync(
  new URL("../src/testing/filing-universe-report.json", import.meta.url),
  "utf8",
));
const seen = new Set();
const entries = [];
const byRole = { ordinary: 0, "long-first": 0, "long-second": 0 };
let sourceStateAssignments = 0;
let generatedDocumentInstances = 0;

for (const record of iterateFilingStructuralUniverse()) {
  const sourceStateIndex = sourceStateAssignments++;
  const observation = observeFiling(materializeFilingCase(record));
  for (const [partIndex, submission] of observation.submissions.entries()) {
    generatedDocumentInstances++;
    const shapeId = digest(submission.submissionStructureKey);
    if (seen.has(shapeId)) continue;
    seen.add(shapeId);
    byRole[submission.role]++;
    entries.push({ shapeId, sourceStateIndex, partIndex, role: submission.role });
  }
}

const expected = report.submissionStructureModel;
const failures = [
  ["source-state assignments", sourceStateAssignments, report.sourceStateModel.assignments],
  ["generated document instances", generatedDocumentInstances, report.sourceStateModel.generatedDocumentInstances],
  ["individual shapes", entries.length, expected.individualShapes],
  ["ordinary shapes", byRole.ordinary, expected.ordinaryShapes],
  ["long-first shapes", byRole["long-first"], expected.longFirstShapes],
  ["long-second shapes", byRole["long-second"], expected.longSecondShapes],
].filter(([, actual, wanted]) => actual !== wanted);
if (failures.length) {
  throw new Error(failures.map(([label, actual, wanted]) =>
    `${label}: generated ${actual}, report requires ${wanted}`
  ).join("\n"));
}

const manifest = {
  version: 1,
  shapeId: "sha256 of the complete normalized individual CT600 IRenvelope structure key",
  selection: "first source-state/part witness in deterministic enumeration order",
  sourceStateAssignments,
  generatedDocumentInstances,
  individualShapes: entries.length,
  byRole,
  entries,
};
writeFileSync(resolve(outputPath), `${JSON.stringify(manifest)}\n`);
process.stdout.write(`${JSON.stringify({
  output: resolve(outputPath),
  sourceStateAssignments,
  generatedDocumentInstances,
  individualShapes: entries.length,
  byRole,
})}\n`);
