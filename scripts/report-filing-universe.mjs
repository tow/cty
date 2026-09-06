import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  PENCE_PROFILES,
  filingUniverseReport,
  iterateFilingStructuralUniverse,
  materializeFilingCase,
  observeFiling,
} from "../src/testing/filingUniverse.ts";

const digest = (value) => createHash("sha256").update(value).digest("hex");
const overlapSize = (left, right) => {
  let count = 0;
  for (const key of left) if (right.has(key)) count++;
  return count;
};

// Count dimensions in one streaming pass. The full source universe used to be
// retained here, which exhausted the 2 GiB Node heap on GitHub's macOS runner.
const modelReport = filingUniverseReport(iterateFilingStructuralUniverse());
const packageShapes = new Map();
const mappedBoxSubmissionShapes = new Set();
const submissionShapes = new Set();
const ordinarySubmissionShapes = new Set();
const longSubmissionShapes = new Set();
const longFirstSubmissionShapes = new Set();
const longSecondSubmissionShapes = new Set();
let documentCount = 0;
for (const record of iterateFilingStructuralUniverse()) {
  const observation = observeFiling(materializeFilingCase(record));
  const packageKey = digest(JSON.stringify(observation.packageStructure));
  packageShapes.set(packageKey, (packageShapes.get(packageKey) ?? 0) + 1);
  for (const submission of observation.submissions) {
    const mappedBoxKey = digest(submission.mappedBoxStructureKey);
    const submissionKey = digest(submission.submissionStructureKey);
    mappedBoxSubmissionShapes.add(mappedBoxKey);
    submissionShapes.add(submissionKey);
    if (submission.role === "ordinary") {
      ordinarySubmissionShapes.add(submissionKey);
    } else {
      longSubmissionShapes.add(submissionKey);
      if (submission.role === "long-first") {
        longFirstSubmissionShapes.add(submissionKey);
      } else {
        longSecondSubmissionShapes.add(submissionKey);
      }
    }
    documentCount++;
  }
}

if (modelReport.countProof.structuralCases !== modelReport.sourceStateAssignmentCount) {
  throw new Error(
    `independent count proof gives ${modelReport.countProof.structuralCases} cases; enumerator gives ${modelReport.sourceStateAssignmentCount}`,
  );
}
if (modelReport.countProof.documents !== documentCount) {
  throw new Error(
    `independent count proof gives ${modelReport.countProof.documents} documents; materialisation gives ${documentCount}`,
  );
}

const report = {
  version: 6,
  scope: "CT600 IRenvelope submission structure; attached iXBRL has its own exhaustive universe",
  modelStatus: modelReport.modelStatus,
  sourceStateModel: {
    meaning: "Legal assignments in the symbolic input/computation factor model; not distinct documents",
    assignments: modelReport.sourceStateAssignmentCount,
    ordinaryAssignments: modelReport.countProof.ordinary.structuralCases,
    longAssignments: modelReport.countProof.long.structuralCases,
    generatedDocumentInstances: documentCount,
    countProof: modelReport.countProof,
    dimensionCounts: modelReport.counts,
  },
  submissionStructureModel: {
    meaning: "Distinct individual CT600 IRenvelope structures after exact values are reduced to reviewed classes",
    individualShapes: submissionShapes.size,
    ordinaryShapes: ordinarySubmissionShapes.size,
    longShapes: longSubmissionShapes.size,
    longFirstShapes: longFirstSubmissionShapes.size,
    longSecondShapes: longSecondSubmissionShapes.size,
    ordinaryLongOverlap: overlapSize(ordinarySubmissionShapes, longSubmissionShapes),
    longPartOverlap: overlapSize(longFirstSubmissionShapes, longSecondSubmissionShapes),
    exhaustiveCoverageTarget: "100%",
    observer: {
      retains: [
        "complete element order and names",
        "attribute names",
        "repeated-child cardinality",
        "attachment and long-period topology",
        "negative/zero/positive numeric classes",
        "yes/no classes",
        "small/marginal/main rate branches",
      ],
      ignores: ["exact numeric values", "exact dates", "free text", "attribute values", "attachment contents"],
    },
  },
  packageStructureDiagnostic: {
    meaning: "Distinct ordered one- or two-submission package combinations; not an individual-document denominator",
    shapes: packageShapes.size,
    largestSourceAssignmentEquivalenceClass: [...packageShapes.values()].reduce(
      (largest, count) => Math.max(largest, count),
      0,
    ),
  },
  mappedBoxOnlyDiagnostic: {
    meaning: "Deprecated individual-part observer; omits unmapped submission metadata and attachment topology",
    shapes: mappedBoxSubmissionShapes.size,
  },
  valuedLayer: {
    penceProfiles: PENCE_PROFILES,
    exhaustiveOverValues: false,
    submissionShapeProfileWitnesses: submissionShapes.size * PENCE_PROFILES.length,
    sourceAssignmentProfileInputs: modelReport.sourceStateAssignmentCount * PENCE_PROFILES.length,
    sourceAssignmentProfileDocumentInstances: documentCount * PENCE_PROFILES.length,
  },
  rowMultiplicityEquivalences: modelReport.rowMultiplicityEquivalences,
  attachmentCompositionEquivalences: modelReport.attachmentCompositionEquivalences,
  observationalEquivalences: modelReport.observationalEquivalences,
  auditCertificate: modelReport.auditCertificate,
  generatedBy: "npm run filing:universe",
};

const json = JSON.stringify(report, null, 2) + "\n";
const reportUrl = new URL("../src/testing/filing-universe-report.json", import.meta.url);
if (process.argv.includes("--check")) {
  const committed = readFileSync(reportUrl, "utf8");
  if (committed !== json) {
    process.stderr.write("filing-universe-report.json is stale; run npm run filing:universe -- --write\n");
    process.exitCode = 1;
  }
} else if (process.argv.includes("--write")) {
  writeFileSync(reportUrl, json);
} else {
  process.stdout.write(json);
}
