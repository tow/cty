#!/usr/bin/env node

import { readFileSync, writeFileSync } from "node:fs";
import {
  buildCoverageCertificate,
  buildQualificationDocuments,
} from "../src/testing/ixbrlQualification.ts";

const qualificationPath = new URL("../src/testing/ixbrl-qualification.json", import.meta.url);
const certificatePath = new URL("../src/testing/ixbrl-coverage-certificate.json", import.meta.url);
const qualification = JSON.parse(readFileSync(qualificationPath, "utf8"));
const certificate = buildCoverageCertificate(
  qualification.cases,
  buildQualificationDocuments(qualification.cases),
);
writeFileSync(certificatePath, `${JSON.stringify(certificate, null, 2)}\n`);
console.log(
  `Wrote ${Object.keys(certificate.obligations).length} obligations for ` +
    `${Object.keys(certificate.inventory.accounts.factSites).length} accounts fact sites, ` +
    `${Object.keys(certificate.inventory.computation.factSites).length} computation fact sites, ` +
    `${certificate.inputCount} inputs / ${certificate.documentCount} documents.`,
);
