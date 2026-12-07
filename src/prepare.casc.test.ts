import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepare } from "./prepare.ts";
import { filingPlan } from "./docs/filingPlan.ts";
import { validate } from "./engine/refusals.ts";
import { compute } from "./engine/compute.ts";
import { emptyCasc } from "./engine/casc.ts";
import { oraclePython } from "./testing/oracles.ts";
import { supportedReturnInput } from "./testing/return.ts";
import type { ReturnInput } from "./model/types.ts";

/**
 * An exempt CASC (decisions.md D24) files a nil CT600 with a CT600E
 * claiming exemption on everything (E15, E20), its accounts, and a PDF note
 * in place of the computation (COM60040).
 */

function cascInput(): ReturnInput {
  const input = supportedReturnInput("ordinary", "guarantee");
  input.company.name = "Riverside Cricket Club Ltd";
  input.company.casc = true;
  input.income = { turnover: 38_250_40, otherIncome: 14_120_75 };
  input.expenses.costOfSales = { total: 15_400_00, disallowable: 0 };
  input.expenses.generalAdmin = { total: 21_300_00, disallowable: 0 };
  input.casc = {
    income: { trading: 38_250_40, investment: 120_75, property: 6_000_00, giftAid: 1_000_00, otherSources: 7_000_00 },
    expenditure: { trading: 15_400_00, property: 0, generalAdmin: 9_300_00, other: 12_000_00 },
    assets: { tangibleDisposals: 0, tangibleAddedOrHeld: 4_500_00 },
    confirmedAllExempt: true,
  };
  return input;
}

const OPTIONS = { mode: "test-in-live" as const, vendorId: "0000", productName: "CTY", productVersion: "0.0.1" };

function check(xml: string, label: string): void {
  const dir = mkdtempSync(join(tmpdir(), `ct600-casc-${label}-`));
  const file = join(dir, "submission.xml");
  writeFileSync(file, xml);
  execFileSync("xmllint", ["--noout", "--schema", "vendor/hmrc/CT-2014-v1-994.xsd", file], { stdio: "pipe" });
}

function schematron(xml: string): string {
  const dir = mkdtempSync(join(tmpdir(), "ct600-casc-sch-"));
  const file = join(dir, "submission.xml");
  writeFileSync(file, xml);
  try {
    execFileSync(oraclePython("IRMARK_ORACLE"), ["scripts/schematron-check.py", file]);
    return "";
  } catch (error: any) {
    return error.stdout?.toString() ?? String(error);
  }
}

describe("prepare for an exempt CASC", () => {
  it("validates", () => {
    expect(validate(cascInput()).filter((f) => f.severity === "error")).toEqual([]);
  });

  it("files a nil CT600 with box 115, the CT600E, the accounts and the note", async () => {
    const prepared = await prepare(cascInput(), OPTIONS);
    expect(prepared.parts).toHaveLength(1);
    expect(prepared.accountsHtml).toBeDefined();
    expect(prepared.computationsHtml).toBeUndefined();
    expect(prepared.parts[0]!.explanationPdf).toBeDefined();
    const xml = prepared.ct600Xml;
    expect(xml).toContain("<ct:CT600E>yes</ct:CT600E>");
    expect(xml).toContain("<ct:NoComputationsReason>Other - PDF attached with explanation</ct:NoComputationsReason>");
    expect(xml).toContain("<ct:AllExempt>yes</ct:AllExempt>");
    expect(xml).toContain('Format="pdf" Type="other"');
    expect(xml).toContain("<ct:Turnover><ct:Total>0.00</ct:Total></ct:Turnover>");
    // E50..E85 whole pounds; E90 is the sum of what is filed.
    expect(xml).toContain("<ct:TotalTurnover>38250.00</ct:TotalTurnover>");
    expect(xml).toContain("<ct:InvestmentIncome>120.00</ct:InvestmentIncome>");
    expect(xml).toMatch(/<ct:Income>.*<ct:Total>52370\.00<\/ct:Total><\/ct:Income>/s);
    expect(xml).toMatch(/<ct:Expenditure>.*<ct:Total>36700\.00<\/ct:Total><\/ct:Expenditure>/s);
    expect(prepared.computation.corporationTaxDue).toBe(0);
    expect(prepared.computation.wholePounds.taxableTotalProfits).toBe(0);
    check(prepared.ct600Xml, "envelope");
    expect(schematron(prepared.submissionXml)).toBe("");
  }, 120_000); // runs Arelle; under the corpus load it has passed 30s

  it("keeps the accounts' own figures: the profit is reported, with no tax", () => {
    const comp = compute(cascInput());
    expect(comp.turnover).toBe(38_250_40);
    expect(comp.totalTaxPayable).toBe(0);
    expect(comp.profitAfterTax).toBe(comp.profitPerAccountsBeforeTax);
    expect(comp.profitPerAccountsBeforeTax).toBeGreaterThan(0);
  });

  it("the PDF note is a well-formed one-page PDF", async () => {
    const prepared = await prepare(cascInput(), OPTIONS);
    const pdf = new TextDecoder().decode(prepared.parts[0]!.explanationPdf!);
    expect(pdf.startsWith("%PDF-1.4")).toBe(true);
    expect(pdf).toContain("COM60040");
    const xref = Number(/startxref\n(\d+)/.exec(pdf)![1]);
    expect(pdf.slice(xref, xref + 4)).toBe("xref");
    // Every object starts at the offset its xref entry gives.
    const entries = [...pdf.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    entries.forEach((offset, i) => expect(pdf.slice(offset).startsWith(`${i + 1} 0 obj`)).toBe(true));
  });

  it("an empty CT600E still states both totals", async () => {
    const input = cascInput();
    input.casc = { ...emptyCasc(), confirmedAllExempt: true };
    const prepared = await prepare(input, OPTIONS);
    expect(prepared.ct600Xml).toMatch(/<ct:Income><ct:Total>0\.00<\/ct:Total><\/ct:Income>/);
    expect(prepared.ct600Xml).not.toContain("<ct:Assets>");
    check(prepared.ct600Xml, "empty");
    expect(schematron(prepared.submissionXml)).toBe("");
  }, 120_000); // as above

  it("the filing plan attaches the accounts and the note, never computations", () => {
    const plan = filingPlan(cascInput());
    expect(plan.accounts).toBe(true);
    expect(plan.parts.map((p) => p.attachments)).toEqual(["accounts-and-exemption-note"]);
    expect(plan.parts[0]!.options).toEqual({ computations: "exempt" });
  });
});

describe("what an exempt CASC can't have", () => {
  const codes = (input: ReturnInput) => validate(input).filter((f) => f.severity === "error").map((f) => f.code ?? f.field);

  it("refuses property income over the limit, pro rata for a short period", () => {
    const input = cascInput();
    input.casc!.income.property = 30_000_01;
    expect(codes(input)).toContain("scope.tax.casc-property-limit");
    input.casc!.income.property = 30_000_00;
    expect(codes(input)).not.toContain("scope.tax.casc-property-limit");
    input.company.periodStart = "2024-10-01";
    expect(codes(input)).toContain("scope.tax.casc-property-limit");
  });

  it("requires the confirmation", () => {
    const input = cascInput();
    delete input.casc!.confirmedAllExempt;
    expect(codes(input)).toContain("scope.unanswered.casc.confirmedAllExempt");
  });

  it("refuses a taxed company's figures", () => {
    const input = cascInput();
    input.capitalAllowances.additionsQualifyingForAIA = 1_000_00;
    expect(codes(input)).toContain("input.casc-with-tax-figures");
  });

  it("refuses a long period; a dormant tick is inert", () => {
    const long = cascInput();
    long.company.periodEnd = "2025-09-30";
    expect(codes(long)).toContain("scope.period.casc-long");
    // A dormant box kept from before is off screen and inert: the CASC files its accounts.
    const dormant = cascInput();
    dormant.company.dormant = true;
    expect(codes(dormant)).toEqual([]);
    expect(filingPlan(dormant).accounts).toBe(true);
  });

  it("refuses the tick without the CT600E, and the CT600E without the tick", () => {
    const noSection = cascInput();
    delete noSection.casc;
    expect(codes(noSection)).toContain("input.casc-section-mismatch");
    const noTick = cascInput();
    delete noTick.company.casc;
    expect(codes(noTick)).toContain("input.casc-section-mismatch");
  });
});
