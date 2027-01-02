import { REFUSED_ENTITY_LABELS } from "../engine/eligibility.ts";
import { filingPlan } from "../docs/filingPlan.ts";
import { parseISO } from "../engine/dates.ts";
import { validate } from "../engine/refusals.ts";
import { readReturnInput } from "./migrate.ts";
import {
  SCHEMA_VERSION, type AvoidanceSchemeInput, type BalanceSheetColumn, type BalanceSheetInput, type CapitalAllowancesInput,
  type CascInput, type CompanyIdentity, type CompanyInput, type DonationsInput, type EligibilityDeclaration, type ExpenseEntry,
  type ExpensesInput, type IncomeInput, type LossCarryBackClaim, type LossesInput, type MotorExpenseEntry, type NotAllowableExpenses,
  type ParticipatorLoan, type ParticipatorLoansInput, type ParticipatorRepayment, type PropertyInput, type RepaymentBankDetails,
  type ReturnInput, type TaxPathDeclaration,
} from "./types.ts";

type Check = (value: unknown) => boolean;
type Optional<T> = { [K in keyof T]-?: Record<never, never> extends Pick<T, K> ? K : never }[keyof T];

/** A figure, or Infinity for one in a draft that CTY couldn't read or hold. */
const amount: Check = (v) => typeof v === "number";
const text: Check = (v) => typeof v === "string";
/** A date CTY wrote itself, not the owner. Any other text in its place stops a step from being drawn. */
const day: Check = (v) => {
  try { return typeof v === "string" && parseISO(v) instanceof Date; } catch { return false; }
};
const tick: Check = (v) => typeof v === "boolean";
/** One CTY has a name for: a refusal puts it in a sentence. */
const legalEntity: Check = (v) => v === "uk-private-company" || (typeof v === "string" && Object.hasOwn(REFUSED_ENTITY_LABELS, v));
const listOf = (item: Check): Check => (v) => Array.isArray(v) && v.every(item);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The parts of T: those it always has, then those it may lack. The compiler asks for each part the model gains. */
function parts<T>(always: Record<Exclude<keyof T, Optional<T>>, Check>, maybe: Record<Optional<T>, Check>): Check {
  return (v) => isObject(v)
    && Object.entries<Check>(always).every(([key, check]) => check(v[key]))
    && Object.entries<Check>(maybe).every(([key, check]) => v[key] === undefined || check(v[key]));
}

const expense = parts<ExpenseEntry>({ total: amount, disallowable: amount }, {});
const column = parts<BalanceSheetColumn>({
  fixedAssets: amount, stocks: amount, debtors: amount, cashAtBankAndInHand: amount, creditorsDueWithinOneYear: amount,
  creditorsDueAfterOneYear: amount, calledUpShareCapital: amount, profitAndLossReserve: amount,
}, { calledUpShareCapitalNotPaid: amount });

/** Whether every part of a return is there and of its kind. What the parts say is for `validate`, once the owner can see it. */
const isReturn = parts<ReturnInput>({
  schemaVersion: amount,
  company: parts<CompanyInput>({
    name: text, registrationNumber: text, utr: text, periodStart: text, periodEnd: text, associatedCompanies: amount,
    directorName: text, averageEmployees: amount, principalActivity: text,
  }, {
    status: text, cic: parts<NonNullable<CompanyInput["cic"]>>({}, { dividendsSubjectToCap: amount }), legalForm: text,
    guaranteeAmountPerMember: amount, accountsApprovedOn: text, dormant: tick, casc: tick,
  }),
  income: parts<IncomeInput>({ turnover: amount, otherIncome: amount }, {}),
  expenses: parts<ExpensesInput>({
    costOfSales: expense, staffCosts: expense, premisesCosts: expense, repairsAndMaintenance: expense, generalAdmin: expense,
    motorAndTravel: parts<MotorExpenseEntry>({ total: amount, disallowable: amount }, { highEmissionCarHire: amount }),
    advertising: expense, legalAndProfessional: expense, bankChargesAndInterest: expense, depreciationAndDisposalLosses: amount,
    otherExpenses: expense,
  }, {
    notAllowable: parts<NotAllowableExpenses>({}, {
      entertaining: amount, finesAndPenalties: amount, buildingOrLandFees: amount, unpaidPay: amount, other: amount,
    }),
  }),
  capitalAllowances: parts<CapitalAllowancesInput>({
    mainPoolBroughtForward: amount, additionsQualifyingForAIA: amount, disposalProceeds: amount,
  }, {
    additionsInSecondPeriod: amount, fixturesInAdditions: amount, fixturesInSecondPeriod: amount, equipmentBroughtIn: amount,
    equipmentBroughtInSecondPeriod: amount, zeroEmissionCarAdditions: amount, zeroEmissionCarsInSecondPeriod: amount,
    carAdditionsToMainPool: amount, carAdditionsToMainPoolInSecondPeriod: amount, carAdditionsToSpecialPool: amount,
    carAdditionsToSpecialPoolInSecondPeriod: amount, disposalsInSecondPeriod: amount, specialPoolBroughtForward: amount,
    specialPoolDisposalProceeds: amount, specialPoolDisposalsInSecondPeriod: amount,
  }),
  losses: parts<LossesInput>({ broughtForward: amount }, {
    claimAgainstSamePeriod: tick,
    carryBack: parts<LossCarryBackClaim>({ priorPeriodStart: text, priorPeriodEnd: text, priorTaxableProfits: amount }, {}),
  }),
  balanceSheet: parts<BalanceSheetInput>({ current: column }, {
    otherCreditorsWithinOneYear: amount, prior: column, ownsResidentialProperty: tick,
  }),
}, {
  eligibility: parts<EligibilityDeclaration>({}, {
    identity: parts<CompanyIdentity>({ source: text }, {
      registerNumber: text, registerType: text, registerSubtype: text, registerIncorporated: day,
      registerLastAccountsMadeUpTo: day, registerLastAccountsType: text,
      registerEarlierAccounts: listOf(parts<{ madeUpTo: string; type: string }>({ madeUpTo: day, type: text }, {})),
    }),
    legalEntity, confirmedNoSituations: tick, returnType: text,
  }),
  taxPath: parts<TaxPathDeclaration>({}, { confirmedNoExclusions: tick }),
  property: parts<PropertyInput>({ grossReceipts: amount, expenses: amount }, { confirmedIncidental: tick }),
  donations: parts<DonationsInput>({ charitable: amount, grassrootsBody: amount, grassrootsDirect: amount }, {
    charitableInSecondPeriod: amount, grassrootsBodyInSecondPeriod: amount, grassrootsDirectInSecondPeriod: amount,
  }),
  participatorLoans: parts<ParticipatorLoansInput>({
    loans: listOf(parts<ParticipatorLoan>({ name: text, amount }, {})),
    repayments: listOf(parts<ParticipatorRepayment>({ name: text, amount, date: text }, { releasedOrWrittenOff: tick })),
  }, { repaidBeforePeriodEnd: tick, outstandingFromEarlierPeriods: amount, confirmedNoPart3Claim: tick }),
  casc: parts<CascInput>({
    income: parts<CascInput["income"]>({ trading: amount, investment: amount, property: amount, giftAid: amount, otherSources: amount }, {}),
    expenditure: parts<CascInput["expenditure"]>({ trading: amount, property: amount, generalAdmin: amount, other: amount }, {}),
    assets: parts<CascInput["assets"]>({ tangibleDisposals: amount, tangibleAddedOrHeld: amount }, {}),
  }, { confirmedAllExempt: tick }),
  avoidanceSchemes: listOf(parts<AvoidanceSchemeInput>({ referenceNumber: text, accountingPeriodEnd: text }, {})),
  repayment: parts<RepaymentBankDetails>({ bankName: text, sortCode: text, accountNumber: text, accountName: text }, {}),
  dividendsPaid: amount,
  hmrcFiling: parts<NonNullable<ReturnInput["hmrcFiling"]>>({ filedOn: day, source: text }, {
    references: listOf(text), files: (v) => isObject(v) && Object.values(v).every(text), exportedTo: text,
  }),
  companiesHouse: parts<NonNullable<ReturnInput["companiesHouse"]>>({ accountsFiledOn: day, method: text }, {}),
});

/**
 * A saved return. JSON writes a figure CTY couldn't read, or hold, as null. In
 * a draft it is read as what it was, so it is never taken for 0. A return already
 * filed was filed with it counted as nothing, and says so still: the owner's
 * own part of the creditors, missing, counted as the whole of them.
 */
export function parseSaved(text: string) {
  const saved = JSON.parse(text);
  const filed = (saved?.input ?? saved)?.hmrcFiling;
  return JSON.parse(text, function (this: { current?: { creditorsDueWithinOneYear: number } }, key, v) {
    if (v !== null) return v;
    if (!filed) return Infinity;
    return key === "otherCreditorsWithinOneYear" ? this.current?.creditorsDueWithinOneYear ?? 0 : 0;
  });
}

/**
 * The return in a file the owner opens, brought up to date, or why there is
 * none. An error's words are dropped here: a browser engine may quote the
 * file in them, and no word of it may reach an error report (D22).
 */
export function readSavedReturn(file: string): ReturnInput | "newer" | "unusable" {
  try {
    const parsed = parseSaved(file);
    const saved = parsed?.input ?? parsed;
    if (Number.isInteger(saved?.schemaVersion) && saved.schemaVersion > SCHEMA_VERSION) return "newer";
    const input = readReturnInput(saved);
    if (!input || !isReturn(input)) return "unusable";
    // Every step is drawn from the first, and a filed return's from both: where they fail, so would the screen.
    validate(input);
    if (input.hmrcFiling) filingPlan(input);
    return input;
  } catch {
    return "unusable";
  }
}
