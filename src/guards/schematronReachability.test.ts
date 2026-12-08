import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { UNREACHABLE_RULE_CONTEXTS } from "./schematronReachability.ts";

/**
 * Rule coverage (plan 2.5): the report says which of HMRC's business-rule
 * contexts the universe can reach; this holds the unreachable ones to a
 * reviewed reason each, and catches a reason going stale in either direction.
 */
interface Coverage {
  sourceSha256: string;
  ruleContexts: number;
  reachable: number;
  unreachable: number;
  unreachableContexts: string[];
}

const report = JSON.parse(readFileSync(new URL("./filing-universe-report.json", import.meta.url), "utf8")) as {
  schematronRuleCoverage: Coverage;
};
const coverage = report.schematronRuleCoverage;
const index = JSON.parse(readFileSync(new URL("../testing/schematron-rules.json", import.meta.url), "utf8")) as {
  sourceSha256: string;
  rules: { context: string }[];
};
const allContexts = index.rules.map((rule) => rule.context);
const matches = (context: string, prefix: string) => context === prefix || context.startsWith(`${prefix}/`);

describe("HMRC business-rule reachability", () => {
  it("the rule index was built from the vendored Schematron (rerun scripts/index-schematron.py after vendoring)", () => {
    const sch = readFileSync(new URL("../../vendor/hmrc/CT-2014-v1-994.sch", import.meta.url));
    expect(index.sourceSha256).toBe(createHash("sha256").update(sch).digest("hex"));
    expect(report.schematronRuleCoverage.sourceSha256).toBe(index.sourceSha256);
  });

  it("the report counts the rule contexts in the vendored Schematron", () => {
    expect(coverage.ruleContexts).toBe(allContexts.length);
    expect(coverage.reachable + coverage.unreachable).toBe(coverage.ruleContexts);
    expect(coverage.unreachableContexts.length).toBe(coverage.unreachable);
  });

  it("every unreachable context has exactly one reviewed reason", () => {
    const orphans = coverage.unreachableContexts.filter((c) => UNREACHABLE_RULE_CONTEXTS.filter((p) => matches(c, p.prefix)).length !== 1);
    expect(orphans, "unreachable contexts without exactly one reason").toEqual([]);
  });

  it("no reviewed reason is stale: each covers something, and nothing reachable", () => {
    const unreachable = new Set(coverage.unreachableContexts);
    const reachable = allContexts.filter((c) => !unreachable.has(c));
    const dead = UNREACHABLE_RULE_CONTEXTS.filter((p) => !coverage.unreachableContexts.some((c) => matches(c, p.prefix)));
    expect(dead.map((p) => p.prefix), "reasons that cover no unreachable context").toEqual([]);
    const wrong = UNREACHABLE_RULE_CONTEXTS.filter((p) => reachable.some((c) => matches(c, p.prefix)));
    expect(wrong.map((p) => p.prefix), "reasons claiming a context the product now reaches").toEqual([]);
  });
});
