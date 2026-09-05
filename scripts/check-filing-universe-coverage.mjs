import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(process.argv[2] ?? "");
if (!process.argv[2]) throw new Error("usage: node scripts/check-filing-universe-coverage.mjs <summary-directory>");

function filesBelow(directory) {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? filesBelow(path) : [path];
  });
}

const summaries = filesBelow(root)
  .filter((path) => path.endsWith("summary.json"))
  .map((path) => JSON.parse(readFileSync(path, "utf8")));
if (!summaries.length) throw new Error(`no shard summaries found below ${root}`);

const report = JSON.parse(readFileSync(
  new URL("../src/testing/filing-universe-report.json", import.meta.url),
  "utf8",
));
const expectedShapes = report.submissionStructureModel.individualShapes;
const shardCount = summaries[0].shardCount;
const indexes = new Set();
let testedShapes = 0;
for (const summary of summaries) {
  if (summary.individualShapeUniverse !== expectedShapes) {
    throw new Error(`shard ${summary.shardIndex} used denominator ${summary.individualShapeUniverse}; expected ${expectedShapes}`);
  }
  if (summary.shardCount !== shardCount) {
    throw new Error(`shard ${summary.shardIndex} declares ${summary.shardCount} shards; expected ${shardCount}`);
  }
  if (indexes.has(summary.shardIndex)) throw new Error(`duplicate summary for shard ${summary.shardIndex}`);
  indexes.add(summary.shardIndex);
  testedShapes += summary.testedShapes;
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

process.stdout.write(`${JSON.stringify({
  result: "pass",
  structuralCoverage: `${testedShapes}/${expectedShapes}`,
  shardCount,
})}\n`);
