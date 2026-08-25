import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compute } from "../engine/compute.ts";
import { computeLongPeriod, isLongPeriod } from "../engine/longPeriod.ts";
import { buildAccounts } from "./accounts.ts";
import { buildComputations } from "./computations.ts";
import type { ReturnInput } from "../model/types.ts";
import qualification from "../testing/ixbrl-qualification.json";

function sampleInput(): ReturnInput {
  const zero = { total: 0, disallowable: 0 };
  return {
    schemaVersion: 3,
    company: {
      name: "Sample & Co Ltd",
      registrationNumber: "12345678",
      utr: "1234567890",
      periodStart: "2024-04-01",
      periodEnd: "2025-03-31",
      associatedCompanies: 0,
      directorName: "Jane Doe", principalActivity: "Software development",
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

describe("iXBRL documents", () => {
  const input = sampleInput();
  const comp = compute(input);

  it("escapes hostile text in both documents", () => {
    for (const html of [buildAccounts(input, comp), buildComputations(input, comp)]) {
      expect(html).toContain("Sample &amp; Co Ltd");
      expect(html).not.toContain("& Co");
    }
  });

  it("accounts carry the full members' set: P&L, balance sheet, statements", () => {
    const html = buildAccounts(input, comp);
    for (const concept of [
      "uk-core:TurnoverRevenue",
      "uk-core:ProfitLoss",
      "uk-core:NetAssetsLiabilities",
      "uk-core:Equity",
      "uk-core:AverageNumberEmployeesDuringPeriod",
      "uk-core:DirectorSigningFinancialStatements",
    ]) {
      expect(html).toContain(`name="${concept}"`);
    }
  });

  it("accounts omit prior-year contexts for a first year", () => {
    const html = buildAccounts(input, comp);
    expect(html).not.toContain('id="prior-end"');
  });

  it("computations name the trade in the typed BusinessNameDimension", () => {
    const html = buildComputations(input, comp);
    expect(html).toContain('xbrldi:typedMember dimension="ct-comp:BusinessNameDimension"');
    expect(html).toContain("ct-comp:BusinessNameDomain");
  });

  it("computations mirror the engine's tax figures", () => {
    const html = buildComputations(input, comp);
    const ttp = Math.floor(comp.taxableTotalProfits / 100).toLocaleString("en-GB");
    expect(html).toContain(`>${ttp}<`);
    expect(html).toContain('name="ct-comp:TaxPayable"');
  });
});

interface QualificationCase {
  id: string;
  priorComparatives: "absent" | "present";
  calledUpCapitalNotPaid: "absent" | "present";
  topology: "ordinary" | "long";
  input: ReturnInput;
}

interface QualificationDocument {
  caseId: string;
  type: "accounts" | "computation";
  name: string;
  html: string;
}

const cases = qualification.cases as QualificationCase[];

function qualificationDocuments(): QualificationDocument[] {
  return cases.flatMap(({ id, input }) => {
    if (isLongPeriod(input)) {
      const result = computeLongPeriod(input);
      return [
        {
          caseId: id,
          type: "accounts" as const,
          name: `${id}-accounts.html`,
          html: buildAccounts(input, result.combined),
        },
        ...result.parts.map((part, index) => ({
          caseId: id,
          type: "computation" as const,
          name: `${id}-computation-ap${index + 1}.html`,
          html: buildComputations(part.input, part.computation),
        })),
      ];
    }

    const result = compute(input);
    return [
      {
        caseId: id,
        type: "accounts" as const,
        name: `${id}-accounts.html`,
        html: buildAccounts(input, result),
      },
      {
        caseId: id,
        type: "computation" as const,
        name: `${id}-computation.html`,
        html: buildComputations(input, result),
      },
    ];
  });
}

describe("iXBRL qualification corpus", () => {
  const documents = qualificationDocuments();

  it("commits all four accounts states and the ordinary/long topologies", () => {
    expect(cases).toHaveLength(qualification.expected.inputs);
    expect(
      new Set(cases.map((c) => `${c.priorComparatives}/${c.calledUpCapitalNotPaid}`)),
    ).toEqual(
      new Set(["absent/absent", "absent/present", "present/absent", "present/present"]),
    );
    expect(cases.filter((c) => c.topology === "long")).toHaveLength(1);
    expect(documents.filter((d) => d.type === "accounts")).toHaveLength(
      qualification.expected.accounts,
    );
    expect(documents.filter((d) => d.type === "computation")).toHaveLength(
      qualification.expected.computations,
    );
    expect(documents).toHaveLength(qualification.expected.documents);
  });

  it("uses profit concepts only for profits and the loss concept for losses", () => {
    const computations = documents.filter((d) => d.type === "computation");
    expect(computations.some((d) => d.html.includes('name="ct-comp:AdjustedProfitForThePeriod"'))).toBe(true);
    expect(computations.some((d) => d.html.includes('name="ct-comp:AdjustedLossOfPeriod"'))).toBe(true);
    for (const document of computations) {
      expect(document.html).not.toMatch(
        /name="ct-comp:AdjustedTradingProfitOfThisPeriod"[^>]*sign="-"/,
      );
    }
  });
});

/**
 * Arelle's UK plug-in adds the Joint Filing Common Validation Checks to core
 * XBRL validation. Its taxonomy auto-detection predates the 2024 computation
 * namespace, so the document type must be supplied explicitly.
 * ARELLE_PYTHON may select a non-default interpreter; the qualification is
 * mandatory and deliberately fails if Arelle or its UK plug-in is missing.
 */
const ARELLE = process.env["ARELLE_PYTHON"] ?? "python3";

describe("Arelle UK qualification", () => {
  const dir = mkdtempSync(join(tmpdir(), "ixbrl-qualification-"));
  const documents = qualificationDocuments();

  function arelleMessages(batch: QualificationDocument[]): string {
    const messages: string[] = [];
    for (const document of batch) {
      const file = join(dir, document.name);
      writeFileSync(file, document.html);
      const out = execFileSync(
        ARELLE,
        [
          "-m",
          "arelle.CntlrCmdLine",
          "--file",
          file,
          "--validate",
          "--plugins=validate/UK",
          "--disclosureSystem=hmrc",
          `--parameters=type=${document.type}`,
          "--logLevel=warning",
          "--logFormat=%(levelname)s|%(messageCode)s|%(message)s",
          "--internetRecheck=never",
        ],
        { timeout: 300_000, encoding: "utf8" },
      );
      if (out.trim()) messages.push(`${document.caseId}: ${out.trim()}`);
    }
    return messages.join("\n");
  }

  it("validates all four accounts with an explicit accounts classification", { timeout: 600_000 }, () => {
    expect(arelleMessages(documents.filter((d) => d.type === "accounts"))).toBe("");
  });

  it("validates all five computations with an explicit computation classification", { timeout: 600_000 }, () => {
    expect(arelleMessages(documents.filter((d) => d.type === "computation"))).toBe("");
  });

  it("proves the runner rejects a bad taxonomy concept", { timeout: 300_000 }, () => {
    const source = documents.find((d) => d.type === "accounts")!;
    const broken = {
      ...source,
      name: "negative-control-accounts.html",
      html: source.html.replace(
        'name="uk-core:TurnoverRevenue"',
        'name="uk-core:DefinitelyNotAConcept"',
      ),
    };
    expect(arelleMessages([broken])).toMatch(/missingReferences|DefinitelyNotAConcept/);
  });
});
