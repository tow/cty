import type { ReturnInput } from "../model/types.ts";
import { supportedReturnInput } from "./return.ts";

/**
 * The whole-return context grid for the question-contract checks
 * (plan-eligibility-semantics.md). Each factor is a dimension along which a
 * question's meaning can change; the grid is their full product over the
 * supported baseline. Add a factor when the product gains a new composition
 * dimension — a legal form, a status, a period topology or a schedule.
 */
export const CONTEXT_FACTORS = {
  entity: ["private", "partnership"],
  form: ["shares", "guarantee"],
  status: ["ordinary", "cic"],
  period: ["ordinary", "long"],
  property: ["zero-figures", "incidental"],
  loans: ["none", "with-repayment"],
  result: ["profit", "loss", "loss-with-other-income", "loss-carried-back"],
  accounts: ["micro-entity", "audited"],
} as const;

export type ContextFactors = { [K in keyof typeof CONTEXT_FACTORS]: (typeof CONTEXT_FACTORS)[K][number] };

export interface QuestionContext {
  id: string;
  factors: ContextFactors;
  input: ReturnInput;
}

export function buildContext(factors: ContextFactors): ReturnInput {
  const input = supportedReturnInput(factors.status, factors.form);
  if (factors.entity === "partnership") input.eligibility!.legalEntity = "partnership";
  if (factors.period === "long") input.company.periodEnd = "2025-09-30";
  // The form always holds a property group; "zero-figures" is its no-income state.
  if (factors.property === "zero-figures") input.property = { grossReceipts: 0, expenses: 0 };
  if (factors.property === "incidental") {
    input.property = {
      grossReceipts: 1_000_00,
      expenses: 200_00,
      overseasProperty: false,
      nonUKResidentLandlord: false,
      furnishedHolidayLetting: false,
      borrowingInterest: false,
    };
  }
  if (factors.loans === "with-repayment") {
    input.participatorLoans = {
      loans: [{ name: "Jane Doe", amount: 2_000_00 }],
      repayments: [{ name: "Jane Doe", amount: 500_00, date: "2025-06-30" }],
      laterSection458Relief: false,
    };
    input.balanceSheet.current.debtors += 2_000_00;
    input.balanceSheet.current.cashAtBankAndInHand -= 2_000_00;
  }
  if (factors.result !== "profit") {
    // A £10,000 trading loss, with the reserve reset so the balance sheet agrees.
    input.expenses.generalAdmin.total = 110_000_00;
    if (factors.result === "loss-with-other-income" || factors.result === "loss-carried-back") {
      input.income.otherIncome = 500_00;
    }
    if (factors.result === "loss-carried-back") {
      input.losses.claimAgainstSamePeriod = true;
      input.losses.carryBack = {
        priorPeriodStart: "2023-04-01",
        priorPeriodEnd: "2024-03-31",
        priorTaxableProfits: 20_000_00,
      };
      input.repayment = {
        bankName: "Test Bank",
        sortCode: "123456",
        accountNumber: "12345678",
        accountName: "Scope Test Ltd",
      };
    }
  }
  if (factors.accounts === "audited") {
    input.eligibility!.microEntityAccounts = false;
    input.eligibility!.accountsExclusion = "audited";
  }
  return input;
}

export function questionContexts(): QuestionContext[] {
  const names = Object.keys(CONTEXT_FACTORS) as (keyof typeof CONTEXT_FACTORS)[];
  let combinations: Partial<ContextFactors>[] = [{}];
  for (const name of names) {
    combinations = combinations.flatMap((partial) =>
      CONTEXT_FACTORS[name].map((value) => ({ ...partial, [name]: value })),
    );
  }
  return combinations.map((partial) => {
    const factors = partial as ContextFactors;
    return {
      id: names.map((name) => factors[name]).join("/"),
      factors,
      input: buildContext(factors),
    };
  });
}
