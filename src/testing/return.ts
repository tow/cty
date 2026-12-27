import type { CompanyLegalForm, CompanyStatus, ReturnInput } from "../model/types.ts";
import { answeredSupportedScope, SUPPORTED_CIC_DETAILS } from "./eligibility.ts";
import { keptInput } from "./keptInput.ts";

/**
 * The accounts' approval date a test return carries (D32): the day after
 * its period ends, the earliest the validator accepts, so it is never in
 * the future and moves with the period.
 */
export function approvedAfter(periodEnd: string): string {
  return new Date(Date.parse(`${periodEnd}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

/**
 * Gives donations the way an owner's accounts hold them (D30 as amended
 * 2026-12-08): in the expenses, here under Other expenses, and named in the
 * list of costs that can't be claimed.
 */
export function giveDonations(input: ReturnInput, donations: NonNullable<ReturnInput["donations"]>): void {
  const sum = (d: ReturnInput["donations"]) => (d ? d.charitable + d.grassrootsBody + d.grassrootsDirect : 0);
  input.expenses.otherExpenses.total += sum(donations) - sum(input.donations);
  input.donations = donations;
}

/** A small, balanced, validator-clean return for scope and preparation tests. */
export function supportedReturnInput(
  status: CompanyStatus = "ordinary",
  legalForm: CompanyLegalForm = "shares",
): ReturnInput {
  const zero = { total: 0, disallowable: 0 };
  const input: ReturnInput = keptInput({
    schemaVersion: 2,
    ...answeredSupportedScope(legalForm, status),
    company: {
      status,
      ...(status === "cic" ? { cic: { ...SUPPORTED_CIC_DETAILS } } : {}),
      legalForm,
      ...(legalForm === "guarantee" ? { guaranteeAmountPerMember: 100 } : {}),
      name: "Scope Test Ltd",
      registrationNumber: "12345678",
      utr: "1234567890",
      periodStart: "2024-04-01",
      periodEnd: "2025-03-31",
      associatedCompanies: 0,
      directorName: "Jane Doe",
      accountsApprovedOn: "2026-01-15",
      averageEmployees: 1,
      principalActivity: "Software development",
    },
    income: { turnover: 100_000_00, otherIncome: 0 },
    expenses: {
      costOfSales: { ...zero },
      staffCosts: { ...zero },
      premisesCosts: { ...zero },
      repairsAndMaintenance: { ...zero },
      generalAdmin: { total: 10_000_00, disallowable: 0 },
      motorAndTravel: { ...zero },
      advertising: { ...zero },
      legalAndProfessional: { ...zero },
      bankChargesAndInterest: { ...zero },
      depreciationAndDisposalLosses: 0,
      otherExpenses: { ...zero },
    },
    capitalAllowances: {
      mainPoolBroughtForward: 0,
      additionsQualifyingForAIA: 0,
      disposalProceeds: 0,
    },
    losses: { broughtForward: 0 },
    balanceSheet: {
      current: {
        fixedAssets: 10_000_00,
        stocks: 0,
        debtors: 10_000_00,
        cashAtBankAndInHand: 80_000_00,
        creditorsDueWithinOneYear: 30_000_00,
        creditorsDueAfterOneYear: 0,
        calledUpShareCapital: legalForm === "shares" ? 100_00 : 0,
        profitAndLossReserve: legalForm === "shares" ? 69_900_00 : 70_000_00,
      },
    },
  });
  return input;
}
