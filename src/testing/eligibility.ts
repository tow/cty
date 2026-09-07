import type {
  CommunityInterestCompanyInput,
  EligibilityDeclaration,
  TaxPathDeclaration,
  ReturnInput,
} from "../model/types.ts";

/** Canonical answered declarations for supported test and corpus witnesses. */
export const SUPPORTED_ELIGIBILITY: Readonly<EligibilityDeclaration> = {
  legalEntity: "uk-private-company",
  specialStatus: "ordinary",
  accountsStandard: "frs-105",
  entitledToMicroEntityAccounts: true,
  accountsPath: "micro-entity",
  activityPath: "one-uk-trade",
  returnType: "original",
};

export const SUPPORTED_TAX_PATH: Readonly<TaxPathDeclaration> = {
  chargeableGains: false,
  researchAndDevelopmentClaim: false,
  groupRelief: false,
  groupPaymentArrangement: false,
  requiresCT600E: false,
  requiresOtherSupplementaryPages: false,
  specialRatePoolAssets: false,
  carOverEmissionsBoundary: false,
  disposedCarRequiringBalancingTreatment: false,
};

export const SUPPORTED_CIC_DETAILS: Readonly<CommunityInterestCompanyInput> = {};

export function answeredSupportedScope(): Pick<ReturnInput, "eligibility" | "taxPath"> {
  return {
    eligibility: { ...SUPPORTED_ELIGIBILITY },
    taxPath: { ...SUPPORTED_TAX_PATH },
  };
}
