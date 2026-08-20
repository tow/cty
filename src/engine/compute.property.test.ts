import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { compute } from "./compute.ts";
import { escapeAttr, escapeText } from "../xml/builder.ts";
import type { ReturnInput } from "../model/types.ts";

/**
 * Property-based tests (plan §3.1): invariants that must hold for any
 * plausible input, not just worked examples.
 */

const pence = (max: number) => fc.integer({ min: 0, max }).map((n) => n * 100);

const arbInput: fc.Arbitrary<ReturnInput> = fc
  .record({
    turnover: pence(1_500_000),
    otherIncome: pence(20_000),
    expensesTotal: pence(1_000_000),
    disallowable: pence(50_000),
    depreciation: pence(100_000),
    poolBf: pence(200_000),
    additions: pence(300_000),
    disposals: pence(50_000),
    lossesBf: pence(500_000),
    associated: fc.integer({ min: 0, max: 5 }),
    startOffsetDays: fc.integer({ min: 0, max: 600 }),
    periodDays: fc.integer({ min: 30, max: 365 }),
  })
  .map((r) => {
    const start = new Date(Date.UTC(2023, 3, 1) + r.startOffsetDays * 86_400_000);
    const end = new Date(start.getTime() + (r.periodDays - 1) * 86_400_000);
    const zero = { total: 0, disallowable: 0 };
    return {
      schemaVersion: 1 as const,
      company: {
        name: "Prop Co Ltd",
        registrationNumber: "12345678",
        utr: "1234567890",
        periodStart: start.toISOString().slice(0, 10),
        periodEnd: end.toISOString().slice(0, 10),
        associatedCompanies: r.associated,
        directorName: "P Tester",
        principalActivity: "Testing",
        averageEmployees: 2,
      },
      income: { turnover: r.turnover, otherIncome: r.otherIncome },
      expenses: {
        costOfSales: { ...zero },
        staffCosts: { ...zero },
        premisesCosts: { ...zero },
        repairsAndMaintenance: { ...zero },
        generalAdmin: {
          total: r.expensesTotal,
          disallowable: Math.min(r.disallowable, r.expensesTotal),
        },
        motorAndTravel: { ...zero },
        advertising: { ...zero },
        legalAndProfessional: { ...zero },
        bankChargesAndInterest: { ...zero },
        depreciationAndDisposalLosses: r.depreciation,
        otherExpenses: { ...zero },
      },
      capitalAllowances: {
        mainPoolBroughtForward: r.poolBf,
        additionsQualifyingForAIA: r.additions,
        disposalProceeds: r.disposals,
      },
      losses: { broughtForward: r.lossesBf },
      balanceSheet: {
        current: {
          fixedAssets: 0,
          debtors: 0,
          cashAtBankAndInHand: 0,
          creditorsDueWithinOneYear: 0,
          creditorsDueAfterOneYear: 0,
          calledUpShareCapital: 0,
          profitAndLossReserve: 0,
        },
      },
    };
  });

describe("engine invariants", () => {
  it("is deterministic", () => {
    fc.assert(
      fc.property(arbInput, (input) => {
        expect(JSON.stringify(compute(input))).toBe(JSON.stringify(compute(input)));
      }),
    );
  });

  it("FY parts sum exactly to whole-pound taxable profits", () => {
    fc.assert(
      fc.property(arbInput, (input) => {
        const c = compute(input);
        const sum = c.fyParts.reduce((a, p) => a + p.profits, 0);
        expect(sum).toBe(Math.floor(c.taxableTotalProfits / 100) * 100);
        for (const p of c.fyParts) expect(p.profits % 100).toBe(0);
      }),
    );
  });

  it("keeps the effective rate between the small profits and main rates", () => {
    fc.assert(
      fc.property(arbInput, (input) => {
        const c = compute(input);
        const ttp = Math.floor(c.taxableTotalProfits / 100) * 100;
        expect(c.corporationTaxDue).toBeGreaterThanOrEqual(0);
        expect(c.corporationTaxDue).toBeLessThanOrEqual(Math.ceil(ttp * 0.25) + 100);
        if (ttp > 0) {
          expect(c.corporationTaxDue).toBeGreaterThanOrEqual(Math.floor(ttp * 0.19) - 100);
        }
      }),
    );
  });

  it("is monotonic in turnover (within rounding)", () => {
    fc.assert(
      fc.property(arbInput, pence(10_000), (input, extra) => {
        const base = compute(input).corporationTaxDue;
        const more = compute({
          ...input,
          income: { ...input.income, turnover: input.income.turnover + extra },
        }).corporationTaxDue;
        expect(more).toBeGreaterThanOrEqual(base - 200);
      }),
    );
  });

  it("conserves losses", () => {
    fc.assert(
      fc.property(arbInput, (input) => {
        const c = compute(input);
        expect(c.lossesUsed).toBeLessThanOrEqual(c.lossesBroughtForward);
        expect(c.lossesCarriedForward).toBe(
          c.lossesBroughtForward - c.lossesUsed + c.tradingLossArising,
        );
        expect(c.taxableTotalProfits).toBeGreaterThanOrEqual(0);
      }),
    );
  });

  it("conserves the capital allowance pool", () => {
    fc.assert(
      fc.property(arbInput, (input) => {
        const c = compute(input);
        expect(c.mainPoolCarriedForward).toBeGreaterThanOrEqual(0);
        expect(c.totalCapitalAllowances).toBe(
          c.aiaClaimed + c.wdaClaimed - c.balancingCharge,
        );
        expect(c.aiaClaimed).toBeLessThanOrEqual(
          input.capitalAllowances.additionsQualifyingForAIA,
        );
      }),
    );
  });

  it("ties the accounts P&L to the tax charge", () => {
    fc.assert(
      fc.property(arbInput, (input) => {
        const c = compute(input);
        expect(c.profitAfterTax).toBe(c.profitPerAccountsBeforeTax - c.corporationTaxDue);
      }),
    );
  });
});

describe("serializer escaping invariants", () => {
  it("never lets markup through text or attribute escaping", () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        const t = escapeText(s);
        expect(t).not.toMatch(/[<>]/);
        expect(t.replace(/&(amp|lt|gt|quot|#x[0-9A-Fa-f]+);/g, "")).not.toContain("&");
        const a = escapeAttr(s);
        expect(a).not.toMatch(/[<"]/);
      }),
    );
  });
});
