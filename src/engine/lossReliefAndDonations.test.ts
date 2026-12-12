import { giveDonations } from "../testing/return.ts";
import { describe, expect, it } from "vitest";
import { compute, GRASSROOTS_DIRECT_CAP } from "./compute.ts";
import { validate } from "./refusals.ts";
import type { ReturnInput } from "../model/types.ts";
import { answeredSupportedScope } from "../testing/eligibility.ts";

/**
 * Loss relief (s37 CTA 2010) and qualifying donations (Part 6 / 6A). Both
 * bite after the trading result: losses first, then donations against
 * what's left.
 */
function baseInput(): ReturnInput {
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
      directorName: "Jane Doe", accountsApprovedOn: "2026-01-15",
      principalActivity: "Software development",
      averageEmployees: 1,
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
    capitalAllowances: { mainPoolBroughtForward: 0, additionsQualifyingForAIA: 0, disposalProceeds: 0 },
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

/** Turnover minus cost of sales, so the trading result is chosen directly. */
function trading(result: number, otherIncome = 0): ReturnInput {
  const input = baseInput();
  if (result >= 0) {
    input.income.turnover = result;
  } else {
    input.expenses.costOfSales.total = -result;
  }
  input.income.otherIncome = otherIncome;
  return input;
}

describe("brought-forward losses", () => {
  it("go against trading profits first, then other income", () => {
    const input = trading(30_000_00, 5_000_00);
    input.losses.broughtForward = 32_000_00;
    const comp = compute(input);
    expect(comp.lossesUsedAgainstTrading).toBe(30_000_00);
    expect(comp.lossesUsedAgainstOtherProfits).toBe(2_000_00);
    expect(comp.lossesUsed).toBe(32_000_00);
    expect(comp.taxableTotalProfits).toBe(3_000_00);
    expect(comp.lossesCarriedForward).toBe(0);
  });

  it("carry forward what the period's profits cannot absorb", () => {
    const input = trading(10_000_00);
    input.losses.broughtForward = 25_000_00;
    const comp = compute(input);
    expect(comp.lossesUsed).toBe(10_000_00);
    expect(comp.lossesCarriedForward).toBe(15_000_00);
    expect(comp.taxableTotalProfits).toBe(0);
  });
});

describe("a loss arising this period", () => {
  it("carries forward untouched when nothing is claimed", () => {
    const comp = compute(trading(-20_000_00, 5_000_00));
    expect(comp.tradingLossArising).toBe(20_000_00);
    expect(comp.lossSetAgainstSamePeriod).toBe(0);
    expect(comp.lossesCarriedForward).toBe(20_000_00);
    // The other income is still taxed: no claim, no set-off.
    expect(comp.taxableTotalProfits).toBe(5_000_00);
  });

  it("sets against this period's other income when claimed", () => {
    const input = trading(-20_000_00, 5_000_00);
    input.losses.claimAgainstSamePeriod = true;
    const comp = compute(input);
    expect(comp.lossSetAgainstSamePeriod).toBe(5_000_00);
    expect(comp.taxableTotalProfits).toBe(0);
    expect(comp.corporationTaxDue).toBe(0);
    expect(comp.lossesCarriedForward).toBe(15_000_00);
  });

  it("never sets off more than the other income available", () => {
    const input = trading(-2_000_00, 5_000_00);
    input.losses.claimAgainstSamePeriod = true;
    const comp = compute(input);
    expect(comp.lossSetAgainstSamePeriod).toBe(2_000_00);
    expect(comp.taxableTotalProfits).toBe(3_000_00);
    expect(comp.lossesCarriedForward).toBe(0);
  });
});

describe("carrying a loss back to the previous period", () => {
  const withCarryBack = (result: number, priorProfits: number, otherIncome = 0): ReturnInput => {
    const input = trading(result, otherIncome);
    input.losses.carryBack = {
      priorPeriodStart: "2023-04-01",
      priorPeriodEnd: "2024-03-31",
      priorTaxableProfits: priorProfits,
    };
    return input;
  };

  it("carries back the loss left after the same-period set-off", () => {
    const comp = compute(withCarryBack(-20_000_00, 40_000_00, 5_000_00));
    // The carry-back claim implies the same-period claim (the Act requires it).
    expect(comp.lossSetAgainstSamePeriod).toBe(5_000_00);
    expect(comp.lossCarriedBack).toBe(15_000_00);
    expect(comp.lossesCarriedForward).toBe(0);
  });

  it("is capped by the previous period's taxable profits", () => {
    const comp = compute(withCarryBack(-50_000_00, 12_000_00));
    expect(comp.lossCarriedBack).toBe(12_000_00);
    expect(comp.lossesCarriedForward).toBe(38_000_00);
  });

  it("estimates the repayment at the earlier period's own rates", () => {
    // FY2023 prior period, £40k profits: all under the £50k lower limit at 19%.
    const comp = compute(withCarryBack(-15_000_00, 40_000_00));
    expect(comp.lossCarriedBack).toBe(15_000_00);
    // 19% of £40k = £7,600; 19% of £25k = £4,750. The difference is repaid.
    expect(comp.carryBackRepaymentEstimate).toBe(2_850_00);
  });

  it("prices a repayment out of the marginal-relief band correctly", () => {
    // £100k → £22,750 (25% less MR). £60k → 25% × 60k − 3/200 × (250k − 60k)
    // = £15,000 − £2,850 = £12,150. Repayment is the difference.
    const comp = compute(withCarryBack(-40_000_00, 100_000_00));
    expect(comp.lossCarriedBack).toBe(40_000_00);
    expect(comp.carryBackRepaymentEstimate).toBe(22_750_00 - 12_150_00);
  });

  it("still claims, without an estimate, when the earlier period predates the rate tables", () => {
    // Rates are tabled from FY2023 only. A prior period in FY2022 must not
    // produce a made-up repayment figure — nor block the claim.
    const input = trading(-15_000_00);
    input.company.periodStart = "2023-04-01";
    input.company.periodEnd = "2024-03-31";
    input.losses.carryBack = {
      priorPeriodStart: "2022-04-01",
      priorPeriodEnd: "2023-03-31",
      priorTaxableProfits: 40_000_00,
    };
    const comp = compute(input);
    expect(comp.lossCarriedBack).toBe(15_000_00);
    expect(comp.carryBackRepaymentEstimate).toBeUndefined();
    expect(validate(input).filter((f) => f.severity === "error")).toEqual([]);
  });

  it("claims nothing when the previous period had no profits", () => {
    const comp = compute(withCarryBack(-20_000_00, 0));
    expect(comp.lossCarriedBack).toBe(0);
    expect(comp.lossesCarriedForward).toBe(20_000_00);
  });

  it("refuses a previous period that isn't immediately before this one", () => {
    const input = withCarryBack(-20_000_00, 40_000_00);
    input.losses.carryBack!.priorPeriodEnd = "2024-02-29";
    const errors = validate(input).filter((f) => f.severity === "error").map((f) => f.message);
    expect(errors.some((m) => m.includes("day before this period starts"))).toBe(true);
  });

  it("refuses long-period carry-back as an unsupported allocation, not an illegal claim", () => {
    const input = withCarryBack(-20_000_00, 40_000_00);
    input.company.periodStart = "2024-01-01";
    input.company.periodEnd = "2025-03-31";
    input.losses.carryBack!.priorPeriodEnd = "2023-12-31";
    const errors = validate(input).filter((f) => f.severity === "error").map((f) => f.message);
    expect(errors.some((m) => m.includes("claimed on the one whose loss it is"))).toBe(true);
    expect(errors.some((m) => m.includes("has no earlier period"))).toBe(false);
  });

  it("asks for bank details so the repayment isn't sent by cheque", () => {
    const input = withCarryBack(-20_000_00, 40_000_00);
    const warnings = validate(input).filter((f) => f.severity === "warning").map((f) => f.message);
    expect(warnings.some((m) => m.includes("bank details"))).toBe(true);
  });
});

describe("a return with nothing chargeable", () => {
  // HMRC's business rule 9200 rejects a 0.00 rate in box 340 for an
  // ordinary company, so a nil return still names the small profits rate.
  it("reports the small profits rate, not a zero rate", () => {
    const input = trading(10_000_00);
    input.losses.broughtForward = 50_000_00;
    const comp = compute(input);
    expect(comp.taxableTotalProfits).toBe(0);
    expect(comp.corporationTaxDue).toBe(0);
    for (const part of comp.fyParts) {
      expect(part.rateApplied).toBe(0.19);
      expect(part.tax).toBe(0);
    }
  });

  it("does the same for a loss-making period", () => {
    const comp = compute(trading(-20_000_00));
    expect(comp.taxableTotalProfits).toBe(0);
    for (const part of comp.fyParts) expect(part.rateApplied).toBe(0.19);
  });
});

describe("qualifying donations", () => {
  /**
   * `tradingProfit` is the profit BEFORE any donation deduction — donations
   * are added back, so it equals turnover however much was given away.
   */
  const withDonations = (
    tradingProfit: number,
    donations: Partial<NonNullable<ReturnInput["donations"]>>,
  ): ReturnInput => {
    const input = baseInput();
    input.income.turnover = tradingProfit;
    giveDonations(input, { charitable: 0, grassrootsBody: 0, grassrootsDirect: 0, ...donations });
    return input;
  };

  it("are added back and then deducted from total profits", () => {
    const comp = compute(withDonations(50_000_00, { charitable: 5_000_00 }));
    expect(comp.donationsAddedBack).toBe(5_000_00);
    // The donation left the company, so profit per accounts is lower...
    expect(comp.profitPerAccountsBeforeTax).toBe(45_000_00);
    // ...but it is not a trading deduction: the add-back restores it.
    expect(comp.tradingProfit).toBe(50_000_00);
    expect(comp.qualifyingDonationsUsed).toBe(5_000_00);
    expect(comp.taxableTotalProfits).toBe(45_000_00);
  });

  it("cannot reduce profits below zero, and the excess is lost", () => {
    const comp = compute(withDonations(1_000_00, { charitable: 5_000_00 }));
    expect(comp.qualifyingDonationsEligible).toBe(5_000_00);
    expect(comp.qualifyingDonationsUsed).toBe(1_000_00);
    expect(comp.taxableTotalProfits).toBe(0);
    // Unlike a trading loss, unrelieved donations do not carry forward.
    expect(comp.lossesCarriedForward).toBe(0);
  });

  it("caps relief on direct grassroots payments at £2,500", () => {
    const comp = compute(withDonations(50_000_00, { grassrootsDirect: 4_000_00 }));
    expect(comp.grassrootsDirectAllowed).toBe(GRASSROOTS_DIRECT_CAP);
    expect(comp.qualifyingDonationsUsed).toBe(2_500_00);
    // The full £4,000 still left the company, so it is still an expense —
    // but only £2,500 of it reduces the tax bill.
    expect(comp.donationsPaid).toBe(4_000_00);
    expect(comp.taxableTotalProfits).toBe(47_500_00);
  });

  it("does not cap payments made through a governing body", () => {
    const comp = compute(withDonations(50_000_00, { grassrootsBody: 4_000_00 }));
    expect(comp.qualifyingDonationsUsed).toBe(4_000_00);
    expect(comp.taxableTotalProfits).toBe(46_000_00);
  });

  it("prorates the direct-payment cap for a short period", () => {
    const input = withDonations(50_000_00, { grassrootsDirect: 4_000_00 });
    input.company.periodStart = "2024-10-01";
    input.company.periodEnd = "2025-03-31";
    const comp = compute(input);
    expect(comp.grassrootsDirectAllowed).toBeLessThan(GRASSROOTS_DIRECT_CAP);
    expect(comp.grassrootsDirectAllowed).toBe(Math.round(GRASSROOTS_DIRECT_CAP * (182 / 365)));
  });

  it("comes after loss relief, not before it", () => {
    const input = withDonations(25_000_00, { charitable: 5_000_00 });
    input.losses.broughtForward = 18_000_00;
    const comp = compute(input);
    // Trading profit £25k, less £18k brought forward = £7k, then donations.
    expect(comp.lossesUsed).toBe(18_000_00);
    expect(comp.profitsBeforeDonations).toBe(7_000_00);
    expect(comp.qualifyingDonationsUsed).toBe(5_000_00);
    expect(comp.taxableTotalProfits).toBe(2_000_00);
  });

  it("warns about relief that could not be given", () => {
    const input = withDonations(1_000_00, { charitable: 5_000_00 });
    const warnings = validate(input).filter((f) => f.severity === "warning").map((f) => f.message);
    expect(warnings.some((m) => m.includes("cannot reduce profits below zero"))).toBe(true);
  });

  it("warns when the direct-payment cap bites", () => {
    const input = withDonations(50_000_00, { grassrootsDirect: 4_000_00 });
    const warnings = validate(input).filter((f) => f.severity === "warning").map((f) => f.message);
    expect(warnings.some((m) => m.includes("capped"))).toBe(true);
  });
});
