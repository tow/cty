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
const accountsExclusions = [
  ["not-entitled", "scope.accounts.not-micro-eligible"],
  ["frs-102", "scope.accounts.standard.frs-102"],
  ["charity-sorp", "scope.accounts.standard.charity-sorp"],
  ["audited", "scope.accounts.path.audited"],
  ["group-or-consolidated", "scope.accounts.path.group-or-consolidated"],
  ["dormant", "scope.accounts.path.dormant"],
  ["other", "scope.accounts.other"],
] as const;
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
  ...accountsExclusions.map(([exclusion, id]) => ({
    id,
    mutate: (input: ReturnInput) => {
      input.eligibility!.microEntityAccounts = false;
      input.eligibility!.accountsExclusion = exclusion;
    },
  })),
  {
    id: "scope.accounts.micro-size-limits",
    mutate: (input) => {
      input.income.turnover = 1_000_000_01;
      input.company.averageEmployees = 11;
    },
  },
  ...([
    ["scope.status.charity", "charity"],
    ["scope.status.casc", "casc"],
    ["scope.status.other-special-tax", "other"],
  ] as const).map(([id, status]) => ({
    id,
    mutate: (input: ReturnInput) => { input.eligibility!.specialTaxStatus = status; },
  })),
  {
    id: "scope.tax.mutual-trading",
    mutate: (input) => { input.eligibility!.mutualTradingIncome = true; },
  },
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
    ["scope.tax.other-supplementary-pages", "extraReturnPages"],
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
    "legalEntity", "specialTaxStatus", "mutualTradingIncome", "microEntityAccounts",
    "activityPath", "returnType",
  ] as const).map((key) => ({
    id: `scope.unanswered.eligibility.${key}`,
    mutate: (input: ReturnInput) => { delete (input.eligibility as any)[key]; },
  })),
  {
    id: "scope.unanswered.eligibility.accountsExclusion",
    mutate: (input) => { input.eligibility!.microEntityAccounts = false; },
  },
  {
    id: "scope.unanswered.company.legalForm",
    mutate: (input) => { delete (input.company as any).legalForm; },
  },
  {
    id: "scope.unanswered.company.status",
    mutate: (input) => { delete input.company.status; },
  },
  ...([
    "chargeableGains", "researchAndDevelopmentClaim", "groupRelief",
    "groupPaymentArrangement", "extraReturnPages",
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
  {
    id: "input.schema.removed-field",
    mutate: (input) => { (input.eligibility as any).accountsStandard = "frs-105"; },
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
    input.eligibility!.microEntityAccounts = false;
    input.eligibility!.accountsExclusion = "frs-102";
    input.eligibility!.activityPath = "multiple-uk-trades";
    input.taxPath!.chargeableGains = true;
    expect(validate(input).filter(({ severity }) => severity === "error").map(({ code }) => code))
      .toEqual(expect.arrayContaining([
        "scope.accounts.standard.frs-102",
        "scope.activity.multiple-uk-trades",
        "scope.tax.chargeable-gains",
      ]));
  });

  it("asks nothing further of an entity that is already refused", () => {
    const input = supportedReturnInput();
    input.eligibility = { legalEntity: "partnership" };
    delete (input.company as any).legalForm;
    delete input.company.status;
    const codes = validate(input).filter(({ severity }) => severity === "error").map(({ code }) => code);
    expect(codes).toContain("scope.entity.partnership");
    expect(codes.filter((code) => code?.startsWith("scope.unanswered.eligibility.") || code?.startsWith("scope.unanswered.company.")))
      .toEqual([]);
  });

  it("represents mutual-trading income independently of CIC status and legal form", () => {
    for (const status of ["ordinary", "cic"] as const) {
      for (const form of ["shares", "guarantee"] as const) {
        const input = supportedReturnInput(status, form);
        input.eligibility!.mutualTradingIncome = true;
        const codes = validate(input).filter(({ severity }) => severity === "error").map(({ code }) => code);
        expect(codes, `${status}/${form}`).toEqual(["scope.tax.mutual-trading"]);
      }
    }
  });

  it("derives CT600E from charity and CASC status instead of asking for the form", () => {
    for (const status of ["charity", "casc"] as const) {
      const input = supportedReturnInput();
      input.eligibility!.specialTaxStatus = status;
      expect(validate(input).find(({ field }) => field === "eligibility.specialTaxStatus")?.message).toContain("CT600E");
    }
    expect(Object.keys(supportedReturnInput().taxPath!)).not.toContain("requiresCT600E");
  });

  it("does not ask for an accounts reason when the accounts are supported", () => {
    const input = supportedReturnInput();
    input.eligibility!.accountsExclusion = "audited";
    expect(validate(input).some(({ field }) => field === "eligibility.accountsExclusion")).toBe(false);
  });

  it("refuses a schema-10 document that still carries a removed schema-9 field", () => {
    const cases: [string, (input: ReturnInput) => void][] = [
      ["eligibility.specialStatus", (i) => { (i.eligibility as any).specialStatus = "ordinary"; }],
      ["eligibility.cascIncorporated", (i) => { (i.eligibility as any).cascIncorporated = true; }],
      ["eligibility.accountsStandard", (i) => { (i.eligibility as any).accountsStandard = "frs-105"; }],
      ["eligibility.entitledToMicroEntityAccounts", (i) => { (i.eligibility as any).entitledToMicroEntityAccounts = true; }],
      ["eligibility.accountsPath", (i) => { (i.eligibility as any).accountsPath = "micro-entity"; }],
      ["taxPath.requiresCT600E", (i) => { (i.taxPath as any).requiresCT600E = false; }],
      ["taxPath.requiresOtherSupplementaryPages", (i) => { (i.taxPath as any).requiresOtherSupplementaryPages = false; }],
      ["capitalAllowances.boughtCarOverFiftyGrams", (i) => { (i.capitalAllowances as any).boughtCarOverFiftyGrams = true; }],
      ["capitalAllowances.disposedOfRelievedZeroEmissionCar", (i) => { (i.capitalAllowances as any).disposedOfRelievedZeroEmissionCar = false; }],
    ];
    for (const [field, mutate] of cases) {
      const input = supportedReturnInput();
      mutate(input);
      expect(validate(input).filter(({ code }) => code === "input.schema.removed-field").map((f) => f.field), field)
        .toEqual([field]);
    }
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
