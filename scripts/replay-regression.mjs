// Replay one regression case through the complete document pipeline and the
// oracles that found it:  npm run regression -- src/testing/regressions/<id>.json
// Also accepts any *.input.json a failed corpus run wrote beside its document.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepare } from "../src/prepare.ts";
import { keptInput } from "../src/testing/keptInput.ts";
import { oraclePython } from "../src/testing/oracles.ts";

const file = process.argv[2];
if (!file) throw new Error("usage: npm run regression -- <case.json>");
const record = JSON.parse(readFileSync(file, "utf8"));
const input = keptInput(record.input ?? record);
const python = oraclePython("IRMARK_ORACLE");

const prepared = await prepare(input, { mode: "test-in-live", vendorId: "0000", productName: "CTY", productVersion: "0.0.1" });
const dir = mkdtempSync(join(tmpdir(), "replay-"));
let failed = false;
for (const [index, part] of prepared.parts.entries()) {
  const ct600 = join(dir, `part-${index}.ct600.xml`);
  const submission = join(dir, `part-${index}.submission.xml`);
  writeFileSync(ct600, part.ct600Xml);
  writeFileSync(submission, part.submissionXml);
  for (const [name, cmd, args] of [
    ["XSD", "xmllint", ["--noout", "--schema", "vendor/hmrc/CT-2014-v1-994.xsd", ct600]],
    ["Schematron", python, ["scripts/schematron-check.py", submission]],
  ]) {
    try {
      execFileSync(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
      console.log(`${name} part ${index + 1}: pass`);
    } catch (error) {
      failed = true;
      console.log(`${name} part ${index + 1}: FAIL\n${(error.stdout ?? "").toString()}${(error.stderr ?? "").toString()}`);
    }
  }
}
console.log(`documents in ${dir}`);
process.exit(failed ? 1 : 0);
