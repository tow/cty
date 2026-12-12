import type { ReturnInput } from "../model/types.ts";
import { registerIdentity } from "./eligibility.ts";
import { supportedReturnInput } from "./return.ts";

/**
 * The whole-return context grid for the question-contract checks
 * (testing.md). Each factor is a dimension along which a question's meaning
 * can change; the grid is their full product over the supported baseline.
 * Add a factor when the product gains a new composition dimension — a legal
 * form, a status, a period topology, a schedule, or a figure that reveals a
 * question. A test checks the grid varies every path the validator reads.
 */
export const CONTEXT_FACTORS = {
  /**
   * Identity from the register, answered by the user, unavailable and
   * unanswered, or a refused entity; "register-contradicted": register facts
   * that disagree with the type string they were read from — the hand-edited
   * save D14 refuses; "register-prior-year": register dates that settle the
   * prior-year column against the stored one, refused the same way.
   */
  entity: ["register", "answered", "unavailable", "partnership", "register-contradicted", "register-prior-year"],
  form: ["shares", "guarantee"],
  status: ["ordinary", "cic"],
  period: ["ordinary", "long"],
  property: ["zero-figures", "incidental"],
  loans: ["none", "with-repayment"],
  /**
   * "dormant-with-figure": the tick alongside a figure — the contradiction
   * D15 refuses. "casc": an exempt CASC with its CT600E (D24); beside
   * property, loans or equipment figures it carries what only a taxed
   * company has, refused or inert.
   */
  result: ["profit", "loss", "loss-with-other-income", "loss-carried-back", "dormant", "dormant-with-figure", "casc"],
  /** Figures that reveal the equipment confirmation. */
  equipment: ["none", "additions", "cars"],
} as const;

export type ContextFactors = { [K in keyof typeof CONTEXT_FACTORS]: (typeof CONTEXT_FACTORS)[K][number] };

export interface QuestionContext {
  id: string;
  factors: ContextFactors;
  input: ReturnInput;
}

export function buildContext(factors: ContextFactors): ReturnInput {
  const input = supportedReturnInput(factors.status, factors.form);
  if (factors.entity === "answered") input.eligibility!.identity = { source: "answered" };
  if (factors.entity === "unavailable") {
    input.eligibility!.identity = { source: "unavailable", registerNumber: "12345678" };
    delete input.eligibility!.legalEntity;
  }
  if (factors.entity === "register-contradicted") {
    // The register recorded the other legal form.
    input.eligibility!.identity = registerIdentity(factors.form === "shares" ? "guarantee" : "shares", factors.status);
  }
  if (factors.entity === "register-prior-year") {
    // Both directions of the contradiction, split by status: accounts filed
    // before this period with no prior column, or a first period with one.
    const identity = input.eligibility!.identity!;
    if (factors.status === "ordinary") {
      identity.registerLastAccountsMadeUpTo = "2023-03-31";
    } else {
      identity.registerIncorporated = input.company.periodStart;
      input.balanceSheet.prior = {
        calledUpShareCapitalNotPaid: 0,
        fixedAssets: 0, stocks: 0, debtors: 0, cashAtBankAndInHand: 0,
        creditorsDueWithinOneYear: 0, creditorsDueAfterOneYear: 0,
        calledUpShareCapital: 0, profitAndLossReserve: 0,
      };
    }
  }
  if (factors.entity === "partnership") {
    // A refused entity can only come from the register: the fallback stores
    // "private limited company" or nothing.
    input.eligibility!.identity = { source: "register", registerNumber: "12345678", registerType: "Partnership" };
    input.eligibility!.legalEntity = "partnership";
  }
  if (factors.period === "long") input.company.periodEnd = "2025-09-30";
  // The form always holds a property group; "zero-figures" is its no-income state.
  if (factors.property === "zero-figures") input.property = { grossReceipts: 0, expenses: 0 };
  if (factors.property === "incidental") {
    input.property = {
      grossReceipts: 1_000_00,
      expenses: 200_00,
      confirmedIncidental: true,
    };
  }
  if (factors.loans === "with-repayment") {
    input.participatorLoans = {
      loans: [{ name: "Jane Doe", amount: 2_000_00 }],
      repayments: [{ name: "Jane Doe", amount: 500_00, date: "2025-06-30" }],
      confirmedNoPart3Claim: true,
    };
    input.balanceSheet.current.debtors += 2_000_00;
    input.balanceSheet.current.cashAtBankAndInHand -= 2_000_00;
  }
  if (factors.result === "dormant" || factors.result === "dormant-with-figure") {
    // Nothing entered: the dormant confirmation is asked only then (D15).
    input.income.turnover = 0;
    input.expenses.generalAdmin.total = 0;
    if (factors.result === "dormant-with-figure") {
      input.company.dormant = true;
      // £5, so each half of a long period still has a whole pound of interest.
      input.income.otherIncome = 5_00;
    }
  } else if (factors.result === "casc") {
    input.company.casc = true;
    input.casc = {
      income: { trading: 60_000_00, investment: 100_00, property: 2_000_00, giftAid: 500_00, otherSources: 37_400_00 },
      expenditure: { trading: 4_000_00, property: 0, generalAdmin: 3_000_00, other: 3_000_00 },
      assets: { tangibleDisposals: 0, tangibleAddedOrHeld: 0 },
      confirmedAllExempt: true,
    };
  } else if (factors.result !== "profit") {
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
  if (factors.equipment === "none") {
    // No fixed assets and nothing bought or sold: no tax-path question is revealed.
    input.balanceSheet.current.cashAtBankAndInHand += input.balanceSheet.current.fixedAssets;
    input.balanceSheet.current.fixedAssets = 0;
  }
  if (factors.equipment === "additions") {
    input.capitalAllowances.additionsQualifyingForAIA = 1_000_00;
    input.capitalAllowances.mainPoolBroughtForward = 2_000_00;
    // Of which, a thing built into a building (D6).
    input.capitalAllowances.fixturesInAdditions = 400_00;
    // An earlier car over 50g/km, sold this period (D6).
    input.capitalAllowances.specialPoolBroughtForward = 1_500_00;
    input.capitalAllowances.specialPoolDisposalProceeds = 300_00;
  }
  if (factors.equipment === "cars") {
    input.capitalAllowances.zeroEmissionCarAdditions = 3_000_00;
    input.capitalAllowances.carAdditionsToMainPool = 5_000_00;
    input.capitalAllowances.carAdditionsToSpecialPool = 4_000_00;
    input.capitalAllowances.disposalProceeds = 200_00;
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
