import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  PENCE_PROFILES,
  SIDE_SECTION_FACTORS,
  filingUniverseReport,
  iterateFilingStructuralUniverse,
  materializeFilingCase,
  observeFiling,
  sideSectionOf,
} from "../src/testing/filingUniverse.ts";

const digest = (value) => createHash("sha256").update(value).digest("hex");

// HMRC's business rules, indexed by scripts/index-schematron.py (lxml for
// the Schematron, elementpath for every assert's XPath): each rule's context
// as a node path under the IRenvelope and each assert's resolved references.
// A rule fires exactly when its context node is present, so the rules the
// product can ever fire are the rules whose context the universe emits.
const ruleIndex = JSON.parse(readFileSync(new URL("../src/testing/schematron-rules.json", import.meta.url), "utf8"));
const rules = ruleIndex.rules;
const ruleContextPaths = rules.map((rule) => rule.context);
const emittedPaths = new Set();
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
let submissionCount = 0;
// Which leaves of the input the universe actually varies (plan 2.7b): every
// materialised input is walked and each leaf path keeps up to two distinct
// values; one value across the whole universe means the model holds it
// constant, two means some factor moves it.
const leafValues = new Map();
const leafCounts = new Map(); // path -> inputs (or array items) in which the leaf was present
const itemTotals = new Map(); // "x[]" -> items walked under that array
function walkLeaves(value, path) {
  if (Array.isArray(value)) {
    noteLeaf(`${path}.length`, value.length);
    itemTotals.set(`${path}[]`, (itemTotals.get(`${path}[]`) ?? 0) + value.length);
    for (const item of value) walkLeaves(item, `${path}[]`);
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) walkLeaves(child, path ? `${path}.${key}` : key);
    return;
  }
  noteLeaf(path, value);
}
function noteLeaf(path, value) {
  const seen = leafValues.get(path) ?? new Set();
  if (seen.size < 2) seen.add(JSON.stringify(value));
  leafValues.set(path, seen);
  leafCounts.set(path, (leafCounts.get(path) ?? 0) + 1);
}
const pathPresence = new Map(); // path -> submissions containing it
const baselinePaths = new Map(); // baseline id -> paths of its side-absent case
const sidePaths = new Map(Object.keys(SIDE_SECTION_FACTORS).map((name) => [name, new Set()]));
const sideBaselines = new Map(Object.keys(SIDE_SECTION_FACTORS).map((name) => [name, new Set()]));
// Key order differs between core and side-section signatures, so sort it.
const coreKeyOf = (signature) => {
  const core = { ...signature, loans: "absent", loansBeforeEnd: "no", avoidanceSchemes: "absent", repaymentBank: "absent" };
  return JSON.stringify(Object.fromEntries(Object.keys(core).sort().map((k) => [k, core[k]])));
};
for (const record of iterateFilingStructuralUniverse()) {
  const input = materializeFilingCase(record);
  walkLeaves(input, "");
  const observation = observeFiling(input);
  const side = sideSectionOf(record.signature);
  const coreKey = coreKeyOf(record.signature);
  for (const submission of observation.submissions) {
    submissionCount++;
    for (const path of submission.elementPaths) pathPresence.set(path, (pathPresence.get(path) ?? 0) + 1);
    if (side) { for (const path of submission.elementPaths) sidePaths.get(side).add(path); sideBaselines.get(side).add(coreKey); }
    else if (!baselinePaths.has(coreKey)) baselinePaths.set(coreKey, new Set(submission.elementPaths));
    else for (const path of submission.elementPaths) baselinePaths.get(coreKey).add(path);
  }
  const packageKey = digest(JSON.stringify(observation.packageStructure));
  packageShapes.set(packageKey, (packageShapes.get(packageKey) ?? 0) + 1);
  for (const submission of observation.submissions) {
    for (const path of submission.elementPaths) emittedPaths.add(path);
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

const alwaysPresent = new Set([...pathPresence].filter(([, n]) => n === submissionCount).map(([path]) => path));

// The side sections: the elements each one's states add over its baselines,
// and every HMRC rule that reaches across that boundary, classified.
const sideSections = {};
for (const [name, declaration] of Object.entries(SIDE_SECTION_FACTORS)) {
  const controlled = new Set(sidePaths.get(name));
  for (const key of sideBaselines.get(name)) for (const path of baselinePaths.get(key) ?? []) controlled.delete(path);
  const inside = (path) => controlled.has(path);
  const crossings = [];
  for (const rule of rules) {
    if (!emittedPaths.has(rule.context)) continue;
    const contextInside = inside(rule.context);
    for (const assert of rule.asserts) {
      const outsideRefs = assert.references.filter((r) => !inside(r));
      const insideRefs = assert.references.filter(inside);
      if (!((contextInside && outsideRefs.length > 0) || (!contextInside && insideRefs.length > 0))) continue;
      const others = contextInside ? outsideRefs : [rule.context, ...outsideRefs];
      const kinds = others.map((path) => {
        if (path.startsWith("CompanyTaxReturn/CompanyInformation/PeriodCovered")) return "date-against-period";
        if (path === "CompanyTaxReturn" || path.startsWith("CompanyTaxReturn/@")) return "root-constant";
        if (path.includes("/@")) path = path.slice(0, path.indexOf("/@"));
        if (inside(path)) return "inside";
        if (!emittedPaths.has(path)) return "never-emitted";
        if (assert.valueRelation) return "arithmetic";
        if (alwaysPresent.has(path)) return "implication-on-always-present";
        return "co-presence";
      });
      const outsideKinds = kinds.filter((k) => k !== "inside");
      if (outsideKinds.length === 0) continue;
      const kind = outsideKinds.includes("co-presence") ? "co-presence" : outsideKinds.every((k) => k === "never-emitted") ? "never-emitted" : outsideKinds.find((k) => k !== "never-emitted");
      crossings.push({ context: rule.context, references: assert.references, kind, message: assert.message });
    }
  }
  sideSections[name] = {
    factors: declaration.factors,
    builder: declaration.builder,
    controlledElementPaths: [...controlled].sort(),
    crossings: crossings.filter((c) => c.kind !== "never-emitted").sort((a, b) => a.context.localeCompare(b.context) || a.message.localeCompare(b.message)),
    neverEmittedCrossings: crossings.filter((c) => c.kind === "never-emitted").length,
    coPresence: crossings.filter((c) => c.kind === "co-presence").length,
  };
}

// A leaf present in some inputs and absent in others is varied too: absence
// is a value the walk never records, so compare against the input count.
let inputCount = 0;
for (const _ of iterateFilingStructuralUniverse()) inputCount++;
// Present in some inputs (or array items) and absent in others counts as varied.
const inputCoverage = { varied: [], constant: [] };
for (const [path, values] of [...leafValues].sort(([a], [b]) => a.localeCompare(b))) {
  const arrayPrefix = path.includes("[]") ? path.slice(0, path.lastIndexOf("[]") + 2) : undefined;
  const universe = arrayPrefix ? (itemTotals.get(arrayPrefix) ?? 0) : inputCount;
  const sometimesAbsent = (leafCounts.get(path) ?? 0) < universe;
  (values.size >= 2 || sometimesAbsent ? inputCoverage.varied : inputCoverage.constant).push(path);
}

const reachableContexts = ruleContextPaths.filter((path) => emittedPaths.has(path));
const unreachableContexts = ruleContextPaths.filter((path) => !emittedPaths.has(path));

const report = {
  version: 8,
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
  inputCoverage: {
    meaning: "Leaves of ReturnInput the universe's materialised inputs vary (some factor moves them) or hold constant; inputInventory.ts accounts for every leaf the type declares that is not varied",
    inputs: inputCount,
    ...inputCoverage,
  },
  sideSections: {
    meaning: "Factors enumerated once per position against fixed core baselines because their elements are a function of their own input slice (the builder's signature) and every HMRC rule reaching across their boundary is arithmetic, a date against the period, or an implication whose other side is always present; a co-presence crossing fails sideSections.test.ts",
    alwaysPresentElementPaths: alwaysPresent.size,
    sections: sideSections,
  },
  schematronRuleCoverage: {
    meaning: "HMRC business-rule contexts (each one node path) the universe can fire, by node presence; the unreachable list is reviewed in src/testing/schematronReachability.ts",
    source: ruleIndex.source,
    sourceSha256: ruleIndex.sourceSha256,
    ruleContexts: ruleContextPaths.length,
    reachable: reachableContexts.length,
    unreachable: unreachableContexts.length,
    emittedElementPaths: emittedPaths.size,
    unreachableContexts: [...new Set(unreachableContexts)].sort(),
    emittedElementPathList: [...emittedPaths].sort(),
  },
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
