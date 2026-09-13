import type { ReturnInput } from "../model/types.ts";

export interface ScopeFinding {
  severity: "error" | "warning";
  field: string;
  message: string;
  /** Stable refusal-corpus identifier; absent for ordinary input errors. */
  code?: string;
}

const OTHER_SOFTWARE = "Use other Corporation Tax/accounts software or get professional advice.";

/**
 * Fields schema 10 removed (D12). A schema-10 document still carrying one is
 * refused rather than silently read. The locality audit exempts exactly these
 * paths from its ReturnInput type check.
 */
export const REMOVED_SCHEMA_9_FIELDS = [
  ["eligibility", "specialStatus"],
  ["eligibility", "cascIncorporated"],
  ["eligibility", "accountsStandard"],
  ["eligibility", "entitledToMicroEntityAccounts"],
  ["eligibility", "accountsPath"],
  ["taxPath", "requiresCT600E"],
  ["taxPath", "requiresOtherSupplementaryPages"],
  ["capitalAllowances", "boughtCarOverFiftyGrams"],
  ["capitalAllowances", "disposedOfRelievedZeroEmissionCar"],
] as const;

function unanswered(field: string, question: string): ScopeFinding {
  return {
    severity: "error",
    field,
    code: `scope.unanswered.${field}`,
    message: `${question} CTY does not treat a missing answer as confirmation that the company is in scope.`,
  };
}

/**
 * The release-blocking positive scope gate. It is deliberately separate from
 * calculations: every caller of validate() gets the same answer, including a
 * caller that constructs ReturnInput JSON without going through the UI.
 */
export function validateEligibility(input: ReturnInput): ScopeFinding[] {
  const findings: ScopeFinding[] = [];
  const error = (field: string, code: string, message: string) =>
    findings.push({ severity: "error", field, code, message });
  const warning = (field: string, code: string, message: string) =>
    findings.push({ severity: "warning", field, code, message });

  const e = input.eligibility;
  if (!e) {
    findings.push(unanswered(
      "eligibility",
      "Complete the eligibility and scope step before preparing this return.",
    ));
  } else {
    if (e.legalEntity === undefined) {
      findings.push(unanswered("eligibility.legalEntity", "Choose the organisation's legal entity."));
    } else if (e.legalEntity !== "uk-private-company") {
      const labels: Record<Exclude<typeof e.legalEntity, "uk-private-company">, string> = {
        "public-limited-company": "a public limited company (PLC)",
        "unlimited-company": "an unlimited company",
        "overseas-company": "an overseas company",
        "registered-society": "a registered society",
        partnership: "a partnership",
        llp: "a limited liability partnership (LLP)",
        "sole-trader": "a sole trader",
        "unincorporated-organisation": "an unincorporated organisation",
        other: "another legal form",
      };
      error(
        "eligibility.legalEntity",
        `scope.entity.${e.legalEntity}`,
        `This is ${labels[e.legalEntity]}, not a UK private company limited by shares or guarantee. It is a valid legal form, but outside CTY's current scope. ${OTHER_SOFTWARE}`,
      );
    }
  }

  // Every question below applies only to a UK private company. Any other
  // entity is already refused outright, so its answers could not change the
  // outcome and are neither required nor read.
  if (e && e.legalEntity === "uk-private-company") {
    if (input.company.status === undefined) {
      findings.push(unanswered("company.status", "Say whether the company is a community interest company (CIC)."));
    }

    if (e.specialTaxStatus === undefined) {
      findings.push(unanswered(
        "eligibility.specialTaxStatus",
        "Say whether the company is a charity, a Community Amateur Sports Club or taxed under other special rules.",
      ));
    } else if (e.specialTaxStatus === "charity") {
      error(
        "eligibility.specialTaxStatus",
        "scope.status.charity",
        `A charity or charitable company claims its exemptions on supplementary page CT600E and prepares charity accounts, neither of which CTY provides. ${OTHER_SOFTWARE}`,
      );
    } else if (e.specialTaxStatus === "casc") {
      error(
        "eligibility.specialTaxStatus",
        "scope.status.casc",
        `A Community Amateur Sports Club claims its exemptions on supplementary page CT600E, which CTY does not prepare. ${OTHER_SOFTWARE}`,
      );
    } else if (e.specialTaxStatus === "other") {
      error(
        "eligibility.specialTaxStatus",
        "scope.status.other-special-tax",
        `An organisation taxed under special rules does not use CTY's ordinary-company tax calculation. ${OTHER_SOFTWARE}`,
      );
    }

    if (e.mutualTradingIncome === undefined) {
      findings.push(unanswered(
        "eligibility.mutualTradingIncome",
        "Say whether any income comes from the company's own members trading with it as a group.",
      ));
    } else if (e.mutualTradingIncome) {
      error(
        "eligibility.mutualTradingIncome",
        "scope.tax.mutual-trading",
        `Surpluses from trading with the company's own members are generally not taxable under the mutual trading rules, and CTY cannot separate them from taxable income. ${OTHER_SOFTWARE}`,
      );
    }

    if (e.microEntityAccounts === undefined) {
      findings.push(unanswered(
        "eligibility.microEntityAccounts",
        "Say whether these are the company's own simple micro-entity accounts.",
      ));
    } else if (!e.microEntityAccounts) {
      if (e.accountsExclusion === undefined) {
        findings.push(unanswered(
          "eligibility.accountsExclusion",
          "Say which kind of accounts the company is preparing instead.",
        ));
      } else {
        const refusals = {
          "not-entitled": ["scope.accounts.not-micro-eligible", "A company that is not allowed to use the micro-entity rules is outside CTY's accounts path."],
          "frs-102": ["scope.accounts.standard.frs-102", "FRS 102 accounts are valid, but CTY prepares only FRS 105 micro-entity accounts."],
          "charity-sorp": ["scope.accounts.standard.charity-sorp", "Charity (SORP) accounts are valid, but CTY prepares only FRS 105 micro-entity accounts."],
          audited: ["scope.accounts.path.audited", "Audited accounts are outside CTY's unaudited micro-entity accounts path."],
          "group-or-consolidated": ["scope.accounts.path.group-or-consolidated", "Group or consolidated accounts are outside CTY's single-company accounts path."],
          dormant: ["scope.accounts.path.dormant", "Dormant-company accounts are outside CTY's trading micro-entity accounts path."],
          other: ["scope.accounts.other", "CTY prepares only a company's own unaudited micro-entity accounts."],
        } as const;
        const [code, message] = refusals[e.accountsExclusion];
        error("eligibility.accountsExclusion", code, `${message} ${OTHER_SOFTWARE}`);
      }
    }

    if (e.activityPath === undefined) {
      findings.push(unanswered("eligibility.activityPath", "Choose the company's main activity pattern."));
    } else if (e.activityPath !== "one-uk-trade") {
      const descriptions = {
        "no-uk-trade": "A company with no UK trade",
        "multiple-uk-trades": "A company with more than one UK trade",
        "property-only": "A company whose sole activity is a property business",
        "investment-company": "An investment company",
        "commercial-property-management-company": "A commercial property management company",
        "insurance-company": "An insurance company",
        "credit-union": "A credit union",
        "other-specialist-regime": "A company using another specialist activity or tax regime",
      } as const;
      error(
        "eligibility.activityPath",
        `scope.activity.${e.activityPath}`,
        `${descriptions[e.activityPath]} is outside CTY's current one-UK-trade calculation path. ${OTHER_SOFTWARE}`,
      );
    }

    if (e.returnType === undefined) {
      findings.push(unanswered("eligibility.returnType", "Choose whether this is an original or amended return."));
    } else if (e.returnType === "amended") {
      error(
        "eligibility.returnType",
        "scope.return.amended",
        `Amended returns are valid, but CTY currently prepares original returns only. Use HMRC's amendment route, other software or professional advice.`,
      );
    }
  }

  // A schema-10 document must not carry a field schema 10 removed (D12):
  // JSON cannot hold undefined, so presence is exactly "not undefined".
  const saved = input as unknown as Record<string, Record<string, unknown> | undefined>;
  for (const [group, key] of REMOVED_SCHEMA_9_FIELDS) {
    if (saved[group]?.[key] !== undefined) {
      error(
        `${group}.${key}`,
        "input.schema.removed-field",
        "This saved return contains an answer from an older version of CTY that no longer has the same meaning. Load it through CTY so it can be upgraded, then answer the eligibility questions again.",
      );
    }
  }

  const tax = input.taxPath;
  if (!tax) {
    findings.push(unanswered(
      "taxPath",
      "Answer the detailed tax-path questions before preparing this return.",
    ));
  } else {
    const questions: [keyof typeof tax, string, string, string][] = [
      ["chargeableGains", "Say whether the company has any chargeable gains.", "scope.tax.chargeable-gains", "Chargeable gains need a calculation CTY does not currently provide."],
      ["researchAndDevelopmentClaim", "Say whether the return includes an R&D claim.", "scope.tax.r-and-d", "Research and Development claims need tax calculations and disclosures CTY does not provide."],
      ["groupRelief", "Say whether the company claims or surrenders group relief.", "scope.tax.group-relief", "Group relief claims or surrenders are outside CTY's current calculation path."],
      ["groupPaymentArrangement", "Say whether a group payment arrangement applies.", "scope.tax.group-payment", "Group-payment arrangements are outside CTY's current payment and return path."],
      ["extraReturnPages", "Say whether HMRC or an adviser has said the return needs extra pages.", "scope.tax.other-supplementary-pages", "CTY prepares the main return with the loans-to-participators (CT600A) and tax-avoidance-scheme (CT600J) pages only; other extra pages are outside its current scope."],
      ["specialRatePoolAssets", "Say whether the company has any special-rate-pool assets.", "scope.tax.special-rate-pool", "Special-rate-pool assets require a 6% pool calculation CTY does not provide."],
      ["carOverEmissionsBoundary", "Say whether the company bought a car over CTY's supported emissions boundary.", "scope.tax.car-over-emissions-boundary", "A car emitting more than 50g/km of CO2 goes in the special rate pool at 6% a year, which CTY does not calculate."],
      ["disposedCarRequiringBalancingTreatment", "Say whether the company disposed of a car that needs unsupported balancing treatment.", "scope.tax.car-disposal-balancing-treatment", "Disposing of a zero-emission car that received the 100% first-year allowance creates a separate disposal value and may create a balancing charge, which CTY does not calculate."],
    ];
    for (const [key, question, code, message] of questions) {
      if (tax[key] === undefined) findings.push(unanswered(`taxPath.${key}`, question));
      else if (tax[key]) error(`taxPath.${key}`, code, `${message} ${OTHER_SOFTWARE}`);
    }
  }

  // The follow-ups apply only while there are property figures, exactly when
  // the form shows them; an answer left behind after zeroing them is ignored.
  const property = input.property;
  const hasProperty = !!property && (property.grossReceipts !== 0 || property.expenses !== 0);
  if (hasProperty && property) {
    const propertyQuestions: [keyof typeof property, string][] = [
      ["overseasProperty", "Say whether any property is outside the UK."],
      ["nonUKResidentLandlord", "Say whether the company is a non-UK-resident landlord."],
      ["furnishedHolidayLetting", "Say whether the figures include a furnished holiday letting."],
      ["borrowingInterest", "Say whether there is interest on borrowing for the property."],
    ];
    for (const [key, question] of propertyQuestions) {
      if (property[key] === undefined) findings.push(unanswered(`property.${key}`, question));
    }
  }

  const cic = input.company.cic;
  const isCic = input.company.status === "cic";
  if (isCic && cic?.hasExcludedActivities) {
    warning(
      "company.cic",
      "regulatory.cic-community-interest",
      "This answer from the older save concerns continued CIC regulatory status, not CTY's CT600 or FRS 105 accounts. Check the community-interest rules and CIC34 with the CIC Regulator; it does not by itself block the HMRC return.",
    );
  }
  if (
    isCic &&
    input.expenses.bankChargesAndInterest.total > 0
  ) {
    warning(
      "expenses.bankChargesAndInterest",
      "regulatory.cic-performance-interest",
      "If any of this interest is linked to the CIC's performance, address the regulatory cap and disclosure in the separate detailed CIC34. CTY records the accounts expense and its user-classified tax treatment, but does not prepare or validate CIC34.",
    );
  }

  return findings;
}
