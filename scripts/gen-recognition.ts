/**
 * Generate HMRC's CT Recognition scenarios (plan 1.2) as TPVS submissions.
 * SDST's pack fixes, per scenario, the company name, registration number,
 * a 1 Jan – 31 Dec 2025 period, the chargeable profit, no associated
 * companies and no distributions; it asks for everything else the software
 * supports to be filled in as fully as possible. So each scenario is a full
 * return — trading accounts with disallowable costs, capital allowances
 * including a car, a loss brought forward, a charitable donation, bank
 * interest, incidental UK property income and a CT600A participator loan —
 * with turnover solved so the taxable total profits (box 315) land exactly on
 * SDST's figure.
 *
 *   set -a; source .env.local; set +a
 *   npx tsx scripts/gen-recognition.ts
 *   (cd src-tauri && cargo test --features tpvs --test tpvs_e2e recognition -- --ignored --nocapture)
 *
 * TPVS_PASSWORD (an SDST test password) lives in .env.local beside the vendor
 * ID. The output embeds the vendor ID, so it lands in gitignored dev/recognition/.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { prepare, RefusalError, type PreparedReturn } from "../src/prepare.ts";
import type { ReturnInput } from "../src/model/types.ts";
import { supportedReturnInput } from "../src/testing/return.ts";
// The version HMRC sees is the app's own, as a release build sends it.
import packageJson from "../package.json" with { type: "json" };

const vendorId = process.env["VITE_HMRC_VENDOR_ID"];
if (!vendorId || vendorId === "0000") {
  throw new Error("set VITE_HMRC_VENDOR_ID (source .env.local) — SDST issues it");
}
// SDST's CT test credential key; override if they issue a different one.
const utr = process.env["TPVS_UTR"] ?? "8596148860";

interface Scenario {
  file: string;
  name: string;
  crn: string;
  chargeableProfit: number;
}

const scenarios: Scenario[] = [
  { file: "1-small", name: "Small Company", crn: "12345678", chargeableProfit: 20_000_00 },
  { file: "2-medium", name: "Medium Company", crn: "87654321", chargeableProfit: 60_000_00 },
  { file: "3-large", name: "Large Company", crn: "12873465", chargeableProfit: 200_000_00 },
];

function scenarioInput(s: Scenario, turnover: number): ReturnInput {
  const input = supportedReturnInput();
  input.eligibility!.identity!.registerNumber = s.crn;
  Object.assign(input.company, {
    name: s.name,
    registrationNumber: s.crn,
    utr,
    periodStart: "2025-01-01",
    periodEnd: "2025-12-31",
    associatedCompanies: 0,
    averageEmployees: 3,
  });
  input.income = { turnover, otherIncome: 250_00 };
  input.expenses.costOfSales = { total: 20_000_00, disallowable: 0 };
  input.expenses.staffCosts = { total: 30_000_00, disallowable: 0 };
  input.expenses.premisesCosts = { total: 6_000_00, disallowable: 0 };
  input.expenses.generalAdmin = { total: 5_000_00, disallowable: 500_00 };
  input.expenses.motorAndTravel = { total: 2_400_00, disallowable: 0 };
  input.expenses.legalAndProfessional = { total: 1_800_00, disallowable: 300_00 };
  input.expenses.depreciationAndDisposalLosses = 2_000_00;
  input.capitalAllowances = {
    mainPoolBroughtForward: 8_000_00,
    additionsQualifyingForAIA: 3_000_00,
    disposalProceeds: 0,
    carAdditionsToMainPool: 12_000_00,
  };
  input.losses = { broughtForward: 1_000_00 };
  input.donations = { charitable: 500_00, grassrootsBody: 0, grassrootsDirect: 0 };
  input.property = { grossReceipts: 4_800_00, expenses: 600_00, confirmedIncidental: true };
  input.participatorLoans = {
    loans: [{ name: "Jane Doe", amount: 10_000_00 }],
    repayments: [{ name: "Jane Doe", amount: 4_000_00, date: "2026-06-30" }],
    outstandingFromEarlierPeriods: 0,
    confirmedNoPart3Claim: true,
  };
  input.dividendsPaid = 0; // "Distributions: N/A"
  return input;
}

const options = { mode: "live", gatewayTest: true, vendorId, productName: "CTY", productVersion: packageJson.version } as const;

async function solve(s: Scenario): Promise<PreparedReturn> {
  // Box 315 moves pound for pound with turnover inside one rate band, so one
  // correction lands it; the loop guards against a band edge.
  let turnover = 150_000_00;
  for (let i = 0; i < 5; i++) {
    const prepared = await prepare(scenarioInput(s, turnover), options);
    const ttp = prepared.computation.taxableTotalProfits;
    if (ttp === s.chargeableProfit) return prepared;
    turnover += s.chargeableProfit - ttp;
  }
  throw new Error(`${s.name}: taxable total profits did not converge on ${s.chargeableProfit}`);
}

rmSync("dev/recognition", { recursive: true, force: true });
mkdirSync("dev/recognition", { recursive: true });
for (const s of scenarios) {
  try {
    const prepared = await solve(s);
    if (prepared.parts.length !== 1) throw new Error(`${s.name}: expected one return`);
    const c = prepared.computation;
    writeFileSync(`dev/recognition/${s.file}-generated.xml`, prepared.submissionXml);
    console.log(
      `${s.name}: turnover £${(c.turnover / 100).toFixed(2)}, box 315 £${c.taxableTotalProfits / 100}, ` +
        `tax £${(c.corporationTaxDue / 100).toFixed(2)} (marginal relief £${(c.totalMarginalRelief / 100).toFixed(2)}), IRmark ${prepared.irmark}`,
    );
  } catch (error) {
    if (error instanceof RefusalError) {
      console.error(`${s.name}: refused\n${error.findings.filter((f) => f.severity === "error").map((f) => `  ${f.field}: ${f.message}`).join("\n")}`);
      process.exitCode = 1;
    } else {
      throw error;
    }
  }
}
