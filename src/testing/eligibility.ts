import type {
  CommunityInterestCompanyInput,
  CompanyLegalForm,
  EligibilityDeclaration,
  TaxPathDeclaration,
  ReturnInput,
} from "../model/types.ts";

/** The register type strings the identity facts are derived from (D14). */
export const REGISTER_TYPE: Readonly<Record<CompanyLegalForm, string>> = {
  shares: "Private limited Company",
  guarantee: "Private company limited by guarantee without share capital",
};

/** Canonical answered declaration for supported test and corpus witnesses. */
export function supportedEligibility(legalForm: CompanyLegalForm = "shares"): EligibilityDeclaration {
  return {
    identity: { source: "register", registerNumber: "12345678", registerType: REGISTER_TYPE[legalForm] },
    legalEntity: "uk-private-company",
    confirmedNoSituations: true,
    returnType: "original",
  };
}

/** The equipment confirmation given; harmless where no figure has revealed it. */
export const SUPPORTED_TAX_PATH: Readonly<TaxPathDeclaration> = {
  confirmedNoExclusions: true,
};

export const SUPPORTED_CIC_DETAILS: Readonly<CommunityInterestCompanyInput> = {};

export function answeredSupportedScope(legalForm: CompanyLegalForm = "shares"): Pick<ReturnInput, "eligibility" | "taxPath"> {
  return {
    eligibility: supportedEligibility(legalForm),
    taxPath: { ...SUPPORTED_TAX_PATH },
  };
}
