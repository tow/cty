import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSubmissionXml, CLASS_TEST_IN_LIVE } from "../govtalk/envelope.ts";
import { compute } from "../engine/compute.ts";
import { computeLongPeriod } from "../engine/longPeriod.ts";
import { validate } from "../engine/refusals.ts";
import { READABLE_SCHEMA_VERSIONS, SCHEMA_VERSION, type ReturnInput } from "../model/types.ts";
import { answeredSupportedScope } from "../testing/eligibility.ts";
import { prepare } from "../prepare.ts";
import { el, serializeDocument } from "../xml/builder.ts";
import { extractBoxes, unmappedLeafPaths } from "./boxes.ts";
import { buildIRenvelope } from "./ct600.ts";

const CT_NS = "http://www.govtalk.gov.uk/taxation/CT/5";
const PYTHON = process.env["IRMARK_ORACLE"] ?? "python3";
const ATTACHMENTS = { computationsBase64: "eA==", accountsBase64: "eA==" };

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
    schemaVersion: 10,
    ...answeredSupportedScope(),
    company: {
      status: "ordinary",
      legalForm: "shares",
      name: "CT600J Example Ltd",
      registrationNumber: "12345678",
      utr: "1234567890",
      periodStart: "2024-04-01",
      periodEnd: "2025-03-31",
      associatedCompanies: 0,
      directorName: "Jane Doe",
      averageEmployees: 1,
      principalActivity: "Software development",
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

function xmlFor(input: ReturnInput): string {
  const envelope = buildIRenvelope(input, compute(input), ATTACHMENTS, "x".repeat(28));
  return serializeDocument({ ...envelope, attrs: { "xmlns:ct": CT_NS } });
}

function xsdValidate(xml: string): void {
  const dir = mkdtempSync(join(tmpdir(), "ct600j-xsd-"));
  const file = join(dir, "irenvelope.xml");
  writeFileSync(file, xml);
  execFileSync("xmllint", [
    "--noout",
    "--schema",
    "vendor/hmrc/CT-2014-v1-994.xsd",
    file,
  ]);
}

async function fullSubmission(input: ReturnInput): Promise<string> {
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

function runSchematron(xml: string): string {
  const dir = mkdtempSync(join(tmpdir(), "ct600j-sch-"));
  const file = join(dir, "submission.xml");
  writeFileSync(file, xml);
  try {
    execFileSync(PYTHON, ["scripts/schematron-check.py", file]);
    return "";
  } catch (error: any) {
    return error.stdout?.toString() ?? "";
  }
}

describe("CT600J — disclosure of tax avoidance schemes", () => {
  it("keeps every earlier save version readable after the schema-9 scope gate", () => {
    expect(SCHEMA_VERSION).toBe(10);
    expect(READABLE_SCHEMA_VERSIONS).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("is completely absent when no references were entered", () => {
    const input = sampleInput();
    const envelope = buildIRenvelope(input, compute(input), ATTACHMENTS);
    const xml = serializeDocument(envelope);
    expect(xml).not.toContain("RegisteredAvoidanceScheme");
    expect(xml).not.toContain("<ct:CT600J>");
    expect(xml).not.toContain("TaxAvoidanceSchemes");
    expect(extractBoxes(envelope).some(({ box }) => box === "65" || box === "140")).toBe(false);
  });

  it("emits one row, preserves a leading zero and maps every CT600J box", () => {
    const input = sampleInput();
    input.avoidanceSchemes = [
      { referenceNumber: "01234567", accountingPeriodEnd: "2025-03-31" },
    ];
    const envelope = buildIRenvelope(input, compute(input), ATTACHMENTS);
    const xml = serializeDocument(envelope);
    expect(xml).toContain("<ct:RegisteredAvoidanceScheme>yes</ct:RegisteredAvoidanceScheme>");
    expect(xml).toContain("<ct:CT600J>yes</ct:CT600J>");
    expect(xml).toContain(
      "<ct:TaxAvoidanceSchemes><ct:AvoidanceSchemes>" +
        "<ct:ReferenceNumber>01234567</ct:ReferenceNumber>" +
        "<ct:AccountingPeriod>2025-03-31</ct:AccountingPeriod>" +
        "</ct:AvoidanceSchemes></ct:TaxAvoidanceSchemes>",
    );
    const boxes = extractBoxes(envelope);
    expect(boxes.filter(({ box }) => box === "65").map(({ value }) => value)).toEqual(["yes"]);
    expect(boxes.filter(({ box }) => box === "140").map(({ value }) => value)).toEqual(["yes"]);
    expect(boxes.filter(({ box }) => box === "J5–J50").map(({ value }) => value)).toEqual(["01234567"]);
    expect(boxes.filter(({ box }) => box === "J5A–J50A").map(({ value }) => value)).toEqual(["2025-03-31"]);
    expect(unmappedLeafPaths(envelope)).toEqual([]);
  });

  it("emits multiple rows in input order", () => {
    const input = sampleInput();
    input.avoidanceSchemes = [
      { referenceNumber: "12345678", accountingPeriodEnd: "2025-03-31" },
      { referenceNumber: "87654321", accountingPeriodEnd: "2026-03-31" },
      { referenceNumber: "00000001", accountingPeriodEnd: "2027-03-31" },
    ];
    const refs = extractBoxes(buildIRenvelope(input, compute(input), ATTACHMENTS))
      .filter(({ box }) => box === "J5–J50")
      .map(({ value }) => value);
    expect(refs).toEqual(["12345678", "87654321", "00000001"]);
  });

  it("accepts and XSD-validates the ten-row maximum", () => {
    const input = sampleInput();
    input.avoidanceSchemes = Array.from({ length: 10 }, (_, index) => ({
      referenceNumber: String(index + 1).padStart(8, "0"),
      accountingPeriodEnd: `${2025 + index}-03-31`,
    }));
    expect(validate(input).filter(({ field }) => field.startsWith("avoidanceSchemes"))).toEqual([]);
    expect(() => xsdValidate(xmlFor(input))).not.toThrow();
  });

  it("rejects zero rows, more than ten rows, malformed references and impossible dates", () => {
    const input = sampleInput();
    input.avoidanceSchemes = [];
    expect(validate(input).some(({ message }) => message.includes("between 1 and 10"))).toBe(true);

    input.avoidanceSchemes = Array.from({ length: 11 }, () => ({
      referenceNumber: "12345678",
      accountingPeriodEnd: "2025-03-31",
    }));
    expect(validate(input).some(({ message }) => message.includes("between 1 and 10"))).toBe(true);
    expect(() => xsdValidate(xmlFor(input))).toThrow();

    input.avoidanceSchemes = [
      { referenceNumber: "1234567A", accountingPeriodEnd: "2025-02-30" },
    ];
    const messages = validate(input).map(({ message }) => message);
    expect(messages.some((message) => message.includes("exactly 8 digits"))).toBe(true);
    expect(messages.some((message) => message.includes("real date"))).toBe(true);
  });

  it("refuses a long period and the splitter never duplicates or allocates its rows", async () => {
    const input = sampleInput();
    input.company.periodEnd = "2025-09-30";
    input.avoidanceSchemes = [
      { referenceNumber: "12345678", accountingPeriodEnd: "2025-09-30" },
    ];
    const errors = validate(input).filter(({ severity }) => severity === "error");
    expect(errors.some(({ field, message }) =>
      field === "avoidanceSchemes" && message.includes("will not duplicate or allocate")
    )).toBe(true);
    for (const part of computeLongPeriod(input).parts) {
      expect(part.input.avoidanceSchemes).toBeUndefined();
    }
    await expect(prepare(input, {
      mode: "test-in-live",
      vendorId: "0000",
      productName: "CTY",
      productVersion: "0.0.1",
    })).rejects.toThrow("will not duplicate or allocate");
  });
});

describe.skipIf(!oracleAvailable())("CT600J HMRC Schematron", () => {
  it("passes with the linked boxes 65 and 140 and the CT600J schedule", { timeout: 120_000 }, async () => {
    const input = sampleInput();
    input.avoidanceSchemes = [
      { referenceNumber: "12345678", accountingPeriodEnd: "2025-03-31" },
      { referenceNumber: "87654321", accountingPeriodEnd: "2026-03-31" },
    ];
    expect(runSchematron(await fullSubmission(input))).toBe("");
  });

  it("fires when CT600J is present without box 65 (negative control)", { timeout: 120_000 }, async () => {
    const input = sampleInput();
    input.avoidanceSchemes = [
      { referenceNumber: "12345678", accountingPeriodEnd: "2025-03-31" },
    ];
    const broken = (await fullSubmission(input)).replace(
      "<ct:RegisteredAvoidanceScheme>yes</ct:RegisteredAvoidanceScheme>",
      "",
    );
    expect(runSchematron(broken)).toContain("[65]");
  });
});
