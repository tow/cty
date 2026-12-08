import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { CONSTRUCTION_COUPLINGS, FACTOR_ELEMENTS } from "../src/testing/factorElements.ts";
import { materializeFilingCase } from "../src/testing/filingCase.ts";
import { FACTOR_VALUES, PENCE_PROFILES, SIDE_SECTION_FACTORS, filingUniverseReport, iterateFilingStructuralUniverse, observeFiling, ruleInputTuples, ruleInputs, sideSectionOf } from "../src/testing/filingUniverse.ts";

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
// Which elements each factor actually moves (plan 2.10 refinement): cases
// differing only in one factor are paired by a key over the other factors,
// and the symmetric difference of their structures — element paths per
// return, plus sign classes of mapped boxes — is what that factor moved.
// Items are interned to small integers and a structure is a sorted
// Uint16Array, so holding one structure per pairing key across 190k cases
// stays within memory.
const factors = Object.keys(FACTOR_VALUES);
const itemIds = new Map();
const itemNames = [];
const internItem = (item) => {
  let id = itemIds.get(item);
  if (id === undefined) { id = itemNames.length; itemNames.push(item); itemIds.set(item, id); }
  return id;
};
const firstStructureByKey = new Map(factors.map((f) => [f, new Map()]));
const movedByFactor = new Map(factors.map((f) => [f, new Set()]));
// The union over a filing's returns: which return of a long period carries
// an element is the construction coupling with the period, declared, not
// something to rediscover here.
function structureOf(observation) {
  const ids = new Set();
  for (const submission of observation.submissions) {
    for (const path of submission.elementPaths) ids.add(internItem(path));
    for (const c of JSON.parse(submission.mappedBoxStructureKey).boxValueClasses) ids.add(internItem(`class:CompanyTaxReturn/${c}`));
  }
  return Uint16Array.from([...ids].sort((a, b) => a - b));
}
function noteMoves(signature, structure) {
  for (const factor of factors) {
    const rest = { ...signature };
    delete rest[factor];
    const key = digest(JSON.stringify(Object.keys(rest).sort().map((k) => rest[k])));
    const byKey = firstStructureByKey.get(factor);
    const first = byKey.get(key);
    if (!first) { byKey.set(key, structure); continue; }
    // Symmetric difference of two sorted id arrays.
    const moved = movedByFactor.get(factor);
    let i = 0, j = 0;
    while (i < first.length || j < structure.length) {
      if (j >= structure.length || (i < first.length && first[i] < structure[j])) moved.add(first[i++]);
      else if (i >= first.length || structure[j] < first[i]) moved.add(structure[j++]);
      else { i++; j++; }
    }
  }
}
// Rule-input class coverage (plan 2.10, the coverage count): for every
// reachable assert, the combinations of sign classes of the boxes it reads
// that our documents have shown it. Boxes are the context and every
// reference the assert resolves to; a mapped box has a class (negative /
// zero / positive / yes / no / text), an unmapped element is present or
// absent. This is the denominator closest to what HMRC actually checks.
let assertInputs = []; // RuleInput[]
const assertTuples = new Map(); // key -> Set of tuple strings
// Covering set (plan 2.3, redefined): the targets are every rule-input
// combination and every factor value; for each target the case hitting the
// most targets is kept as its candidate, then candidates no longer needed are
// dropped. A small set of structures, chosen by what HMRC checks.
const targetIds = new Map(); // target string -> id
const targetBest = []; // id -> { caseId, hits }
const caseHits = new Map(); // caseId -> Uint16Array of target ids (candidates only)
const caseSignatures = new Map(); // caseId -> signature (candidates only)
function targetId(target) {
  let id = targetIds.get(target);
  if (id === undefined) { id = targetIds.size; targetIds.set(target, id); }
  return id;
}
function noteCase(record, observation) {
  const hits = new Set();
  for (const submission of observation.submissions) {
    for (const shown of ruleInputTuples(submission, assertInputs)) {
      const at = shown.indexOf("=");
      assertTuples.get(shown.slice(0, at)).add(shown.slice(at + 1));
      hits.add(targetId(shown));
    }
  }
  for (const [factor, value] of Object.entries(record.signature)) hits.add(targetId(`${factor}=${value}`));
  const list = Uint16Array.from([...hits].sort((a, b) => a - b));
  let kept = false;
  for (const id of list) {
    const best = targetBest[id];
    if (!best || best.hits < list.length) { targetBest[id] = { caseId: record.id, hits: list.length }; kept = true; }
  }
  if (kept) { caseHits.set(record.id, list); caseSignatures.set(record.id, record.signature); }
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
// A first, cheap pass records only which elements are ever emitted, so the
// reachable asserts and their emitted inputs are known before the main pass.
{
  const seen = new Set();
  for (const record of iterateFilingStructuralUniverse()) {
    for (const submission of observeFiling(materializeFilingCase(record)).submissions) for (const path of submission.elementPaths) seen.add(path);
  }
  assertInputs = ruleInputs(ruleIndex, seen);
  for (const { key } of assertInputs) assertTuples.set(key, new Set());
}
for (const record of iterateFilingStructuralUniverse()) {
  const input = materializeFilingCase(record);
  walkLeaves(input, "");
  const observation = observeFiling(input);
  noteMoves(record.signature, structureOf(observation));
  const side = sideSectionOf(record.signature);
  const coreKey = coreKeyOf(record.signature);
  noteCase(record, observation);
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

// Factor conformance: moved items reduced to element paths (a class change
// or a presence change in either return both count as moving the element).
const elementOf = (item) => (item.startsWith("class:") ? item.slice("class:".length).split(":")[0] : item);
const factorConformance = {};
for (const factor of factors) {
  const declared = new Set(FACTOR_ELEMENTS[factor].map((e) => `CompanyTaxReturn/${e}`));
  const observed = new Set([...movedByFactor.get(factor)].map((id) => elementOf(itemNames[id])));
  factorConformance[factor] = {
    declared: declared.size,
    observed: observed.size,
    declaredNotMoved: [...declared].filter((e) => !observed.has(e)).sort(),
    movedNotDeclared: [...observed].filter((e) => !declared.has(e)).sort(),
  };
}
// Coupling derived from HMRC's rules over the declarations: a rule that reads
// elements of two factors couples them. Construction couplings are added.
const elementFactors = (path) => factors.filter((f) => FACTOR_ELEMENTS[f].some((e) => `CompanyTaxReturn/${e}` === path));
const couplingSets = new Map();
for (const rule of rules) {
  if (!emittedPaths.has(rule.context)) continue;
  for (const assert of rule.asserts) {
    const involved = new Set([rule.context, ...assert.references].flatMap(elementFactors));
    if (involved.size < 2) continue;
    const key = [...involved].sort().join("+");
    const entry = couplingSets.get(key) ?? { factors: [...involved].sort(), rules: 0, examples: [] };
    entry.rules++;
    if (entry.examples.length < 2) entry.examples.push(`${rule.context.replace("CompanyTaxReturn/", "")}: ${assert.message.slice(0, 90)}`);
    couplingSets.set(key, entry);
  }
}
for (const pair of CONSTRUCTION_COUPLINGS) {
  const key = [...pair].sort().join("+");
  if (!couplingSets.has(key)) couplingSets.set(key, { factors: [...pair].sort(), rules: 0, examples: ["by construction"] });
}
const couplingPairs = new Set();
for (const { factors: set } of couplingSets.values()) {
  for (let i = 0; i < set.length; i++) for (let j = i + 1; j < set.length; j++) couplingPairs.add(`${set[i]}+${set[j]}`);
}

// Reduce the candidates: drop any case whose targets are all hit by the others.
const candidateIds = [...new Set(targetBest.map((b) => b.caseId))];
const coverCount = new Uint32Array(targetIds.size);
for (const id of candidateIds) for (const t of caseHits.get(id)) coverCount[t]++;
const coveringSet = [];
for (const id of [...candidateIds].sort((a, b) => caseHits.get(a).length - caseHits.get(b).length || a.localeCompare(b))) {
  const hits = caseHits.get(id);
  if (hits.every((t) => coverCount[t] > 1)) { for (const t of hits) coverCount[t]--; continue; }
  coveringSet.push(id);
}
coveringSet.sort();
const coveringJson = JSON.stringify({
  meaning: "The structures the deterministic corpus prepares and puts through HMRC's rules: a small set reaching every rule-input class combination and every factor value the universe reaches",
  targets: { ruleInputCombinations: assertInputs.length ? [...assertTuples.values()].reduce((n, set) => n + set.size, 0) : 0, factorValues: Object.values(modelReport.counts).reduce((n, v) => n + Object.keys(v).length, 0) },
  cases: coveringSet.map((id) => ({ id, signature: caseSignatures.get(id) })),
}, null, 2) + "\n";

const ruleClassCoverage = {
  meaning: "For every reachable HMRC assert, the combinations of sign classes of the boxes it reads (context and references) that the universe's documents have shown it; the count closest to what HMRC checks",
  asserts: assertInputs.length,
  combinationsExercised: [...assertTuples.values()].reduce((sum, set) => sum + set.size, 0),
  singleState: assertInputs.filter(({ key }) => assertTuples.get(key).size === 1).length,
  perAssert: assertInputs.map(({ key, context, id, code, message, boxes }) => ({
    context, id, code, boxes, combinations: assertTuples.get(key).size,
    tuples: [...assertTuples.get(key)].sort().slice(0, 24),
    message: message.slice(0, 120),
  })),
};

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
  factorCoupling: {
    meaning: "Each factor's declared elements (factorElements.ts) against what the emitter moves over the core product; coupling sets are the factor combinations an HMRC rule reads together, plus the construction couplings",
    conformance: factorConformance,
    couplingSets: [...couplingSets.values()].sort((a, b) => b.factors.length - a.factors.length || a.factors.join().localeCompare(b.factors.join())),
    coupledPairs: [...couplingPairs].sort(),
  },
  ruleClassCoverage,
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
const coveringUrl = new URL("../src/testing/covering-set.json", import.meta.url);
if (process.argv.includes("--check")) {
  if (readFileSync(reportUrl, "utf8") !== json || readFileSync(coveringUrl, "utf8") !== coveringJson) {
    process.stderr.write("filing-universe-report.json or covering-set.json is stale; run npm run filing:universe -- --write\n");
    process.exitCode = 1;
  }
} else if (process.argv.includes("--write")) {
  writeFileSync(reportUrl, json);
  writeFileSync(coveringUrl, coveringJson);
} else {
  process.stdout.write(json);
}
