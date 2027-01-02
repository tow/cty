/**
 * HMRC's guidance that CTY's text summarises (D36): where CTY guides how a
 * figure is classified, the owner can read the source. The Rust core holds
 * the same addresses and is what opens them (`open_guidance_page`); the
 * webview names a page, never an address. The address here is shown only
 * when the browser can't be opened. A page is added only once it has been
 * fetched and checked, and recorded in D36.
 */
export const GUIDANCE = {
  addCorporationTax: {
    link: "HMRC's steps for adding Corporation Tax",
    url: "https://www.gov.uk/limited-company-formation/add-corporation-tax-services-to-business-tax-account",
  },
  businessTaxAccount: {
    link: "Sign in to your HMRC business tax account",
    url: "https://www.gov.uk/guidance/sign-in-to-your-hmrc-business-tax-account",
  },
  costs: {
    link: "HMRC's guidance on what can be claimed",
    url: "https://www.gov.uk/hmrc-internal-manuals/business-income-manual/bim37000",
  },
  entertaining: {
    link: "HMRC's guidance on entertaining",
    url: "https://www.gov.uk/hmrc-internal-manuals/business-income-manual/bim45000",
  },
  equipment: {
    link: "HMRC's guidance on what counts as equipment",
    url: "https://www.gov.uk/capital-allowances/what-you-can-claim-on",
  },
  cars: {
    link: "HMRC's guidance on what counts as a car",
    url: "https://www.gov.uk/capital-allowances/business-cars",
  },
  loans: {
    link: "HMRC's guidance on loans to directors and shareholders",
    url: "https://www.gov.uk/hmrc-internal-manuals/company-taxation-manual/ctm61505",
  },
} as const;

export type GuidancePage = keyof typeof GUIDANCE;
