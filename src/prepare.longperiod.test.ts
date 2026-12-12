import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepare } from "./prepare.ts";
import type { ReturnInput } from "./model/types.ts";
import { answeredSupportedScope } from "./testing/eligibility.ts";

function longInput(): ReturnInput {
  const zero = { total: 0, disallowable: 0 };
  return {
    schemaVersion: 2,
    ...answeredSupportedScope(),
    company: {
      status: "ordinary",
      legalForm: "shares",
      name: "Long Period Ltd",
      registrationNumber: "12345678",
      utr: "1234567890",
      periodStart: "2024-04-01",
      periodEnd: "2025-09-30",
      associatedCompanies: 0,
      directorName: "Jane Doe", accountsApprovedOn: "2026-01-15", principalActivity: "Software development",
      averageEmployees: 2,
    },
    income: { turnover: 548_000_00, otherIncome: 5_480_00 },
    expenses: {
      costOfSales: { total: 54_800_00, disallowable: 0 },
      staffCosts: { ...zero },
      premisesCosts: { ...zero },
      repairsAndMaintenance: { ...zero },
      generalAdmin: { total: 27_400_00, disallowable: 2_740_00 },
      motorAndTravel: { ...zero },
      advertising: { ...zero },
      legalAndProfessional: { ...zero },
      bankChargesAndInterest: { ...zero },
      depreciationAndDisposalLosses: 5_480_00,
      otherExpenses: { ...zero },
    },
    capitalAllowances: {
      mainPoolBroughtForward: 10_000_00,
      additionsQualifyingForAIA: 20_000_00,
      additionsInSecondPeriod: 8_000_00,
      disposalProceeds: 0,
    },
    losses: { broughtForward: 0 },
    balanceSheet: {
      current: {
        fixedAssets: 30_000_00,
        stocks: 0,
        debtors: 40_000_00,
        cashAtBankAndInHand: 400_000_00,
        creditorsDueWithinOneYear: 50_000_00,
        creditorsDueAfterOneYear: 0,
        calledUpShareCapital: 100_00,
        profitAndLossReserve: 419_900_00,
      },
    },
  };
}

const OPTIONS = {
  mode: "test-in-live" as const,
  vendorId: "0000",
  productName: "CTY",
  productVersion: "0.0.1",
};

function xsdValidate(xml: string): void {
  const dir = mkdtempSync(join(tmpdir(), "ct600-long-"));
  const file = join(dir, "irenvelope.xml");
  writeFileSync(file, xml);
  execFileSync("xmllint", ["--noout", "--schema", "vendor/hmrc/CT-2014-v1-994.xsd", file]);
}

describe("prepare for a long first period", () => {
  it("produces two schema-valid returns with the accounts on the first", async () => {
    const prepared = await prepare(longInput(), OPTIONS);
    expect(prepared.parts).toHaveLength(2);
    const [p1, p2] = prepared.parts;

    expect(p1!.periodStart).toBe("2024-04-01");
    expect(p1!.periodEnd).toBe("2025-03-31");
    expect(p2!.periodStart).toBe("2025-04-01");
    expect(p2!.periodEnd).toBe("2025-09-30");

    // Return 1: multiple-returns flag, accounts for a different (longer)
    // period, accounts document attached.
    expect(p1!.ct600Xml).toContain("<ct:MultipleReturns>yes</ct:MultipleReturns>");
    expect(p1!.ct600Xml).toContain("<ct:DifferentPeriod>yes</ct:DifferentPeriod>");
    expect(p1!.ct600Xml).toContain("<ct:Accounts><ct:Instance>");

    // Return 2: HMRC's reason code instead of accounts, none attached.
    expect(p2!.ct600Xml).toContain(
      "<ct:NoAccountsReason>PoA differs from AP-a/cs with sep rtn</ct:NoAccountsReason>",
    );
    expect(p2!.ct600Xml).not.toContain("<ct:Accounts><ct:Instance>");

    // Each return carries its own period and its own IRmark.
    expect(p1!.ct600Xml).toContain("<ct:To>2025-03-31</ct:To>");
    expect(p2!.ct600Xml).toContain("<ct:To>2025-09-30</ct:To>");
    expect(p1!.irmark).not.toBe(p2!.irmark);

    xsdValidate(p1!.ct600Xml);
    xsdValidate(p2!.ct600Xml);
  }, 30_000);

  it("accounts cover the whole period with the total tax charge", async () => {
    const prepared = await prepare(longInput(), OPTIONS);
    const totalTax =
      prepared.parts[0]!.computation.corporationTaxDue +
      prepared.parts[1]!.computation.corporationTaxDue;
    expect(prepared.computation.corporationTaxDue).toBe(totalTax);
    expect(prepared.accountsHtml).toContain("2025-09-30");
  });

  it("still produces a single part for an ordinary period", async () => {
    const input = longInput();
    input.company.periodEnd = "2025-03-31";
    input.income.turnover = 365_000_00;
    delete input.capitalAllowances.additionsInSecondPeriod;
    input.balanceSheet.current.profitAndLossReserve = 419_900_00;
    const prepared = await prepare(input, OPTIONS);
    expect(prepared.parts).toHaveLength(1);
    expect(prepared.submissionXml).toBe(prepared.parts[0]!.submissionXml);
    expect(prepared.parts[0]!.ct600Xml).toContain("<ct:ThisPeriodAccounts>yes</ct:ThisPeriodAccounts>");
    expect(prepared.parts[0]!.ct600Xml).not.toContain("MultipleReturns");
  });
});
