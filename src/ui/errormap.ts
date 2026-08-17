/**
 * Rejection mapping (plan §3.8): HMRC error number + Location XPath → the
 * form step and field it concerns. Seeded from the v1.994 Schematron rules;
 * grows empirically from real rejections. Unmapped errors are shown verbatim
 * by the caller — never swallowed.
 */

export interface GovTalkErrorLike {
  number?: string;
  text?: string;
  location?: string | null;
}

export interface MappedError {
  /** Step index in the form */
  step: number;
  label: string;
}

const STEP_COMPANY = 0;
const STEP_INCOME = 1;
const STEP_ALLOWANCES = 2;
const STEP_BALANCE = 3;

/** Location-prefix rules, most specific first. */
const LOCATION_RULES: [string, MappedError][] = [
  ["/IRenvelope/CompanyTaxReturn/CompanyInformation", { step: STEP_COMPANY, label: "Company details" }],
  ["/IRenvelope/IRheader", { step: STEP_COMPANY, label: "Company details" }],
  ["/IRenvelope/CompanyTaxReturn/Turnover", { step: STEP_INCOME, label: "Income" }],
  ["/IRenvelope/CompanyTaxReturn/CompanyTaxCalculation/Income", { step: STEP_INCOME, label: "Income & expenses" }],
  ["/IRenvelope/CompanyTaxReturn/AllowancesAndCharges", { step: STEP_ALLOWANCES, label: "Capital allowances" }],
  ["/IRenvelope/CompanyTaxReturn/QualifyingExpenditure", { step: STEP_ALLOWANCES, label: "Capital allowances" }],
  ["/IRenvelope/CompanyTaxReturn/CompanyTaxCalculation", { step: STEP_INCOME, label: "Income & expenses" }],
];

export function mapErrorToField(err: GovTalkErrorLike): MappedError | null {
  const loc = err.location ?? "";
  for (const [prefix, mapped] of LOCATION_RULES) {
    if (loc.startsWith(prefix)) return mapped;
  }
  // Authentication problems point nowhere in the form.
  if (err.number === "1046") return null;
  return null;
}
