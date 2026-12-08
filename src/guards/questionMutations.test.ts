import { describe, expect, it } from "vitest";
import type { ReturnInput } from "../model/types.ts";
import { QUESTION_CONTRACTS } from "../testing/questionContracts.ts";
import { questionContexts } from "../testing/questionContexts.ts";
import {
  domainViolations,
  hiddenEffectViolations,
  modelObserver,
  policyViolations,
  readPath,
  meaningViolations,
  writePath,
  type Observer,
  type QuestionContract,
} from "../testing/questionChecks.ts";
import { contractDomains } from "./questionInventory.ts";

/**
 * Planted defects for the question rules (testing.md).
 * Each mutant reproduces a failure a rule exists to catch; if a future change
 * weakens a rule, its mutant stops being detected and this fails. Rules 1 and
 * 4 are planted in src/ui/questions.test.ts.
 */

const contexts = questionContexts().filter((c) => c.factors.form === "shares" && c.factors.entity !== "partnership");
const observe = modelObserver(QUESTION_CONTRACTS);
const contract = (key: string) => QUESTION_CONTRACTS.find((c) => c.key === key)!;

/** The validator and documents see the question's answer replaced by a constant. */
function withConstantAnswer(question: QuestionContract): Observer {
  const constant = question.answers[0]!;
  return (input) => {
    const forced = structuredClone(input);
    if (readPath(forced, question.key).some((value) => value !== undefined)) constant.write(forced);
    return observe(forced);
  };
}

function withExtraFinding(when: (input: ReturnInput) => boolean, finding: { field: string; code: string }): Observer {
  return (input) => {
    const seen = observe(input);
    if (!when(input)) return seen;
    return {
      ...seen,
      findings: [...seen.findings, `error|${finding.field}|${finding.code}`].sort(),
      errors: [...seen.errors, finding],
    };
  };
}

describe("planted defects in the model", { timeout: 60_000 }, () => {
  it("rule 2: detects a required question whose answer is ignored (the CIC defect)", () => {
    const question = contract("taxPath.confirmedNoExclusions");
    const violations = meaningViolations([question], contexts, withConstantAnswer(question));
    expect(violations.some((v: string) => v.includes("(inert)"))).toBe(true);
  });

  it("rule 2: detects a question whose answer never reaches the filed documents", () => {
    const question = contract("company.status");
    const violations = meaningViolations([question], contexts, withConstantAnswer(question));
    expect(violations.some((v: string) => v.includes("(inert)"))).toBe(true);
  });

  it("rule 3: detects a hidden answer that still changes findings", () => {
    const question = contract("property.confirmedIncidental");
    const stale = withExtraFinding(
      (input) => input.property?.confirmedIncidental === true,
      { field: "property.confirmedIncidental", code: "scope.property.stale" },
    );
    expect(hiddenEffectViolations([question], contexts, stale).some((v: string) => v.includes("hidden answer still changes")))
      .toBe(true);
  });

  it("rule 3: detects a question required where it is not shown", () => {
    const question = contract("taxPath.confirmedNoExclusions");
    const required = withExtraFinding(
      (input) => input.taxPath?.confirmedNoExclusions === undefined,
      { field: "taxPath.confirmedNoExclusions", code: "scope.unanswered.taxPath.confirmedNoExclusions" },
    );
    expect(hiddenEffectViolations([question], contexts, required).some((v: string) => v.includes("required although not shown")))
      .toBe(true);
  });

  it("rule 2: detects a refusal code the contract does not declare", () => {
    const question = contract("eligibility.returnType");
    const undeclared = withExtraFinding(
      (input) => input.eligibility?.returnType === "original",
      { field: "eligibility.returnType", code: "scope.return.surprise" },
    );
    expect(meaningViolations([question], contexts, undeclared))
      .toContain("eligibility.returnType: raises undeclared refusal scope.return.surprise");
  });

  it("rule 2: detects an unanswered required question that is not refused", () => {
    const question = contract("eligibility.confirmedNoSituations");
    const lenient: Observer = (input) => {
      const filled = structuredClone(input);
      if (filled.eligibility && filled.eligibility.confirmedNoSituations === undefined) writePath(filled, question.key, true);
      return observe(filled);
    };
    expect(meaningViolations([question], contexts, lenient).some((v: string) => v.includes("unanswered state is not refused")))
      .toBe(true);
  });

  it("inventory: detects a type member with no contracted answer", () => {
    const question = contract("eligibility.confirmedNoSituations");
    const missing = { ...question, answers: question.answers.filter((a) => a.ui !== true) };
    expect(domainViolations([missing], contractDomains([question.key])).some((v: string) => v.includes("do not match its type")))
      .toBe(true);
  });

  it("inventory: detects a policy reference with no recorded decision", () => {
    expect(policyViolations([{ ...contract("eligibility.returnType"), policy: ["D999"] }], "## D11 (x) — y"))
      .toEqual(["eligibility.returnType: policy reference D999 is not in decisions.md"]);
  });
});
