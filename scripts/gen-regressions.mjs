// One-off generator for src/testing/regressions/*.json: the exact inputs that
// exercise each defect the oracle corpus found on 2026-08-24. Re-run only to
// add a case; existing files are the record and are not regenerated.
import { existsSync, writeFileSync } from "node:fs";
import { supportedReturnInput } from "../src/testing/return.ts";

const cases = [
  {
    id: "interest-and-rent-rounding",
    found: "2026-09-15",
    defect: "Interest and rent each rounded down can sum to a pound less than the rounded brought-forward loss that relieved their pence total, taking box 300 and the tax negative. Found by the filing universe when property income became a factor (plan 2.11).",
    rules: ["F021", "9319"],
    input: (i) => {
      i.income.turnover = 10_000_00;
      i.income.otherIncome = 1_643_85;
      i.property = { grossReceipts: 75_95, expenses: 15_19, confirmedIncidental: true };
      i.losses.broughtForward = 18_481_01;
    },
  },
  {
    id: "whole-pound-subtraction",
    defect: "Boxes related by arithmetic (165 = 155 − 160, 315 = 300 − 305) were each rounded down on their own; floor(a − b) ≠ floor(a) − floor(b) once figures carry pence.",
    rules: ["F021", "F022"],
    input: (i) => {
      i.income.turnover = 100_000_30;
      i.expenses.generalAdmin.total = 10_000_00;
      i.losses.broughtForward = 1_000_50;
    },
  },
  {
    id: "fy-apportionment-rounding",
    defect: "Financial-year apportionment rounded down and computed the day fraction before multiplying; rule 9198 multiplies first and rounds to nearest — a pound out on any period straddling 1 April.",
    rules: ["9198"],
    input: (i) => {
      i.company.periodStart = "2024-01-01";
      i.company.periodEnd = "2024-12-31";
      i.income.turnover = 22_345_67;
      i.expenses.generalAdmin.total = 10_000_00;
    },
  },
  {
    id: "box-480-when-s455-nil",
    defect: "Box 480 was omitted when the s455 charge was nil, but rule 9428 wants it whenever A80 is stated, which it always is.",
    rules: ["9428"],
    input: (i) => {
      i.participatorLoans = {
        loans: [{ name: "Jane Doe", amount: 5_000_00 }],
        repayments: [{ name: "Jane Doe", amount: 5_000_00, date: "2025-06-30" }],
        confirmedNoPart3Claim: true,
      };
    },
  },
  {
    id: "a30-rounded-per-row",
    defect: "Box A30 summed the raw repayments while the rows it must equal were rounded individually (rule 9407).",
    rules: ["9407"],
    input: (i) => {
      i.participatorLoans = {
        loans: [{ name: "Jane Doe", amount: 6_000_00 }],
        repayments: [
          { name: "Jane Doe", amount: 1_000_50, date: "2025-05-31" },
          { name: "Jane Doe", amount: 2_000_50, date: "2025-06-30" },
        ],
        confirmedNoPart3Claim: true,
      };
    },
  },
  {
    id: "nine-month-window-boundary",
    defect: "The nine-month relief window included the day the tax falls due; rule 9406 makes that the first day outside.",
    rules: ["9406"],
    input: (i) => {
      i.participatorLoans = {
        loans: [{ name: "Jane Doe", amount: 4_000_00 }],
        repayments: [
          { name: "Jane Doe", amount: 1_000_00, date: "2025-12-31" },
          { name: "Jane Doe", amount: 1_000_00, date: "2026-01-01" },
        ],
        confirmedNoPart3Claim: true,
      };
    },
  },
];

for (const c of cases) {
  const path = new URL(`../src/testing/regressions/${c.id}.json`, import.meta.url);
  if (existsSync(path)) continue;
  const input = supportedReturnInput();
  c.input(input);
  writeFileSync(path, JSON.stringify({ id: c.id, found: c.found ?? "2026-08-24", defect: c.defect, rules: c.rules, oracles: ["xsd", "schematron"], input }, null, 2) + "\n");
  console.log("wrote", c.id);
}
