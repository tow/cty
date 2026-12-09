import { describe, expect, it } from "vitest";
import { computeLongPeriod, isLongPeriod } from "./longPeriod.ts";
import { longerThanEighteenMonths, splitFirstPeriod } from "./dates.ts";
import { validate } from "./refusals.ts";
import type { ReturnInput } from "../model/types.ts";
import { answeredSupportedScope } from "../testing/eligibility.ts";

/** 18-month first period: 2024-04-01 .. 2025-09-30 (548 days, 365 + 183). */
function longInput(): ReturnInput {
  const zero = { total: 0, disallowable: 0 };
  return {
    schemaVersion: 1,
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
    losses: { broughtForward: 2_000_00 },
    balanceSheet: {
      current: {
        fixedAssets: 0, debtors: 0, cashAtBankAndInHand: 0,
        creditorsDueWithinOneYear: 0, creditorsDueAfterOneYear: 0,
        calledUpShareCapital: 0, profitAndLossReserve: 0,
      },
    },
  };
}

describe("period splitting", () => {
  it("splits at the 12-month anniversary", () => {
    const { ap1, ap2 } = splitFirstPeriod("2024-04-01", "2025-09-30");
    expect(ap1).toEqual({ start: "2024-04-01", end: "2025-03-31" });
    expect(ap2).toEqual({ start: "2025-04-01", end: "2025-09-30" });
  });

  it("handles a 29 February start", () => {
    const { ap1, ap2 } = splitFirstPeriod("2024-02-29", "2025-06-30");
    expect(ap1.end).toBe("2025-02-28");
    expect(ap2.start).toBe("2025-03-01");
  });

  it("knows exactly 12 months is not long", () => {
    expect(isLongPeriod({ company: { periodStart: "2024-04-01", periodEnd: "2025-03-31" } } as ReturnInput)).toBe(false);
    expect(isLongPeriod({ company: { periodStart: "2024-04-01", periodEnd: "2025-04-01" } } as ReturnInput)).toBe(true);
  });

  it("draws the 18-month line inclusively", () => {
    expect(longerThanEighteenMonths("2024-04-01", "2025-09-30")).toBe(false);
    expect(longerThanEighteenMonths("2024-04-01", "2025-10-01")).toBe(true);
  });
});

describe("refusals for long periods", () => {
  it("warns (not errors) for a long-but-legal period", () => {
    const findings = validate(longInput());
    expect(findings.filter((f) => f.severity === "error")).toEqual([]);
    const w = findings.find((f) => f.field === "company.period");
    expect(w?.severity).toBe("warning");
    // The two returns' dates as an owner writes them, and the loan case CTY can't prepare (D8).
    expect(w?.message).toContain("HMRC needs two returns: 1 April 2024 to 31 March 2025, and 1 April to 30 September 2025.");
    expect(w?.message).toContain("CTY prepares both, unless a director or shareholder owed the company money at the end of the period.");
  });

  it("errors beyond 18 months", () => {
    const input = longInput();
    input.company.periodEnd = "2025-10-01";
    expect(validate(input).some((f) => f.severity === "error" && f.message.includes("18 months"))).toBe(true);
  });

  it("errors when second-period additions exceed the total", () => {
    const input = longInput();
    input.capitalAllowances.additionsInSecondPeriod = 30_000_00;
    expect(validate(input).some((f) => f.severity === "error" && f.field === "capitalAllowances.additionsInSecondPeriod")).toBe(true);
  });
});

describe("computeLongPeriod", () => {
  it("apportions flows pence-exactly and conserves totals", () => {
    const lp = computeLongPeriod(longInput());
    const [p1, p2] = lp.parts;
    // 365/548 of £548,000 is exactly £365,000.
    expect(p1.computation.turnover).toBe(365_000_00);
    expect(p2.computation.turnover).toBe(183_000_00);
    expect(lp.combined.turnover).toBe(548_000_00);
    expect(lp.combined.totalExpenses).toBe(
      p1.computation.totalExpenses + p2.computation.totalExpenses,
    );
    expect(lp.combined.profitPerAccountsBeforeTax).toBe(
      p1.computation.profitPerAccountsBeforeTax + p2.computation.profitPerAccountsBeforeTax,
    );
    expect(lp.totalCorporationTaxDue).toBe(
      p1.computation.corporationTaxDue + p2.computation.corporationTaxDue,
    );
  });

  it("apportions the property figures and conserves the property profit", () => {
    const input = longInput();
    input.property = { grossReceipts: 5_200_00, expenses: 1_200_00 };
    const lp = computeLongPeriod(input);
    const [p1, p2] = lp.parts;

    expect(p1.computation.propertyReceipts + p2.computation.propertyReceipts).toBe(5_200_00);
    expect(p1.computation.propertyExpenses + p2.computation.propertyExpenses).toBe(1_200_00);
    expect(lp.combined.propertyBusinessProfit).toBe(4_000_00);
    expect(lp.combined.propertyBusinessProfit).toBe(
      p1.computation.propertyBusinessProfit + p2.computation.propertyBusinessProfit,
    );
  });

  it("allocates capital allowance additions by actual period", () => {
    const lp = computeLongPeriod(longInput());
    const [p1, p2] = lp.parts;
    // £12,000 in AP1, £8,000 in AP2, both fully AIA (far under the caps).
    expect(p1.computation.aiaClaimed).toBe(12_000_00);
    expect(p2.computation.aiaClaimed).toBe(8_000_00);
  });

  it("chains the pool and losses from AP1 into AP2", () => {
    const lp = computeLongPeriod(longInput());
    const [p1, p2] = lp.parts;
    expect(p2.input.capitalAllowances.mainPoolBroughtForward).toBe(
      p1.computation.mainPoolCarriedForward,
    );
    expect(p2.computation.lossesBroughtForward).toBe(p1.computation.lossesCarriedForward);
    expect(lp.mainPoolCarriedForward).toBe(p2.computation.mainPoolCarriedForward);
    expect(lp.lossesCarriedForward).toBe(p2.computation.lossesCarriedForward);
  });

  it("applies a same-period loss claim independently in both CT accounting periods", () => {
    const input = longInput();
    input.income.turnover = 0;
    input.income.otherIncome = 5_480_00;
    input.expenses.costOfSales.total = 54_800_00;
    input.expenses.generalAdmin = { total: 0, disallowable: 0 };
    input.expenses.depreciationAndDisposalLosses = 0;
    input.capitalAllowances = {
      mainPoolBroughtForward: 0,
      additionsQualifyingForAIA: 0,
      disposalProceeds: 0,
    };
    input.losses = { broughtForward: 0, claimAgainstSamePeriod: true };

    const lp = computeLongPeriod(input);
    for (const part of lp.parts) {
      expect(part.input.losses.claimAgainstSamePeriod).toBe(true);
      expect(part.computation.tradingLossArising).toBeGreaterThan(0);
      expect(part.computation.lossSetAgainstSamePeriod).toBe(part.computation.nonTradingProfits);
      expect(part.computation.taxableTotalProfits).toBe(0);
    }
  });

  it("prorates the AIA cap for the short second period", () => {
    const input = longInput();
    input.capitalAllowances.additionsQualifyingForAIA = 2_000_000_00;
    input.capitalAllowances.additionsInSecondPeriod = 800_000_00;
    const lp = computeLongPeriod(input);
    const [p1, p2] = lp.parts;
    // AP1 is a full year: cap £1m. AP2 is 183 days: cap 183/365 of £1m.
    expect(p1.computation.aiaClaimed).toBe(1_000_000_00);
    expect(p2.computation.aiaClaimed).toBe(Math.round((183 / 365) * 1_000_000_00));
  });

  it("keeps each part's FY slices inside that part's dates", () => {
    const lp = computeLongPeriod(longInput());
    const [p1, p2] = lp.parts;
    // AP1 2024-04-01..2025-03-31 is exactly FY2024; AP2 is inside FY2025.
    expect(p1.computation.fyParts.map((f) => f.fy)).toEqual([2024]);
    expect(p2.computation.fyParts.map((f) => f.fy)).toEqual([2025]);
    expect(p1.computation.periodDays).toBe(365);
    expect(p2.computation.periodDays).toBe(183);
  });
});
