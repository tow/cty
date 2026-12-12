import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compute } from "../engine/compute.ts";
import { buildIRenvelope } from "./ct600.ts";
import { extractBoxes, unmappedLeafPaths } from "./boxes.ts";
import { serializeDocument } from "../xml/builder.ts";
import type { ReturnInput } from "../model/types.ts";

function sampleInput(): ReturnInput {
  const zero = { total: 0, disallowable: 0 };
  return {
    schemaVersion: 2,
    company: {
      status: "ordinary",
      legalForm: "shares",
      name: 'Smith & Jones "Testing" Ltd',
      registrationNumber: "12345678",
      utr: "1234567890",
      periodStart: "2024-04-01",
      periodEnd: "2025-03-31",
      associatedCompanies: 0,
      directorName: "Jane Doe", accountsApprovedOn: "2026-01-15", principalActivity: "Software development",
      averageEmployees: 2,
    },
    income: { turnover: 150_000_00, otherIncome: 250_00 },
    expenses: {
      costOfSales: { total: 20_000_00, disallowable: 0 },
      staffCosts: { total: 30_000_00, disallowable: 0 },
      premisesCosts: { ...zero },
      repairsAndMaintenance: { ...zero },
      generalAdmin: { total: 5_000_00, disallowable: 500_00 },
      motorAndTravel: { ...zero },
      advertising: { ...zero },
      legalAndProfessional: { ...zero },
      bankChargesAndInterest: { ...zero },
      depreciationAndDisposalLosses: 2_000_00,
      otherExpenses: { ...zero },
    },
    capitalAllowances: {
      mainPoolBroughtForward: 8_000_00,
      additionsQualifyingForAIA: 3_000_00,
      disposalProceeds: 0,
    },
    losses: { broughtForward: 1_000_00 },
    balanceSheet: {
      current: {
        fixedAssets: 9_000_00,
        stocks: 0,
        debtors: 12_000_00,
        cashAtBankAndInHand: 40_000_00,
        creditorsDueWithinOneYear: 20_000_00,
        creditorsDueAfterOneYear: 0,
        calledUpShareCapital: 100_00,
        profitAndLossReserve: 40_900_00,
      },
    },
  };
}

const ATTACHMENTS = {
  computationsBase64: Buffer.from("<html>placeholder</html>").toString("base64"),
  accountsBase64: Buffer.from("<html>placeholder</html>").toString("base64"),
};

describe("CT600 XML", () => {
  it("validates against the HMRC v1.994 schema", () => {
    const input = sampleInput();
    const envelope = buildIRenvelope(input, compute(input), ATTACHMENTS, "x".repeat(28));
    const xml = serializeDocument({
      ...envelope,
      attrs: { "xmlns:ct": "http://www.govtalk.gov.uk/taxation/CT/5" },
    });
    const dir = mkdtempSync(join(tmpdir(), "ct600-"));
    const file = join(dir, "irenvelope.xml");
    writeFileSync(file, xml);
    // Throws (non-zero exit) on schema violation; stderr carries the details.
    const out = execFileSync("xmllint", [
      "--noout",
      "--schema",
      "vendor/hmrc/CT-2014-v1-994.xsd",
      file,
    ]).toString();
    expect(out).toBe("");
  });

  it("validates an extended zero-emission-car claim routed through box 725", () => {
    const input = sampleInput();
    input.company.periodStart = "2026-04-01";
    input.company.periodEnd = "2027-03-31";
    input.capitalAllowances.zeroEmissionCarAdditions = 30_000_00;
    const envelope = buildIRenvelope(input, compute(input), ATTACHMENTS, "x".repeat(28));
    const byBox = Object.fromEntries(extractBoxes(envelope).map((box) => [box.box, box.value]));
    expect(byBox["725"]).toBe("30000.00");
    expect(byBox["726"]).toBeUndefined();
    const xml = serializeDocument({
      ...envelope,
      attrs: { "xmlns:ct": "http://www.govtalk.gov.uk/taxation/CT/5" },
    });
    const dir = mkdtempSync(join(tmpdir(), "ct600-zero-car-extension-"));
    const file = join(dir, "irenvelope.xml");
    writeFileSync(file, xml);
    expect(execFileSync("xmllint", [
      "--noout",
      "--schema",
      "vendor/hmrc/CT-2014-v1-994.xsd",
      file,
    ]).toString()).toBe("");
  });

  it("files a dormant company's return alone, with HMRC's reason for both attachments (D15)", () => {
    const input = sampleInput();
    input.company.dormant = true;
    input.income.turnover = 0;
    input.expenses.generalAdmin.total = 0;
    const envelope = buildIRenvelope(input, compute(input), {}, "x".repeat(28), { accounts: "dormant", computations: "dormant" });
    const xml = serializeDocument({ ...envelope, attrs: { "xmlns:ct": "http://www.govtalk.gov.uk/taxation/CT/5" } });
    expect(xml).toContain("<ct:NoAccountsReason>Company dormant</ct:NoAccountsReason>");
    expect(xml).toContain("<ct:NoComputationsReason>Company dormant</ct:NoComputationsReason>");
    expect(xml).not.toContain("AttachedFiles");
    expect(xml).not.toContain("ThisPeriodAccounts");
    const byBox = Object.fromEntries(extractBoxes(envelope).map((box) => [box.box, box.value]));
    expect(byBox["90A"]).toBe("Company dormant");
    expect(byBox["90B"]).toBe("Company dormant");
    const dir = mkdtempSync(join(tmpdir(), "ct600-dormant-"));
    const file = join(dir, "irenvelope.xml");
    writeFileSync(file, xml);
    expect(execFileSync("xmllint", ["--noout", "--schema", "vendor/hmrc/CT-2014-v1-994.xsd", file]).toString()).toBe("");
  });

  it("escapes hostile company names", () => {
    const input = sampleInput();
    const xml = serializeDocument(buildIRenvelope(input, compute(input), ATTACHMENTS));
    expect(xml).toContain("Smith &amp; Jones &quot;Testing&quot; Ltd".replace(/&quot;/g, '"'));
    expect(xml).not.toContain("<Jones");
  });

  it("carries marginal relief in the reused ring-fence element with box 329 set", () => {
    const input = sampleInput();
    const comp = compute(input);
    expect(comp.totalMarginalRelief).toBeGreaterThan(0);
    const xml = serializeDocument(buildIRenvelope(input, comp, ATTACHMENTS));
    expect(xml).toContain("<ct:MarginalReliefForRingFenceTrades>");
    expect(xml).toContain("<ct:StartingOrSmallCompaniesRate>yes</ct:StartingOrSmallCompaniesRate>");
  });

  it("extracts every populated box with form numbers (review §3.7)", () => {
    const input = sampleInput();
    const comp = compute(input);
    const envelope = buildIRenvelope(input, comp, ATTACHMENTS);
    const boxes = extractBoxes(envelope);
    const byBox = Object.fromEntries(boxes.map((b) => [b.box, b.value]));
    expect(byBox["1"]).toBe('Smith & Jones "Testing" Ltd');
    expect(byBox["145"]).toBe("150000.00");
    expect(byBox["315"]).toBe((Math.floor(comp.taxableTotalProfits / 100)).toString() + ".00");
    expect(byBox["435"]).toBe((comp.totalMarginalRelief / 100).toFixed(2));
    expect(byBox["440"]).toBe((comp.corporationTaxDue / 100).toFixed(2));
    expect(byBox["975"]).toBe("Jane Doe");
    // Coverage guard: everything the generator emitted is mapped to a box.
    expect(unmappedLeafPaths(envelope)).toEqual([]);
  });

  it("shows that more than one return is being made, and that the accounts attached are for a different period", () => {
    const input = sampleInput();
    const first = buildIRenvelope(input, compute(input), ATTACHMENTS, undefined, { multipleReturns: true, accounts: "different-period" });
    const byBox = Object.fromEntries(extractBoxes(first).map((b) => [b.box, b.value]));
    expect(byBox["50"]).toBe("yes");
    expect(byBox["85A"]).toBe("yes");
    expect(unmappedLeafPaths(first)).toEqual([]);
    const second = buildIRenvelope(input, compute(input), ATTACHMENTS, undefined, { multipleReturns: true, accounts: "with-accompanying-return" });
    expect(Object.fromEntries(extractBoxes(second).map((b) => [b.box, b.value]))["90A"]).toBe("PoA differs from AP-a/cs with sep rtn");
    expect(unmappedLeafPaths(second)).toEqual([]);
  });

  it("keeps boxes and computation consistent", () => {
    const input = sampleInput();
    const comp = compute(input);
    const xml = serializeDocument(buildIRenvelope(input, comp, ATTACHMENTS));
    const net = (comp.corporationTaxDue / 100).toFixed(2);
    expect(xml).toContain(`<ct:NetCorporationTaxChargeable>${net}</ct:NetCorporationTaxChargeable>`);
    expect(xml).toContain(`<ct:TaxPayable>${net}</ct:TaxPayable>`);
  });
});
