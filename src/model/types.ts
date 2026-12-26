/**
 * The canonical input model (plan §3.0). One versioned document drives the
 * guided form, the tax engine, both iXBRL templates, and the refusal logic.
 * It is also the on-disk save format (return.json).
 *
 * All monetary amounts are integer pence. Dates are ISO "YYYY-MM-DD" strings.
 */

/**
 * The save format's version. From 0.9.0 a format change bumps it and adds a
 * migration from the previous version (`migrate.ts`), with a save from the
 * release before it in `src/model/saves/`; no earlier version is dropped.
 */
export const SCHEMA_VERSION = 2;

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
 * Where the identity facts (legal entity, legal form, CIC status) came from
 * (D14). The Companies House register is authoritative when it can be read;
 * otherwise the same facts are answered. The facts themselves live in
 * `eligibility.legalEntity`, `company.legalForm` and `company.status`.
 */
export interface CompanyIdentity {
  /** "unavailable": the register was asked for this number and could not answer. */
  source: "register" | "answered" | "unavailable";
  /** The registration number the register facts were read for. */
  registerNumber?: string;
  /** The register's company type and subtype strings, as evidence. */
  registerType?: string;
  registerSubtype?: string;
  /**
   * The register's incorporation and latest accounts made-up-to dates, as
   * evidence for whether the accounts carry a prior-year column
   * (`registerPriorYear`). No accounts date beside an incorporation date
   * means the register listed no accounts yet.
   */
  registerIncorporated?: ISODate;
  registerLastAccountsMadeUpTo?: ISODate;
  /**
   * The register's description of those last accounts, from its filing
   * history, as evidence for whether the company was a micro-entity last
   * year (`registerLastAccountsMicro`, D35). Absent when the history could
   * not be read.
   */
  registerLastAccountsType?: string;
  /**
   * The accounts the filing history lists for earlier dates, with the
   * register's description of each. When the last accounts are this
   * period's own, filed before the tax return, last year's are among
   * these (D35).
   */
  registerEarlierAccounts?: { madeUpTo: ISODate; type: string }[];
}

/**
 * Release-blocking scope declaration (schema 11, D14). CTY states which
 * situations it cannot prepare a return for (src/engine/exclusions.ts) and
 * stores the owner's confirmation that none applies; it never asks which.
 * A confirmation is `true` or absent — absence blocks, and nothing else can
 * satisfy it. Legal form and CIC status live on `company`, their single
 * authority.
 */
export interface EligibilityDeclaration {
  identity?: CompanyIdentity;
  legalEntity?: EligibilityLegalEntity | undefined;
  /** None of SITUATION_EXCLUSIONS applies to the company. */
  confirmedNoSituations?: true;
  /** The first return filed for the period, confirmed at the point of filing. */
  returnType?: "original";
}

/**
 * Beside the equipment and car figures (D14): none of EQUIPMENT_EXCLUSIONS
 * applies. Required only while a figure has revealed the subject.
 */
export interface TaxPathDeclaration {
  confirmedNoExclusions?: true;
}

export interface CommunityInterestCompanyInput {
  /** Portion of dividends subject to the CIC aggregate dividend cap; share CICs only. */
  dividendsSubjectToCap?: Pence;
}

export interface CompanyInput {
  /** CIC status; asked on the eligibility step. Unanswered blocks a private company. */
  status?: CompanyStatus | undefined;
  /** CIC dividend classification. */
  cic?: CommunityInterestCompanyInput;
  /** Private-company ownership form; unanswered blocks preparation. */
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
  /**
   * The date the directors approved the accounts (D32), printed in the
   * approval statement and typed into Companies House. Asked on Company
   * details; absent in saves from before it was asked, and then asked again
   * before filing.
   */
  accountsApprovedOn?: ISODate;
  averageEmployees: number;
  /**
   * Free-text description of what the company does. HMRC's iXBRL mandatory
   * tags (bus:DescriptionPrincipalActivities) reject accounts without it.
   */
  principalActivity: string;
  /**
   * The company was dormant for Corporation Tax: no trade and no income of
   * any kind in the period (D15). Confirmed at review once every figure is
   * zero; the return then carries HMRC's "Company dormant" reason and no
   * accounts or computation are attached. Absent means the company traded.
   */
  dormant?: true;
  /**
   * Registered with HMRC as a Community Amateur Sports Club, claiming
   * exemption on all its income and gains (D24). The return carries a
   * CT600E built from `ReturnInput.casc`; nothing is taxed, so the
   * tax-only figures are not asked. Absent means it is not a CASC.
   */
  casc?: true;
}

/**
 * An expense category, CATO-style: the category total, and the part that is
 * disallowable for tax. The form no longer asks the part per row (the list
 * of costs that can't be claimed replaced it, D30 as amended 2026-12-07); a
 * save from before keeps it, and it is still added back.
 */
export interface ExpenseEntry {
  total: Pence;
  disallowable: Pence;
}

/**
 * Motor and travel, with the lease or hire payments within it for a car
 * emitting more than 50g/km of CO2 (D30): 15% of them is added back
 * (CTA 2009 s56; 110g/km for a hire begun before April 2021). Absent in saves from before it was asked: none.
 */
export interface MotorExpenseEntry extends ExpenseEntry {
  highEmissionCarHire?: Pence;
}

/**
 * How much of the expenses went on each cost that can't be claimed, asked
 * as a list under the grid (D30, amended 2026-12-07). Each is part of the
 * totals above and added back in full; the car hire, the seventh item, stays
 * on motor and travel; the donations are asked in the same list but kept
 * as DonationsInput. Absent in saves from before the list: none.
 */
export interface NotAllowableExpenses {
  /** Entertaining clients (CTA 2009 s1298). */
  entertaining?: Pence;
  finesAndPenalties?: Pence;
  /** Fees for buying a building or land: capital (CTA 2009 s53). */
  buildingOrLandFees?: Pence;
  /** Pay or bonuses unpaid nine months after the period end (CTA 2009 s1288). */
  unpaidPay?: Pence;
  /** Anything else that can't be claimed, such as a director's personal costs. */
  other?: Pence;
}

/** CATO's guided expense categories. */
export interface ExpensesInput {
  costOfSales: ExpenseEntry;
  staffCosts: ExpenseEntry;
  premisesCosts: ExpenseEntry;
  repairsAndMaintenance: ExpenseEntry;
  generalAdmin: ExpenseEntry;
  motorAndTravel: MotorExpenseEntry;
  advertising: ExpenseEntry;
  legalAndProfessional: ExpenseEntry;
  bankChargesAndInterest: ExpenseEntry;
  /** Disallowable by definition; added back in full. */
  depreciationAndDisposalLosses: Pence;
  otherExpenses: ExpenseEntry;
  notAllowable?: NotAllowableExpenses;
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
  /** None of PROPERTY_EXCLUSIONS applies; required while there are property figures (D14). */
  confirmedIncidental?: true;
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
  /**
   * Of the AIA additions, the special-rate expenditure: things built into a
   * building (integral features, s33A CAA 2001), thermal insulation, solar
   * panels, and long-life assets past the s99 de minimis (D6). The AIA goes
   * to it first; any excess over the cap joins the special rate pool.
   * Absent in saves before D6's fixtures amendment: 0.
   */
  fixturesInAdditions?: Pence;
  /** As additionsInSecondPeriod, for the fixtures within the additions. */
  fixturesInSecondPeriod?: Pence;
  /**
   * Equipment the company already owned, or a director brought in, at its
   * value when the business started using it (D28 as amended): the main
   * pool, with no AIA (CAA 2001 ss13, 14, 218, 265; s38B). Absent in saves
   * from before it was asked: none.
   */
  equipmentBroughtIn?: Pence;
  /** As additionsInSecondPeriod, for the equipment brought in. */
  equipmentBroughtInSecondPeriod?: Pence;
  // Cars are outside the AIA entirely (s38B CAA 2001); D6 has the reasoning.
  /** New, unused zero-emission cars: 100% FYA (s45DA CAA 2001), no pool entry. */
  zeroEmissionCarAdditions?: Pence;
  /** As additionsInSecondPeriod, for zero-emission car additions. */
  zeroEmissionCarsInSecondPeriod?: Pence;
  /** Cars for the main pool: 50g/km or less, or second-hand zero-emission. */
  carAdditionsToMainPool?: Pence;
  /** As additionsInSecondPeriod, for main-pool car additions. */
  carAdditionsToMainPoolInSecondPeriod?: Pence;
  /** Cars over 50g/km: the special rate pool, written down at 6% (s104A, s104D CAA 2001; D6). */
  carAdditionsToSpecialPool?: Pence;
  /** As additionsInSecondPeriod, for special-rate-pool car additions. */
  carAdditionsToSpecialPoolInSecondPeriod?: Pence;
  /** Proceeds of disposals of main-pool assets */
  disposalProceeds: Pence;
  /** As additionsInSecondPeriod, for disposal proceeds. */
  disposalsInSecondPeriod?: Pence;
  /** Special rate pool written-down value brought forward. Absent in saves before D6's amendment: 0. */
  specialPoolBroughtForward?: Pence;
  /** Proceeds of disposals of special-rate-pool assets: cars over 50g/km and fixtures. */
  specialPoolDisposalProceeds?: Pence;
  /** As additionsInSecondPeriod, for special-rate-pool disposal proceeds. */
  specialPoolDisposalsInSecondPeriod?: Pence;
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
 * Qualifying donations (Part 6 / Part 6A CTA 2010). Paid out of the company,
 * so they are within the expense totals above, like the other costs that
 * can't be claimed (D30 as amended 2026-12-08); never a trading deduction:
 * the engine adds them back, then deducts what qualifies from total profits
 * after loss relief (CT600 box 305). Relief cannot exceed the remaining
 * profits; the excess simply gets no relief.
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
  /** None of LOAN_EXCLUSIONS applies: no Part 3 (s458) claim, no loan made from 6 April 2026 (D14, D23). */
  confirmedNoPart3Claim?: true;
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

/**
 * The CT600E of an exempt CASC (D24): its income, expenditure and assets as
 * its accounts show them, by CT600E line. Pence, as everywhere; each box
 * is filed in whole pounds and the totals are the sums of the filed boxes.
 */
export interface CascInput {
  income: {
    /** E50: bar, catering, events, sponsorship and other trading */
    trading: Pence;
    /** E55: bank interest and other investment income */
    investment: Pence;
    /** E60: rent and other income from UK land and buildings */
    property: Pence;
    /** E65: Gift Aid claimed on donations */
    giftAid: Pence;
    /** E85: membership subscriptions, grants, donations and anything else */
    otherSources: Pence;
  };
  expenditure: {
    /** E95: the costs of the trading in E50 */
    trading: Pence;
    /** E100: the costs of the property income in E60 */
    property: Pence;
    /** E105: general administration and running costs */
    generalAdmin: Pence;
    /** E120: everything else, including the costs of the sport itself */
    other: Pence;
  };
  assets: {
    /** E130: what was received for tangible fixed assets sold in the period */
    tangibleDisposals: Pence;
    /**
     * E135, at the accounts figure: tangible fixed assets added in the
     * period for a period starting on or after 1 April 2026, held at its
     * end for an earlier one (HMRC changed the box's meaning then).
     */
    tangibleAddedOrHeld: Pence;
  };
  /** None of CASC_EXCLUSIONS applies: all income is exempt and applied to the club (D14, D24). */
  confirmedAllExempt?: true;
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
  /**
   * Stocks: goods, materials and work in progress held for sale at the
   * period end, at cost or less (FRS 105).
   */
  stocks: Pence;
  debtors: Pence;
  cashAtBankAndInHand: Pence;
  /**
   * Everything due within one year, this period's Corporation Tax included.
   * This year's is worked out once `otherCreditorsDueWithinOneYear` is there.
   */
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
   * What the company owes within one year besides this period's Corporation
   * Tax: the figure the owner types. CTY adds the tax and keeps the total in
   * `current.creditorsDueWithinOneYear`, which everything else reads. Absent
   * from a save whose owner typed the total, until the form separates it.
   */
  otherCreditorsDueWithinOneYear?: Pence;
  /**
   * Does the company hold UK residential property? Asked, not derived —
   * FRS 105 carries property at cost, so nothing here reveals an ATED
   * dwelling (D7). Drives a warning, never a figure.
   */
  ownsResidentialProperty?: boolean;
}

export interface ReturnInput {
  schemaVersion: typeof SCHEMA_VERSION;
  /** Absence blocks preparation until completed. */
  eligibility?: EligibilityDeclaration;
  /** Absent means nothing revealed a tax-path question yet. */
  taxPath?: TaxPathDeclaration;
  company: CompanyInput;
  income: IncomeInput;
  /** Absent = no property income. */
  property?: PropertyInput;
  expenses: ExpensesInput;
  capitalAllowances: CapitalAllowancesInput;
  losses: LossesInput;
  /** Absent = no donations. */
  donations?: DonationsInput;
  /** Absent = no loans to participators; presence means a CT600A is filed */
  participatorLoans?: ParticipatorLoansInput;
  /** The CT600E; present exactly when `company.casc` is (D24). */
  casc?: CascInput;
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
   * kept in sync by the UI.
   */
  dividendsPaid?: Pence;
  /**
   * Record of the HMRC filing (D21). Kept the moment HMRC accepts, so a
   * restart cannot lose it, or recorded by the owner for a return filed
   * before CTY kept one. Its presence locks the figures.
   */
  hmrcFiling?: {
    filedOn: ISODate;
    /** "hmrc": CTY received HMRC's acceptance; "owner": the owner's record, without HMRC's acknowledgment. */
    source: "hmrc" | "owner";
    /** HMRC's reference for each return filed (two for a long period). */
    references?: string[];
    /** The filing record's files as they were at acceptance: file name → content. */
    files?: Record<string, string>;
    /** The folder the return was last exported to. */
    exportedTo?: string;
  };
  /** Record of the Companies House accounts filing, once the user marks it done. */
  companiesHouse?: {
    accountsFiledOn: ISODate;
    method: string;
  };
}
