import type { ReturnInput } from "../model/types.ts";
import {
  writePath,
  type AnswerContract,
  type Effect,
  type Predicate,
  type QuestionContract,
} from "./questionChecks.ts";

/**
 * The reviewed product oracle for every question on the return-input steps
 * (plan-eligibility-semantics.md). One contract per question: where it
 * applies, whether it is required, and what each answer must do. Changing a
 * question, an answer, an applicability rule or a refusal code means changing
 * its contract in the same commit — the question-contract tests fail
 * otherwise.
 */

const always: Predicate = { always: true };
const privateCompany: Predicate = { eq: ["eligibility.legalEntity", "uk-private-company"] };
const notLong: Predicate = { not: { longPeriod: true } };
const loansInThisReturn: Predicate = { and: [{ present: "participatorLoans" }, notLong] };

function stored(key: string, ui: string | boolean, value: unknown, effects: Effect[], extra: Partial<AnswerContract> = {}): AnswerContract {
  return { ui, stored: { value }, write: (input) => writePath(input, key, value), effects, ...extra };
}

/** A required Yes/No whose "yes" names one refusal. */
function refusingYesNo(key: string, step: number, code: string, policy: string[], shownWhen: Predicate = always): QuestionContract {
  return {
    key,
    step,
    control: "select",
    shownWhen,
    required: true,
    answers: [stored(key, "no", false, ["accepted"]), stored(key, "yes", true, [{ refuses: code }])],
    policy,
  };
}

/** A section toggle: ticking it stores the section and opens it on screen. */
function sectionToggle(
  key: string,
  step: number,
  shownWhen: Predicate,
  open: (input: ReturnInput) => void,
  close: (input: ReturnInput) => void,
  effects: Effect[],
  policy: string[],
): QuestionContract {
  return {
    key,
    step,
    control: "checkbox",
    shownWhen,
    required: false,
    answers: [
      { ui: false, stored: { present: false }, write: close, effects: ["accepted"] },
      { ui: true, stored: { present: true }, write: open, effects: ["opens", ...effects] },
    ],
    policy,
  };
}

const ENTITY_REFUSALS = [
  "public-limited-company", "unlimited-company", "overseas-company", "registered-society",
  "partnership", "llp", "sole-trader", "unincorporated-organisation", "other",
] as const;

const ACTIVITY_REFUSALS = [
  "no-uk-trade", "multiple-uk-trades", "property-only", "investment-company",
  "commercial-property-management-company", "insurance-company", "credit-union",
  "other-specialist-regime",
] as const;

const ACCOUNTS_EXCLUSIONS = [
  ["not-entitled", "scope.accounts.not-micro-eligible"],
  ["frs-102", "scope.accounts.standard.frs-102"],
  ["charity-sorp", "scope.accounts.standard.charity-sorp"],
  ["audited", "scope.accounts.path.audited"],
  ["group-or-consolidated", "scope.accounts.path.group-or-consolidated"],
  ["dormant", "scope.accounts.path.dormant"],
  ["other", "scope.accounts.other"],
] as const;

function previousDay(iso: string): string {
  const time = Date.parse(`${iso}T00:00:00Z`);
  return Number.isFinite(time) ? new Date(time - 86_400_000).toISOString().slice(0, 10) : "";
}

export const QUESTION_CONTRACTS: readonly QuestionContract[] = [
  // ---- Step 0: eligibility and scope (D11, D12) ----
  {
    key: "eligibility.legalEntity",
    step: 0,
    control: "select",
    shownWhen: always,
    required: true,
    answers: [
      stored("eligibility.legalEntity", "uk-private-company", "uk-private-company", [
        "accepted",
        { reveals: ["company.legalForm", "company.status", "eligibility.specialTaxStatus", "eligibility.mutualTradingIncome", "eligibility.microEntityAccounts", "eligibility.activityPath", "eligibility.returnType"] },
      ]),
      ...ENTITY_REFUSALS.map((entity) => stored("eligibility.legalEntity", entity, entity, [{ refuses: `scope.entity.${entity}` }])),
    ],
    policy: ["D11", "D12"],
  },
  {
    key: "company.legalForm",
    step: 0,
    control: "select",
    shownWhen: privateCompany,
    required: true,
    clear: (input) => {
      delete input.company.legalForm;
      delete input.company.guaranteeAmountPerMember;
    },
    answers: [
      {
        ui: "shares",
        stored: { value: "shares" },
        write: (input) => {
          input.company.legalForm = "shares";
          delete input.company.guaranteeAmountPerMember;
        },
        effects: ["accepted", "output"],
      },
      {
        ui: "guarantee",
        stored: { value: "guarantee" },
        write: (input) => { input.company.legalForm = "guarantee"; },
        uiAlso: (input) => {
          input.company.guaranteeAmountPerMember ??= 0;
          for (const column of [input.balanceSheet.current, input.balanceSheet.prior]) {
            if (!column) continue;
            column.calledUpShareCapital = 0;
            column.calledUpShareCapitalNotPaid = 0;
          }
        },
        effects: ["accepted", "output"],
      },
    ],
    policy: ["D9"],
  },
  {
    key: "company.status",
    step: 0,
    control: "select",
    shownWhen: privateCompany,
    required: true,
    clear: (input) => {
      delete input.company.status;
      delete input.company.cic;
    },
    answers: [
      {
        ui: "no",
        stored: { value: "ordinary" },
        write: (input) => {
          input.company.status = "ordinary";
          delete input.company.cic;
        },
        effects: ["accepted", "output"],
      },
      {
        ui: "yes",
        stored: { value: "cic" },
        write: (input) => {
          input.company.status = "cic";
          input.company.cic ??= {};
        },
        effects: ["accepted", "output"],
      },
    ],
    policy: ["D10", "D12"],
  },
  {
    key: "eligibility.specialTaxStatus",
    step: 0,
    control: "select",
    shownWhen: privateCompany,
    required: true,
    answers: [
      stored("eligibility.specialTaxStatus", "none", "none", ["accepted"]),
      stored("eligibility.specialTaxStatus", "charity", "charity", [{ refuses: "scope.status.charity" }]),
      stored("eligibility.specialTaxStatus", "casc", "casc", [{ refuses: "scope.status.casc" }]),
      stored("eligibility.specialTaxStatus", "other", "other", [{ refuses: "scope.status.other-special-tax" }]),
    ],
    policy: ["D12"],
  },
  refusingYesNo("eligibility.mutualTradingIncome", 0, "scope.tax.mutual-trading", ["D12"], privateCompany),
  {
    key: "eligibility.microEntityAccounts",
    step: 0,
    control: "select",
    shownWhen: privateCompany,
    required: true,
    answers: [
      {
        ui: "yes",
        stored: { value: true },
        write: (input) => {
          input.eligibility!.microEntityAccounts = true;
          delete input.eligibility!.accountsExclusion;
        },
        effects: ["accepted"],
      },
      stored("eligibility.microEntityAccounts", "no", false, [{ reveals: ["eligibility.accountsExclusion"] }]),
    ],
    policy: ["D12"],
  },
  {
    key: "eligibility.accountsExclusion",
    step: 0,
    control: "select",
    shownWhen: { and: [privateCompany, { eq: ["eligibility.microEntityAccounts", false] }] },
    required: true,
    answers: ACCOUNTS_EXCLUSIONS.map(([exclusion, code]) =>
      stored("eligibility.accountsExclusion", exclusion, exclusion, [{ refuses: code }])),
    policy: ["D12"],
  },
  {
    key: "eligibility.activityPath",
    step: 0,
    control: "select",
    shownWhen: privateCompany,
    required: true,
    answers: [
      stored("eligibility.activityPath", "one-uk-trade", "one-uk-trade", ["accepted"]),
      ...ACTIVITY_REFUSALS.map((path) => stored("eligibility.activityPath", path, path, [{ refuses: `scope.activity.${path}` }])),
    ],
    policy: ["D11"],
  },
  {
    key: "eligibility.returnType",
    step: 0,
    control: "select",
    shownWhen: privateCompany,
    required: true,
    answers: [
      stored("eligibility.returnType", "original", "original", ["accepted"]),
      stored("eligibility.returnType", "amended", "amended", [{ refuses: "scope.return.amended" }]),
    ],
    policy: ["D11"],
  },

  // ---- Step 2: incidental property follow-ups (D5) ----
  ...([
    ["property.overseasProperty", "scope.property.overseas"],
    ["property.nonUKResidentLandlord", "scope.property.non-uk-resident-landlord"],
    ["property.furnishedHolidayLetting", "scope.property.furnished-holiday-letting"],
    ["property.borrowingInterest", "scope.property.borrowing-interest"],
  ] as const).map(([key, code]) =>
    refusingYesNo(key, 2, code, ["D5"], { or: [{ nonzero: "property.grossReceipts" }, { nonzero: "property.expenses" }] })),

  // ---- Step 3: other tax features, cars and capital allowances (D6, D11) ----
  refusingYesNo("taxPath.chargeableGains", 3, "scope.tax.chargeable-gains", ["D11"]),
  refusingYesNo("taxPath.researchAndDevelopmentClaim", 3, "scope.tax.r-and-d", ["D11"]),
  refusingYesNo("taxPath.groupRelief", 3, "scope.tax.group-relief", ["D11"]),
  refusingYesNo("taxPath.groupPaymentArrangement", 3, "scope.tax.group-payment", ["D11"]),
  refusingYesNo("taxPath.extraReturnPages", 3, "scope.tax.other-supplementary-pages", ["D12"]),
  refusingYesNo("taxPath.carOverEmissionsBoundary", 3, "scope.tax.car-over-emissions-boundary", ["D6", "D12"]),
  refusingYesNo("taxPath.disposedCarRequiringBalancingTreatment", 3, "scope.tax.car-disposal-balancing-treatment", ["D6", "D12"]),
  refusingYesNo("taxPath.specialRatePoolAssets", 3, "scope.tax.special-rate-pool", ["D6", "D11"]),

  // ---- Step 3: losses (D3) ----
  {
    key: "losses.claimAgainstSamePeriod",
    step: 3,
    control: "checkbox",
    // Offered when there is non-trading profit for the loss to use; an
    // existing claim (or a carry-back, which makes it) stays on screen.
    shownWhen: {
      or: [
        { and: [{ tradingLoss: true }, { nonTradingProfits: true }] },
        { eq: ["losses.claimAgainstSamePeriod", true] },
        { present: "losses.carryBack" },
      ],
    },
    required: false,
    answers: [
      {
        ui: false,
        stored: { value: false },
        // The Act requires the same-period claim before any carry-back.
        write: (input) => {
          input.losses.claimAgainstSamePeriod = false;
          delete input.losses.carryBack;
        },
        effects: ["accepted"],
      },
      stored("losses.claimAgainstSamePeriod", true, true, ["output"]),
    ],
    policy: ["D3"],
  },
  sectionToggle(
    "losses.carryBack",
    3,
    // An existing claim stays on screen, including in a long period where it is refused.
    {
      and: [
        { or: [{ tradingLoss: true }, { eq: ["losses.claimAgainstSamePeriod", true] }, { present: "losses.carryBack" }] },
        { or: [notLong, { present: "losses.carryBack" }] },
      ],
    },
    (input) => {
      input.losses.claimAgainstSamePeriod = true;
      input.losses.carryBack ??= {
        priorPeriodStart: "",
        priorPeriodEnd: previousDay(input.company.periodStart),
        priorTaxableProfits: 0,
      };
    },
    (input) => { delete input.losses.carryBack; },
    [{ when: { longPeriod: true }, then: [{ refuses: "scope.long-period.carry-back" }] }],
    ["D3"],
  ),
  sectionToggle(
    "repayment",
    3,
    always,
    (input) => { input.repayment ??= { bankName: "", sortCode: "", accountNumber: "", accountName: "" }; },
    (input) => { delete input.repayment; },
    [],
    ["D3"],
  ),

  // ---- Step 3: loans to participators, CT600A (D3) ----
  sectionToggle(
    "participatorLoans",
    3,
    always,
    (input) => { input.participatorLoans ??= { loans: [], repayments: [] }; },
    (input) => { delete input.participatorLoans; },
    [
      { when: notLong, then: [{ reveals: ["participatorLoans.laterSection458Relief", "participatorLoans.repaidBeforePeriodEnd"] }] },
      { when: { and: [{ longPeriod: true }, { present: "participatorLoans.loans" }] }, then: [{ refuses: "scope.long-period.ct600a" }] },
    ],
    ["D3"],
  ),
  refusingYesNo("participatorLoans.laterSection458Relief", 3, "scope.tax.ct600a-part-3", ["D3"], loansInThisReturn),
  {
    key: "participatorLoans.repaidBeforePeriodEnd",
    step: 3,
    control: "checkbox",
    shownWhen: loansInThisReturn,
    required: false,
    answers: [
      stored("participatorLoans.repaidBeforePeriodEnd", false, false, ["accepted"]),
      stored("participatorLoans.repaidBeforePeriodEnd", true, true, ["output"]),
    ],
    policy: ["D3"],
  },
  {
    key: "participatorLoans.repayments[].releasedOrWrittenOff",
    step: 3,
    control: "select",
    shownWhen: { and: [loansInThisReturn, { present: "participatorLoans.repayments" }] },
    required: false,
    answers: [
      stored("participatorLoans.repayments[].releasedOrWrittenOff", "repaid", false, ["accepted"]),
      stored("participatorLoans.repayments[].releasedOrWrittenOff", "written-off", true, ["output"]),
    ],
    policy: ["D3"],
  },

  // ---- Step 3: tax avoidance schemes, CT600J (D8) ----
  sectionToggle(
    "avoidanceSchemes",
    3,
    always,
    (input) => { input.avoidanceSchemes ??= [{ referenceNumber: "", accountingPeriodEnd: "" }]; },
    (input) => { delete input.avoidanceSchemes; },
    [{ when: { longPeriod: true }, then: [{ refuses: "scope.long-period.ct600j" }] }],
    ["D8"],
  ),

  // ---- Step 4: residential property and ATED (D7) ----
  {
    key: "balanceSheet.ownsResidentialProperty",
    step: 4,
    control: "checkbox",
    shownWhen: always,
    required: false,
    answers: [
      stored("balanceSheet.ownsResidentialProperty", false, false, ["accepted"]),
      stored("balanceSheet.ownsResidentialProperty", true, true, [{ warns: true }]),
    ],
    policy: ["D7"],
  },
];
