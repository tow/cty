#!/usr/bin/env node
// Writes (or with --check, verifies) the filing audit certificate: a pure
// function of the reviewed obligation list, so it never needs the universe
// re-enumerated. npm run filing:certificate [-- --check]
import { readFileSync, writeFileSync } from "node:fs";
import { certificateSources, filingAuditCertificate } from "../src/testing/filingUniverse.ts";

const sources = certificateSources((name) => readFileSync(new URL(`../src/testing/${name}`, import.meta.url), "utf8"));
const json = JSON.stringify(filingAuditCertificate(sources), null, 2) + "\n";
const url = new URL("../src/testing/filing-audit-certificate.json", import.meta.url);
if (process.argv.includes("--check")) {
  if (readFileSync(url, "utf8") !== json) {
    process.stderr.write("filing-audit-certificate.json is stale; run npm run filing:certificate\n");
    process.exit(1);
  }
} else {
  writeFileSync(url, json);
  const c = JSON.parse(json);
  process.stdout.write(`Wrote ${c.obligations} obligations: ${c.derived.ruleContexts} HMRC rule contexts, ${c.derived.factorValues} factor values, ${c.reviewed} reviewed\n`);
}
