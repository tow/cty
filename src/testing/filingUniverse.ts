/**
 * The filing corpus has one test universe with two layers:
 *
 * 1. A finite structural universe.  Every legal combination below is
 *    enumerable and has one canonical ReturnInput witness.
 * 2. Concrete value profiles over a structural case.  These vary pence and
 *    other values without silently changing the requested structure.
 *
 * This deliberately models the CT600/GovTalk filing surface.  The contents
 * of the attached iXBRL documents have their own exhaustive emitter-owned
 * universe in ixbrlQualification.ts.
 *
 * Factors come in two kinds (filing-universe-methodology.md, plan 2.10).
 * The CORE factors are multiplied through each other because the emitter
 * makes elements depend on several of them at once (the trading-profit sign,
 * the rate band after donations, the per-return timings of a long period).
 * The SIDE SECTIONS — CT600A, CT600J and the repayment bank details — are
 * each a function of their own slice of the input: their builders in
 * ct600.ts take only that slice, and HMRC's rules relate them to the rest of
 * the return only by arithmetic on always-present totals and by dates
 * measured from the period end. Their states are therefore enumerated once
 * per position against fixed core baselines, not multiplied through.
 */

import type { ReturnInput } from "../model/types.ts";
import { compute, type Computation } from "../engine/compute.ts";
import { computeLongPeriod, isLongPeriod } from "../engine/longPeriod.ts";
import { validate } from "../engine/refusals.ts";
import { buildIRenvelope, type Attachments } from "../docs/ct600.ts";
import { filingPlan, placeholderAttachments } from "../docs/filingPlan.ts";
import { extractBoxes } from "../docs/boxes.ts";
import type { XmlElement } from "../xml/builder.ts";
import { answeredSupportedScope } from "./eligibility.ts";
import { approvedAfter } from "./return.ts";

export const PERIOD_STATES = [
  "short-one-fy",
  "short-two-fy",
  "ordinary-one-fy",
  "ordinary-two-fy",
  "long-one-one-fy",
  "long-two-one-fy",
  "long-two-two-fy",
] as const;
export type PeriodState = (typeof PERIOD_STATES)[number];

export const PROFIT_PATHS = [
  "nil",
  "loss-unclaimed",
  "loss-unclaimed-with-other-income",
  "loss-same-period",
  "loss-same-period-partial",
  "loss-carry-back",
  "loss-carry-back-no-current-profits",
  "loss-carry-back-prior-smaller",
  "loss-carry-back-prior-equal",
  "loss-carry-back-no-relief",
  "profit-trade-only",
  "profit-mixed-income",
  "profit-brought-forward-against-trade",
  "profit-brought-forward-against-other-income",
  "profit-brought-forward-against-trade-and-other-income",
] as const;
export type ProfitPath = (typeof PROFIT_PATHS)[number];

export const RATE_BANDS = ["none", "small", "marginal", "main"] as const;
export type RateBand = (typeof RATE_BANDS)[number];

export const TIMING_STATES = ["absent", "single", "first", "second", "both"] as const;
export type TimingState = (typeof TIMING_STATES)[number];

export const DONATION_RELIEF_STATES = ["absent", "partial", "exact"] as const;
export type DonationReliefState = (typeof DONATION_RELIEF_STATES)[number];

export const POOL_STATES = [
  "none",
  "wda",
  "wda-second",
  "balancing-single",
  "balancing-first",
  "balancing-second",
  "balancing-both",
  // The special rate pool (cars over 50g/km, D6; boxes 695/700). Its own
  // states sit in this factor rather than multiplying it: no HMRC rule reads
  // either pool's boxes, the two meet only as siblings in one sequence
  // (both-wda) and as one sum into the trading result, which the main
  // pool's states already carry through every other factor. Each return
  // sees each special-pool class — allowance, charge — in both positions of
  // a long period: special-wda writes a brought-forward pool down in both
  // returns, special-balancing has a disposal in each part, and both-wda
  // buys the car (in a long period's second part, so its first return has
  // the main pool alone).
  "special-wda",
  "special-balancing",
  "both-wda",
] as const;
export type PoolState = (typeof POOL_STATES)[number];

export const LOAN_STATES = [
  "absent",
  "earlier-only",
  "current-one",
  "current-many",
  "repaid-within-window",
  "repaid-outside-window",
  "released-within-window",
  "mixed-relief",
  "current-and-earlier",
  "repaid-within-window-full",
  "repaid-within-window-aggregated",
  "released-within-window-full",
  "mixed-relief-full",
  "released-within-window-many",
  "current-many-same-name",
] as const;
export type LoanState = (typeof LOAN_STATES)[number];

export const AVOIDANCE_SCHEME_STATES = ["absent", "one", "many", "maximum"] as const;
export type AvoidanceSchemeState = (typeof AVOIDANCE_SCHEME_STATES)[number];

export type AssociatedState = "zero" | "positive";
/**
 * Dormant (D15) is a CT600 factor: the return declares HMRC's "Company
 * dormant" reason for both attachments and carries no AttachedFiles. It is
 * legal only on the nil, zero-turnover, no-claims, no-loans structure.
 */
/**
 * An exempt CASC (D24) is the third: a nil CT600 with box 115, a CT600E
 * claiming exemption on everything, and HMRC's "Other - PDF attached with
 * explanation" in place of computations. Legal only on a period of at most
 * 12 months, with turnover (exempt, filed on the CT600E), and nothing only
 * a taxed company has.
 */
export const TRADE_STATES = ["trading", "dormant", "casc"] as const;
export type TradeState = (typeof TRADE_STATES)[number];
/**
 * Incidental UK property income (D5, plan 2.11): rent up to £5,200 with
 * expenses no greater than the rent, alongside the trade. A core factor: it
 * fills box 190 and moves the total profits, so it is coupled to the profit
 * path and the rate band. Legal only with a trade (turnover positive, not
 * dormant) and on a path that either taxes the extra profit within its
 * declared band or absorbs it with a claimed loss — nil and an unclaimed
 * loss would be taxed by it and so misdescribe their band.
 */
export const PROPERTY_STATES = ["none", "incidental"] as const;
export type PropertyState = (typeof PROPERTY_STATES)[number];
const PROPERTY_RECEIPTS = 1_000_00;
const PROPERTY_EXPENSES = 200_00;
const PROPERTY_PROFIT = PROPERTY_RECEIPTS - PROPERTY_EXPENSES;
export type LoansBeforeEndState = "no" | "yes";
export type TurnoverState = "zero" | "positive";
export type RepaymentBankState = "absent" | "present";

/** Every factor with its values, in signature order; the coupling analysis walks these. */
export const FACTOR_VALUES = {
  period: PERIOD_STATES,
  turnover: ["zero", "positive"],
  profitPath: PROFIT_PATHS,
  rateBand: RATE_BANDS,
  donationRelief: DONATION_RELIEF_STATES,
  donations: TIMING_STATES,
  pool: POOL_STATES,
  aia: TIMING_STATES,
  zeroEmissionCar: TIMING_STATES,
  loans: LOAN_STATES,
  loansBeforeEnd: ["no", "yes"],
  avoidanceSchemes: AVOIDANCE_SCHEME_STATES,
  repaymentBank: ["absent", "present"],
  associatedCompanies: ["zero", "positive"],
  trade: TRADE_STATES,
  property: PROPERTY_STATES,
} as const satisfies Record<keyof FilingStructuralSignature, readonly string[]>;

export interface FilingStructuralSignature {
  period: PeriodState;
  turnover: TurnoverState;
  profitPath: ProfitPath;
  rateBand: RateBand;
  donationRelief: DonationReliefState;
  donations: TimingState;
  pool: PoolState;
  aia: TimingState;
  zeroEmissionCar: TimingState;
  loans: LoanState;
  loansBeforeEnd: LoansBeforeEndState;
  avoidanceSchemes: AvoidanceSchemeState;
  repaymentBank: RepaymentBankState;
  associatedCompanies: AssociatedState;
  trade: TradeState;
  property: PropertyState;
}

export const PENCE_PROFILES = [0, 1, 49, 50, 51, 99] as const;
export type PenceProfile = (typeof PENCE_PROFILES)[number];

/**
 * Repeated CT600A rows are schema-unbounded. The structural quotient treats
 * zero, one, and two-or-more rows as the distinct cardinality classes. Two is
 * the canonical `many` witness: XSD applies the same row type independently;
 * Schematron totals are folds over all rows; and the emitter loops without an
 * index-dependent branch. Arithmetic across larger lists remains property-
 * tested in the valued layer.
 */
export const CT600A_ROW_MULTIPLICITY_EQUIVALENCE = {
  classes: ["zero", "one", "many"] as const,
  canonicalManyCount: 2,
  appliesTo: ["part-1-loans", "part-2-repayments", "part-2-releases"] as const,
};

/**
 * CT600J has a schema maximum of ten homogeneous rows and no row totals or
 * index-dependent business rules. We retain absence, one row, a canonical
 * repeated witness (two rows), and the ten-row boundary. Counts three to
 * nine are equivalent repetitions of the same XSD-tested row emitter; the
 * boundary is separately materialized and oracle-tested.
 */
/**
 * Which factors are side sections. That is the whole declaration; the rest
 * is derived and checked. On our side, each section's builder in ct600.ts
 * takes only its own slice of the input, so the type system forbids any
 * other factor moving an element in it. On HMRC's side, the report resolves
 * every business rule's XPaths and classifies each one that crosses a
 * section's boundary (the section's element set is itself derived from what
 * its states add over the baseline); a crossing that is a co-presence — not
 * arithmetic, not a date against the period, not an implication whose other
 * side is present in every submission — fails `sideSections.test.ts`, and
 * the factor goes back into the core loops.
 */
export const SIDE_SECTION_FACTORS = {
  loans: { factors: ["loans", "loansBeforeEnd"], builder: "buildCT600A(participatorLoans, computed.participatorLoans)" },
  avoidanceSchemes: { factors: ["avoidanceSchemes"], builder: "buildCT600J(avoidanceSchemes)" },
  repaymentBank: { factors: ["repaymentBank"], builder: "buildRepayment(repayment)" },
} as const satisfies Record<string, { factors: readonly (keyof FilingStructuralSignature)[]; builder: string }>;

/** A case is a side-section case when any side factor is off its absent state. */
export function sideSectionOf(signature: FilingStructuralSignature): keyof typeof SIDE_SECTION_FACTORS | undefined {
  if (signature.loans !== "absent") return "loans";
  if (signature.avoidanceSchemes !== "absent") return "avoidanceSchemes";
  if (signature.repaymentBank !== "absent") return "repaymentBank";
  return undefined;
}

/**
 * The core baselines each side-section state is placed against: a nil
 * return and a taxed one, so the tax-total sums (510, 525) are exercised
 * with box 475 both zero and positive.
 */
export const SIDE_SECTION_BASELINES: readonly Omit<FilingStructuralSignature, "loans" | "loansBeforeEnd" | "avoidanceSchemes" | "repaymentBank">[] = [
  { period: "ordinary-one-fy", turnover: "positive", profitPath: "nil", rateBand: "none", donationRelief: "absent", donations: "absent", pool: "none", aia: "absent", zeroEmissionCar: "absent", associatedCompanies: "zero", trade: "trading", property: "none" },
  { period: "ordinary-one-fy", turnover: "positive", profitPath: "profit-trade-only", rateBand: "small", donationRelief: "absent", donations: "absent", pool: "none", aia: "absent", zeroEmissionCar: "absent", associatedCompanies: "zero", trade: "trading", property: "none" },
];

export const CT600J_ROW_MULTIPLICITY_EQUIVALENCE = {
  classes: ["zero", "one", "many", "maximum"] as const,
  canonicalManyCount: 2,
  equivalentCounts: [3, 4, 5, 6, 7, 8, 9] as const,
  maximumCount: 10,
  appliesTo: ["avoidance-scheme-reference-date-pairs"] as const,
};

/** Input categories that intentionally share one emitted structural cell. */
export const OBSERVATIONAL_EQUIVALENCES = {
  donationCategory: {
    canonical: "charitable",
    equivalents: ["grassroots-body", "grassroots-direct", "mixed"] as const,
    reason: "All categories feed the same donation totals and CT600 box paths; direct-payment cap relations are valued obligations.",
  },
  mainPoolSource: {
    canonical: "pool-state",
    equivalents: ["brought-forward-pool", "main-pool-car", "aia-excess"] as const,
    reason: "Once in the main pool, source does not alter emission; first/both timing gives WDA in both parts and second timing has its own wda-second state.",
  },
  disposalRelation: {
    canonical: "pool-outcome",
    equivalents: ["below-pool", "equal-pool", "above-pool"] as const,
    reason: "The relations map respectively to wda, none, and balancing pool output states; exact arithmetic is a valued obligation.",
  },
  specialPoolSource: {
    canonical: "special-pool-state",
    equivalents: ["brought-forward-special-pool", "car-over-50g-km"] as const,
    reason: "Once in the special rate pool, whether a car was bought this period or brought forward does not alter emission: neither has a box of its own, and both reach 695/700 only through the pool (D6). special-wda takes the brought-forward source and both-wda the car, in a long period's second part.",
  },
  poolPairing: {
    canonical: "pool-state",
    equivalents: ["main-pool-state-x-special-pool-state"] as const,
    reason: "No HMRC rule reads boxes 695, 700, 705 or 710; the pools meet as schema siblings (both-wda holds their order) and as one sum into the trading result, whose classes the main pool's states already carry through every factor.",
  },
} as const;

/**
 * Legal form changes the attached accounts, not the Corporation Tax
 * computation or CT600 tree. It is therefore qualified in the independent
 * iXBRL corpus and composed with representative filing cases instead of
 * multiplying every CT600 structural assignment by an outcome-identical
 * shares/guarantee factor.
 */
export const ATTACHMENT_COMPOSITION_EQUIVALENCES = {
  legalForm: {
    states: ["shares", "guarantee"] as const,
    affects: ["accounts legal-form context", "guarantee note", "equity presentation"] as const,
    invariant: ["tax computation", "CT600 IRenvelope"] as const,
    witnesses: ["ixbrl qualification corpus", "filingUniverse.test.ts composition invariant"] as const,
  },
  companyStatus: {
    states: ["ordinary", "cic"] as const,
    affects: ["accounts CIC legal-form context", "asset-lock presentation", "Companies House filing route"] as const,
    invariant: ["tax computation", "CT600 IRenvelope"] as const,
    witnesses: ["iXBRL qualification status/form cross", "filingUniverse.test.ts CIC composition invariant"] as const,
  },
} as const;

export type FilingAuditLayer = "accepted-structure" | "accepted-value" | "refusal";
export type FilingAuditDisposition = "covered" | "valid-v1-product-refusal" | "invalid-input-refusal";

export interface FilingAuditObligation {
  id: string;
  layer: FilingAuditLayer;
  disposition: FilingAuditDisposition;
  witness: string;
}

/**
 * The reviewed obligations HMRC does not state as a business rule and the
 * universe does not state as a factor value: value boundaries over concrete
 * amounts, refusals of invalid input, row quotients, and the attachment-side
 * compositions, each with the test that witnesses it. Everything HMRC does
 * state is held by the derived tests (schematronReachability,
 * ruleClassCoverage, ruleEnforcement); every factor value by the covering set.
 */
export const REVIEWED_OBLIGATIONS: readonly FilingAuditObligation[] = [
  { id: "ct600a.sub-pound-loan", layer: "refusal", disposition: "invalid-input-refusal", witness: "participatorLoans.test.ts: sub-pound rows" },
  { id: "ct600a.sub-pound-relief", layer: "refusal", disposition: "invalid-input-refusal", witness: "participatorLoans.test.ts: sub-pound rows" },
  { id: "capital.aia-below-cap", layer: "accepted-value", disposition: "covered", witness: "valueBoundaries.test.ts: aia-cap" },
  { id: "capital.aia-at-cap", layer: "accepted-value", disposition: "covered", witness: "valueBoundaries.test.ts: aia-cap" },
  { id: "capital.aia-above-cap-spill", layer: "accepted-value", disposition: "covered", witness: "valueBoundaries.test.ts: aia-cap" },
  { id: "capital.disposal-below-pool", layer: "accepted-value", disposition: "covered", witness: "valueBoundaries.test.ts: disposal-proceeds-against-pool" },
  { id: "capital.disposal-equals-pool", layer: "accepted-value", disposition: "covered", witness: "valueBoundaries.test.ts: disposal-proceeds-against-pool" },
  { id: "capital.disposal-exceeds-pool", layer: "accepted-value", disposition: "covered", witness: "valueBoundaries.test.ts: disposal-proceeds-against-pool" },
  { id: "donations.charitable", layer: "accepted-value", disposition: "covered", witness: "donation-category observational equivalence; valueBoundaries.test.ts: donations-exhaust-profits" },
  { id: "donations.grassroots-body", layer: "accepted-value", disposition: "covered", witness: "donation-category observational equivalence; valueBoundaries.test.ts: donations-exhaust-profits" },
  { id: "donations.direct-below-cap", layer: "accepted-value", disposition: "covered", witness: "valueBoundaries.test.ts: grassroots-direct-cap" },
  { id: "donations.direct-at-cap", layer: "accepted-value", disposition: "covered", witness: "valueBoundaries.test.ts: grassroots-direct-cap" },
  { id: "donations.direct-above-cap", layer: "accepted-value", disposition: "covered", witness: "valueBoundaries.test.ts: grassroots-direct-cap" },
  { id: "ct600a.unbounded-row-quotient", layer: "accepted-structure", disposition: "covered", witness: "CT600A_ROW_MULTIPLICITY_EQUIVALENCE" },
  { id: "ct600j.srn-and-prn-semantics", layer: "accepted-value", disposition: "covered", witness: "ct600j.test.ts plus current HMRC CT600J guidance" },
  { id: "ct600j.bounded-row-quotient", layer: "accepted-structure", disposition: "covered", witness: "CT600J_ROW_MULTIPLICITY_EQUIVALENCE" },
  { id: "ct600j.invalid-row-count-and-values", layer: "refusal", disposition: "invalid-input-refusal", witness: "ct600j.test.ts" },
  { id: "accounts.guarantee-legal-form", layer: "accepted-structure", disposition: "covered", witness: "iXBRL qualification legal-form contexts" },
  { id: "accounts.guarantee-equity-note", layer: "accepted-structure", disposition: "covered", witness: "ixbrl.test.ts and ATTACHMENT_COMPOSITION_EQUIVALENCES" },
  { id: "companies-house.guarantee-type", layer: "accepted-value", disposition: "covered", witness: "lookup.test.ts and webfiling.test.ts" },
  { id: "cic.tax-and-ct600-invariant", layer: "accepted-structure", disposition: "covered", witness: "filingUniverse.test.ts CIC composition invariant" },
  { id: "accounts.cic-status-and-form-cross", layer: "accepted-structure", disposition: "covered", witness: "iXBRL qualification corpus and Arelle" },
  { id: "cic.dividend-cap", layer: "accepted-value", disposition: "covered", witness: "refusals.test.ts: capped and exempt dividends" },
  { id: "companies-house.cic-subtype-and-filing-route", layer: "accepted-value", disposition: "covered", witness: "lookup.test.ts and webfiling.test.ts" },
  // The scope refusal and completeness classes are the validator's inventory
  // (scopeRefusalClasses.ts, set-equal to eligibility.test.ts' witnesses) and
  // deliberately not listed here: they change with the question surface, not
  // with the filing model, and this report changes only with the latter.
] as const;

export interface FilingValueProfile {
  /** Pence ending put on a neutral turnover/expense pair. */
  pence: PenceProfile;
  /** Interior whole-pound variation, applied neutrally to turnover and cost. */
  neutralDeltaPounds?: number;
  /** Exact last day of the part-2 s455 relief window, where applicable. */
  repaymentWindow?: "interior" | "last-day";
}

export interface FilingStructuralCase {
  id: string;
  signature: FilingStructuralSignature;
}

export interface ObservedFilingStructure {
  partCount: number;
  parts: {
    boxPaths: string[];
    boxValueClasses: string[];
    rateBands: string[];
  }[];
}

export type SubmissionRole = "ordinary" | "long-first" | "long-second";

export interface ObservedSubmissionStructure {
  role: SubmissionRole;
  /** The old mapped-box/sign/rate observer, retained as a diagnostic. */
  mappedBoxStructureKey: string;
  /** Complete CT600 IRenvelope topology with values reduced to reviewed classes. */
  submissionStructureKey: string;
  /**
   * Every element path this submission emits, relative to the IRenvelope
   * and without namespace prefixes. Every HMRC business rule is written
   * against an element path, so the union of these over the universe is
   * exactly the set of rules the product can ever fire (testing.md, rule
   * coverage).
   */
  elementPaths: string[];
}

export interface FilingObservation {
  packageStructure: ObservedFilingStructure;
  submissions: ObservedSubmissionStructure[];
}

const PROFITS_BEFORE_DONATIONS = new Set<ProfitPath>([
  "loss-unclaimed-with-other-income",
  "loss-same-period-partial",
  "profit-trade-only",
  "profit-mixed-income",
  "profit-brought-forward-against-trade",
  "profit-brought-forward-against-other-income",
  "profit-brought-forward-against-trade-and-other-income",
]);

function isLongPeriodState(period: PeriodState): boolean {
  return period.startsWith("long-");
}

function legalTiming(timing: TimingState, period: PeriodState, present: boolean): boolean {
  if (!present) return timing === "absent";
  return isLongPeriodState(period)
    ? timing === "first" || timing === "second" || timing === "both"
    : timing === "single";
}

export function isLegalStructuralSignature(s: FilingStructuralSignature): boolean {
  const profitsBeforeDonations = PROFITS_BEFORE_DONATIONS.has(s.profitPath);
  const donationsPresent = s.donationRelief !== "absent";
  if (donationsPresent !== (s.donations !== "absent")) return false;
  if (donationsPresent && !profitsBeforeDonations) return false;
  if (!legalTiming(s.donations, s.period, donationsPresent)) return false;

  // An exact donation exhausts the sole ordinary return, or both returns
  // when it is allocated to both parts of a long period.  Allocating it to
  // only one long-period part leaves the other part taxable.
  const donationsExhaustAllProfits = s.donationRelief === "exact"
    && (!isLongPeriodState(s.period) || s.donations === "both");
  const taxableProfit = profitsBeforeDonations && !donationsExhaustAllProfits;
  if (taxableProfit !== (s.rateBand !== "none")) return false;

  const aiaPresent = s.aia !== "absent";
  const zeroCarPresent = s.zeroEmissionCar !== "absent";
  if (!legalTiming(s.aia, s.period, aiaPresent)) return false;
  if (!legalTiming(s.zeroEmissionCar, s.period, zeroCarPresent)) return false;

  if (isLongPeriodState(s.period)) {
    if (
      s.profitPath.startsWith("loss-carry-back")
      || s.loans !== "absent"
      || s.loansBeforeEnd !== "no"
      || s.avoidanceSchemes !== "absent"
    ) return false;
    if (s.pool === "balancing-single") return false;
  } else if (
    s.pool === "wda-second"
    || s.pool === "balancing-first"
    || s.pool === "balancing-second"
    || s.pool === "balancing-both"
  ) {
    return false;
  }
  if (s.loans === "absent" && s.loansBeforeEnd !== "no") return false;
  if (s.trade === "dormant") {
    // Nothing to report: no turnover, result, relief, pool, loan, scheme or
    // repayment. Associated companies remain a company fact.
    if (
      s.turnover !== "zero" || s.profitPath !== "nil" || s.rateBand !== "none"
      || s.donationRelief !== "absent" || s.donations !== "absent"
      || s.pool !== "none" || s.aia !== "absent" || s.zeroEmissionCar !== "absent"
      || s.loans !== "absent" || s.loansBeforeEnd !== "no"
      || s.avoidanceSchemes !== "absent" || s.repaymentBank !== "absent" || s.property !== "none"
    ) return false;
  }
  if (s.trade === "casc") {
    if (
      isLongPeriodState(s.period) || s.turnover !== "positive" || s.profitPath !== "nil" || s.rateBand !== "none"
      || s.donationRelief !== "absent" || s.donations !== "absent"
      || s.pool !== "none" || s.aia !== "absent" || s.zeroEmissionCar !== "absent"
      || s.loans !== "absent" || s.loansBeforeEnd !== "no"
      || s.avoidanceSchemes !== "absent" || s.repaymentBank !== "absent" || s.property !== "none"
    ) return false;
  }
  if (s.property === "incidental") {
    // Alongside a trade (a property-only company is refused, D5), and never
    // taxed outside the declared band: nil and an unclaimed loss have no
    // claim to absorb the extra profit.
    if (s.turnover !== "positive" || s.trade !== "trading") return false;
    if (s.profitPath === "nil" || s.profitPath === "loss-unclaimed") return false;
  }
  if (s.turnover === "zero") {
    const lossPath = s.profitPath.startsWith("loss-");
    // A nil trading result with no turnover is reachable only when capital
    // allowances do not create a deduction: no pool, or a balancing charge,
    // with no AIA/FYA claim. Loss paths have enough costs to absorb every
    // currently modeled capital-allowance combination.
    const nilWithoutAllowance = s.profitPath === "nil"
      && s.aia === "absent"
      && s.zeroEmissionCar === "absent"
      && (s.pool === "none" || s.pool.startsWith("balancing-") || s.pool === "special-balancing");
    if (!lossPath && !nilWithoutAllowance) return false;
  }
  return true;
}

export function structuralCaseId(s: FilingStructuralSignature): string {
  return [
    s.period,
    `turnover-${s.turnover}`,
    s.profitPath,
    s.rateBand,
    `don-${s.donationRelief}-${s.donations}`,
    `pool-${s.pool}`,
    `aia-${s.aia}`,
    `zec-${s.zeroEmissionCar}`,
    `loans-${s.loans}`,
    `loans-before-end-${s.loansBeforeEnd}`,
    `ct600j-${s.avoidanceSchemes}`,
    `repayment-bank-${s.repaymentBank}`,
    `assoc-${s.associatedCompanies}`,
    // Trading and no property are the historical defaults; only the other states name themselves.
    ...(s.trade === "dormant" ? ["dormant"] : s.trade === "casc" ? ["casc"] : []),
    ...(s.property === "incidental" ? ["property"] : []),
  ].join("__");
}

const SIDE_ABSENT = { loans: "absent", loansBeforeEnd: "no", avoidanceSchemes: "absent", repaymentBank: "absent" } as const;

/**
 * Iterate the complete declared structural universe, with no sampling: the
 * core factors multiplied through (side sections absent), then each side-
 * section state once per position against each baseline.
 */
export function* iterateFilingStructuralUniverse(): Generator<FilingStructuralCase> {
  for (const period of PERIOD_STATES) {
    for (const turnover of ["zero", "positive"] as const) {
      for (const profitPath of PROFIT_PATHS) {
        for (const rateBand of RATE_BANDS) {
          for (const donationRelief of DONATION_RELIEF_STATES) {
            for (const donations of TIMING_STATES) {
              for (const pool of POOL_STATES) {
                for (const aia of TIMING_STATES) {
                  for (const zeroEmissionCar of TIMING_STATES) {
                    for (const associatedCompanies of ["zero", "positive"] as const) {
                      for (const trade of TRADE_STATES) {
                        for (const property of PROPERTY_STATES) {
                          const signature: FilingStructuralSignature = {
                            period, turnover, profitPath, rateBand, donationRelief, donations, pool, aia, zeroEmissionCar,
                            ...SIDE_ABSENT, associatedCompanies, trade, property,
                          };
                          if (isLegalStructuralSignature(signature)) {
                            yield { id: structuralCaseId(signature), signature };
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
  for (const baseline of SIDE_SECTION_BASELINES) {
    for (const loans of LOAN_STATES) {
      if (loans === "absent") continue;
      for (const loansBeforeEnd of ["no", "yes"] as const) {
        const signature: FilingStructuralSignature = { ...baseline, ...SIDE_ABSENT, loans, loansBeforeEnd };
        if (isLegalStructuralSignature(signature)) yield { id: structuralCaseId(signature), signature };
      }
    }
    for (const avoidanceSchemes of AVOIDANCE_SCHEME_STATES) {
      if (avoidanceSchemes === "absent") continue;
      const signature: FilingStructuralSignature = { ...baseline, ...SIDE_ABSENT, avoidanceSchemes };
      if (isLegalStructuralSignature(signature)) yield { id: structuralCaseId(signature), signature };
    }
    const signature: FilingStructuralSignature = { ...baseline, ...SIDE_ABSENT, repaymentBank: "present" };
    if (isLegalStructuralSignature(signature)) yield { id: structuralCaseId(signature), signature };
  }
}

/**
 * Materialize the complete declared universe as an array.
 *
 * Tests that need random access can use this compatibility helper. Corpus
 * analysis and oracle runners must use `iterateFilingStructuralUniverse()` so
 * hundreds of thousands of source records are not retained simultaneously.
 */
export function enumerateFilingStructuralUniverse(): FilingStructuralCase[] {
  return [...iterateFilingStructuralUniverse()];
}

function periodDates(period: PeriodState): { periodStart: string; periodEnd: string } {
  switch (period) {
    case "short-one-fy": return { periodStart: "2025-04-01", periodEnd: "2025-09-30" };
    case "short-two-fy": return { periodStart: "2024-10-01", periodEnd: "2025-04-30" };
    case "ordinary-one-fy": return { periodStart: "2024-04-01", periodEnd: "2025-03-31" };
    case "ordinary-two-fy": return { periodStart: "2024-07-01", periodEnd: "2025-06-30" };
    case "long-one-one-fy": return { periodStart: "2024-04-01", periodEnd: "2025-04-30" };
    case "long-two-one-fy": return { periodStart: "2024-01-01", periodEnd: "2025-03-31" };
    case "long-two-two-fy": return { periodStart: "2024-01-01", periodEnd: "2025-06-30" };
  }
}

const DAY_MS = 86_400_000;
const iso = (date: Date): string => date.toISOString().slice(0, 10);
const parseDate = (date: string): Date => new Date(`${date}T00:00:00Z`);

function addMonthsClamped(date: string, months: number): string {
  const source = parseDate(date);
  const targetMonth = source.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(source.getUTCFullYear(), targetMonth + 1, 0)).getUTCDate();
  return iso(new Date(Date.UTC(source.getUTCFullYear(), targetMonth, Math.min(source.getUTCDate(), lastDay))));
}

function dayAfter(date: string): string {
  return iso(new Date(parseDate(date).getTime() + DAY_MS));
}

function priorPeriod(periodStart: string): { priorPeriodStart: string; priorPeriodEnd: string } {
  const start = parseDate(periodStart);
  return {
    priorPeriodStart: iso(new Date(Date.UTC(start.getUTCFullYear() - 1, start.getUTCMonth(), start.getUTCDate()))),
    priorPeriodEnd: iso(new Date(start.getTime() - DAY_MS)),
  };
}

function splitAmount(total: number, timing: TimingState): number | undefined {
  if (timing === "single" || timing === "absent") return undefined;
  if (timing === "first") return 0;
  if (timing === "second") return total;
  return Math.floor(total / 2);
}

function annualFraction(period: PeriodState): number {
  const dates = periodDates(period);
  return ((parseDate(dates.periodEnd).getTime() - parseDate(dates.periodStart).getTime()) / DAY_MS + 1) / 365;
}

function targetTaxableProfit(s: FilingStructuralSignature): number {
  const divisor = s.associatedCompanies === "positive" ? 2 : 1;
  const fraction = annualFraction(s.period);
  const annual = s.rateBand === "marginal" ? 100_000_00 : s.rateBand === "main" ? 300_000_00 : 20_000_00;
  return Math.round((annual * fraction) / divisor / 100) * 100;
}

function baseInput(s: FilingStructuralSignature): ReturnInput {
  const dates = periodDates(s.period);
  const zero = { total: 0, disallowable: 0 };
  const cost = 400_000_00;
  const aiaTotal = s.aia === "absent" ? 0 : 8_000_00;
  const zeroCarTotal = s.zeroEmissionCar === "absent" ? 0 : 6_000_00;
  const balancing = s.pool.startsWith("balancing");
  const disposalTotal = balancing ? 5_000_00 : 0;
  const poolBf = s.pool === "wda" || s.pool === "both-wda" ? 10_000_00 : 0;
  // special-wda writes down a brought-forward pool; both-wda's special pool
  // is a car over 50g/km bought this period, in a long period in the second
  // part (the special pool's own wda-second: its first return has the main
  // pool alone).
  const specialPoolBf = s.pool === "special-wda" ? 8_000_00 : 0;
  const specialCarTotal = s.pool === "both-wda" ? 8_000_00 : 0;
  const specialDisposalTotal = s.pool === "special-balancing" ? 3_000_00 : 0;
  const specialPool = specialPoolBf > 0 || specialCarTotal > 0 || specialDisposalTotal > 0;
  const mainPoolCarTotal = s.pool === "wda-second" ? 10_000_00 : 0;
  const broughtInTotal = s.pool === "wda-second" ? 2_000_00 : 0;
  const aiaSecond = splitAmount(aiaTotal, s.aia);
  // special-wda's equipment includes fixtures (D6): their AIA moves from
  // box 705 to 695, and box 770 appears, where equipment was bought.
  const fixturesTotal = s.pool === "special-wda" ? Math.min(2_000_00, aiaTotal) : 0;
  const zeroCarSecond = splitAmount(zeroCarTotal, s.zeroEmissionCar);
  const disposalSecond = balancing && s.pool !== "balancing-single"
    ? splitAmount(disposalTotal, s.pool.replace("balancing-", "") as TimingState)
    : undefined;

  const input: ReturnInput = {
    schemaVersion: 1,
    ...answeredSupportedScope(),
    company: {
      status: "ordinary",
      legalForm: "shares",
      name: "Structural Corpus Ltd",
      registrationNumber: "12345678",
      utr: "1234567890",
      ...dates,
      associatedCompanies: s.associatedCompanies === "positive" ? 1 : 0,
      directorName: "Jane Doe",
      accountsApprovedOn: approvedAfter(dates.periodEnd),
      averageEmployees: 1,
      principalActivity: "Software development",
      ...(s.trade === "dormant" ? { dormant: true as const } : {}),
      ...(s.trade === "casc" ? { casc: true as const } : {}),
    },
    // Every CT600E box filled, so each element is emitted (D24).
    ...(s.trade === "casc"
      ? {
          casc: {
            income: { trading: 30_000_00, investment: 100_00, property: 2_000_00, giftAid: 500_00, otherSources: 5_000_00 },
            expenditure: { trading: 4_000_00, property: 300_00, generalAdmin: 3_000_00, other: 2_000_00 },
            assets: { tangibleDisposals: 1_000_00, tangibleAddedOrHeld: 2_000_00 },
            confirmedAllExempt: true as const,
          },
        }
      : {}),
    income: { turnover: 0, otherIncome: 0 },
    ...(s.property === "incidental"
      ? { property: { grossReceipts: PROPERTY_RECEIPTS, expenses: PROPERTY_EXPENSES, confirmedIncidental: true as const } }
      : {}),
    expenses: {
      costOfSales: { total: cost, disallowable: 0 },
      staffCosts: { ...zero },
      premisesCosts: { ...zero },
      repairsAndMaintenance: { ...zero },
      generalAdmin: { ...zero },
      motorAndTravel: { ...zero },
      advertising: { ...zero },
      legalAndProfessional: { ...zero },
      bankChargesAndInterest: { ...zero },
      depreciationAndDisposalLosses: 0,
      otherExpenses: { ...zero },
    },
    capitalAllowances: {
      mainPoolBroughtForward: poolBf,
      additionsQualifyingForAIA: aiaTotal,
      ...(aiaSecond !== undefined ? { additionsInSecondPeriod: aiaSecond } : {}),
      ...(specialPool
        ? {
            fixturesInAdditions: fixturesTotal,
            ...(isLongPeriodState(s.period) ? { fixturesInSecondPeriod: Math.min(fixturesTotal, aiaSecond ?? 0) } : {}),
          }
        : {}),
      zeroEmissionCarAdditions: zeroCarTotal,
      ...(zeroCarSecond !== undefined
        ? { zeroEmissionCarsInSecondPeriod: zeroCarSecond }
        : {}),
      // wda-second's £10,000 second-part main-pool addition is £8,000 of car
      // and £2,000 of equipment brought in (D28). Both join the main pool with
      // no AIA and fill the same boxes; keeping the sum at £10,000 keeps every
      // allowance, and so every box's sign, as the car alone gave. A larger
      // sum is not the same structure: the extra allowance turns the second
      // return's taxable profit and tax from positive to zero.
      carAdditionsToMainPool: mainPoolCarTotal - broughtInTotal,
      ...(s.pool === "wda-second"
        ? {
            carAdditionsToMainPoolInSecondPeriod: mainPoolCarTotal - broughtInTotal,
            equipmentBroughtIn: broughtInTotal,
            equipmentBroughtInSecondPeriod: broughtInTotal,
          }
        : {}),
      disposalProceeds: disposalTotal,
      ...(disposalSecond !== undefined
        ? { disposalsInSecondPeriod: disposalSecond }
        : {}),
      ...(specialPool
        ? {
            specialPoolBroughtForward: specialPoolBf,
            carAdditionsToSpecialPool: specialCarTotal,
            ...(isLongPeriodState(s.period) && specialCarTotal > 0
              ? { carAdditionsToSpecialPoolInSecondPeriod: specialCarTotal }
              : {}),
            specialPoolDisposalProceeds: specialDisposalTotal,
            // A disposal in each part of a long period: a charge in each return.
            ...(isLongPeriodState(s.period) && specialDisposalTotal > 0
              ? { specialPoolDisposalsInSecondPeriod: specialDisposalTotal / 2 }
              : {}),
          }
        : {}),
    },
    losses: { broughtForward: 0 },
    balanceSheet: {
      current: {
        fixedAssets: 10_000_00,
        debtors: 10_000_00,
        cashAtBankAndInHand: 100_000_00,
        creditorsDueWithinOneYear: 0,
        creditorsDueAfterOneYear: 0,
        calledUpShareCapital: 100,
        profitAndLossReserve: 119_999_00,
      },
    },
  };

  const donationRelief = s.donationRelief === "partial" ? 1_000_00 : 0;
  if (PROFITS_BEFORE_DONATIONS.has(s.profitPath)) {
    const target = targetTaxableProfit(s) + donationRelief;
    if (s.profitPath === "profit-mixed-income") {
      input.income.otherIncome = 1_000_00;
    } else if (s.profitPath === "profit-brought-forward-against-trade") {
      input.losses.broughtForward = 1_000_00;
    } else if (s.profitPath === "profit-brought-forward-against-other-income") {
      input.income.otherIncome = target + 1_000_00;
      input.losses.broughtForward = 1_000_00;
    } else if (s.profitPath === "profit-brought-forward-against-trade-and-other-income") {
      input.income.otherIncome = target + 1_000_00;
      input.losses.broughtForward = 3_000_00;
    } else if (s.profitPath === "loss-unclaimed-with-other-income") {
      input.income.otherIncome = target;
    } else if (s.profitPath === "loss-same-period-partial") {
      input.income.otherIncome = target + 20_000_00;
      input.losses.claimAgainstSamePeriod = true;
    }
  } else if (s.profitPath === "loss-same-period" || s.profitPath === "loss-carry-back") {
    input.income.otherIncome = 5_000_00;
    if (s.profitPath === "loss-same-period") input.losses.claimAgainstSamePeriod = true;
    if (s.profitPath === "loss-carry-back") {
      const prior = priorPeriod(input.company.periodStart);
      input.losses.carryBack = {
        ...prior,
        priorTaxableProfits: 30_000_00,
      };
    }
  } else if (s.profitPath.startsWith("loss-carry-back")) {
    const prior = priorPeriod(input.company.periodStart);
    const priorTaxableProfits = s.profitPath === "loss-carry-back-prior-smaller"
      ? 10_000_00
      : s.profitPath === "loss-carry-back-prior-equal"
        ? 20_000_00
        : s.profitPath === "loss-carry-back-no-relief"
          ? 0
          : 30_000_00;
    input.losses.carryBack = {
      ...prior,
      priorTaxableProfits,
    };
  }
  if (s.repaymentBank === "present") {
    input.repayment = {
      bankName: "Example Bank",
      sortCode: "123456",
      accountNumber: "12345678",
      accountName: "Structural Corpus Ltd",
    };
  }

  addLoans(input, s.loans, s.loansBeforeEnd);
  addAvoidanceSchemes(input, s.avoidanceSchemes);

  // Capital allowances do not depend on turnover.  Measure them once, then
  // choose turnover to place the trading result in the requested structural
  // class.  Long-period timing can make the two parts differ; the combined
  // observed structure records that rather than hiding it.
  const preliminary = computationFor(input);
  let desiredTradingResult: number;
  if (PROFITS_BEFORE_DONATIONS.has(s.profitPath)) {
    const target = targetTaxableProfit(s) + donationRelief;
    if (s.profitPath === "profit-brought-forward-against-trade-and-other-income") {
      desiredTradingResult = 2_000_00;
    } else if (s.profitPath === "profit-brought-forward-against-other-income") {
      desiredTradingResult = 0;
    } else if (s.profitPath === "loss-unclaimed-with-other-income") {
      desiredTradingResult = -20_000_00;
    } else if (s.profitPath === "loss-same-period-partial") {
      desiredTradingResult = -20_000_00;
    } else {
      // Property profit is taxed like other income, so the trade makes that much less.
      desiredTradingResult = target + input.losses.broughtForward - input.income.otherIncome
        - (s.property === "incidental" ? PROPERTY_PROFIT : 0);
    }
  } else if (s.profitPath === "nil") {
    desiredTradingResult = 0;
  } else {
    desiredTradingResult = -20_000_00;
  }
  if (s.turnover === "zero") {
    input.income.turnover = 0;
    input.expenses.costOfSales.total = -desiredTradingResult - preliminary.totalCapitalAllowances;
  } else {
    input.income.turnover = cost + preliminary.totalCapitalAllowances + desiredTradingResult;
  }
  applyDonations(input, s);
  finalizeBalanceSheet(input);
  return input;
}

function addAvoidanceSchemes(input: ReturnInput, state: AvoidanceSchemeState): void {
  const count = state === "one" ? 1 : state === "many" ? 2 : state === "maximum" ? 10 : 0;
  if (count === 0) return;
  input.avoidanceSchemes = Array.from({ length: count }, (_, index) => ({
    referenceNumber: String(index + 1).padStart(8, "0"),
    accountingPeriodEnd: input.company.periodEnd,
  }));
}

function applyDonations(input: ReturnInput, s: FilingStructuralSignature): void {
  if (s.donationRelief === "absent") return;
  // A donation is within the accounts' expenses (D30 as amended 2026-12-08),
  // under Other expenses here; a re-anchor first takes out the one it replaces.
  const don = input.donations;
  const previous = don ? don.charitable + don.grassrootsBody + don.grassrootsDirect : 0;

  let first = 0;
  let second = 0;
  if (s.donationRelief === "partial") {
    const total = 1_000_00;
    const secondShare = splitAmount(total, s.donations);
    second = secondShare ?? 0;
    first = total - second;
  } else if (isLongPeriodState(s.period)) {
    const parts = computeLongPeriod(input).parts;
    if (s.donations === "first" || s.donations === "both") {
      first = parts[0].computation.profitsBeforeDonations;
    }
    if (s.donations === "second" || s.donations === "both") {
      second = parts[1].computation.profitsBeforeDonations;
    }
  } else {
    first = compute(input).profitsBeforeDonations;
  }

  input.donations = {
    charitable: first + second,
    grassrootsBody: 0,
    grassrootsDirect: 0,
    ...(isLongPeriodState(s.period) ? { charitableInSecondPeriod: second } : {}),
  };
  input.expenses.otherExpenses.total += first + second - previous;
}

function addLoans(input: ReturnInput, state: LoanState, beforeEnd: LoansBeforeEndState): void {
  if (state === "absent") return;
  if (state === "earlier-only") {
    input.participatorLoans = {
      repaidBeforePeriodEnd: beforeEnd === "yes",
      confirmedNoPart3Claim: true,
      loans: [],
      repayments: [],
      outstandingFromEarlierPeriods: 2_000_00,
    };
    return;
  }
  const many = state === "current-many" || state === "mixed-relief" || state === "mixed-relief-full";
  const loans = many
    ? [{ name: "Jane Doe", amount: 10_000_00 }, { name: "John Doe", amount: 5_000_00 }]
    : state === "current-many-same-name"
      ? [{ name: "Jane Doe", amount: 10_000_00 }, { name: "Jane Doe", amount: 5_000_00 }]
    : [{ name: "Jane Doe", amount: 10_000_00 }];
  const repayments = [] as NonNullable<ReturnInput["participatorLoans"]>["repayments"];
  const inside = addMonthsClamped(input.company.periodEnd, 6);
  const releaseInside = addMonthsClamped(input.company.periodEnd, 5);
  const outside = dayAfter(addMonthsClamped(input.company.periodEnd, 9));
  if (state === "repaid-within-window" || state === "mixed-relief") {
    repayments.push({ name: "Jane Doe", amount: 2_000_00, date: inside });
  }
  if (state === "repaid-within-window-full") {
    repayments.push({ name: "Jane Doe", amount: 10_000_00, date: inside });
  }
  if (state === "repaid-within-window-aggregated") {
    repayments.push(
      { name: "Jane Doe", amount: 1_000_00, date: addMonthsClamped(input.company.periodEnd, 5) },
      { name: "Jane Doe", amount: 2_000_00, date: inside },
    );
  }
  if (state === "repaid-outside-window") {
    repayments.push({ name: "Jane Doe", amount: 2_000_00, date: outside });
  }
  if (state === "released-within-window" || state === "mixed-relief") {
    repayments.push({ name: many ? "John Doe" : "Jane Doe", amount: 1_000_00, date: releaseInside, releasedOrWrittenOff: true });
  }
  if (state === "released-within-window-full") {
    repayments.push({ name: "Jane Doe", amount: 10_000_00, date: releaseInside, releasedOrWrittenOff: true });
  }
  if (state === "mixed-relief-full") {
    repayments.push(
      { name: "Jane Doe", amount: 10_000_00, date: inside },
      { name: "John Doe", amount: 5_000_00, date: releaseInside, releasedOrWrittenOff: true },
    );
  }
  if (state === "released-within-window-many") {
    repayments.push(
      { name: "Jane Doe", amount: 1_000_00, date: addMonthsClamped(input.company.periodEnd, 4), releasedOrWrittenOff: true },
      { name: "Jane Doe", amount: 2_000_00, date: releaseInside, releasedOrWrittenOff: true },
    );
  }
  input.participatorLoans = {
    repaidBeforePeriodEnd: beforeEnd === "yes",
    confirmedNoPart3Claim: true,
    loans,
    repayments,
    ...(state === "current-and-earlier" ? { outstandingFromEarlierPeriods: 2_000_00 } : {}),
  };
}

function computationFor(input: ReturnInput): Computation {
  return isLongPeriod(input) ? computeLongPeriod(input).combined : compute(input);
}

/** Re-balance an input after its figures were moved: tax into creditors, the reserve to whatever balances. */
export function balanceInput(input: ReturnInput): void {
  finalizeBalanceSheet(input);
}

function finalizeBalanceSheet(input: ReturnInput): void {
  const comp = computationFor(input);
  const current = input.balanceSheet.current;
  const loans = comp.participatorLoans?.totalOutstanding ?? 0;
  current.debtors = Math.max(10_000_00, loans);
  current.creditorsDueWithinOneYear = comp.totalTaxPayable;
  const assets = (current.calledUpShareCapitalNotPaid ?? 0) + current.fixedAssets + current.debtors + current.cashAtBankAndInHand;
  const netAssets = assets - current.creditorsDueWithinOneYear - current.creditorsDueAfterOneYear;
  current.profitAndLossReserve = netAssets - current.calledUpShareCapital;
}

/** Materialize one exact concrete input for a structural signature. */
export function materializeFilingCase(
  structural: FilingStructuralCase | FilingStructuralSignature,
  profile: FilingValueProfile = { pence: 0 },
): ReturnInput {
  const signature = "signature" in structural ? structural.signature : structural;
  const input = baseInput(signature);
  const neutralDelta = (profile.neutralDeltaPounds ?? 0) * 100 + profile.pence;
  // A dormant company has no figures: a penny of turnover alongside the tick
  // is the contradiction D15 refuses. The profiles have nothing to move there
  // and leave it at zero.
  if (neutralDelta !== 0 && signature.trade !== "dormant") {
    // Equal movement on turnover and an allowable expense preserves every
    // computed profit/relief branch while exercising the requested pence.
    input.income.turnover += neutralDelta;
    input.expenses.costOfSales.total += neutralDelta;
  }
  // Long-period splitting rounds each apportioned flow independently. A
  // neutral whole-period pence movement can therefore move one penny between
  // the two CT accounting periods. Re-anchor an exact-donation witness after
  // that movement so it remains in the declared zero-after-donation cell.
  if (signature.donationRelief === "exact") applyDonations(input, signature);
  if (profile.repaymentWindow === "last-day" && input.participatorLoans) {
    const limit = addMonthsClamped(input.company.periodEnd, 9);
    for (const repayment of input.participatorLoans.repayments) {
      if (!repayment.releasedOrWrittenOff && signature.loans !== "repaid-outside-window") {
        repayment.date = limit;
      }
    }
  }
  finalizeBalanceSheet(input);
  const errors = validate(input).filter((finding) => finding.severity === "error");
  if (errors.length) {
    throw new Error(`${structuralCaseId(signature)} did not materialize: ${errors.map((error) => error.message).join(" ")}`);
  }
  return input;
}

/** The materialised input before validation, for diagnosing a case that will not materialize. */
export function materializeUnchecked(signature: FilingStructuralSignature): ReturnInput {
  return baseInput(signature);
}

/** Element paths under the IRenvelope, prefixes stripped, deduplicated. */
export function emittedElementPaths(envelope: XmlElement): string[] {
  const paths = new Set<string>();
  const strip = (name: string) => name.split(":").pop()!;
  const walk = (element: XmlElement, prefix: string) => {
    for (const child of element.children) {
      if (typeof child === "string") continue;
      const path = prefix ? `${prefix}/${strip(child.name)}` : strip(child.name);
      paths.add(path);
      walk(child, path);
    }
  };
  walk(envelope, "");
  return [...paths].sort();
}

function valueClass(value: string): string {
  const n = Number(value);
  if (!Number.isFinite(n) || value.trim() === "") {
    return value === "yes" || value === "no" ? `text:${value}` : "text";
  }
  return n < 0 ? "negative" : n === 0 ? "zero" : "positive";
}

/**
 * Normalize a complete emitted tree for structure-only comparison.
 *
 * Element order, names, attribute names and repeated-child cardinality remain.
 * Attribute values and exact leaf values do not: numeric leaves retain only
 * negative/zero/positive, yes/no remain distinct, and other text is one class.
 * Rate branches are recorded separately because 19% and 25% are both positive
 * lexical values but exercise different tax paths.
 */
function normalizedSubmissionTree(element: XmlElement): unknown[] {
  return [
    element.name,
    Object.keys(element.attrs).sort(),
    element.children.map((child) =>
      typeof child === "string" ? valueClass(child) : normalizedSubmissionTree(child)
    ),
  ];
}

/**
 * Rule-input class coverage (plan 2.10): the boxes each reachable HMRC
 * assert reads, and the tuple of sign classes a submission shows it. Shared
 * by the report (which counts over the universe and picks the covering set)
 * and the tests (which verify the covering set reaches every combination).
 */
export interface RuleInput {
  key: string;
  context: string;
  id: string;
  code: string | null;
  message: string;
  boxes: string[];
}

export function ruleInputs(
  index: { rules: { context: string; asserts: { id: string; code: string | null; message: string; references: string[] }[] }[] },
  emitted: ReadonlySet<string>,
): RuleInput[] {
  const inputs: RuleInput[] = [];
  for (const rule of index.rules) {
    if (!emitted.has(rule.context)) continue;
    rule.asserts.forEach((assert, i) => {
      const boxes = [...new Set([rule.context, ...assert.references])].filter((path) => emitted.has(path)).sort();
      inputs.push({ key: `${rule.context}#${i}`, context: rule.context, id: assert.id, code: assert.code, message: assert.message, boxes });
    });
  }
  return inputs;
}

/** Sign class per emitted path: mapped boxes carry negative/zero/positive/text classes, other elements are present. */
export function submissionClasses(submission: ObservedSubmissionStructure): Map<string, string> {
  const classes = new Map<string, string>();
  for (const path of submission.elementPaths) classes.set(path, "present");
  for (const c of (JSON.parse(submission.mappedBoxStructureKey) as { boxValueClasses: string[] }).boxValueClasses) {
    const at = c.lastIndexOf(":");
    classes.set(`CompanyTaxReturn/${c.slice(0, at)}`, c.slice(at + 1));
  }
  return classes;
}

/** "key=tuple" for every rule input, as one submission shows it. */
export function ruleInputTuples(submission: ObservedSubmissionStructure, inputs: readonly RuleInput[]): string[] {
  const classes = submissionClasses(submission);
  return inputs.map(({ key, boxes }) => `${key}=${boxes.map((b) => classes.get(b) ?? "absent").join("|")}`);
}

/** Placeholder documents: the observer records topology, never document bytes. */


export function observeFiling(input: ReturnInput): FilingObservation {
  const long = isLongPeriod(input);
  const submissions: ObservedSubmissionStructure[] = [];
  const parts = filingPlan(input).parts.map((part, index) => {
    const envelope = buildIRenvelope(
      part.input,
      part.computation,
      placeholderAttachments(part.attachments, "eA=="),
      undefined,
      part.options,
    );
    const boxes = extractBoxes(envelope);
    const observedPart = {
      boxPaths: [...new Set(boxes.map((box) => box.path))].sort(),
      boxValueClasses: boxes.map((box) => `${box.path}:${valueClass(box.value)}`).sort(),
      rateBands: part.computation.fyParts.map((fy) =>
        fy.marginalRelief > 0 ? "marginal" : fy.rateApplied === 0.19 ? "small" : "main"
      ),
    };
    submissions.push({
      role: long ? (index === 0 ? "long-first" : "long-second") : "ordinary",
      mappedBoxStructureKey: JSON.stringify(observedPart),
      submissionStructureKey: JSON.stringify({
        tree: normalizedSubmissionTree(envelope),
        rateBands: observedPart.rateBands,
      }),
      elementPaths: emittedElementPaths(envelope),
    });
    return observedPart;
  });
  return { packageStructure: { partCount: parts.length, parts }, submissions };
}

export function observeFilingStructure(input: ReturnInput): ObservedFilingStructure {
  return observeFiling(input).packageStructure;
}

export function observeSubmissionStructures(input: ReturnInput): ObservedSubmissionStructure[] {
  return observeFiling(input).submissions;
}

export function observedStructureKey(input: ReturnInput): string {
  return JSON.stringify(observeFilingStructure(input));
}

export interface FilingUniverseReport {
  modelStatus: "provisional" | "audited";
  sourceStateAssignmentCount: number;
  countProof: FilingUniverseCountProof;
  counts: Record<string, Record<string, number>>;
  boundaryProfilesPerStructure: number;
  exhaustiveStructuralCoverageTarget: "100%";
  rowMultiplicityEquivalences: {
    ct600a: typeof CT600A_ROW_MULTIPLICITY_EQUIVALENCE;
    ct600j: typeof CT600J_ROW_MULTIPLICITY_EQUIVALENCE;
  };
  attachmentCompositionEquivalences: typeof ATTACHMENT_COMPOSITION_EQUIVALENCES;
  observationalEquivalences: typeof OBSERVATIONAL_EQUIVALENCES;
  sideSectionFactors: typeof SIDE_SECTION_FACTORS;
}

export interface FilingUniverseCountProof {
  ordinary: {
    periodTopologies: number;
    positiveTurnoverCalculationStates: number;
    zeroTurnoverLossCalculationStates: number;
    capitalConfigurations: number;
    zeroTurnoverNilCapitalConfigurations: number;
    calculationCapitalTurnoverStates: number;
    associatedCompanyStates: number;
    /** The dormant nil return (D15): one per period topology and associated-company state. */
    dormantCases: number;
    /** The exempt CASC's nil return with its CT600E (D24): likewise one per period topology and associated-company state. */
    cascCases: number;
    /** Side sections once per position against each baseline (plan 2.10). */
    sideSections: { baselines: number; loanStates: number; avoidanceSchemeStates: number; repaymentBankStates: number; cases: number };
    structuralCases: number;
    documentsPerCase: 1;
    documents: number;
  };
  long: {
    periodTopologies: number;
    positiveTurnoverCalculationStates: number;
    zeroTurnoverLossCalculationStates: number;
    capitalConfigurations: number;
    zeroTurnoverNilCapitalConfigurations: number;
    calculationCapitalTurnoverStates: number;
    associatedCompanyStates: number;
    dormantCases: number;
    structuralCases: number;
    documentsPerCase: 2;
    documents: number;
  };
  structuralCases: number;
  documents: number;
}

/**
 * An independently reviewable product/sum derivation for the current model.
 *
 * This deliberately does not call the enumerator or its legality predicate.
 * It verifies the arithmetic of the declared factor model; it does not prove
 * that the declaration contains every emitter-reachable structural state.
 */
export function filingUniverseCountProof(): FilingUniverseCountProof {
  // Ordinary calculation states:
  //   8 paths with no profits before donations;
  //   7 profitable paths x ((absent/partial donation x 3 bands) + exact).
  // Property (plan 2.11) doubles every positive-turnover state except nil
  // and the unclaimed loss, which have no band or claim to take its profit.
  const ordinaryCalculationStatesWithoutProperty = 8 + (7 * ((2 * 3) + 1));
  const ordinaryCalculationStates = ordinaryCalculationStatesWithoutProperty + (ordinaryCalculationStatesWithoutProperty - 2);
  // Nine loss-path groups contribute 21 calculation states when turnover is
  // zero. Nil/zero-turnover adds two special capital configurations: no pool
  // or a balancing charge, in both cases without AIA or car FYA.
  const ordinaryZeroTurnoverLossStates = 21;
  // Pool: none, wda, balancing-single and the three special-rate-pool
  // states (D6); x AIA 2 x car FYA 2. The nil zero-turnover return takes no
  // pool or either pool's balancing charge: 3.
  const ordinaryCapitalConfigurations = 6 * 2 * 2;
  const ordinaryZeroTurnoverNilCapitalConfigurations = 3;
  const ordinaryCalculationCapitalTurnoverStates =
    (ordinaryCalculationStates * ordinaryCapitalConfigurations)
    + (ordinaryZeroTurnoverLossStates * ordinaryCapitalConfigurations)
    + ordinaryZeroTurnoverNilCapitalConfigurations;
  const ordinary = {
    periodTopologies: 4,
    positiveTurnoverCalculationStates: ordinaryCalculationStates,
    zeroTurnoverLossCalculationStates: ordinaryZeroTurnoverLossStates,
    capitalConfigurations: ordinaryCapitalConfigurations,
    zeroTurnoverNilCapitalConfigurations: ordinaryZeroTurnoverNilCapitalConfigurations,
    calculationCapitalTurnoverStates: ordinaryCalculationCapitalTurnoverStates,
    associatedCompanyStates: 2,
    dormantCases: 0,
    cascCases: 0,
    // Each of 14 present CT600A shapes with A5=no and A5=yes; three present
    // CT600J shapes; bank details present — against each baseline.
    sideSections: { baselines: SIDE_SECTION_BASELINES.length, loanStates: 14 * 2, avoidanceSchemeStates: 3, repaymentBankStates: 1, cases: 0 },
    structuralCases: 0,
    documentsPerCase: 1 as const,
    documents: 0,
  };
  // Dormant fixes every other factor to its empty state, leaving the period
  // topology and the associated-company count.
  ordinary.dormantCases = ordinary.periodTopologies * ordinary.associatedCompanyStates;
  // An exempt CASC (D24) likewise: a nil return with turnover, in an ordinary
  // period only (a long CASC period is refused).
  ordinary.cascCases = ordinary.periodTopologies * ordinary.associatedCompanyStates;
  ordinary.sideSections.cases = ordinary.sideSections.baselines
    * (ordinary.sideSections.loanStates + ordinary.sideSections.avoidanceSchemeStates + ordinary.sideSections.repaymentBankStates);
  ordinary.structuralCases = ordinary.periodTopologies
    * ordinary.calculationCapitalTurnoverStates
    * ordinary.associatedCompanyStates
    + ordinary.dormantCases
    + ordinary.cascCases
    + ordinary.sideSections.cases;
  ordinary.documents = ordinary.structuralCases * ordinary.documentsPerCase;

  // Long calculation states:
  //   3 paths with no profits before donations (carry-back is refused);
  //   7 profitable paths, each with 3 absent-donation bands, 3 timings x 3
  //   partial-donation bands, two single-part exact timings x 3 bands, and
  //   one exact-both state that exhausts both returns.
  // Property doubles all but nil and the unclaimed loss, as above.
  const longCalculationStatesWithoutProperty = 3 + (7 * (3 + (3 * 3) + (2 * 3) + 1));
  const longCalculationStates = longCalculationStatesWithoutProperty + (longCalculationStatesWithoutProperty - 2);
  // Four allowed loss-path groups contribute 40 calculation states at zero
  // turnover. Nil adds four pool shapes (none/three balancing timings), with
  // AIA and car FYA absent.
  const longZeroTurnoverLossStates = 40;
  // Pool: six main-pool timings and the three special-rate-pool states;
  // the nil return takes none, three balancing timings or the special
  // pool's charge: 5.
  const longCapitalConfigurations = 9 * 4 * 4;
  const longZeroTurnoverNilCapitalConfigurations = 5;
  const longCalculationCapitalTurnoverStates =
    (longCalculationStates * longCapitalConfigurations)
    + (longZeroTurnoverLossStates * longCapitalConfigurations)
    + longZeroTurnoverNilCapitalConfigurations;
  const long = {
    periodTopologies: 3,
    positiveTurnoverCalculationStates: longCalculationStates,
    zeroTurnoverLossCalculationStates: longZeroTurnoverLossStates,
    capitalConfigurations: longCapitalConfigurations,
    zeroTurnoverNilCapitalConfigurations: longZeroTurnoverNilCapitalConfigurations,
    calculationCapitalTurnoverStates: longCalculationCapitalTurnoverStates,
    associatedCompanyStates: 2,
    dormantCases: 0,
    structuralCases: 0,
    documentsPerCase: 2 as const,
    documents: 0,
  };
  // No side section is legal in a long period (loans and CT600J are refused
  // there; the bank details sit against the ordinary baselines).
  long.dormantCases = long.periodTopologies * long.associatedCompanyStates;
  long.structuralCases = long.periodTopologies
    * long.calculationCapitalTurnoverStates
    * long.associatedCompanyStates
    + long.dormantCases;
  long.documents = long.structuralCases * long.documentsPerCase;

  return {
    ordinary,
    long,
    structuralCases: ordinary.structuralCases + long.structuralCases,
    documents: ordinary.documents + long.documents,
  };
}

export function filingUniverseReport(
  cases: Iterable<FilingStructuralCase> = iterateFilingStructuralUniverse(),
): FilingUniverseReport {
  const dimensions: (keyof FilingStructuralSignature)[] = [
    "period", "turnover", "profitPath", "rateBand", "donationRelief", "donations", "pool", "aia",
    "zeroEmissionCar", "loans", "loansBeforeEnd", "avoidanceSchemes", "repaymentBank", "associatedCompanies", "trade", "property",
  ];
  const counts: Record<string, Record<string, number>> = {};
  for (const dimension of dimensions) counts[dimension] = {};
  let sourceStateAssignmentCount = 0;
  for (const record of cases) {
    sourceStateAssignmentCount++;
    for (const dimension of dimensions) {
      const value = record.signature[dimension];
      counts[dimension]![value] = (counts[dimension]![value] ?? 0) + 1;
    }
  }
  return {
    modelStatus: "audited",
    sourceStateAssignmentCount,
    countProof: filingUniverseCountProof(),
    counts,
    boundaryProfilesPerStructure: PENCE_PROFILES.length,
    exhaustiveStructuralCoverageTarget: "100%",
    rowMultiplicityEquivalences: {
      ct600a: CT600A_ROW_MULTIPLICITY_EQUIVALENCE,
      ct600j: CT600J_ROW_MULTIPLICITY_EQUIVALENCE,
    },
    attachmentCompositionEquivalences: ATTACHMENT_COMPOSITION_EQUIVALENCES,
    observationalEquivalences: OBSERVATIONAL_EQUIVALENCES,
    sideSectionFactors: SIDE_SECTION_FACTORS,
  };
}
