/**
 * The canonical input model (plan §3.0). One versioned document drives the
 * guided form, the tax engine, both iXBRL templates, and the refusal logic.
 * It is also the on-disk save format (return.json).
 *
 * All monetary amounts are integer pence. Dates are ISO "YYYY-MM-DD" strings.
 */

export const SCHEMA_VERSION = 1;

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
  /** Additions qualifying for Annual Investment Allowance */
  additionsQualifyingForAIA: Pence;
  /**
   * When a long first period of account is split into two CT accounting
   * periods: the part of the AIA additions incurred in the SECOND period
   * (capital allowances follow actual dates, not time apportionment).
   * Absent or 0 otherwise; never more than the additions total.
   */
  additionsInSecondPeriod?: Pence;
  /** Proceeds of disposals of main-pool assets */
  disposalProceeds: Pence;
  /** As additionsInSecondPeriod, for disposal proceeds. */
  disposalsInSecondPeriod?: Pence;
}

export interface LossesInput {
  /** Trading losses brought forward from earlier periods */
  broughtForward: Pence;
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
}

export interface ReturnInput {
  schemaVersion: typeof SCHEMA_VERSION;
  company: CompanyInput;
  income: IncomeInput;
  expenses: ExpensesInput;
  capitalAllowances: CapitalAllowancesInput;
  losses: LossesInput;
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
