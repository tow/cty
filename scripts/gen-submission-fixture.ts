/** Generate a fixture submission for the mock-HMRC end-to-end test. */
import { writeFileSync } from "node:fs";
import { prepare } from "../src/prepare.ts";
import type { ReturnInput } from "../src/model/types.ts";

const zero = () => ({ total: 0, disallowable: 0 });
const input: ReturnInput = {
  schemaVersion: 1,
  company: {
    name: "Mock Test & Co Ltd", registrationNumber: "12345678", utr: "1234567890",
    periodStart: "2024-04-01", periodEnd: "2025-03-31",
    associatedCompanies: 0, directorName: "Jane Doe", averageEmployees: 2,
  },
  income: { turnover: 150_000_00, otherIncome: 250_00 },
  expenses: {
    costOfSales: { total: 20_000_00, disallowable: 0 },
    staffCosts: { total: 30_000_00, disallowable: 0 },
    premisesCosts: zero(), repairsAndMaintenance: zero(),
    generalAdmin: { total: 5_000_00, disallowable: 500_00 },
    motorAndTravel: zero(), advertising: zero(), legalAndProfessional: zero(),
    bankChargesAndInterest: zero(), depreciationAndDisposalLosses: 2_000_00,
    otherExpenses: zero(),
  },
  capitalAllowances: { mainPoolBroughtForward: 8_000_00, additionsQualifyingForAIA: 3_000_00, disposalProceeds: 0 },
  losses: { broughtForward: 1_000_00 },
  balanceSheet: {
    current: {
      fixedAssets: 9_000_00, debtors: 12_000_00, cashAtBankAndInHand: 40_000_00,
      creditorsDueWithinOneYear: 20_000_00, creditorsDueAfterOneYear: 0,
      calledUpShareCapital: 100_00, profitAndLossReserve: 40_900_00,
    },
  },
};

const prepared = await prepare(input, {
  mode: "test-in-live", vendorId: "0000",
  productName: "Cato the Younger", productVersion: "0.0.1",
});
writeFileSync("dev/mock-hmrc/fixture-submission.xml", prepared.submissionXml);
console.log("fixture written; IRmark", prepared.irmark);
