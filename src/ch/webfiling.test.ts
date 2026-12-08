import { describe, expect, it } from "vitest";
import { webfilingFigures } from "./webfiling.ts";
import type { ReturnInput } from "../model/types.ts";

function input(): ReturnInput {
  const zero = { total: 0, disallowable: 0 };
  return {
    schemaVersion: 1,
    company: {
      status: "ordinary",
      legalForm: "shares",
      name: "Copilot Ltd", registrationNumber: "12345678", utr: "1234567890",
      periodStart: "2024-04-01", periodEnd: "2025-03-31",
      associatedCompanies: 0, directorName: "Jane Doe", principalActivity: "Software development", averageEmployees: 3,
    },
    income: { turnover: 0, otherIncome: 0 },
    expenses: {
      costOfSales: { ...zero }, staffCosts: { ...zero }, premisesCosts: { ...zero },
      repairsAndMaintenance: { ...zero }, generalAdmin: { ...zero }, motorAndTravel: { ...zero },
      advertising: { ...zero }, legalAndProfessional: { ...zero }, bankChargesAndInterest: { ...zero },
      depreciationAndDisposalLosses: 0, otherExpenses: { ...zero },
    },
    capitalAllowances: { mainPoolBroughtForward: 0, additionsQualifyingForAIA: 0, disposalProceeds: 0 },
    losses: { broughtForward: 0 },
    balanceSheet: {
      current: {
        fixedAssets: 9_000_00, debtors: 12_000_00, cashAtBankAndInHand: 40_000_00,
        creditorsDueWithinOneYear: 20_000_00, creditorsDueAfterOneYear: 5_000_00,
        calledUpShareCapital: 100_00, profitAndLossReserve: 35_900_00,
      },
    },
  };
}

function row(groups: ReturnType<typeof webfilingFigures>, label: string) {
  for (const g of groups) {
    const r = g.rows.find((r) => r.label === label);
    if (r) return r;
  }
  throw new Error(`no row: ${label}`);
}

describe("webfilingFigures", () => {
  it("does not infer a shares company when legal form is unanswered", () => {
    const i = input();
    delete i.company.legalForm;
    const groups = webfilingFigures(i);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.screen).toBe("Complete eligibility first");
    expect(row(groups, "Company legal form").note).toContain("Eligibility step");
  });

  it("derives the statutory balance sheet lines", () => {
    const groups = webfilingFigures(input());
    expect(row(groups, "Current assets").pence).toBe(52_000_00);
    expect(row(groups, "Net current assets (liabilities)").pence).toBe(32_000_00);
    expect(row(groups, "Total assets less current liabilities").pence).toBe(41_000_00);
    expect(row(groups, "Total net assets (liabilities)").pence).toBe(36_000_00);
    expect(row(groups, "Capital and reserves").pence).toBe(36_000_00);
  });

  it("carries the sign-in checklist and approval details", () => {
    const groups = webfilingFigures(input());
    expect(row(groups, "Company number").note).toBe("12345678");
    expect(row(groups, "Accounts made up to").note).toBe("31 March 2025");
    expect(row(groups, "Approved by").note).toBe("Jane Doe");
    expect(row(groups, "Date of approval").note).toContain("entered on Company details");
    const approved = input();
    approved.company.accountsApprovedOn = "2025-06-20";
    // The same date the accounts filed with HMRC state (D32).
    expect(row(webfilingFigures(approved), "Date of approval").note).toBe("20 June 2025");
    expect(row(groups, "Average number of employees").note).toBe("3");
  });

  it("marks a first year as having no comparatives", () => {
    const groups = webfilingFigures(input());
    const prior = groups.find((g) => g.screen.includes("previous year"))!;
    expect(prior.rows[0]!.note).toContain("first year");
  });

  it("shows prior-year figures when present", () => {
    const i = input();
    i.balanceSheet.prior = { ...i.balanceSheet.current, fixedAssets: 1_000_00 };
    const groups = webfilingFigures(i);
    const prior = groups.find((g) => g.screen.includes("previous year"))!;
    expect(prior.rows.find((r) => r.label === "Fixed assets")!.pence).toBe(1_000_00);
  });

  it("adapts the walkthrough for a company limited by guarantee", () => {
    const i = input();
    i.company.legalForm = "guarantee";
    i.company.guaranteeAmountPerMember = 100;
    i.balanceSheet.current.calledUpShareCapital = 0;
    i.balanceSheet.current.profitAndLossReserve += 100_00;
    const groups = webfilingFigures(i);

    expect(row(groups, "Company type").note).toContain("limited by guarantee without share capital");
    expect(row(groups, "Members' funds").pence).toBe(36_000_00);
    expect(row(groups, "Guarantee note").note).toContain("£1.00");
    expect(groups.flatMap((group) => group.rows).some((candidate) =>
      candidate.label === "Called up share capital not paid" || candidate.label === "Capital and reserves"
    )).toBe(false);
  });

  it("routes a CIC away from WebFiling and names the separate CIC34 obligation", () => {
    const i = input();
    i.company.status = "cic";
    i.company.cic = {};
    const groups = webfilingFigures(i);
    expect(row(groups, "Companies House sign-in").note).toContain("cannot be filed through WebFiling");
    expect(row(groups, "Company status").note).toContain("Community Interest Company");
    expect(row(groups, "Annual CIC report").note).toContain("CIC34");
    expect(groups.some((group) => group.screen === "CIC filing route")).toBe(true);
  });
});

describe("a dormant company at Companies House", () => {
  it("names the dormant accounts route", () => {
    const i = input();
    i.company.dormant = true;
    const type = webfilingFigures(i).flatMap((g) => g.rows).find((r) => r.label === "Type of accounts")!;
    expect(type.note).toContain("Dormant company accounts");
  });
});
