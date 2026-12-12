import { describe, expect, it } from "vitest";
import { compute } from "./compute.ts";
import { computeParticipatorLoans, S455_RATE, withinNineMonths } from "./participatorLoans.ts";
import { validate } from "./refusals.ts";
import type { ReturnInput } from "../model/types.ts";
import { answeredSupportedScope } from "../testing/eligibility.ts";

/** A clean 12-month FY2024 company; tests override what they exercise. */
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
    income: { turnover: 100_000_00, otherIncome: 0 },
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

describe("the nine-month relief window", () => {
  /**
   * Boundaries transcribed from HMRC's rule 9406, not from intuition: the
   * repayment must fall BEFORE nine months and one day after the period
   * end. An earlier version of this file asserted the boundary date was
   * inside the window; the rule says it is the first day outside, and only
   * the business-rules oracle caught it.
   */
  // Period ends 31 March 2025: tax is due 1 January 2026, so the last day
  // that earns relief here is 31 December 2025.
  it("excludes the period end itself", () => {
    expect(withinNineMonths("2025-03-31", "2025-03-31")).toBe(false);
  });
  it("includes the day after the period end", () => {
    expect(withinNineMonths("2025-03-31", "2025-04-01")).toBe(true);
  });
  it("includes the last day of the window", () => {
    expect(withinNineMonths("2025-03-31", "2025-12-31")).toBe(true);
  });
  it("excludes the day the tax falls due", () => {
    expect(withinNineMonths("2025-03-31", "2026-01-01")).toBe(false);
  });
  it("handles a period ending on the 31st of a short-successor month", () => {
    // 31 May + 9 months clamps to 28 February, not an overflow into March.
    expect(withinNineMonths("2025-05-31", "2026-02-28")).toBe(true);
    expect(withinNineMonths("2025-05-31", "2026-03-01")).toBe(false);
  });
});

describe("the s455 charge", () => {
  it("charges the dividend upper rate on loans outstanding at the period end", () => {
    const c = computeParticipatorLoans(
      { loans: [{ name: "Jane Doe", amount: 10_000_00 }], repayments: [] },
      "2025-03-31",
    );
    expect(c.totalLoans).toBe(10_000_00);
    expect(c.taxChargeable).toBe(3_375_00);
    expect(c.taxPayable).toBe(3_375_00);
    expect(S455_RATE).toBe(0.3375);
  });

  it("sums several participators and rounds each loan down to whole pounds", () => {
    const c = computeParticipatorLoans(
      {
        loans: [
          { name: "Jane Doe", amount: 10_000_99 },
          { name: "John Doe", amount: 5_000_49 },
        ],
        repayments: [],
      },
      "2025-03-31",
    );
    expect(c.totalLoans).toBe(15_000_00);
    expect(c.taxChargeable).toBe(5_062_50);
  });

  it("gives relief for a repayment inside the window, cancelling that part of the charge", () => {
    const c = computeParticipatorLoans(
      {
        loans: [{ name: "Jane Doe", amount: 10_000_00 }],
        repayments: [{ name: "Jane Doe", amount: 4_000_00, date: "2025-09-01" }],
      },
      "2025-03-31",
    );
    expect(c.totalRepaid).toBe(4_000_00);
    expect(c.reliefDue).toBe(1_350_00);
    expect(c.taxPayable).toBe(2_025_00);
  });

  it("fully repaid inside the window leaves no tax payable", () => {
    const c = computeParticipatorLoans(
      {
        loans: [{ name: "Jane Doe", amount: 10_000_00 }],
        repayments: [{ name: "Jane Doe", amount: 10_000_00, date: "2025-12-31" }],
      },
      "2025-03-31",
    );
    expect(c.reliefDue).toBe(c.taxChargeable);
    expect(c.taxPayable).toBe(0);
  });

  it("gives no relief now for a repayment after the window", () => {
    const c = computeParticipatorLoans(
      {
        loans: [{ name: "Jane Doe", amount: 10_000_00 }],
        repayments: [{ name: "Jane Doe", amount: 10_000_00, date: "2026-02-01" }],
      },
      "2025-03-31",
    );
    expect(c.repayments[0]!.reliefDueNow).toBe(false);
    expect(c.reliefDue).toBe(0);
    expect(c.taxPayable).toBe(3_375_00);
  });

  it("separates releases and write-offs from repayments", () => {
    const c = computeParticipatorLoans(
      {
        loans: [{ name: "Jane Doe", amount: 10_000_00 }],
        repayments: [
          { name: "Jane Doe", amount: 3_000_00, date: "2025-06-01" },
          { name: "Jane Doe", amount: 2_000_00, date: "2025-07-01", releasedOrWrittenOff: true },
        ],
      },
      "2025-03-31",
    );
    expect(c.totalRepaid).toBe(3_000_00);
    expect(c.totalReleased).toBe(2_000_00);
    expect(c.totalRelieved).toBe(5_000_00);
    expect(c.reliefDue).toBe(1_687_50);
  });

  it("counts earlier periods' loans in the outstanding total but not the charge", () => {
    const c = computeParticipatorLoans(
      {
        loans: [{ name: "Jane Doe", amount: 10_000_00 }],
        repayments: [],
        outstandingFromEarlierPeriods: 7_000_00,
      },
      "2025-03-31",
    );
    expect(c.totalOutstanding).toBe(17_000_00);
    expect(c.taxChargeable).toBe(3_375_00);
  });
});

describe("s455 in the whole computation", () => {
  it("adds to the tax payable without touching corporation tax", () => {
    const input = baseInput();
    input.participatorLoans = { loans: [{ name: "Jane Doe", amount: 10_000_00 }], repayments: [] };
    const comp = compute(input);
    // £100k is in the marginal-relief band: 25% less 3/200 × (£250k − £100k).
    expect(comp.corporationTaxDue).toBe(22_750_00);
    expect(comp.s455TaxPayable).toBe(3_375_00);
    expect(comp.totalTaxPayable).toBe(26_125_00);
    // s455 is tax owed at the balance sheet date, so it reduces profit
    // after tax — and so the derived reserve — like any other tax.
    expect(comp.profitAfterTax).toBe(100_000_00 - 26_125_00);
  });

  it("keeps a correctly prepared balance sheet balancing", () => {
    // A company that owes s455 and shows it in creditors, with the reserve
    // derived the way the app derives it, must not trip the balance check.
    const input = baseInput();
    input.participatorLoans = { loans: [{ name: "Jane Doe", amount: 10_000_00 }], repayments: [] };
    input.balanceSheet.current = {
      fixedAssets: 0,
      stocks: 0,
      debtors: 10_000_00, // the loan the director owes the company
      cashAtBankAndInHand: 90_100_00, // includes the £100 of share capital
      creditorsDueWithinOneYear: 26_125_00, // corporation tax plus s455
      creditorsDueAfterOneYear: 0,
      calledUpShareCapital: 100_00,
      profitAndLossReserve: 0,
    };
    const comp = compute(input);
    // The reserve as the app derives it: opening + profit after tax − dividends.
    input.balanceSheet.current.profitAndLossReserve = comp.profitAfterTax;
    const errors = validate(input).filter((f) => f.severity === "error").map((f) => f.message);
    expect(errors.filter((m) => m.includes("does not balance"))).toEqual([]);
  });

  it("is absent when the company lent nothing", () => {
    const comp = compute(baseInput());
    expect(comp.participatorLoans).toBeUndefined();
    expect(comp.s455TaxPayable).toBe(0);
    expect(comp.totalTaxPayable).toBe(comp.corporationTaxDue);
  });
});

describe("what the loans section refuses", () => {
  const withLoans = (pl: NonNullable<ReturnInput["participatorLoans"]>): ReturnInput => {
    const input = baseInput();
    input.participatorLoans = { confirmedNoPart3Claim: true, ...pl };
    return input;
  };
  const errors = (input: ReturnInput) =>
    validate(input).filter((f) => f.severity === "error").map((f) => f.message);
  const warnings = (input: ReturnInput) =>
    validate(input).filter((f) => f.severity === "warning").map((f) => f.message);

  it("rejects a repayment naming nobody who borrowed", () => {
    const msgs = errors(withLoans({
      loans: [{ name: "Jane Doe", amount: 10_000_00 }],
      repayments: [{ name: "Someone Else", amount: 1_000_00, date: "2025-06-01" }],
    }));
    expect(msgs.some((m) => m.includes("doesn't match any loan"))).toBe(true);
  });

  it("rejects a repayment dated before the period end", () => {
    const msgs = errors(withLoans({
      loans: [{ name: "Jane Doe", amount: 10_000_00 }],
      repayments: [{ name: "Jane Doe", amount: 1_000_00, date: "2025-01-01" }],
    }));
    expect(msgs.some((m) => m.includes("on or before the period end"))).toBe(true);
  });

  it("rejects repayments exceeding the loan", () => {
    const msgs = errors(withLoans({
      loans: [{ name: "Jane Doe", amount: 1_000_00 }],
      repayments: [{ name: "Jane Doe", amount: 5_000_00, date: "2025-06-01" }],
    }));
    expect(msgs.some((m) => m.includes("exceed the loan outstanding"))).toBe(true);
  });

  it("rejects sub-pound loans and resulting relief rows before they serialize as invalid zero boxes", () => {
    const loan = withLoans({ loans: [{ name: "Jane Doe", amount: 1 }], repayments: [] });
    expect(errors(loan).some((m) => m.includes("loan must be at least £1"))).toBe(true);

    const repayment = withLoans({
      loans: [{ name: "Jane Doe", amount: 10_000_00 }],
      repayments: [{ name: "Jane Doe", amount: 99, date: "2025-06-01" }],
    });
    expect(errors(repayment).some((m) => m.includes("repayments for \"Jane Doe\" total less than £1")))
      .toBe(true);

    const release = withLoans({
      loans: [{ name: "Jane Doe", amount: 10_000_00 }],
      repayments: [{ name: "Jane Doe", amount: 99, date: "2025-06-01", releasedOrWrittenOff: true }],
    });
    expect(errors(release).some((m) => m.includes("release or write-off must be at least £1"))).toBe(true);
  });

  it("accepts sub-pound cash repayments whose same-name aggregate emits a non-zero row", () => {
    const input = withLoans({
      loans: [{ name: "Jane Doe", amount: 10_000_00 }],
      repayments: [
        { name: "Jane Doe", amount: 60, date: "2025-05-01" },
        { name: "Jane Doe", amount: 60, date: "2025-06-01" },
      ],
    });
    expect(errors(input)).toEqual([]);
    const comp = compute(input).participatorLoans!;
    expect(comp.reliefRows).toHaveLength(1);
    expect(comp.reliefRows[0]?.repaid).toBe(1_00);
  });

  it("refuses loans in a long period rather than guessing the split", () => {
    const input = withLoans({ loans: [{ name: "Jane Doe", amount: 10_000_00 }], repayments: [] });
    input.company.periodStart = "2024-01-01";
    input.company.periodEnd = "2025-03-31";
    expect(errors(input).some((m) => m.includes("longer than 12 months"))).toBe(true);
  });

  it("warns, but does not block, when relief falls outside the window", () => {
    const input = withLoans({
      loans: [{ name: "Jane Doe", amount: 10_000_00 }],
      repayments: [{ name: "Jane Doe", amount: 10_000_00, date: "2026-02-01" }],
    });
    expect(errors(input)).toEqual([]);
    expect(warnings(input).some((m) => m.includes("claim the relief separately"))).toBe(true);
  });

  it("warns about the 30-day re-borrowing rule on large repayments", () => {
    const input = withLoans({
      loans: [{ name: "Jane Doe", amount: 20_000_00 }],
      repayments: [{ name: "Jane Doe", amount: 6_000_00, date: "2025-06-01" }],
    });
    expect(warnings(input).some((m) => m.includes("bed and breakfasting"))).toBe(true);
  });

  it("warns when the loan is missing from debtors", () => {
    const input = withLoans({ loans: [{ name: "Jane Doe", amount: 10_000_00 }], repayments: [] });
    input.balanceSheet.current.debtors = 0;
    expect(warnings(input).some((m) => m.includes("exceed") && m.includes("debtors"))).toBe(true);
  });
});

describe("the relief window ends the day before the tax falls due (s458)", () => {
  it("runs to the last day of the ninth month for a period ending on a month's last day", () => {
    // 30 June: tax due 1 April, so a repayment on 31 March is in time (rule 9406).
    expect(withinNineMonths("2026-06-30", "2027-03-31")).toBe(true);
    expect(withinNineMonths("2026-06-30", "2027-04-01")).toBe(false);
    expect(withinNineMonths("2026-03-31", "2026-12-31")).toBe(true);
    expect(withinNineMonths("2026-03-31", "2027-01-01")).toBe(false);
  });
  it("keeps the same day nine months on for a period ending mid-month, clamped to a short month", () => {
    expect(withinNineMonths("2026-06-15", "2027-03-15")).toBe(true);
    expect(withinNineMonths("2026-06-15", "2027-03-16")).toBe(false);
    expect(withinNineMonths("2026-05-30", "2027-02-28")).toBe(true);
    expect(withinNineMonths("2026-05-30", "2027-03-01")).toBe(false);
  });
});

