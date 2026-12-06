/**
 * Generate submission fixtures for HMRC's developer test service (TPVS) —
 * test ladder rung 7 (plan §3.9). One fixture per filing feature CTY
 * supports, each built through the real prepare() path and addressed to the
 * test service: normal HMRC-CT-CT600 class with GatewayTest=1, SDST's CT test
 * UTR, and your real vendor ID from the environment (never committed —
 * official builds inject it, plan §5). A long period writes one fixture per
 * return.
 *
 *   set -a; source .env.local; set +a
 *   npx tsx scripts/gen-tpvs-fixture.ts
 *   (cd src-tauri && TPVS_PASSWORD=... cargo test --features tpvs --test tpvs_e2e -- --ignored --nocapture)
 *
 * The output embeds the vendor ID, so it lands in a gitignored path.
 */
import { readdirSync, rmSync, writeFileSync } from "node:fs";
import { prepare, RefusalError } from "../src/prepare.ts";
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

function base(name: string, ...args: Parameters<typeof supportedReturnInput>): ReturnInput {
  const input = supportedReturnInput(...args);
  input.company.name = `TPVS ${name} Ltd`;
  input.company.utr = utr;
  input.company.averageEmployees = 2;
  input.income = { turnover: 150_000_00, otherIncome: 250_00 };
  input.expenses.costOfSales = { total: 20_000_00, disallowable: 0 };
  input.expenses.staffCosts = { total: 30_000_00, disallowable: 0 };
  input.expenses.generalAdmin = { total: 5_000_00, disallowable: 500_00 };
  input.expenses.depreciationAndDisposalLosses = 2_000_00;
  input.capitalAllowances = { mainPoolBroughtForward: 8_000_00, additionsQualifyingForAIA: 3_000_00, disposalProceeds: 0 };
  input.losses = { broughtForward: 1_000_00 };
  input.donations = { charitable: 500_00, grassrootsBody: 0, grassrootsDirect: 0 };
  input.property = { grossReceipts: 0, expenses: 0 };
  return input;
}

const cases: Record<string, ReturnInput> = {
  "01-baseline": base("Baseline & Co"),
  "02-guarantee": base("Guarantee", "ordinary", "guarantee"),
  "03-cic-shares": (() => {
    const input = base("CIC Shares", "cic", "shares");
    input.dividendsPaid = 1_000_00;
    input.company.cic = { dividendsSubjectToCap: 1_000_00 };
    return input;
  })(),
  "04-cic-guarantee": base("CIC Guarantee", "cic", "guarantee"),
  "05-property": (() => {
    const input = base("Property");
    input.property = {
      grossReceipts: 4_800_00,
      expenses: 600_00,
      confirmedIncidental: true,
    };
    return input;
  })(),
  "06-loss-carry-back": (() => {
    const input = base("Carry Back");
    input.expenses.costOfSales = { total: 140_000_00, disallowable: 0 };
    input.losses = {
      broughtForward: 0,
      claimAgainstSamePeriod: true,
      carryBack: { priorPeriodStart: "2023-04-01", priorPeriodEnd: "2024-03-31", priorTaxableProfits: 30_000_00 },
    };
    input.donations = { charitable: 0, grassrootsBody: 0, grassrootsDirect: 0 };
    input.repayment = { bankName: "Test Bank", sortCode: "123456", accountNumber: "12345678", accountName: "TPVS Carry Back Ltd" };
    return input;
  })(),
  "07-ct600a": (() => {
    const input = base("Loans");
    input.participatorLoans = {
      loans: [{ name: "Jane Doe", amount: 10_000_00 }, { name: "John Doe", amount: 2_000_00 }],
      repayments: [
        { name: "Jane Doe", amount: 4_000_00, date: "2025-06-30" },
        { name: "John Doe", amount: 2_000_00, date: "2025-07-31", releasedOrWrittenOff: true },
      ],
      outstandingFromEarlierPeriods: 0,
      confirmedNoPart3Claim: true,
    };
    input.balanceSheet.current.debtors += 12_000_00;
    input.balanceSheet.current.cashAtBankAndInHand -= 12_000_00;
    return input;
  })(),
  "08-ct600j": (() => {
    const input = base("Avoidance Schemes");
    input.avoidanceSchemes = [
      { referenceNumber: "12345678", accountingPeriodEnd: "2025-03-31" },
      { referenceNumber: "00123456", accountingPeriodEnd: "2026-03-31" },
    ];
    return input;
  })(),
  "09-cars": (() => {
    const input = base("Cars");
    input.capitalAllowances.zeroEmissionCarAdditions = 30_000_00;
    input.capitalAllowances.carAdditionsToMainPool = 12_000_00;
    return input;
  })(),
  // A period ending after 31 March 2026: HMRC rejected the FRC 2023 and
  // computational 2024 taxonomies here (3318/3320); the 2025 ones must pass.
  "11-period-after-march-2026": (() => {
    const input = base("After March");
    input.company.periodStart = "2025-07-01";
    input.company.periodEnd = "2026-06-30";
    return input;
  })(),
  // An exempt CASC (D24): nil CT600 with box 115, CT600E (E15, E20), the
  // accounts, and a PDF note in place of the computation (COM60040).
  "12-casc": (() => {
    const input = base("Riverside Cricket Club", "ordinary", "guarantee");
    input.company.casc = true;
    input.income = { turnover: 38_250_00, otherIncome: 14_120_00 };
    input.expenses.costOfSales = { total: 15_400_00, disallowable: 0 };
    input.expenses.staffCosts = { total: 0, disallowable: 0 };
    input.expenses.generalAdmin = { total: 21_300_00, disallowable: 0 };
    input.capitalAllowances = { mainPoolBroughtForward: 0, additionsQualifyingForAIA: 0, disposalProceeds: 0 };
    input.losses = { broughtForward: 0 };
    input.donations = { charitable: 0, grassrootsBody: 0, grassrootsDirect: 0 };
    input.casc = {
      income: { trading: 38_250_00, investment: 120_00, property: 6_000_00, giftAid: 1_000_00, otherSources: 7_000_00 },
      expenditure: { trading: 15_400_00, property: 500_00, generalAdmin: 9_300_00, other: 11_500_00 },
      assets: { tangibleDisposals: 0, tangibleAddedOrHeld: 4_500_00 },
      confirmedAllExempt: true,
    };
    return input;
  })(),
  "10-long-period": (() => {
    const input = base("Long Period");
    input.company.periodEnd = "2025-09-30";
    input.capitalAllowances.additionsInSecondPeriod = 1_000_00;
    return input;
  })(),
};

for (const file of readdirSync("dev").filter((f) => /^tpvs-fixture.*\.xml$/.test(f))) rmSync(`dev/${file}`);

let written = 0;
for (const [name, input] of Object.entries(cases)) {
  try {
    const prepared = await prepare(input, {
      mode: "live", gatewayTest: true, vendorId,
      productName: "CTY", productVersion: packageJson.version,
    });
    prepared.parts.forEach((part, index) => {
      const suffix = prepared.parts.length > 1 ? `-part${index + 1}` : "";
      writeFileSync(`dev/tpvs-fixture-${name}${suffix}.xml`, part.submissionXml);
      written++;
      console.log(`${name}${suffix}: IRmark ${part.irmark}`);
    });
  } catch (error) {
    if (error instanceof RefusalError) {
      console.error(`${name}: refused\n${error.findings.filter((f) => f.severity === "error").map((f) => `  ${f.field}: ${f.message}`).join("\n")}`);
      process.exitCode = 1;
    } else {
      throw error;
    }
  }
}
console.log(`${written} TPVS fixtures written to dev/`);
