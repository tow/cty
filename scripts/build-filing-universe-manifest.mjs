import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { materializeFilingCase } from "../src/testing/filingCase.ts";
import { iterateFilingStructuralUniverse, observeFiling } from "../src/testing/filingUniverse.ts";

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
// The report counts each role's shapes as its own set, and the sets overlap
// (a shape can occur as both an ordinary and a long-period submission), so
// the per-role checks count the same way; `entries` keeps one witness per
// distinct shape, whose total is the denominator.
const roleShapes = { ordinary: new Set(), "long-first": new Set(), "long-second": new Set() };
let sourceStateAssignments = 0;
let generatedDocumentInstances = 0;

for (const record of iterateFilingStructuralUniverse()) {
  const sourceStateIndex = sourceStateAssignments++;
  const observation = observeFiling(materializeFilingCase(record));
  for (const [partIndex, submission] of observation.submissions.entries()) {
    generatedDocumentInstances++;
    const shapeId = digest(submission.submissionStructureKey);
    roleShapes[submission.role].add(shapeId);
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
  ["ordinary shapes", roleShapes.ordinary.size, expected.ordinaryShapes],
  ["long-first shapes", roleShapes["long-first"].size, expected.longFirstShapes],
  ["long-second shapes", roleShapes["long-second"].size, expected.longSecondShapes],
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
