import { describe, expect, it } from "vitest";
import { compute } from "./compute.ts";
import { fySlices, daysInclusive, longerThanTwelveMonths } from "./dates.ts";
import { utrCheckDigitValid, validate } from "./refusals.ts";
import { wholePoundBalanceSheet } from "./balanceSheet.ts";
import { buildIRenvelope } from "../docs/ct600.ts";
import { serializeDocument } from "../xml/builder.ts";
import type { ReturnInput } from "../model/types.ts";
import { answeredSupportedScope } from "../testing/eligibility.ts";

/** A clean 12-month FY2024 company; tests override what they exercise. */
function baseInput(overrides: Partial<ReturnInput["company"]> = {}): ReturnInput {
  const zero = { total: 0, disallowable: 0 };
  return {
    schemaVersion: 2,
    ...answeredSupportedScope(),
    company: {
      status: "ordinary",
      legalForm: "shares",
      name: "Example Trading Ltd",
      registrationNumber: "12345678",
      utr: "1234567890",
      periodStart: "2024-04-01",
      periodEnd: "2025-03-31",
      associatedCompanies: 0,
      directorName: "Jane Doe", accountsApprovedOn: "2026-01-15", principalActivity: "Software development",
      averageEmployees: 1,
      ...overrides,
    },
    income: { turnover: 0, otherIncome: 0 },
    expenses: {
      costOfSales: { ...zero },
      staffCosts: { ...zero },
      premisesCosts: { ...zero },
      repairsAndMaintenance: { ...zero },
      generalAdmin: { ...zero },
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
        stocks: 0,
        debtors: 0,
        cashAtBankAndInHand: 0,
        creditorsDueWithinOneYear: 0,
        creditorsDueAfterOneYear: 0,
        calledUpShareCapital: 0,
        profitAndLossReserve: 0,
      },
    },
  };
}

function withProfit(pencePerYear: number, overrides: Partial<ReturnInput["company"]> = {}): ReturnInput {
  const input = baseInput(overrides);
  input.income.turnover = pencePerYear;
  return input;
}

describe("date arithmetic", () => {
  it("counts inclusive days", () => {
    expect(daysInclusive("2024-04-01", "2025-03-31")).toBe(365);
    expect(daysInclusive("2024-01-01", "2024-12-31")).toBe(366); // leap year
  });

  it("splits a straddling period into FY slices", () => {
    const slices = fySlices("2025-01-01", "2025-12-31");
    expect(slices).toEqual([
      { fy: 2024, start: "2025-01-01", end: "2025-03-31", days: 90 },
      { fy: 2025, start: "2025-04-01", end: "2025-12-31", days: 275 },
    ]);
  });

  it("keeps a within-FY period as one slice", () => {
    expect(fySlices("2024-04-01", "2025-03-31")).toHaveLength(1);
  });

  it("detects periods longer than 12 months", () => {
    expect(longerThanTwelveMonths("2024-04-01", "2025-03-31")).toBe(false);
    expect(longerThanTwelveMonths("2024-01-01", "2024-12-31")).toBe(false);
    expect(longerThanTwelveMonths("2024-01-01", "2025-01-01")).toBe(true);
  });
});

describe("corporation tax", () => {
  it("applies the small profits rate below the lower limit", () => {
    // £40,000 → 19% → £7,600 (HMRC: profits under £50k pay 19%)
    const c = compute(withProfit(40_000_00));
    expect(c.taxableTotalProfits).toBe(40_000_00);
    expect(c.corporationTaxDue).toBe(7_600_00);
    expect(c.totalMarginalRelief).toBe(0);
  });

  it("matches HMRC's worked marginal relief example at £100,000", () => {
    // 25% × 100,000 − 3/200 × (250,000 − 100,000) = 25,000 − 2,250 = £22,750
    const c = compute(withProfit(100_000_00));
    expect(c.totalMarginalRelief).toBe(2_250_00);
    expect(c.corporationTaxDue).toBe(22_750_00);
  });

  it("applies the main rate with no relief above the upper limit", () => {
    const c = compute(withProfit(300_000_00));
    expect(c.corporationTaxDue).toBe(75_000_00);
    expect(c.totalMarginalRelief).toBe(0);
  });

  it("divides the limits by (1 + associated companies)", () => {
    // One associate: limits £25k/£125k. 25% × 100k − 3/200 × 25k = £24,625
    const c = compute(withProfit(100_000_00, { associatedCompanies: 1 }));
    expect(c.fyParts[0]!.proratedUpperLimit).toBe(125_000_00);
    expect(c.corporationTaxDue).toBe(24_625_00);
  });

  it("gives the same total for a straddling period with unchanged rates", () => {
    const c = compute(
      withProfit(100_000_00, { periodStart: "2025-01-01", periodEnd: "2025-12-31" }),
    );
    expect(c.fyParts).toHaveLength(2);
    expect(c.corporationTaxDue).toBe(22_750_00);
  });

  it("prorates the limits for a short period", () => {
    // 6 months (183 days): limits scale by 183/365, so upper = £125,342.47.
    // £100k profits fall in the marginal band:
    // 25% × 100,000 − 3/200 × (12,534,247p − 10,000,000p) = £24,619.86
    const c = compute(
      withProfit(100_000_00, { periodStart: "2024-04-01", periodEnd: "2024-09-30" }),
    );
    const upper = c.fyParts[0]!.proratedUpperLimit;
    expect(upper).toBe(Math.round(250_000_00 * (183 / 365)));
    expect(c.totalMarginalRelief).toBe(38_014);
    expect(c.corporationTaxDue).toBe(2_461_986);
  });
});

describe("capital allowances", () => {
  it("claims AIA in full and 18% WDA on the pool", () => {
    const input = withProfit(100_000_00);
    input.capitalAllowances = {
      mainPoolBroughtForward: 10_000_00,
      additionsQualifyingForAIA: 5_000_00,
      disposalProceeds: 0,
    };
    const c = compute(input);
    expect(c.aiaClaimed).toBe(5_000_00);
    expect(c.wdaClaimed).toBe(1_800_00);
    expect(c.mainPoolCarriedForward).toBe(8_200_00);
    expect(c.totalCapitalAllowances).toBe(6_800_00);
    expect(c.taxableTotalProfits).toBe(93_200_00);
  });

  it("keeps full-year WDA at 18% in a leap year", () => {
    const input = withProfit(100_000_00, {
      periodStart: "2024-01-01",
      periodEnd: "2024-12-31",
    });
    input.capitalAllowances.mainPoolBroughtForward = 10_000_00;
    expect(compute(input).wdaClaimed).toBe(1_800_00);
  });

  // Finance Act 2026 s28: 14% for periods beginning on or after 1 April
  // 2026; a straddling period takes one hybrid rate, rounded up to 2dp.
  describe("main-pool rate from 1 April 2026", () => {
    const rateFor = (periodStart: string, periodEnd: string) => {
      const input = withProfit(100_000_00, { periodStart, periodEnd });
      input.capitalAllowances.mainPoolBroughtForward = 10_000_00;
      return compute(input);
    };

    it("gives HMRC's worked example: 1 Jan–31 Dec 2026 is 14.99%", () => {
      // 90 days × 18% + 275 days × 14%, over 365 = 14.986…% → 14.99%
      const c = rateFor("2026-01-01", "2026-12-31");
      expect(c.mainPoolWdaRate).toBe(0.1499);
      expect(c.wdaClaimed).toBe(1_499_00);
      expect(c.mainPoolCarriedForward).toBe(8_501_00);
    });

    it("keeps 18% for a period ending 31 March 2026", () => {
      const c = rateFor("2025-04-01", "2026-03-31");
      expect(c.mainPoolWdaRate).toBe(0.18);
      expect(c.wdaClaimed).toBe(1_800_00);
    });

    it("is 14% for a period beginning 1 April 2026", () => {
      const c = rateFor("2026-04-01", "2027-03-31");
      expect(c.mainPoolWdaRate).toBe(0.14);
      expect(c.wdaClaimed).toBe(1_400_00);
    });

    it("rounds up even a period with one day from 1 April", () => {
      // 364 × 18 + 1 × 14 over 365 = 17.989…% → 17.99%
      const c = rateFor("2025-04-02", "2026-04-01");
      expect(c.periodDays).toBe(365);
      expect(c.mainPoolWdaRate).toBe(0.1799);
    });

    it("rounds up a period with one day before 1 April", () => {
      // 1 × 18 + 364 × 14 over 365 = 14.010…% → 14.02%
      expect(rateFor("2026-03-31", "2027-03-30").mainPoolWdaRate).toBe(0.1402);
    });

    it("applies the hybrid rate first, then the short-period reduction", () => {
      // 1 Jan–30 Jun 2026: 90 × 18 + 91 × 14 over 181 = 15.989…% → 15.99%,
      // then × 181/365 for the short period.
      const c = rateFor("2026-01-01", "2026-06-30");
      expect(c.mainPoolWdaRate).toBe(0.1599);
      expect(c.wdaClaimed).toBe(Math.round(10_000_00 * 0.1599 * (181 / 365)));
    });
  });

  it("raises a balancing charge when disposals exceed the pool", () => {
    const input = withProfit(50_000_00);
    input.capitalAllowances = {
      mainPoolBroughtForward: 1_000_00,
      additionsQualifyingForAIA: 0,
      disposalProceeds: 3_000_00,
    };
    const c = compute(input);
    expect(c.balancingCharge).toBe(2_000_00);
    expect(c.taxableTotalProfits).toBe(52_000_00);
    expect(c.mainPoolCarriedForward).toBe(0);
  });
});

describe("losses", () => {
  it("uses brought-forward losses against total profits and carries the rest", () => {
    const input = withProfit(30_000_00);
    input.losses.broughtForward = 40_000_00;
    const c = compute(input);
    expect(c.lossesUsed).toBe(30_000_00);
    expect(c.taxableTotalProfits).toBe(0);
    expect(c.corporationTaxDue).toBe(0);
    expect(c.lossesCarriedForward).toBe(10_000_00);
  });

  it("carries forward a loss arising in the period", () => {
    const input = baseInput();
    input.income.turnover = 10_000_00;
    input.expenses.generalAdmin = { total: 15_000_00, disallowable: 0 };
    const c = compute(input);
    expect(c.tradingLossArising).toBe(5_000_00);
    expect(c.taxableTotalProfits).toBe(0);
    expect(c.lossesCarriedForward).toBe(5_000_00);
  });
});

describe("adjustments", () => {
  it("adds back depreciation and disallowables, and excludes non-trade income", () => {
    const input = baseInput();
    input.income = { turnover: 100_000_00, otherIncome: 500_00 };
    input.expenses.depreciationAndDisposalLosses = 2_000_00;
    input.expenses.motorAndTravel = { total: 5_000_00, disallowable: 1_000_00 };
    const c = compute(input);
    // Accounts profit: 100,000 + 500 − 7,000 = 93,500
    expect(c.profitPerAccountsBeforeTax).toBe(93_500_00);
    // Trading: 93,500 − 500 (interest) + 2,000 (dep) + 1,000 (disallowed) = 96,000
    expect(c.tradingProfit).toBe(96_000_00);
    expect(c.nonTradingProfits).toBe(500_00);
    expect(c.taxableTotalProfits).toBe(96_500_00);
  });

  it("separates incidental property profit from the trade and bank interest", () => {
    const input = withProfit(100_000_00);
    input.income.otherIncome = 500_00;
    input.property = { grossReceipts: 5_200_00, expenses: 1_200_00 };
    const c = compute(input);

    expect(c.profitPerAccountsBeforeTax).toBe(104_500_00);
    expect(c.propertyReceipts).toBe(5_200_00);
    expect(c.propertyExpenses).toBe(1_200_00);
    expect(c.propertyBusinessProfit).toBe(4_000_00);
    expect(c.tradingProfit).toBe(100_000_00);
    expect(c.nonTradingProfits).toBe(4_500_00);
    expect(c.wholePounds.nonTradingLoanProfits).toBe(500_00);
    expect(c.wholePounds.propertyBusinessIncome).toBe(4_000_00);
    expect(c.taxableTotalProfits).toBe(104_500_00);
  });

  it("sets a current trading loss against property profit when claimed", () => {
    const input = withProfit(2_000_00);
    input.expenses.generalAdmin = { total: 5_000_00, disallowable: 0 };
    input.property = { grossReceipts: 5_000_00, expenses: 1_000_00 };
    input.losses.claimAgainstSamePeriod = true;
    const c = compute(input);

    expect(c.tradingLossArising).toBe(3_000_00);
    expect(c.propertyBusinessProfit).toBe(4_000_00);
    expect(c.lossSetAgainstSamePeriod).toBe(3_000_00);
    expect(c.taxableTotalProfits).toBe(1_000_00);
  });
});

describe("refusals", () => {
  it("passes a clean return", () => {
    const findings = validate(withProfit(50_000_00));
    expect(findings.filter((f) => f.severity === "error")).toEqual([]);
  });

  it("refuses a long first period", () => {
    const findings = validate(
      withProfit(0, { periodStart: "2024-01-15", periodEnd: "2025-03-31" }),
    );
    expect(findings.some((f) => f.field === "company.period")).toBe(true);
  });

  it("refuses when two micro-entity limits are exceeded", () => {
    const input = withProfit(1_200_000_00, { averageEmployees: 12 });
    expect(validate(input).some((f) => f.message.includes("micro-entity"))).toBe(true);
  });

  it("refuses an unbalanced balance sheet", () => {
    const input = withProfit(0);
    input.balanceSheet.current.cashAtBankAndInHand = 100_00;
    expect(validate(input).some((f) => f.field === "balanceSheet")).toBe(true);
  });

  it("warns on a UTR with a bad check digit, without blocking", () => {
    const findings = validate(withProfit(0));
    const f = findings.find((x) => x.field === "company.utr");
    expect(f?.severity).toBe("warning");
  });

  it("validates UTR check digits self-consistently", () => {
    // Construct a valid UTR from the documented algorithm, then corrupt it.
    const body = "234567890";
    const weights = [6, 7, 8, 9, 10, 5, 4, 3, 2];
    const sum = body.split("").reduce((a, d, i) => a + weights[i]! * Number(d), 0);
    const utr = "21987654321"[sum % 11]! + body;
    expect(utrCheckDigitValid(utr)).toBe(true);
    const corrupted = utr.slice(0, 5) + ((Number(utr[5]) + 1) % 10) + utr.slice(6);
    expect(utrCheckDigitValid(corrupted)).toBe(false);
  });

  it("refuses malformed company numbers and warns on unknown prefixes", () => {
    expect(
      validate(withProfit(0)).some((f) => f.field === "company.registrationNumber"),
    ).toBe(false);
    const bad = withProfit(0);
    bad.company.registrationNumber = "1234567"; // 7 digits
    expect(
      validate(bad).some(
        (f) => f.field === "company.registrationNumber" && f.severity === "error",
      ),
    ).toBe(true);
    const odd = withProfit(0);
    odd.company.registrationNumber = "QX123456";
    expect(
      validate(odd).some(
        (f) => f.field === "company.registrationNumber" && f.severity === "warning",
      ),
    ).toBe(true);
  });

  it("refuses disallowable greater than the category total", () => {
    const input = withProfit(0);
    input.expenses.advertising = { total: 100_00, disallowable: 200_00 };
    expect(validate(input).some((f) => f.field === "expenses.advertising")).toBe(true);
  });
});

describe("whole-pound reliefs against two rounded incomes", () => {
  // Found by the filing universe when incidental property income became a
  // factor (plan 2.11): interest and rent each rounded down can sum to a
  // pound less than the rounded loss that relieved their pence total.
  it("never takes box 300 below zero when a brought-forward loss covers interest plus rent", async () => {
    const { supportedReturnInput } = await import("../testing/return.ts");
    const input = supportedReturnInput();
    input.income.turnover = 10_000_00; // trading result nil after the £10,000 admin cost
    input.income.otherIncome = 1_643_85;
    input.property = { grossReceipts: 75_95, expenses: 15_19, confirmedIncidental: true };
    input.losses.broughtForward = 18_481_01;
    const c = compute(input);
    expect(c.wholePounds.lossesUsedAgainstOtherProfits).toBeLessThanOrEqual(c.wholePounds.profitsBeforeOtherDeductions);
    expect(c.wholePounds.profitsBeforeDonations).toBe(0);
    expect(c.wholePounds.taxableTotalProfits).toBe(0);
    expect(c.corporationTaxDue).toBe(0);
  });
});

describe("stock on the balance sheet", () => {
  it("is rounded as its own line, and current assets add up from the rounded lines (D38)", () => {
    const col = {
      ...baseInput().balanceSheet.current,
      stocks: 1_234_56, debtors: 2_000_50, cashAtBankAndInHand: 0,
      calledUpShareCapital: 100_00, profitAndLossReserve: 1_234_56 + 2_000_50 - 100_00,
    };
    const bs = wholePoundBalanceSheet(col, false);
    expect(bs.stocks).toBe(1_235_00);
    expect(bs.debtors).toBe(2_001_00);
    expect(bs.currentAssets).toBe(3_236_00);
    expect(bs.netAssets).toBe(3_236_00);
    // It balances to the penny, so capital and reserves is the rounded net assets.
    expect(bs.equity).toBe(bs.netAssets);
  });

  it("never reaches the return: the CT600 is the same with or without it", () => {
    const without = baseInput();
    without.income.turnover = 50_000_00;
    without.balanceSheet.current = {
      ...without.balanceSheet.current,
      cashAtBankAndInHand: 40_000_00, creditorsDueWithinOneYear: 0, calledUpShareCapital: 100_00, profitAndLossReserve: 39_900_00,
    };
    const withStock = structuredClone(without);
    withStock.balanceSheet.current.stocks = 5_000_00;
    withStock.balanceSheet.current.cashAtBankAndInHand -= 5_000_00;
    expect(validate(withStock).filter((f) => f.field.startsWith("balanceSheet") && f.severity === "error")).toEqual([]);
    const xml = (i: ReturnInput) => serializeDocument(buildIRenvelope(i, compute(i), {}, "x".repeat(28)));
    expect(xml(withStock)).toBe(xml(without));
  });
});

