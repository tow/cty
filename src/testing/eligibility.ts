import type {
  CommunityInterestCompanyInput,
  CompanyIdentity,
  CompanyLegalForm,
  CompanyStatus,
  EligibilityDeclaration,
  TaxPathDeclaration,
  ReturnInput,
} from "../model/types.ts";

/** The register type strings the identity facts are derived from (D14). */
export const REGISTER_TYPE: Readonly<Record<CompanyLegalForm, string>> = {
  shares: "Private limited Company",
  guarantee: "Private company limited by guarantee without share capital",
};

/** The register's subtype string for a community interest company. */
export const REGISTER_CIC_SUBTYPE = "Community Interest Company";

/** What the register records for a private company of this form and status (D14). */
export function registerIdentity(legalForm: CompanyLegalForm = "shares", status: CompanyStatus = "ordinary"): CompanyIdentity {
  return {
    source: "register",
    registerNumber: "12345678",
    registerType: REGISTER_TYPE[legalForm],
    ...(status === "cic" ? { registerSubtype: REGISTER_CIC_SUBTYPE } : {}),
  };
}

/** Canonical answered declaration for supported test and corpus witnesses. */
export function supportedEligibility(legalForm: CompanyLegalForm = "shares", status: CompanyStatus = "ordinary"): EligibilityDeclaration {
  return {
    identity: registerIdentity(legalForm, status),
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

export function answeredSupportedScope(
  legalForm: CompanyLegalForm = "shares",
  status: CompanyStatus = "ordinary",
): Pick<ReturnInput, "eligibility" | "taxPath"> {
  return {
    eligibility: supportedEligibility(legalForm, status),
    taxPath: { ...SUPPORTED_TAX_PATH },
  };
}
