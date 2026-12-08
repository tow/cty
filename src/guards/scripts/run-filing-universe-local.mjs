import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";

function argument(name, fallback) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

// --rehearse N: the whole run (manifest, every batch, the aggregate count)
// with N shapes per batch, in minutes, on the working tree as it stands, so a
// counting or plumbing fault shows before the real pass rather than after it.
const rehearseSample = Number(argument("--rehearse", "0"));
const rehearsal = rehearseSample > 0;
const outputRoot = resolve(argument("--output", rehearsal ? ".filing-universe-rehearsal" : ".filing-universe-local"));
const batchCount = Number(argument("--batches", "64"));
const resume = process.argv.includes("--resume");
if (!Number.isInteger(batchCount) || batchCount < 1) {
  throw new Error("--batches must be a positive integer");
}

const manifestPath = join(outputRoot, "canonical-shapes.json");
const shardsRoot = join(outputRoot, "shards");
const runMetadataPath = join(outputRoot, "run-metadata.json");
// A fresh run starts with no batch results, so none from another run is counted.
if (!resume) rmSync(shardsRoot, { recursive: true, force: true });
mkdirSync(shardsRoot, { recursive: true });
const currentCommit = () => execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const assertCleanCheckout = () => {
  const changes = execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim();
  if (changes && !rehearsal) throw new Error(`working tree changed during corpus run:\n${changes}`);
};
assertCleanCheckout();
let validatedCommit;
if (resume && existsSync(runMetadataPath)) {
  validatedCommit = JSON.parse(readFileSync(runMetadataPath, "utf8")).validatedCommit;
  if (currentCommit() !== validatedCommit) {
    throw new Error(`cannot resume corpus from ${validatedCommit}: HEAD is now ${currentCommit()}`);
  }
} else {
  validatedCommit = currentCommit();
  writeFileSync(runMetadataPath, `${JSON.stringify({ version: 1, validatedCommit }, null, 2)}\n`);
}

function run(label, script, args = [], env = {}) {
  process.stdout.write(`\n${label}\n`);
  const result = spawnSync(process.execPath, [
    "--experimental-transform-types",
    "--disable-warning=ExperimentalWarning",
    script,
    ...args,
  ], {
    cwd: process.cwd(),
    env: { ...process.env, ...env },
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${label} exited ${result.status ?? `on signal ${result.signal}`}`);
  }
}

run(
  "Checking the committed filing-universe denominator",
  "src/guards/scripts/report-filing-universe.mjs",
  ["--check"],
);

if (!resume || !existsSync(manifestPath)) {
  run(
    "Building canonical submission-shape manifest",
    "src/guards/scripts/build-filing-universe-manifest.mjs",
    ["--output", manifestPath],
  );
}

const canonical = JSON.parse(readFileSync(manifestPath, "utf8"));
let completedShapes = 0;
for (let shardIndex = 0; shardIndex < batchCount; shardIndex++) {
  assertCleanCheckout();
  if (currentCommit() !== validatedCommit) {
    throw new Error(`HEAD changed during corpus run: expected ${validatedCommit}, found ${currentCommit()}`);
  }
  const shardRoot = join(shardsRoot, String(shardIndex).padStart(3, "0"));
  const summaryPath = join(shardRoot, "summary.json");
  if (resume && existsSync(summaryPath)) {
    const summary = JSON.parse(readFileSync(summaryPath, "utf8"));
    if (
      summary.shardCount === batchCount
      && summary.shardIndex === shardIndex
      && summary.individualShapeUniverse === canonical.individualShapes
    ) {
      completedShapes += summary.testedShapes;
      process.stdout.write(`Skipping completed batch ${shardIndex + 1}/${batchCount}; cumulative ${completedShapes}/${canonical.individualShapes}\n`);
      continue;
    }
    throw new Error(`cannot resume: ${summaryPath} belongs to a different corpus or batch layout`);
  }

  run(
    `Validating batch ${shardIndex + 1}/${batchCount}; completed ${completedShapes}/${canonical.individualShapes}`,
    "src/guards/scripts/run-filing-universe-oracles.mjs",
    [],
    {
      FILING_UNIVERSE_SHARD_COUNT: String(batchCount),
      FILING_UNIVERSE_SHARD_INDEX: String(shardIndex),
      FILING_UNIVERSE_MANIFEST: manifestPath,
      FILING_UNIVERSE_OUTPUT_DIR: shardRoot,
      FILING_UNIVERSE_KEEP_DOCUMENTS: "0",
      ...(rehearsal ? { FILING_UNIVERSE_SAMPLE: String(rehearseSample) } : {}),
      // The oracle script resolves IRMARK_ORACLE, then ./.venv, itself.
    },
  );
  const summary = JSON.parse(readFileSync(summaryPath, "utf8"));
  completedShapes += summary.testedShapes;
  process.stdout.write(`Completed ${completedShapes}/${canonical.individualShapes}\n`);
}

run(
  "Certifying aggregate local coverage",
  "src/guards/scripts/check-filing-universe-coverage.mjs",
  rehearsal ? [shardsRoot, "--rehearsal"] : [shardsRoot, "--write", join(outputRoot, "coverage-certificate.json")],
  { FILING_UNIVERSE_VALIDATED_COMMIT: validatedCommit },
);
process.stdout.write(rehearsal
  ? `Rehearsal passed: every count holds with ${rehearseSample} shapes per batch. Results: ${outputRoot}\n`
  : `Local filing corpus passed. Results: ${outputRoot}\n`);
