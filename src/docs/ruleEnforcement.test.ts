import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildIRenvelope, type Attachments } from "./ct600.ts";
import { filingPlan } from "./filingPlan.ts";
import { el, type XmlElement } from "../xml/builder.ts";
import { buildSubmissionXml, CLASS_TEST_IN_LIVE } from "../govtalk/envelope.ts";
import { oraclePython } from "../testing/oracles.ts";
import {
  enumerateFilingStructuralUniverse,
  materializeFilingCase,
  observeFiling,
  type FilingStructuralCase,
} from "../testing/filingUniverse.ts";

/**
 * Derived negative controls: for every HMRC rule the product can reach whose
 * asserts relate the context's value to other boxes, move that value in one
 * of our own documents and confirm HMRC's business rules reject it. "The
 * oracle passes" then also means "the oracle demonstrably enforces every
 * value relation we can trip". The targets come from the Schematron index
 * and the universe, not from a hand-written list.
 */
const PYTHON = oraclePython("IRMARK_ORACLE");
const oracleAvailable = (() => {
  try {
    execFileSync(PYTHON, ["-c", "import lxml"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

interface Assert { references: string[]; valueRelation: boolean; boxes: string[]; message: string }
const index = JSON.parse(readFileSync(new URL("../testing/schematron-rules.json", import.meta.url), "utf8")) as {
  rules: { context: string; asserts: Assert[] }[];
};
const report = JSON.parse(readFileSync(new URL("../testing/filing-universe-report.json", import.meta.url), "utf8")) as {
  schematronRuleCoverage: { unreachableContexts: string[] };
};
const unreachable = new Set(report.schematronRuleCoverage.unreachableContexts);

/** Reachable contexts with at least one value relation to another box. */
const targets = index.rules
  .filter((rule) => !unreachable.has(rule.context) && rule.asserts.some((a) => a.valueRelation && a.references.some((r) => !r.startsWith(rule.context))))
  .map((rule) => rule.context);

function findNode(root: XmlElement, path: string): XmlElement | undefined {
  const strip = (name: string) => name.split(":").pop()!;
  let nodes: XmlElement[] = [root];
  for (const step of path.split("/")) {
    nodes = nodes.flatMap((n) => n.children.filter((c): c is XmlElement => typeof c !== "string" && strip(c.name) === step));
    if (nodes.length === 0) return undefined;
  }
  return nodes[0];
}

/** A leaf holding a number or an ISO date, which a control can move; containers and yes/no flags cannot be. */
function movable(node: XmlElement): boolean {
  const text = node.children.find((c): c is string => typeof c === "string");
  if (text === undefined || node.children.some((c) => typeof c !== "string")) return false;
  return Number.isFinite(Number(text)) || (text.length === 10 && !Number.isNaN(Date.parse(text)));
}

/** Move a leaf's value: money and counts by a thousand, dates by a year. */
function perturb(node: XmlElement): void {
  const text = node.children.find((c): c is string => typeof c === "string")!;
  const moved = Number.isFinite(Number(text))
    ? (Number(text) + 1000).toFixed(text.includes(".") ? text.split(".")[1]!.length : 0)
    : `${Number(text.slice(0, 4)) + 1}${text.slice(4)}`;
  node.children = node.children.map((c) => (c === text ? moved : c));
}

describe.skipIf(!oracleAvailable)("HMRC's rules enforce every reachable value relation", () => {
  it("rejects a document in which any such box has been moved", { timeout: 600_000 }, async () => {
    expect(targets.length).toBeGreaterThan(10);
    // One case per target: the covering set first (it reaches every rule-input
    // combination, so every value-relation context), then the universe in
    // enumeration order for anything left.
    const universe = enumerateFilingStructuralUniverse();
    const byId = new Map(universe.map((record) => [record.id, record]));
    const covering = (JSON.parse(readFileSync(new URL("../testing/covering-set.json", import.meta.url), "utf8")) as { cases: string[] }).cases.map((id) => byId.get(id)!);
    const caseFor = new Map<string, { record: FilingStructuralCase; part: number }>();
    for (const record of [...covering, ...universe]) {
      if (caseFor.size === targets.length) break;
      const observation = observeFiling(materializeFilingCase(record));
      observation.submissions.forEach((submission, part) => {
        const emitted = new Set(submission.elementPaths);
        for (const target of targets) if (!caseFor.has(target) && emitted.has(target)) caseFor.set(target, { record, part });
      });
    }
    expect([...targets].filter((t) => !caseFor.has(t)), "reachable targets no universe case emitted").toEqual([]);

    // Containers relate their children, which are targets in their own
    // right; only a numeric or date leaf can be moved by this control.
    const dir = mkdtempSync(join(tmpdir(), "rule-enforcement-"));
    const documents = new Map<string, string>();
    const leafTargets: string[] = [];
    for (const [target, { record, part }] of caseFor) {
      const input = materializeFilingCase(record);
      const plan = filingPlan(input);
      const spec = plan.parts[part]!;
      const attachments: Attachments = spec.attachments === "none" ? {} : spec.attachments === "computations" ? { computationsBase64: "eA==" } : { computationsBase64: "eA==", accountsBase64: "eA==" };
      const probe = findNode(buildIRenvelope(spec.input, spec.computation, attachments, undefined, spec.options), target);
      if (!probe || !movable(probe)) continue;
      leafTargets.push(target);
      const xml = await buildSubmissionXml(
        { messageClass: CLASS_TEST_IN_LIVE, utr: input.company.utr, vendorId: "0000", productName: "CTY", productVersion: "0.0.1", gatewayTest: "1" },
        (irmark) => {
          const envelope = buildIRenvelope(spec.input, spec.computation, attachments, irmark, spec.options);
          perturb(findNode(envelope, target)!);
          return el("Body", {}, envelope);
        },
      );
      const file = join(dir, `${target.split("/").join("-")}.xml`);
      writeFileSync(file, xml);
      documents.set(file, target);
    }
    expect(leafTargets.length).toBeGreaterThan(10);
    process.stdout.write(`rule enforcement: ${leafTargets.length} reachable value boxes moved, ${targets.length - leafTargets.length} container or flag contexts covered through their children\n`);

    let failures = "";
    try {
      execFileSync(PYTHON, ["scripts/schematron-batch.py"], { input: [...documents.keys()].join("\n"), stdio: ["pipe", "pipe", "pipe"] });
    } catch (e: any) {
      failures = e.stdout?.toString() ?? "";
    }
    const caught = new Set([...documents].filter(([file]) => failures.includes(file)).map(([, target]) => target));
    const uncaught = leafTargets.filter((t) => !caught.has(t)).sort();
    expect(uncaught, "boxes HMRC's rules did not object to being moved").toEqual([]);
  });
});
