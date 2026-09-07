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
import {
  SCOPE_COMPLETENESS_CLASS_IDS,
  SCOPE_REFUSAL_CLASS_IDS,
} from "../testing/scopeRefusalClasses.ts";

interface RefusalWitness {
  id: string;
  mutate: (input: ReturnInput) => void;
}

const entityKinds = [
  "public-limited-company", "unlimited-company", "overseas-company", "registered-society",
  "partnership", "llp", "sole-trader", "unincorporated-organisation", "other",
] as const;
const accountStandards = ["frs-102", "charity-sorp", "other"] as const;
const accountPaths = ["audited", "group-or-consolidated", "dormant", "other"] as const;
const activityPaths = [
  "no-uk-trade", "multiple-uk-trades", "property-only", "investment-company",
  "commercial-property-management-company", "insurance-company", "credit-union",
  "other-specialist-regime",
] as const;

export const SCOPE_REFUSAL_MATRIX: readonly RefusalWitness[] = [
  ...entityKinds.map((kind) => ({
    id: `scope.entity.${kind}`,
    mutate: (input: ReturnInput) => { input.eligibility!.legalEntity = kind; },
  })),
  ...accountStandards.map((standard) => ({
    id: `scope.accounts.standard.${standard}`,
    mutate: (input: ReturnInput) => { input.eligibility!.accountsStandard = standard; },
  })),
  {
    id: "scope.accounts.not-micro-eligible",
    mutate: (input) => { input.eligibility!.entitledToMicroEntityAccounts = false; },
  },
  ...accountPaths.map((path) => ({
    id: `scope.accounts.path.${path}`,
    mutate: (input: ReturnInput) => { input.eligibility!.accountsPath = path; },
  })),
  {
    id: "scope.accounts.micro-size-limits",
    mutate: (input) => {
      input.income.turnover = 1_000_000_01;
      input.company.averageEmployees = 11;
    },
  },
  {
    id: "scope.status.registered-charity",
    mutate: (input) => { input.eligibility!.specialStatus = "registered-charity"; },
  },
  {
    id: "scope.status.casc-incorporated",
    mutate: (input) => {
      input.eligibility!.specialStatus = "casc";
      input.eligibility!.cascIncorporated = true;
    },
  },
  {
    id: "scope.status.casc-unincorporated",
    mutate: (input) => {
      input.eligibility!.specialStatus = "casc";
      input.eligibility!.cascIncorporated = false;
    },
  },
  ...(["members-club-or-voluntary-association", "mutual-concern", "other-special-status"] as const).map((status) => ({
    id: `scope.status.${status}`,
    mutate: (input: ReturnInput) => { input.eligibility!.specialStatus = status; },
  })),
  ...activityPaths.map((path) => ({
    id: `scope.activity.${path}`,
    mutate: (input: ReturnInput) => { input.eligibility!.activityPath = path; },
  })),
  {
    id: "scope.return.amended",
    mutate: (input) => { input.eligibility!.returnType = "amended"; },
  },
  ...([
    ["scope.tax.chargeable-gains", "chargeableGains"],
    ["scope.tax.r-and-d", "researchAndDevelopmentClaim"],
    ["scope.tax.group-relief", "groupRelief"],
    ["scope.tax.group-payment", "groupPaymentArrangement"],
    ["scope.tax.ct600e", "requiresCT600E"],
    ["scope.tax.other-supplementary-pages", "requiresOtherSupplementaryPages"],
    ["scope.tax.special-rate-pool", "specialRatePoolAssets"],
    ["scope.tax.car-over-emissions-boundary", "carOverEmissionsBoundary"],
    ["scope.tax.car-disposal-balancing-treatment", "disposedCarRequiringBalancingTreatment"],
  ] as const).map(([id, key]) => ({
    id,
    mutate: (input: ReturnInput) => { input.taxPath![key] = true; },
  })),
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
  ...([
    ["scope.property.overseas", "overseasProperty"],
    ["scope.property.non-uk-resident-landlord", "nonUKResidentLandlord"],
    ["scope.property.furnished-holiday-letting", "furnishedHolidayLetting"],
    ["scope.property.borrowing-interest", "borrowingInterest"],
  ] as const).map(([id, key]) => ({
    id,
    mutate: (input: ReturnInput) => {
      input.property = answeredProperty(1_000_00, 0);
      input.property[key] = true;
    },
  })),
  {
    id: "scope.tax.ct600a-part-3",
    mutate: (input) => {
      input.participatorLoans = {
        loans: [{ name: "Jane Doe", amount: 1_000_00 }],
        repayments: [],
        laterSection458Relief: true,
      };
    },
  },
  {
    id: "scope.long-period.ct600a",
    mutate: (input) => {
      makeLong(input);
      input.participatorLoans = {
        loans: [{ name: "Jane Doe", amount: 1_000_00 }],
        repayments: [],
        laterSection458Relief: false,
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
] as const;

const COMPLETENESS_REFUSAL_MATRIX: readonly RefusalWitness[] = [
  {
    id: "scope.unanswered.eligibility",
    mutate: (input) => { delete input.eligibility; },
  },
  {
    id: "scope.unanswered.taxPath",
    mutate: (input) => { delete input.taxPath; },
  },
  ...([
    "legalEntity", "accountsStandard", "entitledToMicroEntityAccounts", "accountsPath",
    "specialStatus", "activityPath", "returnType",
  ] as const).map((key) => ({
    id: `scope.unanswered.eligibility.${key}`,
    mutate: (input: ReturnInput) => { delete (input.eligibility as any)[key]; },
  })),
  {
    id: "scope.unanswered.eligibility.cascIncorporated",
    mutate: (input) => {
      input.eligibility!.specialStatus = "casc";
      delete input.eligibility!.cascIncorporated;
    },
  },
  {
    id: "scope.unanswered.company.legalForm",
    mutate: (input) => { delete (input.company as any).legalForm; },
  },
  ...([
    "chargeableGains", "researchAndDevelopmentClaim", "groupRelief",
    "groupPaymentArrangement", "requiresCT600E", "requiresOtherSupplementaryPages",
    "specialRatePoolAssets", "carOverEmissionsBoundary", "disposedCarRequiringBalancingTreatment",
  ] as const).map((key) => ({
    id: `scope.unanswered.taxPath.${key}`,
    mutate: (input: ReturnInput) => { delete input.taxPath![key]; },
  })),
  ...([
    "overseasProperty", "nonUKResidentLandlord", "furnishedHolidayLetting", "borrowingInterest",
  ] as const).map((key) => ({
    id: `scope.unanswered.property.${key}`,
    mutate: (input: ReturnInput) => {
      input.property = answeredProperty(1_000_00, 0);
      delete input.property[key];
    },
  })),
  {
    id: "scope.unanswered.participatorLoans.laterSection458Relief",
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
];

function answeredProperty(grossReceipts: number, expenses: number): NonNullable<ReturnInput["property"]> {
  return {
    grossReceipts,
    expenses,
    overseasProperty: false,
    nonUKResidentLandlord: false,
    furnishedHolidayLetting: false,
    borrowingInterest: false,
  };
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
    input.eligibility!.accountsStandard = "frs-102";
    input.eligibility!.activityPath = "multiple-uk-trades";
    input.taxPath!.chargeableGains = true;
    expect(validate(input).filter(({ severity }) => severity === "error").map(({ code }) => code))
      .toEqual(expect.arrayContaining([
        "scope.accounts.standard.frs-102",
        "scope.activity.multiple-uk-trades",
        "scope.tax.chargeable-gains",
      ]));
  });

  it("does not require the private-company form for an unsupported non-company", () => {
    const input = supportedReturnInput();
    input.eligibility!.legalEntity = "partnership";
    delete (input.company as any).legalForm;
    const codes = validate(input).filter(({ severity }) => severity === "error").map(({ code }) => code);
    expect(codes).toContain("scope.entity.partnership");
    expect(codes).not.toContain("scope.unanswered.company.legalForm");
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
    for (const missing of ["eligibility", "taxPath", "legalForm"] as const) {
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
      laterSection458Relief: false,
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
