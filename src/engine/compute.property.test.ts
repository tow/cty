import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { compute, GRASSROOTS_DIRECT_CAP } from "./compute.ts";
import { S455_RATE } from "./participatorLoans.ts";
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
    // CATO-parity inputs: donations, the two current-period loss claims,
    // and loans to participators.
    charitable: pence(30_000),
    grassrootsBody: pence(10_000),
    grassrootsDirect: pence(10_000),
    claimSamePeriod: fc.boolean(),
    carryBackProfits: fc.option(pence(400_000), { nil: undefined }),
    loanAmount: fc.option(pence(100_000), { nil: undefined }),
    repaymentAmount: pence(100_000),
    repaymentMonths: fc.integer({ min: 1, max: 14 }),
  })
  .map((r) => {
    const start = new Date(Date.UTC(2023, 3, 1) + r.startOffsetDays * 86_400_000);
    const end = new Date(start.getTime() + (r.periodDays - 1) * 86_400_000);
    const zero = { total: 0, disallowable: 0 };
    return {
      schemaVersion: 2 as const,
      company: {
        status: "ordinary",
        legalForm: "shares",
        name: "Prop Co Ltd",
        registrationNumber: "12345678",
        utr: "1234567890",
        periodStart: start.toISOString().slice(0, 10),
        periodEnd: end.toISOString().slice(0, 10),
        associatedCompanies: r.associated,
        directorName: "P Tester", accountsApprovedOn: "2026-01-15",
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
        // The donations are within the expenses (D30 as amended 2026-12-08).
        otherExpenses: { total: r.charitable + r.grassrootsBody + r.grassrootsDirect, disallowable: 0 },
      },
      capitalAllowances: {
        mainPoolBroughtForward: r.poolBf,
        additionsQualifyingForAIA: r.additions,
        disposalProceeds: r.disposals,
      },
      losses: {
        broughtForward: r.lossesBf,
        claimAgainstSamePeriod: r.claimSamePeriod,
        // The prior period is the 12 months ending the day before this one.
        ...(r.carryBackProfits !== undefined
          ? {
              carryBack: {
                priorPeriodStart: new Date(start.getTime() - 365 * 86_400_000)
                  .toISOString()
                  .slice(0, 10),
                priorPeriodEnd: new Date(start.getTime() - 86_400_000).toISOString().slice(0, 10),
                priorTaxableProfits: r.carryBackProfits,
              },
            }
          : {}),
      },
      donations: {
        charitable: r.charitable,
        grassrootsBody: r.grassrootsBody,
        grassrootsDirect: r.grassrootsDirect,
      },
      ...(r.loanAmount !== undefined && r.loanAmount > 0
        ? {
            participatorLoans: {
              loans: [{ name: "P Tester", amount: r.loanAmount }],
              repayments: [
                {
                  name: "P Tester",
                  amount: Math.min(r.repaymentAmount, r.loanAmount),
                  date: new Date(
                    Date.UTC(
                      end.getUTCFullYear(),
                      end.getUTCMonth() + r.repaymentMonths,
                      end.getUTCDate(),
                    ),
                  )
                    .toISOString()
                    .slice(0, 10),
                },
              ],
            },
          }
        : {}),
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
  });

describe("engine invariants", () => {
  it("is deterministic", () => {
    fc.assert(
      fc.property(arbInput, (input) => {
        expect(JSON.stringify(compute(input))).toBe(JSON.stringify(compute(input)));
      }),
    );
  });

  it("FY parts sum exactly to box 315", () => {
    // HMRC's rule: "[315] must equal the sum of all iterations of [335]
    // plus the sum of all iterations of [385]".
    fc.assert(
      fc.property(arbInput, (input) => {
        const c = compute(input);
        const sum = c.fyParts.reduce((a, p) => a + p.profits, 0);
        expect(sum).toBe(c.wholePounds.taxableTotalProfits);
        for (const p of c.fyParts) expect(p.profits % 100).toBe(0);
      }),
    );
  });

  it("derives every whole-pound box from the rounded leaves", () => {
    // The arithmetic HMRC's rules demand between boxes. Rounding each box
    // down on its own breaks these as soon as figures carry pence.
    fc.assert(
      fc.property(arbInput, (input) => {
        const w = compute(input).wholePounds;
        for (const v of Object.values(w)) expect(v % 100).toBe(0);
        expect(w.netTradingProfits).toBe(w.tradingProfit - w.lossesUsedAgainstTrading); // 165
        expect(w.profitsBeforeOtherDeductions).toBe(w.netTradingProfits + w.nonTradingProfits); // 235
        expect(w.deductionsTotal).toBe(
          w.lossSetAgainstSamePeriod + w.lossesUsedAgainstOtherProfits,
        ); // 295
        expect(w.profitsBeforeDonations).toBe(
          w.profitsBeforeOtherDeductions - w.deductionsTotal,
        ); // 300
        expect(w.taxableTotalProfits).toBe(
          w.profitsBeforeDonations - w.qualifyingDonationsUsed,
        ); // 315
        // And none of them may go negative.
        for (const v of Object.values(w)) expect(v).toBeGreaterThanOrEqual(0);
      }),
    );
  });

  it("keeps the whole-pound boxes within a pound of the pence figures", () => {
    // Rounding may move a derived total by at most a pound per rounded leaf;
    // a larger gap would mean the box no longer describes the computation.
    fc.assert(
      fc.property(arbInput, (input) => {
        const c = compute(input);
        expect(c.wholePounds.taxableTotalProfits).toBeLessThanOrEqual(c.taxableTotalProfits + 200);
        expect(c.wholePounds.taxableTotalProfits).toBeGreaterThanOrEqual(
          c.taxableTotalProfits - 400,
        );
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

  it("conserves losses across every relief route", () => {
    fc.assert(
      fc.property(arbInput, (input) => {
        const c = compute(input);
        expect(c.lossesUsed).toBeLessThanOrEqual(c.lossesBroughtForward);
        expect(c.lossesUsed).toBe(c.lossesUsedAgainstTrading + c.lossesUsedAgainstOtherProfits);
        // Every loss either relieves something or carries forward — a loss
        // must never be used twice, nor silently vanish.
        expect(c.lossesCarriedForward).toBe(
          c.lossesBroughtForward -
            c.lossesUsed +
            c.tradingLossArising -
            c.lossSetAgainstSamePeriod -
            c.lossCarriedBack,
        );
        expect(c.lossesCarriedForward).toBeGreaterThanOrEqual(0);
        // This period's loss cannot be relieved beyond what arose.
        expect(c.lossSetAgainstSamePeriod + c.lossCarriedBack).toBeLessThanOrEqual(
          c.tradingLossArising,
        );
        expect(c.taxableTotalProfits).toBeGreaterThanOrEqual(0);
      }),
    );
  });

  it("never relieves a loss and a profit in the same period", () => {
    fc.assert(
      fc.property(arbInput, (input) => {
        const c = compute(input);
        // A period either makes a trading profit or a trading loss.
        expect(Math.min(c.tradingProfit, c.tradingLossArising)).toBe(0);
        // Brought-forward relief needs profits to bite on.
        expect(c.lossesUsedAgainstTrading).toBeLessThanOrEqual(c.tradingProfit);
      }),
    );
  });

  it("keeps donation relief within what was given and what profits allow", () => {
    fc.assert(
      fc.property(arbInput, (input) => {
        const c = compute(input);
        expect(c.qualifyingDonationsUsed).toBeGreaterThanOrEqual(0);
        expect(c.qualifyingDonationsUsed).toBeLessThanOrEqual(c.qualifyingDonationsEligible);
        expect(c.qualifyingDonationsEligible).toBeLessThanOrEqual(c.donationsPaid);
        // Donations can reduce profits to zero but never below.
        expect(c.qualifyingDonationsUsed).toBeLessThanOrEqual(c.profitsBeforeDonations);
        expect(c.taxableTotalProfits).toBe(c.profitsBeforeDonations - c.qualifyingDonationsUsed);
        // The direct-payment cap never exceeds the annual limit.
        expect(c.grassrootsDirectAllowed).toBeLessThanOrEqual(GRASSROOTS_DIRECT_CAP);
      }),
    );
  });

  it("keeps the s455 charge within its bounds and out of corporation tax", () => {
    fc.assert(
      fc.property(arbInput, (input) => {
        const c = compute(input);
        expect(c.totalTaxPayable).toBe(c.corporationTaxDue + c.s455TaxPayable);
        expect(c.s455TaxPayable).toBeGreaterThanOrEqual(0);
        const pl = c.participatorLoans;
        if (pl) {
          // Relief can cancel the charge but never turn it into a refund.
          expect(pl.reliefDue).toBeLessThanOrEqual(pl.taxChargeable);
          expect(pl.taxPayable).toBe(pl.taxChargeable - pl.reliefDue);
          expect(pl.taxChargeable).toBe(Math.round(pl.totalLoans * S455_RATE));
        } else {
          expect(c.s455TaxPayable).toBe(0);
        }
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
        // Every tax the company owes at the balance sheet date, s455 included.
        expect(c.profitAfterTax).toBe(c.profitPerAccountsBeforeTax - c.totalTaxPayable);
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
