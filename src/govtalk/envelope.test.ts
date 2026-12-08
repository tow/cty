import { giveDonations } from "../testing/return.ts";
import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compute } from "../engine/compute.ts";
import { buildIRenvelope, type Attachments, type ReturnOptions } from "../docs/ct600.ts";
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
      status: "ordinary",
      legalForm: "shares",
      name: "Envelope & Co Ltd",
      registrationNumber: "87654321",
      utr: "1234567890",
      periodStart: "2024-04-01",
      periodEnd: "2025-03-31",
      associatedCompanies: 0,
      directorName: "Jo Bloggs", accountsApprovedOn: "2026-01-15", principalActivity: "Software development",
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

async function buildFullSubmission(
  mutate?: (input: ReturnInput) => void,
  filing: { attachments: Attachments; options: ReturnOptions } = { attachments: ATTACHMENTS, options: {} },
): Promise<string> {
  const input = sampleInput();
  mutate?.(input);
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
    (irmark) => el("Body", {}, buildIRenvelope(input, comp, filing.attachments, irmark, filing.options)),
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

  /**
   * The CATO-parity cases (decisions.md D3) touch the boxes HMRC's
   * arithmetic rules police hardest — F021/F022 on the deductions total,
   * and the CT600A chain from A20 through A80 into box 480.
   */
  const parityCase = (
    name: string,
    mutate: (input: ReturnInput) => void,
  ) =>
    it(`passes the business rules: ${name}`, { timeout: 120_000 }, async () => {
      const xml = await buildFullSubmission(mutate);
      const dir = mkdtempSync(join(tmpdir(), "sub-"));
      const file = join(dir, "submission.xml");
      writeFileSync(file, xml);
      execFileSync(PYTHON, ["scripts/schematron-check.py", file]);
    });

  // The dormant return (D15): no attachments, HMRC's reason for each, rules
  // N025/N028a satisfied by the reasons alone.
  it("passes the business rules: dormant company, nothing attached", { timeout: 120_000 }, async () => {
    const xml = await buildFullSubmission((input) => {
      input.company.dormant = true;
      input.income.turnover = 0;
      input.expenses.generalAdmin.total = 0;
    }, { attachments: {}, options: { accounts: "dormant", computations: "dormant" } });
    expect(xml).not.toContain("AttachedFiles");
    const dir = mkdtempSync(join(tmpdir(), "sub-dormant-"));
    const file = join(dir, "submission.xml");
    writeFileSync(file, xml);
    execFileSync(PYTHON, ["scripts/schematron-check.py", file]);
  });

  parityCase("loans to participators", (input) => {
    input.participatorLoans = {
      loans: [{ name: "Jo Bloggs", amount: 12_000_00 }],
      repayments: [{ name: "Jo Bloggs", amount: 5_000_00, date: "2025-10-01" }],
      outstandingFromEarlierPeriods: 1_000_00,
    };
  });

  parityCase("qualifying donations", (input) => {
    giveDonations(input, { charitable: 3_000_00, grassrootsBody: 500_00, grassrootsDirect: 4_000_00 });
  });

  parityCase("a loss set against other income and carried back", (input) => {
    input.income.turnover = 10_000_00;
    input.income.otherIncome = 2_000_00;
    input.expenses.costOfSales = { total: 30_000_00, disallowable: 0 };
    input.losses = {
      broughtForward: 0,
      carryBack: {
        priorPeriodStart: "2023-04-01",
        priorPeriodEnd: "2024-03-31",
        priorTaxableProfits: 25_000_00,
      },
    };
    input.repayment = {
      bankName: "Example Bank",
      sortCode: "123456",
      accountNumber: "12345678",
      accountName: "Envelope & Co Ltd",
    };
  });

  parityCase("brought-forward losses split across trading and other profits", (input) => {
    input.income.turnover = 40_000_00;
    input.income.otherIncome = 6_000_00;
    input.losses = { broughtForward: 44_000_00 };
  });

  parityCase("incidental UK property income at CATO's limit", (input) => {
    input.property = { grossReceipts: 5_200_00, expenses: 1_200_00 };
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
