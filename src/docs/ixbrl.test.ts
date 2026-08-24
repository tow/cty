import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compute } from "../engine/compute.ts";
import { buildAccounts } from "./accounts.ts";
import { buildComputations } from "./computations.ts";
import type { ReturnInput } from "../model/types.ts";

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

/**
 * Full XBRL validation via Arelle (network access to HMRC/FRC schema hosts
 * required, ~10s per document). Run with:
 *   ARELLE_PYTHON=/path/to/venv/bin/python npx vitest run
 */
const ARELLE = process.env["ARELLE_PYTHON"];

describe.skipIf(!ARELLE)("Arelle validation", () => {
  const input = sampleInput();
  const comp = compute(input);

  function arelleErrors(html: string, name: string): string {
    const dir = mkdtempSync(join(tmpdir(), "ixbrl-"));
    const file = join(dir, name);
    writeFileSync(file, html);
    const out = execFileSync(ARELLE!, ["-m", "arelle.CntlrCmdLine", "--file", file, "--validate"], {
      timeout: 300_000,
    }).toString();
    return out
      .split("\n")
      .filter((l) => l.startsWith("[") && !l.startsWith("[info"))
      .join("\n");
  }

  it("computations validate clean", { timeout: 300_000 }, () => {
    expect(arelleErrors(buildComputations(input, comp), "comps.html")).toBe("");
  });

  it("accounts validate clean", { timeout: 300_000 }, () => {
    expect(arelleErrors(buildAccounts(input, comp), "accts.html")).toBe("");
  });

  // The CATO-parity cases each add concepts to the computations document:
  // donations and the grassroots split, the loss and carry-back concepts,
  // and the s455 charge.
  it("computations with donations validate clean", { timeout: 300_000 }, () => {
    const withDonations = sampleInput();
    withDonations.donations = {
      charitable: 5_000_00,
      grassrootsBody: 1_000_00,
      grassrootsDirect: 4_000_00,
    };
    expect(
      arelleErrors(buildComputations(withDonations, compute(withDonations)), "comps-donations.html"),
    ).toBe("");
  });

  it("computations with a loss carried back validate clean", { timeout: 300_000 }, () => {
    const lossy = sampleInput();
    lossy.income.turnover = 20_000_00;
    lossy.income.otherIncome = 3_000_00;
    lossy.losses = {
      broughtForward: 0,
      carryBack: {
        priorPeriodStart: "2023-04-01",
        priorPeriodEnd: "2024-03-31",
        priorTaxableProfits: 40_000_00,
      },
    };
    expect(arelleErrors(buildComputations(lossy, compute(lossy)), "comps-carryback.html")).toBe("");
  });

  it("computations with losses carried forward validate clean", { timeout: 300_000 }, () => {
    const lossy = sampleInput();
    lossy.income.turnover = 20_000_00;
    lossy.income.otherIncome = 0;
    lossy.losses = { broughtForward: 0, claimAgainstSamePeriod: true };
    const comp = compute(lossy);
    expect(comp.lossesCarriedForward).toBeGreaterThan(0);
    expect(arelleErrors(buildComputations(lossy, comp), "comps-carryforward.html")).toBe("");
  });

  it("computations with loans to participators validate clean", { timeout: 300_000 }, () => {
    const loans = sampleInput();
    loans.participatorLoans = {
      loans: [{ name: "Jane Doe", amount: 10_000_00 }],
      repayments: [{ name: "Jane Doe", amount: 4_000_00, date: "2025-09-01" }],
    };
    expect(arelleErrors(buildComputations(loans, compute(loans)), "comps-s455.html")).toBe("");
  });

  it("accounts including donations validate clean", { timeout: 300_000 }, () => {
    const withDonations = sampleInput();
    withDonations.donations = { charitable: 5_000_00, grassrootsBody: 0, grassrootsDirect: 0 };
    expect(
      arelleErrors(buildAccounts(withDonations, compute(withDonations)), "accts-donations.html"),
    ).toBe("");
  });
});
