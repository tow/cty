/**
 * Rule-input class coverage (plan 2.10, the coverage count): for every
 * reachable HMRC assert, the report records the combinations of sign classes
 * of the boxes it reads that our documents have shown it. An assert that has
 * only ever seen one combination is a rule our documents exercise one way;
 * each such assert is listed here with the reason, so a new one — a rule the
 * universe has stopped exercising, or a factor gap — fails
 * `ruleClassCoverage.test.ts` rather than passing quietly.
 */
export interface SingleStateReason {
  /** HMRC's error code for the assert. */
  code: string;
  reason: string;
}

const HEADER = "The IRheader keys are the same in every submission by construction (UTR key, always present).";
const DATES = "Dates are text to the observer; the rule compares them to each other or to today, which every valid period satisfies one way.";
const COMPANY_TYPE = "Conditioned on a company type CTY never files (unit trust, close investment-holding, in liquidation) or on box 4 = 0 with profits always positive where it applies.";
const NEVER_EMITTED = "Its other boxes (490–528: CFC, bank levy, restitution, coronavirus) are never emitted, so only the always-present context is ever seen.";

export const SINGLE_STATE_ASSERTS: readonly SingleStateReason[] = [
  { code: "5004", reason: HEADER },
  { code: "5005", reason: HEADER },
  { code: "9100", reason: HEADER },
  { code: "9101", reason: DATES },
  { code: "9103", reason: DATES },
  { code: "9105", reason: DATES },
  { code: "9106", reason: DATES },
  { code: "9195", reason: "Box 330 is the financial year of the period start; a year is text to the observer and always agrees." },
  { code: "9143", reason: COMPANY_TYPE },
  { code: "9147", reason: COMPANY_TYPE },
  { code: "9202", reason: COMPANY_TYPE },
  { code: "9203", reason: COMPANY_TYPE },
  { code: "9140", reason: "Box F45 (ring fence) is never emitted; only the always-present calculation is seen." },
  { code: "9351", reason: NEVER_EMITTED },
  { code: "9352", reason: NEVER_EMITTED },
  { code: "9366", reason: NEVER_EMITTED },
  { code: "9367", reason: NEVER_EMITTED },
  { code: "9383", reason: NEVER_EMITTED },
  { code: "9424", reason: NEVER_EMITTED },
];
