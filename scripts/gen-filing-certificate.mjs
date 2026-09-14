#!/usr/bin/env node
// Writes (or with --check, verifies) the filing audit certificate: a pure
// function of the reviewed obligation list, so it never needs the universe
// re-enumerated. npm run filing:certificate [-- --check]
import { readFileSync, writeFileSync } from "node:fs";
import { filingAuditCertificate } from "../src/testing/filingUniverse.ts";

const json = JSON.stringify(filingAuditCertificate(), null, 2) + "\n";
const url = new URL("../src/testing/filing-audit-certificate.json", import.meta.url);
if (process.argv.includes("--check")) {
  if (readFileSync(url, "utf8") !== json) {
    process.stderr.write("filing-audit-certificate.json is stale; run npm run filing:certificate\n");
    process.exit(1);
  }
} else {
  writeFileSync(url, json);
  process.stdout.write(`Wrote ${JSON.parse(json).obligations} obligations\n`);
}
