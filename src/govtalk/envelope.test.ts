import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compute } from "../engine/compute.ts";
import { buildIRenvelope } from "../docs/ct600.ts";
import { el } from "../xml/builder.ts";
import { buildSubmissionXml, CLASS_TEST_IN_LIVE } from "./envelope.ts";
import type { ReturnInput } from "../model/types.ts";

const PYTHON = process.env["IRMARK_ORACLE"] ?? "python3";

function oracleAvailable(): boolean {
  try {
    execFileSync(PYTHON, ["-c", "import lxml"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function sampleInput(): ReturnInput {
  const zero = { total: 0, disallowable: 0 };
  return {
    schemaVersion: 1,
    company: {
      name: "Envelope & Co Ltd",
      registrationNumber: "87654321",
      utr: "1234567890",
      periodStart: "2024-04-01",
      periodEnd: "2025-03-31",
      associatedCompanies: 0,
      directorName: "Jo Bloggs", principalActivity: "Software development",
      averageEmployees: 1,
    },
    income: { turnover: 80_000_00, otherIncome: 0 },
    expenses: {
      costOfSales: { ...zero },
      staffCosts: { ...zero },
      premisesCosts: { ...zero },
      repairsAndMaintenance: { ...zero },
      generalAdmin: { total: 10_000_00, disallowable: 0 },
      motorAndTravel: { ...zero },
      advertising: { ...zero },
      legalAndProfessional: { ...zero },
      bankChargesAndInterest: { ...zero },
      depreciationAndDisposalLosses: 0,
      otherExpenses: { ...zero },
    },
    capitalAllowances: {
      mainPoolBroughtForward: 0,
      additionsQualifyingForAIA: 0,
      disposalProceeds: 0,
    },
    losses: { broughtForward: 0 },
    balanceSheet: {
      current: {
        fixedAssets: 0,
        debtors: 0,
        cashAtBankAndInHand: 70_000_00,
        creditorsDueWithinOneYear: 0,
        creditorsDueAfterOneYear: 0,
        calledUpShareCapital: 100_00,
        profitAndLossReserve: 69_900_00,
      },
    },
  };
}

const ATTACHMENTS = {
  computationsBase64: Buffer.from("<html>c</html>").toString("base64"),
  accountsBase64: Buffer.from("<html>a</html>").toString("base64"),
};

async function buildFullSubmission(): Promise<string> {
  const input = sampleInput();
  const comp = compute(input);
  return buildSubmissionXml(
    {
      messageClass: CLASS_TEST_IN_LIVE,
      utr: input.company.utr,
      vendorId: "0000",
      productName: "CTY",
      productVersion: "0.0.1",
      gatewayTest: "1",
    },
    (irmark) => el("Body", {}, buildIRenvelope(input, comp, ATTACHMENTS, irmark)),
  );
}

describe.skipIf(!oracleAvailable())("HMRC business rules (Schematron)", () => {
  it("passes all published business rules", { timeout: 120_000 }, async () => {
    const xml = await buildFullSubmission();
    const dir = mkdtempSync(join(tmpdir(), "sub-"));
    const file = join(dir, "submission.xml");
    writeFileSync(file, xml);
    // Throws on non-zero exit; stdout then lists the failed asserts.
    execFileSync(PYTHON, ["scripts/schematron-check.py", file]);
  });

  it("actually fires on a rule violation (negative control)", { timeout: 120_000 }, async () => {
    // Box 165 must equal 155 minus 160; corrupt NetProfits and expect failure.
    const xml = (await buildFullSubmission()).replace(
      /<ct:NetProfits>[^<]+<\/ct:NetProfits>/,
      "<ct:NetProfits>1.00</ct:NetProfits>",
    );
    const dir = mkdtempSync(join(tmpdir(), "sub-"));
    const file = join(dir, "bad-submission.xml");
    writeFileSync(file, xml);
    let failed = "";
    try {
      execFileSync(PYTHON, ["scripts/schematron-check.py", file]);
    } catch (e: any) {
      failed = e.stdout?.toString() ?? "";
    }
    expect(failed).toContain("[165]");
  });
});

describe("GovTalk submission", () => {
  it("has empty credential placeholders and the key structure", async () => {
    const xml = await buildFullSubmission();
    expect(xml).toContain("<SenderID></SenderID>");
    expect(xml).toContain("<Value></Value>");
    expect(xml).toContain("<Class>HMRC-CT-CT600-TIL</Class>");
    expect(xml).toContain('<ct:Key Type="UTR">1234567890</ct:Key>');
    expect(xml).not.toContain("password");
  });

  it.skipIf(!oracleAvailable())(
    "embeds an IRmark a recipient can reproduce from the transmitted bytes",
    async () => {
      const xml = await buildFullSubmission();
      const embedded = /<ct:IRmark Type="generic">([^<]+)<\/ct:IRmark>/.exec(xml)?.[1];
      expect(embedded).toBeTruthy();

      // Recipient's procedure: extract Body, drop the IRmark element, carry
      // the in-scope envelope namespace, canonicalize, SHA-1.
      const bodyMatch = /<Body>[\s\S]*<\/Body>/.exec(xml)!;
      const received = bodyMatch[0]
        .replace(/<ct:IRmark Type="generic">[^<]*<\/ct:IRmark>/, "")
        .replace("<Body>", '<Body xmlns="http://www.govtalk.gov.uk/CM/envelope" xmlns:ct="http://www.govtalk.gov.uk/taxation/CT/5">');
      const canonical = execFileSync(PYTHON, ["scripts/c14n-oracle.py"], {
        input: Buffer.from(received),
      });
      const recomputed = createHash("sha1").update(canonical).digest("base64");
      expect(recomputed).toBe(embedded);
    },
  );
});
