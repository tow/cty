/**
 * The CATO-parity cases end to end through document generation: CT600A,
 * loss carry-back, and qualifying donations. The point of these tests is
 * that the real HMRC schema accepts what we emit — the box tables above
 * prove the figures, xmllint proves the shape.
 */

import { giveDonations } from "../testing/return.ts";
import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compute } from "../engine/compute.ts";
import { buildIRenvelope } from "./ct600.ts";
import { extractBoxes, unmappedLeafPaths } from "./boxes.ts";
import { serializeDocument } from "../xml/builder.ts";
import type { ReturnInput } from "../model/types.ts";

const CT_NS = "http://www.govtalk.gov.uk/taxation/CT/5";
const ATTACHMENTS = {
  computationsBase64: Buffer.from("<html>placeholder</html>").toString("base64"),
  accountsBase64: Buffer.from("<html>placeholder</html>").toString("base64"),
};

function sampleInput(): ReturnInput {
  const zero = { total: 0, disallowable: 0 };
  return {
    schemaVersion: 2,
    company: {
      status: "ordinary",
      legalForm: "shares",
      name: "Example Trading Ltd",
      registrationNumber: "12345678",
      utr: "1234567890",
      periodStart: "2024-04-01",
      periodEnd: "2025-03-31",
      associatedCompanies: 0,
      directorName: "Jane Doe", accountsApprovedOn: "2026-01-15",
      principalActivity: "Software development",
      averageEmployees: 2,
    },
    income: { turnover: 150_000_00, otherIncome: 250_00 },
    expenses: {
      costOfSales: { total: 20_000_00, disallowable: 0 },
      staffCosts: { total: 30_000_00, disallowable: 0 },
      premisesCosts: { ...zero },
      repairsAndMaintenance: { ...zero },
      generalAdmin: { total: 5_000_00, disallowable: 500_00 },
      motorAndTravel: { ...zero },
      advertising: { ...zero },
      legalAndProfessional: { ...zero },
      bankChargesAndInterest: { ...zero },
      depreciationAndDisposalLosses: 2_000_00,
      otherExpenses: { ...zero },
    },
    capitalAllowances: {
      mainPoolBroughtForward: 8_000_00,
      additionsQualifyingForAIA: 3_000_00,
      disposalProceeds: 0,
    },
    losses: { broughtForward: 1_000_00 },
    balanceSheet: {
      current: {
        fixedAssets: 9_000_00,
        stocks: 0,
        debtors: 12_000_00,
        cashAtBankAndInHand: 40_000_00,
        creditorsDueWithinOneYear: 20_000_00,
        creditorsDueAfterOneYear: 0,
        calledUpShareCapital: 100_00,
        profitAndLossReserve: 40_900_00,
      },
    },
  };
}

/** A loss-making version: costs exceed income, so a claim has something to bite on. */
function lossMakingInput(): ReturnInput {
  const input = sampleInput();
  input.income.turnover = 20_000_00;
  input.income.otherIncome = 3_000_00;
  input.losses.broughtForward = 0;
  return input;
}

function schemaValidate(input: ReturnInput, label: string): void {
  const envelope = buildIRenvelope(input, compute(input), ATTACHMENTS, "x".repeat(28));
  const xml = serializeDocument({ ...envelope, attrs: { "xmlns:ct": CT_NS } });
  const dir = mkdtempSync(join(tmpdir(), `ct600-${label}-`));
  const file = join(dir, "irenvelope.xml");
  writeFileSync(file, xml);
  // Throws (non-zero exit) on schema violation; stderr carries the details.
  const out = execFileSync("xmllint", [
    "--noout",
    "--schema",
    "vendor/hmrc/CT-2014-v1-994.xsd",
    file,
  ]).toString();
  expect(out).toBe("");
}

const boxesOf = (input: ReturnInput): Record<string, string> => {
  const envelope = buildIRenvelope(input, compute(input), ATTACHMENTS);
  // Every element the generator emits must map to a box; an unmapped one is
  // a figure that would reach HMRC without appearing on the review screen.
  expect(unmappedLeafPaths(envelope)).toEqual([]);
  return Object.fromEntries(extractBoxes(envelope).map((b) => [b.box, b.value]));
};

describe("CT600A — loans to participators", () => {
  const withLoans = (): ReturnInput => {
    const input = sampleInput();
    input.participatorLoans = {
      loans: [
        { name: "Jane Doe", amount: 10_000_00 },
        { name: "John Doe", amount: 5_000_00 },
      ],
      repayments: [{ name: "Jane Doe", amount: 4_000_00, date: "2025-09-01" }],
      outstandingFromEarlierPeriods: 2_000_00,
    };
    return input;
  };

  it("validates against the HMRC v1.994 schema", () => {
    schemaValidate(withLoans(), "a");
  });

  it("fills the schedule and carries A80 into box 480", () => {
    const input = withLoans();
    const comp = compute(input);
    const b = boxesOf(input);
    expect(b["95"]).toBe("yes");
    expect(b["A15"]).toBe("15000.00");
    expect(b["A20"]).toBe("5062.50");
    expect(b["A30"]).toBe("4000.00");
    expect(b["A45"]).toBe("1350.00");
    expect(b["A75"]).toBe("17000.00");
    expect(b["A80"]).toBe("3712.50");
    // Box 480 is the schedule's answer, and box 510/525 include it.
    expect(b["480"]).toBe("3712.50");
    expect(b["510"]).toBe((comp.totalTaxPayable / 100).toFixed(2));
    expect(b["525"]).toBe((comp.totalTaxPayable / 100).toFixed(2));
    // Corporation tax itself is untouched by the s455 charge.
    expect(b["475"]).toBe((comp.corporationTaxDue / 100).toFixed(2));
  });

  it("omits the schedule and box 480 entirely when there are no loans", () => {
    const b = boxesOf(sampleInput());
    expect(b["95"]).toBeUndefined();
    expect(b["A15"]).toBeUndefined();
    expect(b["480"]).toBeUndefined();
  });

  it("separates a write-off from a repayment in the schedule", () => {
    const input = sampleInput();
    input.participatorLoans = {
      loans: [{ name: "Jane Doe", amount: 10_000_00 }],
      repayments: [{ name: "Jane Doe", amount: 6_000_00, date: "2025-08-01", releasedOrWrittenOff: true }],
    };
    schemaValidate(input, "a-writeoff");
    const b = boxesOf(input);
    expect(b["A30"]).toBeUndefined();
    expect(b["A35"]).toBe("6000.00");
    expect(b["A45"]).toBe("2025.00");
  });
});

describe("trading loss carried back", () => {
  const withCarryBack = (): ReturnInput => {
    const input = lossMakingInput();
    input.losses.carryBack = {
      priorPeriodStart: "2023-04-01",
      priorPeriodEnd: "2024-03-31",
      priorTaxableProfits: 40_000_00,
    };
    input.repayment = {
      bankName: "Example Bank",
      sortCode: "12-34-56",
      accountNumber: "12345678",
      accountName: "Example Trading Ltd",
    };
    return input;
  };

  it("validates against the HMRC v1.994 schema", () => {
    schemaValidate(withCarryBack(), "carryback");
  });

  it("flags the earlier-period claim and reports the loss arising", () => {
    const input = withCarryBack();
    const comp = compute(input);
    expect(comp.tradingLossArising).toBeGreaterThan(0);
    const b = boxesOf(input);
    // Box 45: this return contains a claim affecting an earlier period.
    expect(b["45"]).toBe("yes");
    // Box 780: the loss arising, which the claim draws on.
    expect(b["780"]).toBe(`${Math.floor(comp.tradingLossArising / 100)}.00`);
    // Box 275: the same-period set-off the carry-back claim implies.
    expect(b["275"]).toBe(`${Math.floor(comp.lossSetAgainstSamePeriod / 100)}.00`);
    // Bank details, so the repayment doesn't arrive as a cheque. The sort
    // code is transmitted without its separators.
    expect(b["925"]).toBe("123456");
    expect(b["930"]).toBe("12345678");
  });

  it("does not flag box 45 for an ordinary profitable return", () => {
    expect(boxesOf(sampleInput())["45"]).toBeUndefined();
  });
});

describe("qualifying donations", () => {
  const withDonations = (): ReturnInput => {
    const input = sampleInput();
    giveDonations(input, { charitable: 5_000_00, grassrootsBody: 1_000_00, grassrootsDirect: 4_000_00 });
    return input;
  };

  it("validates against the HMRC v1.994 schema", () => {
    schemaValidate(withDonations(), "donations");
  });

  it("deducts them at box 305, between boxes 300 and 315", () => {
    const input = withDonations();
    const comp = compute(input);
    const b = boxesOf(input);
    // Only the capped direct payments count towards the relief.
    expect(comp.qualifyingDonationsUsed).toBe(5_000_00 + 1_000_00 + 2_500_00);
    expect(b["305"]).toBe("8500.00");
    // Box 315 = box 300 − box 305, exactly as the guide states.
    const b300 = Number(b["300"]);
    const b315 = Number(b["315"]);
    expect(b300 - 8_500).toBe(b315);
  });

  it("omits box 305 when nothing was given", () => {
    expect(boxesOf(sampleInput())["305"]).toBeUndefined();
  });
});

describe("incidental UK property income", () => {
  const withProperty = (): ReturnInput => {
    const input = sampleInput();
    input.property = { grossReceipts: 5_200_00, expenses: 1_200_00 };
    return input;
  };

  it("validates against the HMRC v1.994 schema", () => {
    schemaValidate(withProperty(), "property");
  });

  it("puts only the net property profit in box 190 and includes it in box 235", () => {
    const input = withProperty();
    const comp = compute(input);
    const b = boxesOf(input);
    expect(b["170"]).toBe("250.00");
    expect(b["190"]).toBe("4000.00");
    expect(b["235"]).toBe(
      `${comp.wholePounds.profitsBeforeOtherDeductions / 100}.00`,
    );
    expect(Number(b["235"])).toBe(Number(b["165"]) + Number(b["170"]) + Number(b["190"]));
  });

  it("states a nil box 190 when expenses exactly equal gross receipts", () => {
    const input = withProperty();
    input.property!.expenses = input.property!.grossReceipts;
    expect(boxesOf(input)["190"]).toBe("0.00");
  });
});

describe("all three at once", () => {
  it("validates against the HMRC v1.994 schema", () => {
    const input = lossMakingInput();
    giveDonations(input, { charitable: 500_00, grassrootsBody: 0, grassrootsDirect: 0 });
    input.losses.carryBack = {
      priorPeriodStart: "2023-04-01",
      priorPeriodEnd: "2024-03-31",
      priorTaxableProfits: 30_000_00,
    };
    input.participatorLoans = {
      repaidBeforePeriodEnd: true,
      loans: [{ name: "Jane Doe", amount: 8_000_00 }],
      repayments: [{ name: "Jane Doe", amount: 3_000_00, date: "2025-10-01" }],
    };
    input.repayment = {
      bankName: "Example Bank",
      sortCode: "123456",
      accountNumber: "12345678",
      accountName: "Example Trading Ltd",
    };
    schemaValidate(input, "combined");
    const b = boxesOf(input);
    expect(b["45"]).toBe("yes");
    expect(b["95"]).toBe("yes");
    expect(b["A5"]).toBe("yes");
    expect(b["480"]).toBe("1687.50");
  });
});
