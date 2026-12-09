/**
 * The refusal witnesses: for each class of valid return CTY refuses (D14), and
 * each answer still missing, the smallest change to a supported return that
 * should raise it. eligibility.test.ts proves each witness is refused as
 * declared; the factory's guard holds the set to the declared classes.
 */
import type { ReturnInput } from "../model/types.ts";
import { clearTaxOnlyFigures, emptyCasc } from "../engine/casc.ts";
import { supportedReturnInput } from "./return.ts";

export interface RefusalWitness {
  id: string;
  mutate: (input: ReturnInput) => void;
}

const entityKinds = [
  "public-limited-company", "unlimited-company", "overseas-company", "registered-society",
  "partnership", "llp", "sole-trader", "unincorporated-organisation", "other",
] as const;

/**
 * The classes CTY can detect: from the register (entity) or the figures. The
 * situations it cannot detect are signposted and gated by a confirmation
 * (D14); their witnesses are the completeness matrix below.
 */
export const SCOPE_REFUSAL_MATRIX: readonly RefusalWitness[] = [
  ...entityKinds.map((kind) => ({
    id: `scope.entity.${kind}`,
    mutate: (input: ReturnInput) => {
      input.eligibility!.identity = { source: "answered" };
      input.eligibility!.legalEntity = kind;
    },
  })),
  {
    id: "scope.accounts.micro-size-limits",
    mutate: (input) => {
      input.income.turnover = 1_000_000_01;
      input.company.averageEmployees = 11;
    },
  },
  {
    id: "scope.property.beyond-incidental",
    mutate: (input) => { input.property = answeredProperty(5_200_01, 0); },
  },
  {
    id: "scope.property.loss",
    mutate: (input) => { input.property = answeredProperty(1_000_00, 1_000_01); },
  },
  {
    id: "scope.property.sole-activity",
    mutate: (input) => {
      input.property = answeredProperty(1_000_00, 0);
      input.income.turnover = 0;
    },
  },
  {
    id: "scope.long-period.ct600a",
    mutate: (input) => {
      makeLong(input);
      input.participatorLoans = {
        loans: [{ name: "Jane Doe", amount: 1_000_00 }],
        repayments: [],
        confirmedNoPart3Claim: true,
      };
    },
  },
  {
    id: "scope.long-period.carry-back",
    mutate: (input) => {
      makeLong(input);
      input.losses.carryBack = {
        priorPeriodStart: "2023-04-01",
        priorPeriodEnd: "2024-03-31",
        priorTaxableProfits: 10_000_00,
      };
    },
  },
  {
    id: "scope.long-period.ct600j",
    mutate: (input) => {
      makeLong(input);
      input.avoidanceSchemes = [{ referenceNumber: "12345678", accountingPeriodEnd: "2025-09-30" }];
    },
  },
  {
    id: "scope.cic.guarantee-owner-distribution",
    mutate: (input) => {
      const cic = supportedReturnInput("cic", "guarantee");
      Object.assign(input, cic);
      input.dividendsPaid = 100;
    },
  },
  {
    id: "scope.status.casc-cic",
    mutate: (input) => {
      Object.assign(input, supportedReturnInput("cic", "guarantee"));
      makeCasc(input);
    },
  },
  {
    // A period starting before the first financial year CTY has rates for (D37).
    id: "scope.period.before-2023",
    mutate: (input) => {
      input.company.periodStart = "2022-07-01";
      input.company.periodEnd = "2023-06-30";
    },
  },
  {
    id: "scope.period.casc-long",
    mutate: (input) => {
      makeCasc(input);
      makeLong(input);
    },
  },
  {
    // D35: taxable profits over £1.5m in a 12-month period, the company micro by
    // its balance sheet and staff (s384A: two of three).
    id: "scope.tax.quarterly-instalments",
    mutate: (input) => {
      input.income.turnover = 1_600_000_00;
    },
  },
  {
    id: "scope.tax.casc-property-limit",
    mutate: (input) => {
      makeCasc(input);
      input.casc!.income.property = 30_000_01;
    },
  },
] as const;

export const COMPLETENESS_REFUSAL_MATRIX: readonly RefusalWitness[] = [
  {
    id: "scope.unanswered.eligibility",
    mutate: (input) => { delete input.eligibility; },
  },
  {
    id: "scope.unanswered.eligibility.legalEntity",
    mutate: (input) => {
      input.eligibility!.identity = { source: "unavailable" };
      delete input.eligibility!.legalEntity;
    },
  },
  {
    id: "scope.unanswered.eligibility.confirmedNoSituations",
    mutate: (input) => { delete input.eligibility!.confirmedNoSituations; },
  },
  {
    id: "scope.unanswered.eligibility.returnType",
    mutate: (input) => { delete input.eligibility!.returnType; },
  },
  {
    id: "scope.unanswered.company.legalForm",
    mutate: (input) => { delete (input.company as any).legalForm; },
  },
  {
    id: "scope.unanswered.company.status",
    mutate: (input) => { delete input.company.status; },
  },
  {
    id: "scope.unanswered.taxPath.confirmedNoExclusions",
    // Money received for something sold reveals the confirmation (D6).
    mutate: (input) => { input.capitalAllowances.disposalProceeds = 100_00; delete input.taxPath!.confirmedNoExclusions; },
  },
  {
    id: "scope.unanswered.property.confirmedIncidental",
    mutate: (input) => {
      input.property = answeredProperty(1_000_00, 0);
      delete input.property.confirmedIncidental;
    },
  },
  {
    id: "scope.unanswered.participatorLoans.confirmedNoPart3Claim",
    mutate: (input) => {
      input.participatorLoans = {
        loans: [{ name: "Jane Doe", amount: 1_000_00 }],
        repayments: [],
      };
    },
  },
  {
    id: "scope.unanswered.cic-dividend-classification",
    mutate: (input) => {
      Object.assign(input, supportedReturnInput("cic", "shares"));
      input.dividendsPaid = 100_00;
      delete input.company.cic!.dividendsSubjectToCap;
    },
  },
  {
    id: "scope.unanswered.casc.confirmedAllExempt",
    mutate: (input) => {
      makeCasc(input);
      delete input.casc!.confirmedAllExempt;
    },
  },
];

/** An exempt CASC (D24): the tick, its CT600E, and nothing only a taxed company has. */
export function makeCasc(input: ReturnInput): void {
  input.company.casc = true;
  input.casc = { ...emptyCasc(), confirmedAllExempt: true };
  clearTaxOnlyFigures(input);
  delete input.taxPath;
}

export function answeredProperty(grossReceipts: number, expenses: number): NonNullable<ReturnInput["property"]> {
  return { grossReceipts, expenses, confirmedIncidental: true };
}

export function makeLong(input: ReturnInput): void {
  input.company.periodEnd = "2025-09-30";
}
