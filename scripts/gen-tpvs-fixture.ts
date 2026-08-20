/**
 * Generate a submission fixture for HMRC's developer test service (TPVS) —
 * test ladder rung 5 (plan §3.9). Same shape as gen-submission-fixture.ts
 * but addressed to the real test service: normal HMRC-CT-CT600 class with
 * GatewayTest=1, SDST's CT test UTR, and your real vendor ID from the
 * environment (never committed — official builds inject it, plan §5):
 *
 *   set -a; source .env.local; set +a
 *   npx tsx scripts/gen-tpvs-fixture.ts
 *   (cd src-tauri && TPVS_PASSWORD=... cargo test --features tpvs --test tpvs_e2e -- --ignored --nocapture)
 *
 * The output embeds the vendor ID, so it lands in a gitignored path.
 */
import { writeFileSync } from "node:fs";
import { prepare } from "../src/prepare.ts";
import type { ReturnInput } from "../src/model/types.ts";

const vendorId = process.env["VITE_HMRC_VENDOR_ID"];
if (!vendorId || vendorId === "0000") {
  throw new Error("set VITE_HMRC_VENDOR_ID (source .env.local) — SDST issues it");
}
// SDST's CT test credential key; override if they issue a different one.
const utr = process.env["TPVS_UTR"] ?? "8596148860";

const zero = () => ({ total: 0, disallowable: 0 });
const input: ReturnInput = {
  schemaVersion: 1,
  company: {
    name: "TPVS Test & Co Ltd", registrationNumber: "12345678", utr,
    periodStart: "2024-04-01", periodEnd: "2025-03-31",
    associatedCompanies: 0, directorName: "Jane Doe", principalActivity: "Software development", averageEmployees: 2,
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
  mode: "live", gatewayTest: true, vendorId,
  productName: "CTY", productVersion: "0.0.1",
});
writeFileSync("dev/tpvs-fixture.xml", prepared.submissionXml);
console.log("TPVS fixture written; IRmark", prepared.irmark);
