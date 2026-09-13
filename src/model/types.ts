/**
 * The canonical input model (plan §3.0). One versioned document drives the
 * guided form, the tax engine, both iXBRL templates, and the refusal logic.
 * It is also the on-disk save format (return.json).
 *
 * All monetary amounts are integer pence. Dates are ISO "YYYY-MM-DD" strings.
 */

export const SCHEMA_VERSION = 10;
/** Versions this build can load; absent groups get their empty defaults. */
export const READABLE_SCHEMA_VERSIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

export type Pence = number;
export type ISODate = string;
export type CompanyLegalForm = "shares" | "guarantee";
export type CompanyStatus = "ordinary" | "cic";

export type EligibilityLegalEntity =
  | "uk-private-company"
  | "public-limited-company"
  | "unlimited-company"
  | "overseas-company"
  | "registered-society"
  | "partnership"
  | "llp"
  | "sole-trader"
  | "unincorporated-organisation"
  | "other";

/**
 * A tax status that changes the whole Corporation Tax path (and, for charities
 * and CASCs, requires CT600E). Independent of CIC status and of mutual trading.
 */
export type SpecialTaxStatus = "none" | "charity" | "casc" | "other";
/** Why the accounts are not simple micro-entity accounts; names the refusal. */
export type AccountsExclusion =
  | "not-entitled"
  | "frs-102"
  | "charity-sorp"
  | "audited"
  | "group-or-consolidated"
  | "dormant"
  | "other";
export type ActivityPath =
  | "one-uk-trade"
  | "no-uk-trade"
  | "multiple-uk-trades"
  | "property-only"
  | "investment-company"
  | "commercial-property-management-company"
  | "insurance-company"
  | "credit-union"
  | "other-specialist-regime";

/**
 * Release-blocking scope declaration (schema 10, D12). Every property is
 * optional so an unanswered question has a distinct persisted state; the
 * validator rejects absence rather than treating it as the supported answer.
 * Legal form and CIC status live on `company`, their single authority. The
 * questions after `legalEntity` apply only to a UK private company: any other
 * entity is already refused outright.
 */
export interface EligibilityDeclaration {
  legalEntity?: EligibilityLegalEntity | undefined;
  specialTaxStatus?: SpecialTaxStatus | undefined;
  /** Income from members dealing with the company as a group (mutual trading). */
  mutualTradingIncome?: boolean | undefined;
  /** The company's own unaudited micro-entity (FRS 105) accounts. */
  microEntityAccounts?: boolean | undefined;
  /** Required only when microEntityAccounts is false. */
  accountsExclusion?: AccountsExclusion | undefined;
  activityPath?: ActivityPath | undefined;
  returnType?: "original" | "amended" | undefined;
}

/**
 * Explicit nearby tax-path questions. These sit beside the relevant inputs,
 * but are still part of the versioned return and the canonical scope gate.
 */
export interface TaxPathDeclaration {
  chargeableGains?: boolean | undefined;
  researchAndDevelopmentClaim?: boolean | undefined;
  groupRelief?: boolean | undefined;
  groupPaymentArrangement?: boolean | undefined;
  /**
   * Advisory catch-all: HMRC or an adviser says the return needs pages beyond
   * the CT600, CT600A and CT600J. CT600E is derived from specialTaxStatus.
   */
  extraReturnPages?: boolean | undefined;
  specialRatePoolAssets?: boolean | undefined;
  /** Sole authority for the over-50g/km car refusal (D6). */
  carOverEmissionsBoundary?: boolean | undefined;
  /** Sole authority for the relieved zero-emission car disposal refusal. */
  disposedCarRequiringBalancingTreatment?: boolean | undefined;
}

export interface CommunityInterestCompanyInput {
  /** @deprecated Schema 8's catch-all confirmation; schema 9 asks explicit questions. */
  ordinaryTradingActivitiesConfirmed?: boolean;
  /** @deprecated CIC regulatory fact retained only so schema-8 saves remain readable. */
  hasExcludedActivities?: boolean;
  /** @deprecated CIC34 regulatory fact retained only so schema-8 saves remain readable. */
  hasPerformanceRelatedInterest?: boolean;
  /** Portion of dividends subject to the CIC aggregate dividend cap; share CICs only. */
  dividendsSubjectToCap?: Pence;
}

export interface CompanyInput {
  /** CIC status; asked on the eligibility step. Unanswered blocks a private company. */
  status?: CompanyStatus | undefined;
  /** CIC dividend classification plus legacy schema-8 regulatory answers. */
  cic?: CommunityInterestCompanyInput;
  /** Private-company ownership form; unanswered is persisted and blocks schema 9. */
  legalForm?: CompanyLegalForm | undefined;
  /** Maximum amount each member guarantees on a winding-up; guarantee companies only. */
  guaranteeAmountPerMember?: Pence;
  name: string;
  /** Companies House registration number, e.g. "12345678" */
  registrationNumber: string;
  /** 10-digit Unique Taxpayer Reference */
  utr: string;
  periodStart: ISODate;
  /** Inclusive end date of the accounting period */
  periodEnd: ISODate;
  /** Companies associated with this one in the period (0 for none). */
  associatedCompanies: number;
  /** Director making the approval statement */
  directorName: string;
  averageEmployees: number;
  /**
   * Free-text description of what the company does. HMRC's iXBRL mandatory
   * tags (bus:DescriptionPrincipalActivities) reject accounts without it.
   */
  principalActivity: string;
}

/**
 * An expense category, CATO-style: the user gives the category total and the
 * portion that is disallowable for tax. The per-category split is what makes
 * the add-backs computable rather than a question the user can't answer.
 */
export interface ExpenseEntry {
  total: Pence;
  disallowable: Pence;
}

/** CATO's guided expense categories. */
export interface ExpensesInput {
  costOfSales: ExpenseEntry;
  staffCosts: ExpenseEntry;
  premisesCosts: ExpenseEntry;
  repairsAndMaintenance: ExpenseEntry;
  generalAdmin: ExpenseEntry;
  motorAndTravel: ExpenseEntry;
  advertising: ExpenseEntry;
  legalAndProfessional: ExpenseEntry;
  bankChargesAndInterest: ExpenseEntry;
  /** Disallowable by definition; added back in full. */
  depreciationAndDisposalLosses: Pence;
  otherExpenses: ExpenseEntry;
}

export interface IncomeInput {
  turnover: Pence;
  /**
   * Non-trading income, e.g. bank interest received. Taxed as a non-trading
   * loan-relationship credit, not trading income.
   */
  otherIncome: Pence;
}

/**
 * CATO's deliberately narrow incidental-property case. The monetary model is
 * only the two figures CATO asked for; the flags make the cases outside that
 * line explicit so the refusal layer can name them instead of guessing.
 */
export interface PropertyInput {
  /** Gross rent and other receipts from the property business. */
  grossReceipts: Pence;
  /** Property-business expenses, excluding interest on property borrowing. */
  expenses: Pence;
  /** Any receipt or expense relates to land or buildings outside the UK. */
  overseasProperty?: boolean | undefined;
  /** The company is not UK-resident for the property business. */
  nonUKResidentLandlord?: boolean | undefined;
  /** The figures include a furnished holiday letting for a pre-abolition period. */
  furnishedHolidayLetting?: boolean | undefined;
  /** Interest on borrowing used to buy or improve the let property. */
  borrowingInterest?: boolean | undefined;
}

export interface CapitalAllowancesInput {
  /** Main pool written-down value brought forward */
  mainPoolBroughtForward: Pence;
  /** Additions qualifying for AIA. Never cars — see the car fields below. */
  additionsQualifyingForAIA: Pence;
  /**
   * When a long first period of account is split into two CT accounting
   * periods: the part of the AIA additions incurred in the SECOND period
   * (capital allowances follow actual dates, not time apportionment).
   * Absent or 0 otherwise; never more than the additions total.
   */
  additionsInSecondPeriod?: Pence;
  // Cars are outside the AIA entirely (s38B CAA 2001); D6 has the reasoning.
  /** New, unused zero-emission cars: 100% FYA (s45DA CAA 2001), no pool entry. */
  zeroEmissionCarAdditions?: Pence;
  /** As additionsInSecondPeriod, for zero-emission car additions. */
  zeroEmissionCarsInSecondPeriod?: Pence;
  /** Cars for the main pool: 50g/km or less, or second-hand zero-emission. */
  carAdditionsToMainPool?: Pence;
  /** As additionsInSecondPeriod, for main-pool car additions. */
  carAdditionsToMainPoolInSecondPeriod?: Pence;
  // Over-50g/km cars and relieved zero-emission car disposals are answered
  // once, in taxPath; schema 10 removed the capital-allowance copies.
  /** Proceeds of disposals of main-pool assets */
  disposalProceeds: Pence;
  /** As additionsInSecondPeriod, for disposal proceeds. */
  disposalsInSecondPeriod?: Pence;
}

/**
 * Carry-back claim (s37(3)(b) CTA 2010): the remainder of this period's
 * trading loss, after the same-period set-off, carried back against the
 * profits of the immediately preceding accounting period. Relief under s37
 * is all-or-nothing per period — no partial amounts — so the engine claims
 * the maximum: min(remaining loss, the prior period's taxable profits).
 */
export interface LossCarryBackClaim {
  /** Start of the immediately preceding accounting period */
  priorPeriodStart: ISODate;
  /** End of that period; must be the day before this period starts */
  priorPeriodEnd: ISODate;
  /** That period's taxable total profits as filed (its CT600 box 315) */
  priorTaxableProfits: Pence;
}

export interface LossesInput {
  /** Trading losses brought forward from earlier periods */
  broughtForward: Pence;
  /**
   * s37(3)(a) CTA 2010: set this period's trading loss against this
   * period's other (non-trading) profits. Required before any carry-back.
   */
  claimAgainstSamePeriod?: boolean;
  /** s37(3)(b): carry the remainder back (implies the same-period claim). */
  carryBack?: LossCarryBackClaim;
}

/**
 * Qualifying donations (Part 6 / Part 6A CTA 2010). Paid out of the company
 * so they are an accounts expense (Other charges), never a trading
 * deduction: the engine adds them back, then deducts what qualifies from
 * total profits after loss relief (CT600 box 305). Relief cannot exceed the
 * remaining profits; the excess simply gets no relief.
 */
export interface DonationsInput {
  /** Gift Aid donations to charities and CASCs */
  charitable: Pence;
  /** Payments to a qualifying grassroots sport governing body (uncapped) */
  grassrootsBody: Pence;
  /** Direct grassroots sport payments — relief capped at £2,500 a year */
  grassrootsDirect: Pence;
  // Long first period of account: donations are relieved in the CT
  // accounting period they were PAID in (like capital allowances, not
  // time apportionment). Absent or 0 for a single-period return.
  charitableInSecondPeriod?: Pence;
  grassrootsBodyInSecondPeriod?: Pence;
  grassrootsDirectInSecondPeriod?: Pence;
}

/** One participator's loans made in the period, outstanding at its end. */
export interface ParticipatorLoan {
  /** Participator or associate name (HMRC requires 2–56 characters) */
  name: string;
  /** Loans made in the period, not repaid/released before the period end */
  amount: Pence;
}

/** A repayment, release or write-off AFTER the period end. */
export interface ParticipatorRepayment {
  /** Must match a loan's participator name */
  name: string;
  amount: Pence;
  /** true = released or written off; false/absent = repaid */
  releasedOrWrittenOff?: boolean;
  /** Date of the (last) repayment, release or write-off */
  date: ISODate;
}

/**
 * CT600A — loans to participators of a close company (s455 CTA 2010).
 * Tax at the dividend upper rate on loans outstanding at the period end;
 * relief now for amounts repaid within nine months and one day of it
 * (part 2). Amounts repaid later get relief by a separate claim once due
 * (s458) — CTY surfaces that rather than filing part 3.
 */
export interface ParticipatorLoansInput {
  /** CT600A box A5: some loans made in the period were repaid, released or written off before the period end */
  repaidBeforePeriodEnd?: boolean;
  loans: ParticipatorLoan[];
  repayments: ParticipatorRepayment[];
  /** Loans from EARLIER periods still outstanding at this period end (feeds box A75) */
  outstandingFromEarlierPeriods?: Pence;
  /** A current Part 3/s458 claim for a repayment belonging to an earlier return. */
  laterSection458Relief?: boolean | undefined;
}

/**
 * One CT600J reference row. HMRC uses the same eight-digit field for a
 * Scheme Reference Number (SRN) or a Promoter Reference Number (PRN).
 */
export interface AvoidanceSchemeInput {
  /** Eight digits, including any leading zeroes. */
  referenceNumber: string;
  /** Last day of the earliest accounting period in which the advantage is expected. */
  accountingPeriodEnd: ISODate;
}

/** Bank details for any repayment from HMRC (CT600 boxes 920–940). */
export interface RepaymentBankDetails {
  bankName: string;
  /** 6 digits */
  sortCode: string;
  /** 8 digits */
  accountNumber: string;
  accountName: string;
}

/** One balance-sheet column (FRS 105 micro-entity format). */
export interface BalanceSheetColumn {
  /**
   * Share capital called up but not yet paid over by the shareholders — an
   * asset of the company with its own statutory line. The classic £1 case:
   * one share issued at incorporation, never actually paid.
   */
  calledUpShareCapitalNotPaid?: Pence;
  fixedAssets: Pence;
  debtors: Pence;
  cashAtBankAndInHand: Pence;
  creditorsDueWithinOneYear: Pence;
  creditorsDueAfterOneYear: Pence;
  /** Zero for a company limited by guarantee, which has no share capital. */
  calledUpShareCapital: Pence;
  profitAndLossReserve: Pence;
}

export interface BalanceSheetInput {
  current: BalanceSheetColumn;
  /** Absent for a first accounting period. */
  prior?: BalanceSheetColumn;
  /**
   * Does the company hold UK residential property? Asked, not derived —
   * FRS 105 carries property at cost, so nothing here reveals an ATED
   * dwelling (D7). Drives a warning, never a figure.
   */
  ownsResidentialProperty?: boolean;
}

export interface ReturnInput {
  schemaVersion: typeof SCHEMA_VERSION;
  /** Absent on schema 1-8 saves; absence blocks preparation until completed. */
  eligibility?: EligibilityDeclaration;
  /** Absent on schema 1-8 saves; unanswered fields block preparation. */
  taxPath?: TaxPathDeclaration;
  company: CompanyInput;
  income: IncomeInput;
  /** Absent = no property income (schema versions 1–3 predate the group). */
  property?: PropertyInput;
  expenses: ExpensesInput;
  capitalAllowances: CapitalAllowancesInput;
  losses: LossesInput;
  /** Absent = no donations (schema v1 saves predate the group) */
  donations?: DonationsInput;
  /** Absent = no loans to participators; presence means a CT600A is filed */
  participatorLoans?: ParticipatorLoansInput;
  /** Absent = no CT600J; when present HMRC permits 1–10 SRN/PRN rows. */
  avoidanceSchemes?: AvoidanceSchemeInput[];
  /** Bank account for HMRC repayments; asked for when a carry-back is claimed */
  repayment?: RepaymentBankDetails;
  balanceSheet: BalanceSheetInput;
  /**
   * Amount distributed to owners in the period: dividends for a share
   * company, or any articles-permitted member distribution for a guarantee
   * company. The closing profit and loss reserve is DERIVED: opening reserve
   * + profit after tax − distributions; the stored profitAndLossReserve is
   * kept in sync by the UI. The historical field name preserves saved files.
   */
  dividendsPaid?: Pence;
  /** Record of the Companies House accounts filing, once the user marks it done. */
  companiesHouse?: {
    accountsFiledOn: ISODate;
    method: string;
  };
}
