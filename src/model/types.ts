/**
 * The canonical input model (plan §3.0). One versioned document drives the
 * guided form, the tax engine, both iXBRL templates, and the refusal logic.
 * It is also the on-disk save format (return.json).
 *
 * All monetary amounts are integer pence. Dates are ISO "YYYY-MM-DD" strings.
 */

export const SCHEMA_VERSION = 3;
/** Versions this build can load; absent groups get their empty defaults. */
export const READABLE_SCHEMA_VERSIONS = [1, 2, 3];

export type Pence = number;
export type ISODate = string;

export interface CompanyInput {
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

export interface CapitalAllowancesInput {
  /** Main pool written-down value brought forward */
  mainPoolBroughtForward: Pence;
  /**
   * Additions qualifying for Annual Investment Allowance. Cars are excluded
   * from the AIA by s38B CAA 2001 whatever their emissions, so they never
   * belong here — the car fields below are their only correct home.
   */
  additionsQualifyingForAIA: Pence;
  /**
   * When a long first period of account is split into two CT accounting
   * periods: the part of the AIA additions incurred in the SECOND period
   * (capital allowances follow actual dates, not time apportionment).
   * Absent or 0 otherwise; never more than the additions total.
   */
  additionsInSecondPeriod?: Pence;
  /**
   * Cars bought new and unused with zero CO2 emissions: a 100% first-year
   * allowance (s45DA CAA 2001), so the whole cost is relieved in the year
   * and nothing enters the main pool. The allowance runs out with
   * expenditure incurred after ZERO_EMISSION_CAR_FYA_LAST_DAY.
   */
  zeroEmissionCarAdditions?: Pence;
  /** As additionsInSecondPeriod, for zero-emission car additions. */
  zeroEmissionCarsInSecondPeriod?: Pence;
  /**
   * Cars that go into the main pool at the ordinary writing-down rate: CO2
   * emissions of 50g/km or less, and second-hand zero-emission cars (the
   * first-year allowance needs a car that is new and unused). No AIA.
   */
  carAdditionsToMainPool?: Pence;
  /** As additionsInSecondPeriod, for main-pool car additions. */
  carAdditionsToMainPoolInSecondPeriod?: Pence;
  /**
   * The company bought a car emitting more than 50g/km of CO2. Those go to
   * the special rate pool at 6%, which this tool does not model, so the
   * answer is a refusal rather than a wrong rate.
   */
  boughtCarOverFiftyGrams?: boolean;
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
  calledUpShareCapital: Pence;
  profitAndLossReserve: Pence;
}

export interface BalanceSheetInput {
  current: BalanceSheetColumn;
  /** Absent for a first accounting period. */
  prior?: BalanceSheetColumn;
  /**
   * Does the company hold UK residential property? Asked rather than
   * derived: the Annual Tax on Enveloped Dwellings attaches to a dwelling
   * worth over £500,000, and FRS 105 carries property at cost, so the
   * balance sheet cannot tell us. Drives a warning, never a figure.
   */
  ownsResidentialProperty?: boolean;
}

export interface ReturnInput {
  schemaVersion: typeof SCHEMA_VERSION;
  company: CompanyInput;
  income: IncomeInput;
  expenses: ExpensesInput;
  capitalAllowances: CapitalAllowancesInput;
  losses: LossesInput;
  /** Absent = no donations (schema v1 saves predate the group) */
  donations?: DonationsInput;
  /** Absent = no loans to participators; presence means a CT600A is filed */
  participatorLoans?: ParticipatorLoansInput;
  /** Bank account for HMRC repayments; asked for when a carry-back is claimed */
  repayment?: RepaymentBankDetails;
  balanceSheet: BalanceSheetInput;
  /**
   * Dividends paid in the period. The closing profit and loss reserve is
   * DERIVED: opening reserve + profit after tax − dividends; the stored
   * profitAndLossReserve is kept in sync by the UI.
   */
  dividendsPaid?: Pence;
  /** Record of the Companies House accounts filing, once the user marks it done. */
  companiesHouse?: {
    accountsFiledOn: ISODate;
    method: string;
  };
}
