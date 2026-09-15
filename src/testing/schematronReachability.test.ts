import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { UNREACHABLE_RULE_CONTEXTS } from "./schematronReachability.ts";

/**
 * Rule coverage (plan 2.5): the report says which of HMRC's business-rule
 * contexts the universe can reach; this holds the unreachable ones to a
 * reviewed reason each, and catches a reason going stale in either direction.
 */
interface Coverage {
  ruleContexts: number;
  reachable: number;
  unreachable: number;
  unreachableContexts: string[];
}

const report = JSON.parse(readFileSync(new URL("./filing-universe-report.json", import.meta.url), "utf8")) as {
  schematronRuleCoverage: Coverage;
};
const coverage = report.schematronRuleCoverage;
const sch = readFileSync(new URL("../../vendor/hmrc/CT-2014-v1-994.sch", import.meta.url), "utf8");
const allContexts = [...sch.matchAll(/<sch:rule context="([^"]+)"/g)]
  .map((m) => m[1]!.replace("/hd:GovTalkMessage/hd:Body/ct:IRenvelope/", "").split("/").map((s) => s.replace(/^[a-z]+:/, "")).join("/"));
const matches = (context: string, prefix: string) => context === prefix || context.startsWith(`${prefix}/`);

describe("HMRC business-rule reachability", () => {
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
