import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepare } from "./prepare.ts";
import { filingPlan } from "./docs/filingPlan.ts";
import { supportedReturnInput } from "./testing/return.ts";
import type { ReturnInput } from "./model/types.ts";

/**
 * A dormant company (decisions.md D15) files the CT600 alone: HMRC's
 * "Company dormant" reason stands in for both the accounts and the
 * computation, and nothing is attached.
 */

function dormantInput(): ReturnInput {
  const input = supportedReturnInput();
  input.company.dormant = true;
  input.income.turnover = 0;
  input.expenses.generalAdmin.total = 0;
  return input;
}

const OPTIONS = { mode: "test-in-live" as const, vendorId: "0000", productName: "CTY", productVersion: "0.0.1" };

function xsdValidate(xml: string): void {
  const dir = mkdtempSync(join(tmpdir(), "ct600-dormant-"));
  const file = join(dir, "irenvelope.xml");
  writeFileSync(file, xml);
  execFileSync("xmllint", ["--noout", "--schema", "vendor/hmrc/CT-2014-v1-994.xsd", file]);
}

describe("prepare for a dormant company", () => {
  it("produces one schema-valid return with nothing attached", async () => {
    const prepared = await prepare(dormantInput(), OPTIONS);
    expect(prepared.parts).toHaveLength(1);
    expect(prepared.accountsHtml).toBeUndefined();
    expect(prepared.computationsHtml).toBeUndefined();
    expect(prepared.ct600Xml).toContain("<ct:NoAccountsReason>Company dormant</ct:NoAccountsReason>");
    expect(prepared.ct600Xml).toContain("<ct:NoComputationsReason>Company dormant</ct:NoComputationsReason>");
    expect(prepared.ct600Xml).not.toContain("AttachedFiles");
    expect(prepared.submissionXml).not.toContain("EncodedInlineXBRLDocument");
    expect(prepared.computation.corporationTaxDue).toBe(0);
    xsdValidate(prepared.ct600Xml);
  }, 30_000);

  it("files a long first period as two dormant returns", async () => {
    const input = dormantInput();
    input.company.periodEnd = "2025-09-30";
    const prepared = await prepare(input, OPTIONS);
    expect(prepared.parts).toHaveLength(2);
    for (const part of prepared.parts) {
      expect(part.computationsHtml).toBeUndefined();
      expect(part.ct600Xml).toContain("<ct:MultipleReturns>yes</ct:MultipleReturns>");
      expect(part.ct600Xml).toContain("<ct:NoAccountsReason>Company dormant</ct:NoAccountsReason>");
      expect(part.ct600Xml).not.toContain("AttachedFiles");
      xsdValidate(part.ct600Xml);
    }
    expect(prepared.accountsHtml).toBeUndefined();
  }, 30_000);

  it("a tick left behind after a figure is entered is inert: the company files as trading", async () => {
    const input = dormantInput();
    input.income.otherIncome = 1_00;
    const prepared = await prepare(input, OPTIONS);
    expect(prepared.accountsHtml).toBeDefined();
    expect(prepared.ct600Xml).toContain("<ct:ThisPeriodAccounts>yes</ct:ThisPeriodAccounts>");
    expect(prepared.ct600Xml).not.toContain("Company dormant");
  });

  it("the filing plan is the one description of what each return carries", () => {
    const trading = filingPlan(supportedReturnInput());
    expect(trading.accounts).toBe(true);
    expect(trading.parts.map((p) => p.attachments)).toEqual(["accounts-and-computations"]);
    const dormant = filingPlan(dormantInput());
    expect(dormant.accounts).toBe(false);
    expect(dormant.parts.map((p) => p.attachments)).toEqual(["none"]);
    expect(dormant.parts[0]!.options).toEqual({ accounts: "dormant", computations: "dormant" });
  });
});
