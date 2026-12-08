import { describe, expect, it } from "vitest";
import { buildIRenvelope } from "../docs/ct600.ts";
import { buildAccounts } from "../docs/accounts.ts";
import { buildComputations } from "../docs/computations.ts";
import { compute } from "./compute.ts";
import { serializeDocument } from "../xml/builder.ts";
import { prepare, RefusalError } from "../prepare.ts";
import { supportedReturnInput } from "../testing/return.ts";
import { validate } from "./refusals.ts";
import type { ReturnInput } from "../model/types.ts";
import { clearTaxOnlyFigures, emptyCasc } from "./casc.ts";
import {
  SCOPE_COMPLETENESS_CLASS_IDS,
  SCOPE_REFUSAL_CLASS_IDS,
} from "../testing/scopeRefusalClasses.ts";
import { refusalClosingViolations } from "../testing/copyRules.ts";

interface RefusalWitness {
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
    id: "scope.property.borrowing-interest-ambiguous",
    mutate: (input) => {
      input.property = answeredProperty(1_000_00, 0);
      input.expenses.bankChargesAndInterest.total = 100_00;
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
    id: "scope.period.casc-long",
    mutate: (input) => {
      makeCasc(input);
      makeLong(input);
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

const COMPLETENESS_REFUSAL_MATRIX: readonly RefusalWitness[] = [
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
    mutate: (input) => { delete input.taxPath!.confirmedNoExclusions; }, // the baseline has fixed assets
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
function makeCasc(input: ReturnInput): void {
  input.company.casc = true;
  input.casc = { ...emptyCasc(), confirmedAllExempt: true };
  clearTaxOnlyFigures(input);
  delete input.taxPath;
}

function answeredProperty(grossReceipts: number, expenses: number): NonNullable<ReturnInput["property"]> {
  return { grossReceipts, expenses, confirmedIncidental: true };
}

function makeLong(input: ReturnInput): void {
  input.company.periodEnd = "2025-09-30";
}

const OPTIONS = {
  mode: "test-in-live" as const,
  vendorId: "0000",
  productName: "CTY",
  productVersion: "0.0.1",
};

describe("release-blocking eligibility and scope gate", () => {
  it("has one stable, uniquely named witness for every declared unsupported class", () => {
    expect(SCOPE_REFUSAL_MATRIX.length).toBeGreaterThan(0);
    expect(new Set(SCOPE_REFUSAL_MATRIX.map(({ id }) => id)).size).toBe(SCOPE_REFUSAL_MATRIX.length);
    expect([...SCOPE_REFUSAL_MATRIX.map(({ id }) => id)].sort()).toEqual([...SCOPE_REFUSAL_CLASS_IDS].sort());
    for (const witness of SCOPE_REFUSAL_MATRIX) {
      const input = supportedReturnInput();
      witness.mutate(input);
      const finding = validate(input).find(({ severity, code }) => severity === "error" && code === witness.id);
      expect(finding, witness.id).toBeDefined();
      expect(finding!.message.length, witness.id).toBeGreaterThan(40);
      // Every refusal closes with the one sentence (D14 wording standard).
      expect(refusalClosingViolations(witness.id, finding!.message), witness.id).toEqual([]);
    }
  });

  it("keeps incomplete answers distinct from valid-but-out-of-product cases", () => {
    expect(COMPLETENESS_REFUSAL_MATRIX.map(({ id }) => id).sort())
      .toEqual([...SCOPE_COMPLETENESS_CLASS_IDS].sort());
    for (const witness of COMPLETENESS_REFUSAL_MATRIX) {
      const input = supportedReturnInput();
      witness.mutate(input);
      expect(validate(input).some(({ severity, code }) => severity === "error" && code === witness.id), witness.id)
        .toBe(true);
    }
  });

  it("shows multiple independent scope failures together", () => {
    const input = supportedReturnInput();
    input.income.turnover = 1_000_000_01;
    input.company.averageEmployees = 11;
    input.property = answeredProperty(5_200_01, 0);
    expect(validate(input).filter(({ severity }) => severity === "error").map(({ code }) => code))
      .toEqual(expect.arrayContaining(["scope.accounts.micro-size-limits", "scope.property.beyond-incidental"]));
  });

  it("asks nothing further of an entity that is already refused", () => {
    const input = supportedReturnInput();
    input.eligibility = { identity: { source: "answered" }, legalEntity: "partnership" };
    delete (input.company as any).legalForm;
    delete input.company.status;
    const codes = validate(input).filter(({ severity }) => severity === "error").map(({ code }) => code);
    expect(codes).toContain("scope.entity.partnership");
    expect(codes.filter((code) => code?.startsWith("scope.unanswered.eligibility.") || code?.startsWith("scope.unanswered.company.")))
      .toEqual([]);
  });

  it("accepts a confirmation only as true; anything else leaves it unconfirmed", () => {
    for (const value of [false, "yes", 1, "true", null]) {
      const input = supportedReturnInput();
      (input.eligibility as any).confirmedNoSituations = value;
      expect(validate(input).some(({ code }) => code === "scope.unanswered.eligibility.confirmedNoSituations"), String(value)).toBe(true);
    }
    const amended = supportedReturnInput();
    (amended.eligibility as any).returnType = "amended";
    expect(validate(amended).some(({ code }) => code === "scope.unanswered.eligibility.returnType")).toBe(true);
  });

  it("requires each figure-revealed confirmation only while the figure is non-zero", () => {
    const quiet = supportedReturnInput();
    quiet.balanceSheet.current.cashAtBankAndInHand += quiet.balanceSheet.current.fixedAssets;
    quiet.balanceSheet.current.fixedAssets = 0;
    delete quiet.taxPath!.confirmedNoExclusions;
    expect(validate(quiet).some(({ code }) => code === "scope.unanswered.taxPath.confirmedNoExclusions")).toBe(false);
    quiet.capitalAllowances.carAdditionsToMainPool = 5_000_00;
    expect(validate(quiet).some(({ code }) => code === "scope.unanswered.taxPath.confirmedNoExclusions")).toBe(true);

    const noProperty = supportedReturnInput();
    noProperty.property = { grossReceipts: 0, expenses: 0 };
    expect(validate(noProperty).some(({ code }) => code === "scope.unanswered.property.confirmedIncidental")).toBe(false);
  });

  it("accepts all four supported status and legal-form compositions", () => {
    for (const status of ["ordinary", "cic"] as const) {
      for (const form of ["shares", "guarantee"] as const) {
        expect(validate(supportedReturnInput(status, form)).filter(({ severity }) => severity === "error"), `${status}/${form}`)
          .toEqual([]);
      }
    }
  });

  it("uses the period-specific Companies House micro-entity thresholds", () => {
    const oldPeriod = supportedReturnInput();
    oldPeriod.income.turnover = 700_000_00;
    oldPeriod.company.averageEmployees = 11;
    expect(validate(oldPeriod).find(({ code }) => code === "scope.accounts.micro-size-limits")?.message)
      .toContain("£632,000");

    const newPeriod = supportedReturnInput();
    newPeriod.company.periodStart = "2025-04-06";
    newPeriod.company.periodEnd = "2026-04-05";
    newPeriod.income.turnover = 700_000_00;
    newPeriod.company.averageEmployees = 11;
    expect(validate(newPeriod).some(({ code }) => code === "scope.accounts.micro-size-limits"))
      .toBe(false);
  });

  it("refuses direct preparation when declarations or legal form are missing", async () => {
    for (const missing of ["eligibility", "legalForm"] as const) {
      const input = supportedReturnInput();
      if (missing === "legalForm") delete (input.company as any).legalForm;
      else delete input[missing];
      await expect(prepare(input, OPTIONS)).rejects.toBeInstanceOf(RefusalError);
      const code = missing === "legalForm"
        ? "scope.unanswered.company.legalForm"
        : `scope.unanswered.${missing}`;
      expect(validate(input).some((finding) => finding.code === code)).toBe(true);
    }
  });

  it("keeps supported calculations and document bytes unchanged when declarations are the only difference", () => {
    const cases = [
      supportedReturnInput(),
      supportedReturnInput("ordinary", "guarantee"),
      supportedReturnInput("cic", "shares"),
      supportedReturnInput("cic", "guarantee"),
    ];
    const property = supportedReturnInput();
    property.property = answeredProperty(1_000_00, 200_00);
    cases.push(property);
    const ct600a = supportedReturnInput();
    ct600a.participatorLoans = {
      loans: [{ name: "Jane Doe", amount: 1_000_00 }],
      repayments: [],
      confirmedNoPart3Claim: true,
    };
    cases.push(ct600a);
    const ct600j = supportedReturnInput();
    ct600j.avoidanceSchemes = [{ referenceNumber: "12345678", accountingPeriodEnd: "2025-03-31" }];
    cases.push(ct600j);

    for (const answered of cases) {
      const legacyShape = structuredClone(answered);
      delete legacyShape.eligibility;
      delete legacyShape.taxPath;
      const aComp = compute(answered);
      const bComp = compute(legacyShape);
      expect(aComp).toEqual(bComp);
      expect(buildAccounts(answered, aComp)).toBe(buildAccounts(legacyShape, bComp));
      expect(buildComputations(answered, aComp)).toBe(buildComputations(legacyShape, bComp));
      const attachments = { accountsBase64: "YQ==", computationsBase64: "Yg==" };
      expect(serializeDocument(buildIRenvelope(answered, aComp, attachments)))
        .toBe(serializeDocument(buildIRenvelope(legacyShape, bComp, attachments)));
    }
  });

  it("does not block a valid HMRC return because Companies House filing is a separate handoff", async () => {
    const prepared = await prepare(supportedReturnInput(), OPTIONS);
    expect(prepared.parts).toHaveLength(1);
  });
});
