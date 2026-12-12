import { describe, expect, it } from "vitest";
import { WALK_INSTRUCTIONS, webfilingFigures } from "./webfiling.ts";
import { compute } from "../engine/compute.ts";
import { buildAccounts } from "../docs/accounts.ts";
import { observeFacts } from "../testing/ixbrlQualification.ts";
import type { ReturnInput } from "../model/types.ts";

function input(): ReturnInput {
  const zero = { total: 0, disallowable: 0 };
  return {
    schemaVersion: 2,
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
        fixedAssets: 9_000_00, stocks: 0, debtors: 12_000_00, cashAtBankAndInHand: 40_000_00,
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
    expect(webfilingFigures(i)).toEqual([]);
  });

  it("derives the statutory balance sheet lines", () => {
    const groups = webfilingFigures(input());
    expect(row(groups, "Current assets").pence).toBe(52_000_00);
    expect(row(groups, "Net current assets (liabilities)").pence).toBe(32_000_00);
    expect(row(groups, "Total assets less current liabilities").pence).toBe(41_000_00);
    expect(row(groups, "Total net assets (liabilities)").pence).toBe(36_000_00);
    expect(row(groups, "Capital and reserves").pence).toBe(36_000_00);
  });

  it("gives whole pounds that add up, with the two totals equal", () => {
    const i = input();
    // Pence on every line, as a reserve with profit after tax has; it balances to the penny.
    Object.assign(i.balanceSheet.current, {
      fixedAssets: 9_000_50, stocks: 0, debtors: 12_000_50, cashAtBankAndInHand: 40_000_49,
      creditorsDueWithinOneYear: 20_000_50, creditorsDueAfterOneYear: 5_000_50,
      calledUpShareCapital: 100_00, profitAndLossReserve: 35_900_49,
    });
    const groups = webfilingFigures(i);
    const p = (label: string) => row(groups, label).pence!;
    for (const g of groups) for (const r of g.rows) if (r.pence !== undefined) expect(r.pence % 100).toBe(0);
    expect(p("Net current assets (liabilities)")).toBe(p("Current assets") - p("Creditors: amounts falling due within one year"));
    expect(p("Total assets less current liabilities")).toBe(p("Fixed assets") + p("Net current assets (liabilities)"));
    expect(p("Total net assets (liabilities)")).toBe(p("Total assets less current liabilities") - p("Creditors: amounts falling due after more than one year"));
    // Each total rounded on its own would give 36,000 and 36,001.
    expect(p("Capital and reserves")).toBe(p("Total net assets (liabilities)"));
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
    // A dormant company is not asked for the date, so the row points nowhere.
    const dormant = input();
    dormant.company.dormant = true;
    expect(row(webfilingFigures(dormant), "Date of approval").note)
      .toBe("the date the directors approved the accounts you are filing at Companies House");
    expect(row(groups, "Average number of employees").note).toBe("3");
  });

  it("gives every balance sheet figure as the accounts filed with HMRC print it", () => {
    const CONCEPT: Record<string, [concept: string, context: string]> = {
      "Called up share capital not paid": ["uk-core:CalledUpShareCapitalNotPaidNotExpressedAsCurrentAsset", "end"],
      "Fixed assets": ["uk-core:FixedAssets", "end"],
      "Current assets": ["uk-core:CurrentAssets", "end"],
      "Creditors: amounts falling due within one year": ["uk-core:Creditors", "end-within"],
      "Net current assets (liabilities)": ["uk-core:NetCurrentAssetsLiabilities", "end"],
      "Total assets less current liabilities": ["uk-core:TotalAssetsLessCurrentLiabilities", "end"],
      "Creditors: amounts falling due after more than one year": ["uk-core:Creditors", "end-after"],
      "Total net assets (liabilities)": ["uk-core:NetAssetsLiabilities", "end"],
      "Capital and reserves": ["uk-core:Equity", "end"],
    };
    const i = input();
    i.company.accountsApprovedOn = "2025-06-20";
    // Pence that round each line one way and each exact subtotal the other.
    Object.assign(i.balanceSheet.current, {
      calledUpShareCapitalNotPaid: 10_40,
      fixedAssets: 9_000_50, stocks: 0, debtors: 12_000_40, cashAtBankAndInHand: 40_000_40,
      creditorsDueWithinOneYear: 20_000_60, creditorsDueAfterOneYear: 5_000_50,
      calledUpShareCapital: 100_00, profitAndLossReserve: 35_910_60,
    });
    i.balanceSheet.prior = {
      calledUpShareCapitalNotPaid: 10_40,
      fixedAssets: 1_000_50, stocks: 0, debtors: 2_000_40, cashAtBankAndInHand: 3_000_40,
      creditorsDueWithinOneYear: 9_000_60, creditorsDueAfterOneYear: 0,
      calledUpShareCapital: 100_00, profitAndLossReserve: -3_088_90,
    };
    const facts = observeFacts(buildAccounts(i, compute(i)));
    const groups = webfilingFigures(i);
    let compared = 0;
    // The walk's two balance-sheet screens, this period's then the earlier one (named by their dates).
    const sheets = groups.filter((g) => g.screen.startsWith("Balance sheet"));
    expect(sheets).toHaveLength(2);
    for (const [sheet, prefix] of [[sheets[0]!, ""], [sheets[1]!, "prior-"]] as const) {
      const { screen, rows } = sheet;
      for (const [label, [concept, context]] of Object.entries(CONCEPT)) {
        const fact = facts.filter((f) => f.concept === concept && f.contextId === prefix + context);
        expect(fact, `${screen}: ${label}`).toHaveLength(1);
        expect(rows.find((r) => r.label === label)!.pence, `${screen}: ${label}`).toBe((fact[0]!.value as number) * 100);
        compared += 1;
      }
    }
    expect(compared).toBe(18);
    // The lines the accounts print add up to the totals they print.
    const value = (concept: string, context: string) => facts.find((f) => f.concept === concept && f.contextId === context)!.value as number;
    expect(value("uk-core:CurrentAssets", "end")).toBe(value("uk-core:Debtors", "end") + value("uk-core:CashBankOnHand", "end"));
    expect(value("uk-core:NetAssetsLiabilities", "prior-end")).toBeLessThan(0);
  });

  it("gives the accounts' current assets, stock included, as the one Current assets box on each sheet", () => {
    const i = input();
    i.company.accountsApprovedOn = "2025-06-20";
    // Stock with pence in both columns, each column balancing to the penny.
    Object.assign(i.balanceSheet.current, { stocks: 4_321_55, cashAtBankAndInHand: 40_000_00 - 4_321_55 });
    i.balanceSheet.prior = {
      fixedAssets: 0, stocks: 1_000_50, debtors: 2_000_50, cashAtBankAndInHand: 0,
      creditorsDueWithinOneYear: 0, creditorsDueAfterOneYear: 0,
      calledUpShareCapital: 100_00, profitAndLossReserve: 2_901_00,
    };
    const facts = observeFacts(buildAccounts(i, compute(i)));
    const value = (concept: string, context: string) => facts.find((f) => f.concept === concept && f.contextId === context)!.value as number;
    const sheets = webfilingFigures(i).filter((g) => g.screen.startsWith("Balance sheet"));
    expect(sheets).toHaveLength(2);
    for (const [sheet, context] of [[sheets[0]!, "end"], [sheets[1]!, "prior-end"]] as const) {
      const currentAssets = sheet.rows.find((r) => r.label === "Current assets")!.pence;
      expect(currentAssets).toBe(value("uk-core:CurrentAssets", context) * 100);
      expect(value("uk-core:CurrentAssets", context))
        .toBe(value("uk-core:TotalInventories", context) + value("uk-core:Debtors", context) + value("uk-core:CashBankOnHand", context));
    }
    // Each line rounded on its own: 1001 + 2001, not the exact £3,001.
    expect(value("uk-core:CurrentAssets", "prior-end")).toBe(3002);
    expect(value("uk-core:TotalInventories", "end")).toBe(4322);
  });

  it("gives £0 for the rows these accounts have no figure for, with no line repeating it", () => {
    const groups = webfilingFigures(input());
    expect(row(groups, "Provisions for liabilities")).toEqual({ label: "Provisions for liabilities", pence: 0 });
    const accruals = row(groups, "Accruals and deferred income");
    expect(accruals.pence).toBe(0);
    // Only why the figure is £0: commentary, not an instruction.
    expect(accruals.note).toMatch(/creditors/);
    expect(accruals.note).not.toMatch(/\b(enter|type)\b/i);
    expect(WALK_INSTRUCTIONS.has("Accruals and deferred income")).toBe(false);
    expect(WALK_INSTRUCTIONS.has("Provisions for liabilities")).toBe(false);
    expect(JSON.stringify(groups)).not.toContain("not captured");
  });

  it("marks a company's first accounts as having no comparatives, whatever the period's length", () => {
    const groups = webfilingFigures(input());
    expect(groups.filter((g) => g.screen.startsWith("Balance sheet"))).toHaveLength(1);
    expect(row(groups, "Comparatives").note).toBe("These are the company's first accounts, so there are no earlier figures to enter.");
    expect(JSON.stringify(groups)).not.toMatch(/previous year|last year|first year/);
  });

  it("shows prior-year figures when present", () => {
    const i = input();
    i.balanceSheet.prior = { ...i.balanceSheet.current, fixedAssets: 1_000_00 };
    const groups = webfilingFigures(i);
    const prior = groups.filter((g) => g.screen.startsWith("Balance sheet"))[1]!;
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
