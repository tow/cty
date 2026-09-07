import type { ReturnInput } from "../model/types.ts";

export interface ScopeFinding {
  severity: "error" | "warning";
  field: string;
  message: string;
  /** Stable refusal-corpus identifier; absent for ordinary input errors. */
  code?: string;
}

const OTHER_SOFTWARE = "Use other Corporation Tax/accounts software or get professional advice.";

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

    if (e.accountsStandard === undefined) {
      findings.push(unanswered("eligibility.accountsStandard", "Choose the accounting standard used for these accounts."));
    } else if (e.accountsStandard !== "frs-105") {
      const descriptions = {
        "frs-102": "FRS 102 accounts",
        "charity-sorp": "charity/SORP accounts",
        other: "accounts under another standard",
      } as const;
      error(
        "eligibility.accountsStandard",
        `scope.accounts.standard.${e.accountsStandard}`,
        `${descriptions[e.accountsStandard]} are valid, but CTY prepares only FRS 105 micro-entity accounts. ${OTHER_SOFTWARE}`,
      );
    }
    if (e.entitledToMicroEntityAccounts === undefined) {
      findings.push(unanswered(
        "eligibility.entitledToMicroEntityAccounts",
        "Say whether the company is entitled to prepare Companies Act micro-entity accounts.",
      ));
    } else if (!e.entitledToMicroEntityAccounts) {
      error(
        "eligibility.entitledToMicroEntityAccounts",
        "scope.accounts.not-micro-eligible",
        `A company not entitled to the Companies Act micro-entity accounts regime is outside CTY's current FRS 105 accounts path. ${OTHER_SOFTWARE}`,
      );
    }
    if (e.accountsPath === undefined) {
      findings.push(unanswered("eligibility.accountsPath", "Choose the kind of accounts being prepared."));
    } else if (e.accountsPath !== "micro-entity") {
      const descriptions = {
        audited: "Audited accounts",
        "group-or-consolidated": "Group or consolidated accounts",
        dormant: "Dormant-company accounts",
        other: "This accounts path",
      } as const;
      error(
        "eligibility.accountsPath",
        `scope.accounts.path.${e.accountsPath}`,
        `${descriptions[e.accountsPath]} are outside CTY's current single-company FRS 105 micro-entity accounts path. ${OTHER_SOFTWARE}`,
      );
    }

    if (e.specialStatus === undefined) {
      findings.push(unanswered("eligibility.specialStatus", "Choose whether the organisation has a special status."));
    } else if (e.specialStatus === "casc" && e.cascIncorporated === undefined) {
      findings.push(unanswered(
        "eligibility.cascIncorporated",
        "Say whether the CASC is incorporated or unincorporated.",
      ));
    } else if (e.specialStatus !== "ordinary" && e.specialStatus !== "cic") {
      const descriptions = {
        "registered-charity": "A registered charity or charitable company",
        casc: "A Community Amateur Sports Club (CASC)",
        "members-club-or-voluntary-association": "A members' club or voluntary association",
        "mutual-concern": "An organisation with mutual-trading income",
        "other-special-status": "This specially taxed organisation",
      } as const;
      error(
        "eligibility.specialStatus",
        e.specialStatus === "casc"
          ? `scope.status.casc-${e.cascIncorporated ? "incorporated" : "unincorporated"}`
          : `scope.status.${e.specialStatus}`,
        e.specialStatus === "casc"
          ? `This is an ${e.cascIncorporated ? "incorporated" : "unincorporated"} Community Amateur Sports Club. Its exemptions can require CT600E and it does not use CTY's ordinary-company tax and accounts path. ${OTHER_SOFTWARE}`
          : `${descriptions[e.specialStatus]} can have a valid Corporation Tax position, but it does not use CTY's ordinary-company tax and accounts path. ${OTHER_SOFTWARE}`,
      );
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

  const expectedStatus = e?.specialStatus === "cic" ? "cic" : e?.specialStatus === "ordinary" ? "ordinary" : undefined;
  if (expectedStatus && input.company.status !== undefined && input.company.status !== expectedStatus) {
    error(
      "company.status",
      "scope.status.mismatch",
      "The saved company status does not match the eligibility answer. Re-select the status before continuing.",
    );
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
      ["requiresCT600E", "Say whether the return requires CT600E.", "scope.tax.ct600e", "CT600E is not one of the supplementary pages CTY prepares."],
      ["requiresOtherSupplementaryPages", "Say whether another supplementary page besides CT600A or CT600J is required.", "scope.tax.other-supplementary-pages", "CTY prepares CT600A and CT600J only; another supplementary page is outside its current scope."],
      ["specialRatePoolAssets", "Say whether the company has any special-rate-pool assets.", "scope.tax.special-rate-pool", "Special-rate-pool assets require a 6% pool calculation CTY does not provide."],
      ["carOverEmissionsBoundary", "Say whether the company bought a car over CTY's supported emissions boundary.", "scope.tax.car-over-emissions-boundary", "A car over CTY's supported emissions boundary belongs in the special rate pool, which CTY does not calculate."],
      ["disposedCarRequiringBalancingTreatment", "Say whether the company disposed of a car that needs unsupported balancing treatment.", "scope.tax.car-disposal-balancing-treatment", "This car disposal needs a separate disposal value and possible balancing charge that CTY does not calculate."],
    ];
    for (const [key, question, code, message] of questions) {
      if (tax[key] === undefined) findings.push(unanswered(`taxPath.${key}`, question));
      else if (tax[key]) error(`taxPath.${key}`, code, `${message} ${OTHER_SOFTWARE}`);
    }
  }

  const property = input.property;
  const hasProperty = !!property && (
    property.grossReceipts !== 0 || property.expenses !== 0 ||
    property.overseasProperty !== undefined || property.nonUKResidentLandlord !== undefined ||
    property.furnishedHolidayLetting !== undefined || property.borrowingInterest !== undefined
  );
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
  const isCic = (input.company.status ?? e?.specialStatus) === "cic";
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
