import type { ReturnInput } from "../model/types.ts";

export interface ScopeFinding {
  severity: "error" | "warning";
  field: string;
  message: string;
  /** Stable refusal-corpus identifier; absent for ordinary input errors. */
  code?: string;
}

import { OTHER_SOFTWARE } from "./exclusions.ts";

function unanswered(field: string, question: string, code = `scope.unanswered.${field}`): ScopeFinding {
  return {
    severity: "error",
    field,
    code,
    message: question,
  };
}

/**
 * The release-blocking positive scope gate. It is deliberately separate from
 * calculations: every caller of validate() gets the same answer, including a
 * caller that constructs ReturnInput JSON without going through the UI.
 */
/** The legal forms CTY refuses, as the owner reads them; the About lists the same. */
export const REFUSED_ENTITY_LABELS: Record<
  Exclude<NonNullable<NonNullable<ReturnInput["eligibility"]>["legalEntity"]>, "uk-private-company">,
  string
> = {
  "public-limited-company": "a public limited company (PLC)",
  "unlimited-company": "an unlimited company",
  "overseas-company": "a company registered outside the UK",
  "registered-society": "a registered society",
  partnership: "a partnership",
  llp: "a limited liability partnership (LLP)",
  "sole-trader": "a sole trader",
  "unincorporated-organisation": "an unincorporated organisation",
  other: "another legal form",
};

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
      "Enter the company registration number so CTY can read the company from Companies House, and answer the scope question, before preparing this return.",
    ));
  } else {
    if (e.legalEntity === undefined) {
      findings.push(unanswered("eligibility.legalEntity", "Tick to confirm this is a private limited company."));
    } else if (e.legalEntity !== "uk-private-company") {
      error(
        "eligibility.legalEntity",
        `scope.entity.${e.legalEntity}`,
        `This is ${REFUSED_ENTITY_LABELS[e.legalEntity]}, not a UK private company limited by shares or guarantee. It is a valid legal form, but outside CTY's current scope. ${OTHER_SOFTWARE}`,
      );
    }
  }

  // Everything below applies only to a UK private company. Any other entity
  // is already refused outright, so its answers could not change the outcome
  // and are neither required nor read.
  if (e && e.legalEntity === "uk-private-company") {
    if (input.company.status === undefined) {
      findings.push(unanswered("company.status", "Say whether the company is a community interest company (CIC)."));
    }

    // The one scope screen (D14): CTY names the situations it cannot prepare
    // a return for, and stores the owner's confirmation that none applies.
    if (e.confirmedNoSituations !== true) {
      findings.push(unanswered("eligibility.confirmedNoSituations", "Tick to confirm the company is none of these."));
    }

    // Confirmed at the point of filing (D14); CTY files original returns only.
    if (e.returnType !== "original") {
      findings.push(unanswered("eligibility.returnType", "Tick to confirm this is the first return filed for the period."));
    }
  }

  // The equipment and car exclusions are confirmed beside the figures that
  // reveal them (D14), and required only while such a figure is non-zero,
  // exactly when the form shows them.
  // An exempt CASC has neither on screen (D24): nothing of it is taxed.
  const casc = e?.legalEntity === "uk-private-company" && input.company.casc === true;
  const tax = input.taxPath;
  const ca = input.capitalAllowances;
  const carsBought = (ca.zeroEmissionCarAdditions !== undefined && ca.zeroEmissionCarAdditions !== 0)
    || (ca.carAdditionsToMainPool !== undefined && ca.carAdditionsToMainPool !== 0)
    || (ca.carAdditionsToSpecialPool !== undefined && ca.carAdditionsToSpecialPool !== 0);
  const specialPool = (ca.specialPoolBroughtForward ?? 0) !== 0 || (ca.specialPoolDisposalProceeds ?? 0) !== 0;
  const equipmentRevealed = carsBought || specialPool || ca.additionsQualifyingForAIA !== 0 || ca.disposalProceeds !== 0
    || ca.mainPoolBroughtForward !== 0 || input.balanceSheet.current.fixedAssets !== 0;
  if (!casc && equipmentRevealed && (tax === undefined || tax.confirmedNoExclusions !== true)) {
    findings.push(unanswered("taxPath.confirmedNoExclusions", "Tick to confirm that none of these applies to the company's equipment and cars."));
  }

  // The property exclusions are confirmed beside the property figures, and
  // required only while there are property figures.
  const property = input.property;
  const hasProperty = !!property && (property.grossReceipts !== 0 || property.expenses !== 0);
  if (!casc && hasProperty && property && property.confirmedIncidental !== true) {
    findings.push(unanswered("property.confirmedIncidental", "Tick to confirm that none of these applies to the property income."));
  }

  const isCic = input.company.status === "cic";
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
