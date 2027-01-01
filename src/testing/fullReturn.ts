import type { ReturnInput } from "../model/types.ts";
import { supportedReturnInput } from "./return.ts";

/** T with no part left out, however deep: the compiler asks for each part the model gains. */
type Complete<T> = T extends readonly (infer Item)[] ? Complete<Item>[] : T extends object ? { [K in keyof T]-?: Complete<T[K]> } : T;

/** A return with every part a save can hold, more than any one return has. */
export function full(): Complete<ReturnInput> {
  const input = supportedReturnInput("cic");
  const column = { ...input.balanceSheet.current, calledUpShareCapitalNotPaid: 0 };
  return {
    schemaVersion: input.schemaVersion,
    eligibility: {
      identity: {
        source: "register", registerNumber: "12345678", registerType: "ltd", registerSubtype: "x", registerIncorporated: "2020-01-01",
        registerLastAccountsMadeUpTo: "2024-03-31", registerLastAccountsType: "micro-entity",
        registerEarlierAccounts: [{ madeUpTo: "2023-03-31", type: "micro-entity" }],
      },
      legalEntity: "uk-private-company", confirmedNoSituations: true, returnType: "original",
    },
    taxPath: { confirmedNoExclusions: true },
    company: {
      ...input.company, status: "cic", cic: { dividendsSubjectToCap: 0 }, legalForm: "shares", guaranteeAmountPerMember: 100,
      accountsApprovedOn: "2026-01-15", dormant: true, casc: true,
    },
    income: input.income,
    property: { grossReceipts: 100, expenses: 100, confirmedIncidental: true },
    expenses: {
      ...input.expenses,
      motorAndTravel: { ...input.expenses.motorAndTravel, highEmissionCarHire: 100 },
      notAllowable: { entertaining: 100, finesAndPenalties: 100, buildingOrLandFees: 100, unpaidPay: 100, other: 100 },
    },
    capitalAllowances: {
      ...input.capitalAllowances, additionsInSecondPeriod: 100,
      fixturesInAdditions: 100, fixturesInSecondPeriod: 100, equipmentBroughtIn: 100, equipmentBroughtInSecondPeriod: 100,
      zeroEmissionCarAdditions: 100, zeroEmissionCarsInSecondPeriod: 100, carAdditionsToMainPool: 100,
      carAdditionsToMainPoolInSecondPeriod: 100, carAdditionsToSpecialPool: 100, carAdditionsToSpecialPoolInSecondPeriod: 100,
      disposalsInSecondPeriod: 100, specialPoolBroughtForward: 100, specialPoolDisposalProceeds: 100, specialPoolDisposalsInSecondPeriod: 100,
    },
    losses: { broughtForward: 0, claimAgainstSamePeriod: true, carryBack: { priorPeriodStart: "2023-04-01", priorPeriodEnd: "2024-03-31", priorTaxableProfits: 100 } },
    donations: { charitable: 1, grassrootsBody: 1, grassrootsDirect: 1, charitableInSecondPeriod: 1, grassrootsBodyInSecondPeriod: 1, grassrootsDirectInSecondPeriod: 1 },
    participatorLoans: {
      repaidBeforePeriodEnd: true, loans: [{ name: "Jane Doe", amount: 100 }],
      repayments: [{ name: "Jane Doe", amount: 100, releasedOrWrittenOff: true, date: "2025-05-01" }],
      outstandingFromEarlierPeriods: 100, confirmedNoPart3Claim: true,
    },
    casc: {
      income: { trading: 1, investment: 1, property: 1, giftAid: 1, otherSources: 1 },
      expenditure: { trading: 1, property: 1, generalAdmin: 1, other: 1 },
      assets: { tangibleDisposals: 1, tangibleAddedOrHeld: 1 }, confirmedAllExempt: true,
    },
    avoidanceSchemes: [{ referenceNumber: "12345678", accountingPeriodEnd: "2025-03-31" }],
    repayment: { bankName: "Bank", sortCode: "123456", accountNumber: "12345678", accountName: "Scope" },
    balanceSheet: { current: column, prior: { ...column }, otherCreditorsWithinOneYear: 0, ownsResidentialProperty: true },
    dividendsPaid: 0,
    hmrcFiling: { filedOn: "2026-02-01", source: "hmrc", references: ["ABC"], files: { "ct600.html": "<p>" }, exportedTo: "/media/usb/x" },
    companiesHouse: { accountsFiledOn: "2026-02-01", method: "webfiling" },
  };
}
