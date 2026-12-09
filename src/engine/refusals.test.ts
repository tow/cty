import { describe, expect, it } from "vitest";
import { validate } from "./refusals.ts";
import { overInstalmentThreshold } from "./payment.ts";
import type { ReturnInput } from "../model/types.ts";
import { answeredSupportedScope, registerIdentity } from "../testing/eligibility.ts";
import { supportedReturnInput } from "../testing/return.ts";
import { isDormant } from "./dormant.ts";
import { registerLastAccountsMicro, registerPriorYear } from "./register.ts";

function base(): ReturnInput {
  const zero = { total: 0, disallowable: 0 };
  return {
    schemaVersion: 1,
    ...answeredSupportedScope(),
    company: {
      status: "ordinary",
      legalForm: "shares",
      name: "Checks Ltd", registrationNumber: "12345678", utr: "1234567890",
      periodStart: "2024-04-01", periodEnd: "2025-03-31",
      associatedCompanies: 0, directorName: "Jane Doe", accountsApprovedOn: "2026-01-15", principalActivity: "Software development", averageEmployees: 2,
    },
    income: { turnover: 100_000_00, otherIncome: 0 },
    expenses: {
      costOfSales: { ...zero }, staffCosts: { ...zero }, premisesCosts: { ...zero },
      repairsAndMaintenance: { ...zero }, generalAdmin: { total: 10_000_00, disallowable: 0 },
      motorAndTravel: { ...zero }, advertising: { ...zero }, legalAndProfessional: { ...zero },
      bankChargesAndInterest: { ...zero }, depreciationAndDisposalLosses: 0, otherExpenses: { ...zero },
    },
    capitalAllowances: { mainPoolBroughtForward: 0, additionsQualifyingForAIA: 0, disposalProceeds: 0 },
    losses: { broughtForward: 0 },
    balanceSheet: {
      current: {
        fixedAssets: 10_000_00, debtors: 10_000_00, cashAtBankAndInHand: 80_000_00,
        creditorsDueWithinOneYear: 30_000_00, creditorsDueAfterOneYear: 0,
        calledUpShareCapital: 100_00, profitAndLossReserve: 69_900_00,
      },
    },
  };
}

const errors = (i: ReturnInput) => validate(i).filter((f) => f.severity === "error");
const warnings = (i: ReturnInput) => validate(i).filter((f) => f.severity === "warning");

describe("names HMRC's form will not accept", () => {
  it("names the characters and the plain letters to use", () => {
    const input = supportedReturnInput();
    input.company.name = "Ålesund Trading Ltd";
    input.company.directorName = "Tomás Ó Briain";
    const errors = validate(input).filter((f) => f.severity === "error");
    expect(errors.find((f) => f.field === "company.name")?.message).toContain("Write Å as A");
    expect(errors.find((f) => f.field === "company.directorName")?.message).toContain("á as a");
  });
  it("holds the transcribed character set to the schema's own pattern", async () => {
    const { readFileSync } = await import("node:fs");
    const { HMRC_NAME_CHARACTERS } = await import("./refusals.ts");
    const index = JSON.parse(readFileSync(new URL("../testing/schematron-rules.json", import.meta.url), "utf8")) as { nameCharacterPattern: string };
    expect(HMRC_NAME_CHARACTERS.source).toBe(`^${index.nameCharacterPattern}$`);
  });
  it("accepts the punctuation the form allows", () => {
    const input = supportedReturnInput();
    input.company.name = "O'Neill & Sons (UK) Ltd";
    input.company.directorName = "Sean O'Brien-Smith";
    expect(validate(input).filter((f) => f.severity === "error")).toEqual([]);
  });
});

describe("a dormant company (D15)", () => {
  const dormant = () => {
    const input = supportedReturnInput();
    input.company.dormant = true;
    input.income.turnover = 0;
    input.expenses.generalAdmin.total = 0;
    return input;
  };
  it("is accepted with nothing entered, and needs no principal activity", () => {
    const input = dormant();
    input.company.principalActivity = "";
    expect(validate(input).filter((f) => f.severity === "error")).toEqual([]);
  });
  it("a tick alongside any figure, section or claim is refused as a contradiction, beside the box", () => {
    for (const enter of [
      (i: ReturnInput) => { i.income.otherIncome = 1_00; },
      (i: ReturnInput) => { i.expenses.staffCosts.total = 1_00; },
      (i: ReturnInput) => { i.capitalAllowances.mainPoolBroughtForward = 1_00; },
      (i: ReturnInput) => { i.losses.broughtForward = 1_00; },
      (i: ReturnInput) => { i.property = { grossReceipts: 1_00, expenses: 0, confirmedIncidental: true }; },
      (i: ReturnInput) => { i.participatorLoans = { loans: [{ name: "Jane Doe", amount: 1_000_00 }], repayments: [], confirmedNoPart3Claim: true }; },
    ]) {
      const input = dormant();
      enter(input);
      expect(isDormant(input)).toBe(true);
      expect(validate(input).filter((f) => f.severity === "error").map((f) => [f.field, f.code])).toContainEqual(["company.dormant", "input.dormant-with-figures"]);
    }
  });
});

describe("identity facts against the register they were read from (D14)", () => {
  const contradiction = (i: ReturnInput) =>
    errors(i).filter((f) => f.code === "input.identity-contradicts-register").map((f) => f.field);

  it("accepts register facts that agree with the stored type string, for every form and status", () => {
    for (const form of ["shares", "guarantee"] as const) {
      for (const status of ["ordinary", "cic"] as const) {
        expect(contradiction(supportedReturnInput(status, form)), `${status}/${form}`).toEqual([]);
      }
    }
  });

  it("refuses a hand-edited form, status or entity beside the register's statement", () => {
    for (const edit of [
      (i: ReturnInput) => { i.company.legalForm = "guarantee"; i.company.guaranteeAmountPerMember = 100; },
      (i: ReturnInput) => { i.company.status = "cic"; i.company.cic = {}; },
      (i: ReturnInput) => { i.eligibility!.identity!.registerType = "Limited liability partnership"; },
      (i: ReturnInput) => { i.eligibility!.identity!.registerSubtype = "Community Interest Company"; },
      (i: ReturnInput) => { i.eligibility!.identity!.registerType = "Something the register never says"; },
    ]) {
      const input = supportedReturnInput();
      edit(input);
      expect(contradiction(input)).toEqual(["eligibility.legalEntity"]);
    }
    const cic = supportedReturnInput("cic");
    cic.company.status = "ordinary";
    delete cic.company.cic;
    expect(contradiction(cic)).toEqual(["eligibility.legalEntity"]);
  });

  it("refuses register facts read for another registration number, once the number is well formed", () => {
    const input = supportedReturnInput();
    input.company.registrationNumber = "SC123456";
    expect(contradiction(input)).toEqual(["eligibility.legalEntity"]);
    expect(errors(input).find((f) => f.code === "input.identity-contradicts-register")?.message).toContain("for company 12345678, not SC123456");
    input.company.registrationNumber = "sc123456";
    expect(contradiction(input)).toEqual(["eligibility.legalEntity"]);
    input.company.registrationNumber = "SC12";
    expect(contradiction(input)).toEqual([]);
    input.company.registrationNumber = " 12345678 ";
    expect(contradiction(input)).toEqual([]);
  });

  it("leaves answered and unanswered facts, and refused entities, to their own findings", () => {
    const answered = supportedReturnInput();
    answered.eligibility!.identity = { source: "answered" };
    answered.company.legalForm = "guarantee";
    answered.company.guaranteeAmountPerMember = 100;
    expect(contradiction(answered)).toEqual([]);

    const unanswered = supportedReturnInput();
    delete unanswered.company.status;
    expect(contradiction(unanswered)).toEqual([]);
    expect(errors(unanswered).map((f) => f.code)).toContain("scope.unanswered.company.status");

    const refused = supportedReturnInput();
    refused.eligibility!.legalEntity = "llp";
    expect(contradiction(refused)).toEqual([]);
    expect(errors(refused).map((f) => f.code)).toContain("scope.entity.llp");
  });
});

describe("the prior-year column against the register (D14)", () => {
  const PRIOR = {
    calledUpShareCapitalNotPaid: 0, fixedAssets: 0, debtors: 0, cashAtBankAndInHand: 0,
    creditorsDueWithinOneYear: 0, creditorsDueAfterOneYear: 0, calledUpShareCapital: 0, profitAndLossReserve: 0,
  };
  const refused = (i: ReturnInput) =>
    errors(i).filter((f) => f.code === "input.prior-year-contradicts-register").map((f) => f.field);
  /** The supported return (period from 1 April 2024) with the register's dates. */
  const withRegister = (dates: { registerIncorporated?: string; registerLastAccountsMadeUpTo?: string }, prior: boolean) => {
    const input = supportedReturnInput();
    Object.assign(input.eligibility!.identity!, dates);
    if (prior) input.balanceSheet.prior = { ...PRIOR };
    else delete input.balanceSheet.prior;
    return input;
  };

  it("requires the column when the register lists accounts made up to before the period", () => {
    const input = withRegister({ registerIncorporated: "2020-01-01", registerLastAccountsMadeUpTo: "2024-03-31" }, false);
    expect(registerPriorYear(input)).toBe("required");
    expect(refused(input)).toEqual(["balanceSheet.prior"]);
    expect(errors(input).find((f) => f.field === "balanceSheet.prior")?.message).toContain("made up to 31 March 2024");
    expect(refused(withRegister({ registerLastAccountsMadeUpTo: "2024-03-31" }, true))).toEqual([]);
  });

  it("rules the column out for a period starting at incorporation, or before any accounts are filed", () => {
    for (const dates of [{ registerIncorporated: "2024-04-01" }, { registerIncorporated: "2023-10-01" }]) {
      expect(registerPriorYear(withRegister(dates, true))).toBe("none");
      expect(refused(withRegister(dates, true))).toEqual(["balanceSheet.prior"]);
      expect(refused(withRegister(dates, false))).toEqual([]);
    }
    // This period's accounts filed first: it is still the first period.
    expect(registerPriorYear(withRegister({ registerIncorporated: "2024-04-01", registerLastAccountsMadeUpTo: "2025-03-31" }, true))).toBe("none");
  });

  it("asks when the register cannot say, and never judges answered facts or another company's", () => {
    // This period's accounts filed first, after an earlier period: the register does not say whether there was one.
    expect(registerPriorYear(withRegister({ registerIncorporated: "2020-01-01", registerLastAccountsMadeUpTo: "2025-03-31" }, false))).toBeUndefined();
    expect(registerPriorYear(withRegister({}, true))).toBeUndefined();
    const answered = withRegister({ registerLastAccountsMadeUpTo: "2024-03-31" }, false);
    answered.eligibility!.identity!.source = "answered";
    expect(refused(answered)).toEqual([]);
    const another = withRegister({ registerLastAccountsMadeUpTo: "2024-03-31" }, false);
    another.company.registrationNumber = "SC123456";
    expect(registerPriorYear(another)).toBeUndefined();
  });
});

describe("periods past the tabled financial years", () => {
  it("refuses a period ending after the last tabled FY rather than guessing its rates", () => {
    const i = base();
    i.company.periodStart = "2026-04-02";
    i.company.periodEnd = "2027-04-01";
    expect(errors(i).map((f) => f.message)).toContainEqual(
      expect.stringContaining("tax rates for periods ending by 2027-03-31"),
    );
  });

  it("accepts the last tabled period end", () => {
    const i = base();
    i.company.periodStart = "2026-04-01";
    i.company.periodEnd = "2027-03-31";
    expect(errors(i).map((f) => f.message).join("\n")).not.toContain("tax rates for periods");
  });
});

describe("input plausibility checks", () => {
  it("accepts the base case with no errors", () => {
    expect(errors(base())).toEqual([]);
  });

  it("accepts a UTR with HMRC's printed trailing K", () => {
    const i = base();
    i.company.utr = "1234567890K";
    expect(errors(i).filter((f) => f.field === "company.utr")).toEqual([]);
  });

  it("rejects a period that has not ended yet", () => {
    const i = base();
    const future = new Date(Date.now() + 200 * 86_400_000).toISOString().slice(0, 10);
    const start = new Date(Date.now() - 200 * 86_400_000).toISOString().slice(0, 10);
    i.company.periodStart = start;
    i.company.periodEnd = future;
    expect(errors(i).some((f) => f.message.includes("hasn't ended"))).toBe(true);
  });

  it("warns when the name lacks Limited/Ltd, unless the register supplied the company", () => {
    const i = base();
    i.eligibility!.identity = { source: "answered" };
    i.company.name = "Checks Trading Co";
    expect(warnings(i).some((f) => f.field === "company.name")).toBe(true);
    i.company.name = "Checks Limited";
    expect(warnings(i).some((f) => f.field === "company.name")).toBe(false);
    // Read from the register, the lookup says whether the name typed is its name.
    const fromRegister = base();
    fromRegister.company.name = "Good Things CIC";
    expect(fromRegister.eligibility?.identity?.source).toBe("register");
    expect(warnings(fromRegister).some((f) => f.field === "company.name")).toBe(false);
  });

  it("asks for the accounts' approval date, after the period and not in the future (D32)", () => {
    const i = base();
    delete i.company.accountsApprovedOn;
    expect(errors(i).find((f) => f.field === "company.accountsApprovedOn")?.message)
      .toBe("Enter the date the directors approved the accounts: the day you signed them off as final, after the period ended.");
    i.company.accountsApprovedOn = i.company.periodEnd;
    expect(errors(i).find((f) => f.field === "company.accountsApprovedOn")?.message).toContain("after the period ends");
    i.company.accountsApprovedOn = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
    expect(errors(i).find((f) => f.field === "company.accountsApprovedOn")?.message).toContain("in the future");
    i.company.accountsApprovedOn = "2025-02-30";
    expect(errors(i).some((f) => f.field === "company.accountsApprovedOn")).toBe(true);
    // A dormant company attaches no accounts, so nothing asks for it.
    const dormant = base();
    delete dormant.company.accountsApprovedOn;
    dormant.company.dormant = true;
    expect(errors(dormant).some((f) => f.field === "company.accountsApprovedOn")).toBe(false);
  });

  it("rejects negative cash with the overdraft hint", () => {
    const i = base();
    i.balanceSheet.current.cashAtBankAndInHand = -5_000_00;
    expect(errors(i).some((f) => f.message.includes("overdraft"))).toBe(true);
  });

  it("rejects negative share capital and debtors", () => {
    const i = base();
    i.balanceSheet.current.calledUpShareCapital = -1_00;
    i.balanceSheet.current.debtors = -1_00;
    const es = errors(i);
    expect(es.some((f) => f.message.includes("share capital"))).toBe(true);
    expect(es.some((f) => f.message.includes("Debtors"))).toBe(true);
  });

  it("warns on zero share capital", () => {
    const i = base();
    i.balanceSheet.current.calledUpShareCapital = 0;
    i.balanceSheet.current.profitAndLossReserve = 70_000_00;
    expect(warnings(i).some((f) => f.message.includes("share capital is £0"))).toBe(true);
  });

  it("warns on staff costs with zero employees", () => {
    const i = base();
    i.expenses.staffCosts = { total: 20_000_00, disallowable: 0 };
    i.company.averageEmployees = 0;
    expect(warnings(i).some((f) => f.field === "company.averageEmployees")).toBe(true);
  });

  it("holds the donations, with the rest of the list, to the expenses they are part of (D30)", () => {
    const i = base();
    i.expenses.otherExpenses = { total: 500_00, disallowable: 0 };
    i.donations = { charitable: 500_00, grassrootsBody: 0, grassrootsDirect: 0 };
    const listErrors = (input: ReturnInput) => errors(input).filter((f) => f.field === "expenses.notAllowable" || f.field.startsWith("donations"));
    const rows = ["costOfSales", "staffCosts", "premisesCosts", "repairsAndMaintenance", "generalAdmin", "motorAndTravel",
      "advertising", "legalAndProfessional", "bankChargesAndInterest"] as const;
    for (const key of rows) i.expenses[key] = { total: 0, disallowable: 0 };
    expect(listErrors(i)).toEqual([]);
    i.expenses.notAllowable = { entertaining: 1_00 };
    expect(listErrors(i).map((f) => f.field)).toEqual(["expenses.notAllowable"]);
    i.expenses.notAllowable = {};
    i.donations.charitable = 501_00;
    expect(listErrors(i).map((f) => f.field)).toEqual(["donations.charitable"]);
  });

  it("does not warn about interest received: the hint under the box says what goes there (D29)", () => {
    const i = base();
    i.income.otherIncome = 120_00;
    expect(warnings(i).filter((f) => f.field === "income.otherIncome")).toEqual([]);
  });

  it("warns on depreciation with no fixed assets", () => {
    const i = base();
    i.expenses.depreciationAndDisposalLosses = 1_000_00;
    i.balanceSheet.current.fixedAssets = 0;
    expect(warnings(i).some((f) => f.message.includes("depreciation"))).toBe(true);
  });

  it("warns when creditors are smaller than the tax due", () => {
    const i = base();
    // ~£90k profit → ~£20k tax; creditors only £3k.
    i.balanceSheet.current.creditorsDueWithinOneYear = 3_000_00;
    i.balanceSheet.current.profitAndLossReserve = 96_900_00;
    const w = warnings(i).find((f) => f.message.includes("tax due on these figures"));
    expect(w).toBeDefined();
  });

  it("warns when first-year reserves exceed profit after tax", () => {
    const i = base();
    // Reserve £69,900 with ~£90k profit-before-tax: after ~£20k tax the
    // profit after tax is ~£72k — fine. Push the reserve above it.
    i.balanceSheet.current.profitAndLossReserve = 79_900_00;
    i.balanceSheet.current.cashAtBankAndInHand = 90_000_00;
    const w = warnings(i).find((f) => f.message.includes("Reserves can only"));
    expect(w).toBeDefined();
  });

  it("stays quiet on the reserve check when a prior year explains it", () => {
    const i = base();
    i.balanceSheet.prior = { ...i.balanceSheet.current, profitAndLossReserve: 40_000_00 };
    // Movement 29,900 is well under profit after tax.
    expect(warnings(i).some((f) => f.message.includes("Reserves can only"))).toBe(false);
  });
});

describe("derived-reserve era checks", () => {
  it("rejects unpaid share capital exceeding the called-up capital", () => {
    const i = base();
    i.balanceSheet.current.calledUpShareCapitalNotPaid = 200_00; // capital is £100
    expect(errors(i).some((f) => f.message.includes("cannot exceed the called-up"))).toBe(true);
  });

  it("counts unpaid share capital as an asset in the balance equation", () => {
    const i = base();
    // Swap £1 of cash for £1 of unpaid share capital: still balances.
    i.balanceSheet.current.calledUpShareCapitalNotPaid = 1_00;
    i.balanceSheet.current.cashAtBankAndInHand = 80_000_00 - 1_00;
    expect(errors(i).filter((f) => f.message.includes("does not balance"))).toEqual([]);
  });

  it("checks last year's column balances too, under last year's reserve", () => {
    const i = base();
    i.balanceSheet.prior = { ...i.balanceSheet.current, profitAndLossReserve: 40_000_00 };
    const lastYear = () => errors(i).filter((f) => f.field === "balanceSheet.prior.profitAndLossReserve");
    const p0 = i.balanceSheet.prior;
    expect(lastYear()[0]?.message).toMatch(/^Last year's balance sheet does not balance/);
    // A negative amount reads as the Balance sheet step writes it: the minus before the pound sign.
    p0.profitAndLossReserve = -10_000_00;
    expect(lastYear()[0]?.message).toContain("plus the profit and loss reserve is −£9,900.00");
    p0.profitAndLossReserve = 40_000_00;
    const p = i.balanceSheet.prior;
    // Make the cash whatever balances the column.
    p.cashAtBankAndInHand = p.calledUpShareCapital + p.profitAndLossReserve + p.creditorsDueWithinOneYear +
      p.creditorsDueAfterOneYear - p.fixedAssets - p.debtors - (p.calledUpShareCapitalNotPaid ?? 0);
    expect(lastYear()).toEqual([]);
  });

  it("points at an empty opening reserve when this year's sheet is short", () => {
    const i = base();
    i.balanceSheet.prior = {
      calledUpShareCapitalNotPaid: 0, fixedAssets: 0, debtors: 0, cashAtBankAndInHand: 0,
      creditorsDueWithinOneYear: 0, creditorsDueAfterOneYear: 0, calledUpShareCapital: 0, profitAndLossReserve: 0,
    };
    i.balanceSheet.current.cashAtBankAndInHand += 5_000_00;
    const msg = errors(i).find((f) => f.field === "balanceSheet")?.message ?? "";
    expect(msg).toContain("Last year's reserve is £0.00");
  });

  it("warns on dividends beyond distributable profits", () => {
    const i = base();
    i.dividendsPaid = 80_000_00; // profit after tax is ~£69,900
    const w = warnings(i).find((f) => f.field === "dividendsPaid");
    expect(w?.message).toContain("distributable");
  });

  it("accepts lawful dividends quietly", () => {
    const i = base();
    i.dividendsPaid = 10_000_00;
    expect(warnings(i).some((f) => f.field === "dividendsPaid")).toBe(false);
  });
});

describe("companies limited by guarantee", () => {
  function guaranteeCompany(): ReturnInput {
    const input = base();
    input.eligibility!.identity = registerIdentity("guarantee");
    input.company.legalForm = "guarantee";
    input.company.guaranteeAmountPerMember = 100;
    input.balanceSheet.current.calledUpShareCapital = 0;
    input.balanceSheet.current.profitAndLossReserve += 100_00;
    return input;
  }

  it("accepts a positive per-member guarantee and reconciles equity to reserves alone", () => {
    const input = guaranteeCompany();
    expect(errors(input)).toEqual([]);
    expect(warnings(input).some((f) => f.message.includes("share capital is £0"))).toBe(false);
  });

  it("requires a positive guarantee amount", () => {
    const input = guaranteeCompany();
    input.company.guaranteeAmountPerMember = 0;
    expect(errors(input).some((f) => f.field === "company.guaranteeAmountPerMember")).toBe(true);
  });

  it("rejects share capital and unpaid share capital", () => {
    const input = guaranteeCompany();
    input.balanceSheet.current.calledUpShareCapital = 100;
    input.balanceSheet.current.calledUpShareCapitalNotPaid = 100;
    expect(errors(input).some((f) => f.message.includes("has no share capital"))).toBe(true);
  });

  it("uses distribution language and asks for an articles check", () => {
    const input = guaranteeCompany();
    input.dividendsPaid = 100_00;
    const messages = warnings(input)
      .filter((f) => f.field === "dividendsPaid")
      .map((f) => f.message);
    expect(messages.some((message) => message.includes("distributed") && message.includes("articles"))).toBe(true);
    expect(messages.every((message) => !message.startsWith("Dividends"))).toBe(true);
  });
});

describe("community interest companies", () => {
  function cicCompany(legalForm: "shares" | "guarantee" = "shares"): ReturnInput {
    const input = base();
    input.eligibility!.identity = registerIdentity(legalForm, "cic");
    input.company.status = "cic";
    input.company.cic = {};
    if (legalForm === "guarantee") {
      input.company.legalForm = "guarantee";
      input.company.guaranteeAmountPerMember = 100;
      input.balanceSheet.current.calledUpShareCapital = 0;
      input.balanceSheet.current.profitAndLossReserve += 100_00;
    }
    return input;
  }

  it("accepts ordinary-trading share and guarantee CICs without changing the tax case", () => {
    expect(errors(cicCompany("shares"))).toEqual([]);
    expect(errors(cicCompany("guarantee"))).toEqual([]);
  });


  it("warns about the separate CIC34 treatment of performance-related interest", () => {
    const input = cicCompany();
    expect(warnings(input).some((finding) =>
      finding.code === "regulatory.cic-performance-interest"
    )).toBe(false);
    input.expenses.bankChargesAndInterest.total = 100_00;
    expect(errors(input)).toEqual([]);
    expect(warnings(input).some((finding) =>
      finding.code === "regulatory.cic-performance-interest" && finding.message.includes("detailed CIC34")
    )).toBe(true);
  });

  it("requires capped-dividend allocation and rejects impossible values", () => {
    const missing = cicCompany();
    missing.dividendsPaid = 10_000_00;
    delete missing.company.cic!.dividendsSubjectToCap;
    expect(errors(missing).some((finding) => finding.field === "company.cic.dividendsSubjectToCap")).toBe(true);

    const excessive = cicCompany();
    excessive.dividendsPaid = 10_000_00;
    excessive.company.cic!.dividendsSubjectToCap = 10_001_00;
    expect(errors(excessive).some((finding) => finding.message.includes("cannot exceed total"))).toBe(true);

    const fractional = cicCompany();
    fractional.company.cic!.dividendsSubjectToCap = 0.5;
    expect(errors(fractional).some((finding) => finding.message.includes("whole number of pence"))).toBe(true);

    const negative = cicCompany();
    negative.company.cic!.dividendsSubjectToCap = -1;
    expect(errors(negative).some((finding) => finding.message.includes("cannot be negative"))).toBe(true);
  });

  it("accepts the exact 35% boundary and warns one penny above it", () => {
    const input = cicCompany();
    // The base case has £69,900 of distributable profits, so its cap is £24,465.
    input.dividendsPaid = 24_465_00;
    input.company.cic!.dividendsSubjectToCap = 24_465_00;
    expect(warnings(input).some((finding) =>
      finding.field === "company.cic.dividendsSubjectToCap" && finding.message.includes("35%")
    )).toBe(false);

    input.dividendsPaid += 1;
    input.company.cic!.dividendsSubjectToCap! += 1;
    expect(warnings(input).some((finding) =>
      finding.field === "company.cic.dividendsSubjectToCap" && finding.message.includes("35%")
    )).toBe(true);
  });

  it("allows exempt dividends but refuses owner distributions from a guarantee CIC", () => {
    const shares = cicCompany();
    shares.dividendsPaid = 10_000_00;
    shares.company.cic!.dividendsSubjectToCap = 0;
    expect(errors(shares)).toEqual([]);

    const guarantee = cicCompany("guarantee");
    guarantee.dividendsPaid = 100_00;
    expect(errors(guarantee).some((finding) => finding.message.includes("cannot pay owner distributions"))).toBe(true);
  });

  it("rejects stale CIC details on an ordinary company", () => {
    const input = cicCompany();
    input.eligibility!.identity = registerIdentity("shares");
    input.company.status = "ordinary";
    expect(errors(input).some((finding) => finding.field === "company.cic")).toBe(true);
  });
});

/**
 * ATED (TODO item 3). The Annual Tax on Enveloped Dwellings attaches to
 * HOLDING a UK dwelling over £500,000, not to letting one, so it reaches
 * ordinary trading companies CTY already serves — and nothing on an FRS 105
 * balance sheet can reveal it, because property is carried at cost.
 */
describe("residential property and ATED", () => {
  it("warns when the company says it owns residential property", () => {
    const i = base();
    i.balanceSheet.ownsResidentialProperty = true;
    const w = warnings(i).find((f) => f.field === "balanceSheet.ownsResidentialProperty");
    expect(w?.message).toContain("Enveloped Dwellings");
    expect(w?.message).toContain("£500,000");
  });

  it("is a warning, not a refusal — the CT600 itself is still right", () => {
    const i = base();
    i.balanceSheet.ownsResidentialProperty = true;
    expect(errors(i)).toEqual([]);
  });

  it("says nothing when the question is unanswered or answered no", () => {
    const unanswered = base();
    expect(
      warnings(unanswered).some((f) => f.field === "balanceSheet.ownsResidentialProperty"),
    ).toBe(false);
    const no = base();
    no.balanceSheet.ownsResidentialProperty = false;
    expect(warnings(no).some((f) => f.field === "balanceSheet.ownsResidentialProperty")).toBe(
      false,
    );
  });

  it("reaches a trading company with no property income at all", () => {
    // The trap: a flat on the balance sheet, no rent, and the CT600 would
    // never mention ATED.
    const i = base();
    i.balanceSheet.ownsResidentialProperty = true;
    expect(i.income.otherIncome).toBe(0);
    expect(warnings(i).some((f) => f.field === "balanceSheet.ownsResidentialProperty")).toBe(
      true,
    );
  });
});

describe("CATO incidental property-income boundary", () => {
  const withProperty = (): ReturnInput => {
    const input = base();
    input.property = {
      grossReceipts: 5_200_00,
      expenses: 1_200_00,
      confirmedIncidental: true,
    };
    return input;
  };

  it("accepts gross receipts at £5,200 and expenses equal to receipts", () => {
    const input = withProperty();
    input.property!.expenses = 5_200_00;
    expect(errors(input)).toEqual([]);
  });

  it("refuses gross receipts one penny over £5,200", () => {
    const input = withProperty();
    input.property!.grossReceipts = 5_200_01;
    const finding = errors(input).find((f) => f.field === "property.grossReceipts");
    expect(finding?.message).toContain("over £5,200");
    expect(finding?.message).toContain("other Corporation Tax software");
  });

  it("refuses a property loss one penny beyond the boundary", () => {
    const input = withProperty();
    input.property!.expenses = input.property!.grossReceipts + 1;
    const finding = errors(input).find((f) => f.field === "property.expenses");
    expect(finding?.message).toContain("property loss");
    expect(finding?.message).toContain("accountant");
  });

  it("refuses property activity without trade income", () => {
    const input = withProperty();
    input.income.turnover = 0;
    const finding = errors(input).find((f) => f.field === "property");
    expect(finding?.message).toContain("only activity is letting property");
    expect(finding?.message).toContain("other Corporation Tax software");
  });

  it("takes bank charges and interest in the expenses as the trade's once the property list is confirmed (D5, amended 2026-12-08)", () => {
    const input = withProperty();
    input.expenses.bankChargesAndInterest.total = 150_00;
    expect(errors(input).filter((f) => f.field.startsWith("expenses"))).toEqual([]);
    // Interest on borrowing for the property is a line on that list, refused there.
    delete input.property!.confirmedIncidental;
    expect(errors(input).map((f) => f.code)).toContain("scope.unanswered.property.confirmedIncidental");
  });

  it("requires the confirmation that none of the signposted property situations applies (D14)", () => {
    const input = withProperty();
    delete input.property!.confirmedIncidental;
    const finding = errors(input).find((f) => f.field === "property.confirmedIncidental");
    expect(finding?.code).toBe("scope.unanswered.property.confirmedIncidental");
  });
});

/** D35: nothing is asked about earlier years; a refusal names the company's own figures. */
describe("micro-entity limits and quarterly instalments, as the owner reads them", () => {
  const overTwo = (): ReturnInput => {
    const input = supportedReturnInput();
    input.company.averageEmployees = 11;
    input.balanceSheet.current.cashAtBankAndInHand += 600_000_00;
    input.balanceSheet.current.creditorsDueAfterOneYear += 600_000_00;
    return input;
  };
  const previousYear = (input: ReturnInput) => {
    const capital = input.balanceSheet.current.calledUpShareCapital;
    input.balanceSheet.prior = {
      calledUpShareCapitalNotPaid: 0, fixedAssets: 0, debtors: 0, cashAtBankAndInHand: capital,
      creditorsDueWithinOneYear: 0, creditorsDueAfterOneYear: 0, calledUpShareCapital: capital, profitAndLossReserve: 0,
    };
  };
  const at = (input: ReturnInput) => validate(input).filter((f) => f.field === "company.microEntity");
  const microLastYear = (input: ReturnInput, madeUpTo = "2024-03-31", type = "Micro company accounts") => {
    const identity = input.eligibility!.identity!;
    identity.registerIncorporated = "2015-01-01";
    identity.registerLastAccountsMadeUpTo = madeUpTo;
    identity.registerLastAccountsType = type;
  };

  it("serves a company over the limits only when the register shows micro-entity accounts for last year, and asks nothing", () => {
    const input = overTwo();
    previousYear(input);
    // The register cannot say: refused, with the company's own figures.
    expect(at(input).map((f) => f.code)).toEqual(["scope.accounts.micro-size-limits"]);
    expect(at(input)[0]!.message).toBe(
      "The company is too big for the micro-entity accounts CTY prepares. " +
        "It has 11 employees (limit 10) and £700,000 of fixed assets, debtors and cash (limit £316,000). " +
        "Last year's accounts weren't micro-entity accounts, so it can't be over the limits for a year. Use other Corporation Tax software or an accountant.");
    // Micro company accounts made up to the day before this period: its first year over, and served.
    microLastYear(input);
    expect(at(input)).toEqual([]);
    expect(validate(input).filter((f) => f.severity === "error")).toEqual([]);
    // Any other type of accounts does not show it.
    microLastYear(input, "2024-03-31", "Total exemption full accounts");
    expect(at(input).map((f) => f.code)).toEqual(["scope.accounts.micro-size-limits"]);
    // Nor accounts that are this period's own, with none before them.
    microLastYear(input, input.company.periodEnd);
    expect(at(input).map((f) => f.code)).toEqual(["scope.accounts.micro-size-limits"]);
    // This period's accounts filed before the tax return: last year's are the ones before them.
    const identity = input.eligibility!.identity!;
    identity.registerEarlierAccounts = [{ madeUpTo: "2024-03-31", type: "Micro company accounts" }, { madeUpTo: "2023-03-31", type: "Total exemption full accounts" }];
    expect(at(input)).toEqual([]);
    identity.registerEarlierAccounts = [{ madeUpTo: "2024-03-31", type: "Total exemption full accounts" }, { madeUpTo: "2023-03-31", type: "Micro company accounts" }];
    expect(at(input).map((f) => f.code)).toEqual(["scope.accounts.micro-size-limits"]);
    expect(at(input)[0]!.message).toContain("Last year's accounts weren't micro-entity accounts, so it can't be over the limits for a year.");
  });

  it("says the register's accounts could not be read, not that there are none, when it did not read them", () => {
    const unread =
      "If last year's accounts were micro-entity accounts, it can be over the limits for one year: " +
      "go back to Your company to look them up again. Use other Corporation Tax software or an accountant.";
    // Accounts listed, their type not read from the filing history.
    const noType = overTwo();
    previousYear(noType);
    microLastYear(noType);
    delete noType.eligibility!.identity!.registerLastAccountsType;
    expect(at(noType).map((f) => f.code)).toEqual(["scope.accounts.micro-size-limits"]);
    expect(at(noType)[0]!.message).toContain(unread);
    // The register not reached, and the owner's own answers about the company.
    for (const source of ["unavailable", "answered"] as const) {
      const input = overTwo();
      previousYear(input);
      input.eligibility!.identity = { source };
      expect(at(input)[0]!.message).toContain(unread);
    }
    // Read, and another type: none found.
    microLastYear(noType, "2024-03-31", "Total exemption full accounts");
    expect(at(noType)[0]!.message).toContain("Last year's accounts weren't micro-entity accounts, so it can't be over the limits for a year. Use other");
    expect(at(noType)[0]!.message).not.toContain("look them up again");
  });

  it("reads micro-entity accounts on the register only from the 18 months before the period", () => {
    const input = overTwo();
    previousYear(input);
    // The period starts 1 April 2024. One year still to file between: micro then, within last year, micro now.
    microLastYear(input, "2023-03-31");
    expect(registerLastAccountsMicro(input)).toBe(true);
    // A last year of the full 18 months, 1 October 2022 to 31 March 2024: the year before's accounts end the day before it.
    microLastYear(input, "2022-09-30");
    expect(registerLastAccountsMicro(input)).toBe(true);
    // Older: two years over the limits could lie between.
    microLastYear(input, "2022-09-29");
    expect(registerLastAccountsMicro(input)).toBe(false);
    // Counted in months from the day after the accounts, whatever the month's length.
    input.company.periodStart = "2025-08-31";
    microLastYear(input, "2024-02-29");
    expect(registerLastAccountsMicro(input)).toBe(true);
    microLastYear(input, "2024-02-28");
    expect(registerLastAccountsMicro(input)).toBe(false);
    input.company.periodStart = "2024-04-01";
    microLastYear(input, "2022-03-31");
    expect(at(input).map((f) => f.code)).toEqual(["scope.accounts.micro-size-limits"]);
    // Within the limits this year, the gap changes nothing: nothing is asked or refused.
    const within = supportedReturnInput();
    previousYear(within);
    microLastYear(within, "2020-03-31");
    expect(validate(within).filter((f) => f.severity === "error")).toEqual([]);
  });

  it("refuses first accounts over the limits, and says they are the first only where the register says so", () => {
    const input = overTwo();
    expect(at(input).map((f) => f.code)).toEqual(["scope.accounts.micro-size-limits"]);
    expect(at(input)[0]!.message).toContain("Last year's accounts weren't micro-entity accounts, so it can't be over the limits for a year.");
    input.eligibility!.identity!.registerIncorporated = input.company.periodStart;
    expect(at(input).map((f) => f.code)).toEqual(["scope.accounts.micro-size-limits"]);
    // First accounts have no year over the limits allowed: the limits and what to do, nothing more.
    expect(at(input)[0]!.message).toBe(
      "The company is too big for the micro-entity accounts CTY prepares. " +
        "It has 11 employees (limit 10) and £700,000 of fixed assets, debtors and cash (limit £316,000). " +
        "Use other Corporation Tax software or an accountant.");
  });

  it("asks a company within the limits nothing about earlier years, and ignores an answer an older save holds", () => {
    const input = supportedReturnInput();
    previousYear(input);
    const before = validate(input);
    expect(before.filter((f) => f.severity === "error")).toEqual([]);
    // Saves from before D35 was rebuilt can hold either answer; neither is read.
    Object.assign(input.company, { withinMicroLimitsLastYear: false, overMicroLimitsBefore: true });
    expect(validate(input)).toEqual(before);
    const over = overTwo();
    previousYear(over);
    Object.assign(over.company, { withinMicroLimitsLastYear: true });
    expect(at(over).map((f) => f.code)).toEqual(["scope.accounts.micro-size-limits"]);
  });

  it("refuses profits over the instalment line with CTY's own figure, before any other error is fixed, and checks no figure of a refused return", () => {
    const input = supportedReturnInput();
    input.company.periodStart = "2025-07-01";
    input.company.periodEnd = "2026-06-30";
    input.company.accountsApprovedOn = "2026-07-15";
    input.income.turnover = 2_000_000_00;
    input.balanceSheet.current.cashAtBankAndInHand += 100;
    const findings = validate(input);
    // The balance sheet does not balance; the refusal stands beside that error.
    expect(findings.some((f) => f.field === "balanceSheet" && f.severity === "error")).toBe(true);
    const refusal = findings.find((f) => f.code === "scope.tax.quarterly-instalments")!;
    expect(refusal.message).toMatch(/^The company's taxable profit for 1 July 2025 to 30 June 2026 is £1,9[\d,]+\. CTY prepares returns for taxable profits up to £1,500,000\. Use other Corporation Tax software or an accountant\.$/);
    expect(findings.filter((f) => f.severity === "warning" && f.field.startsWith("balanceSheet"))).toEqual([]);
    // A figure the profit is worked out from is in error: the profit is not known.
    input.expenses.generalAdmin.total = -1;
    expect(validate(input).some((f) => f.code === "scope.tax.quarterly-instalments")).toBe(false);
  });

  it("divides the instalment line by one plus the associated companies, and says so", () => {
    const input = supportedReturnInput();
    input.company.periodStart = "2025-07-01";
    input.company.periodEnd = "2026-06-30";
    input.company.accountsApprovedOn = "2026-07-15";
    input.income.turnover = 810_000_00;
    const instalments = () => validate(input).find((f) => f.code === "scope.tax.quarterly-instalments");
    // Alone, £1.5m is the line: served.
    expect(instalments()).toBeUndefined();
    // One associated company: £750,000 (SI 1998/3175 reg 3(6)-(8)).
    input.company.associatedCompanies = 1;
    expect(instalments()!.message).toContain(
      "CTY prepares returns for taxable profits up to £750,000 for a company with one other company controlled by the same people. Use other");
    input.company.associatedCompanies = 2;
    expect(instalments()!.message).toContain("CTY prepares returns for taxable profits up to £500,000 for a company with 2 other companies controlled by the same people. ");
    // The £10,000 of tax is not divided, and profits at the divided line are not over it.
    expect(overInstalmentThreshold("2025-07-01", "2026-06-30", 750_000_00, 187_500_00, 1)).toMatchObject({ over: false, threshold: 750_000_00 });
    expect(overInstalmentThreshold("2025-07-01", "2026-06-30", 750_000_01, 187_500_00, 1).over).toBe(true);
    expect(overInstalmentThreshold("2025-07-01", "2026-06-30", 30_000_00, 10_000_00, 99).over).toBe(false);
  });

  it("says where the instalment line of a short period comes from", () => {
    const input = supportedReturnInput();
    input.company.periodStart = "2026-01-01";
    input.company.periodEnd = "2026-06-30";
    input.company.accountsApprovedOn = "2026-07-15";
    input.income.turnover = 800_000_00;
    const instalments = () => validate(input).find((f) => f.code === "scope.tax.quarterly-instalments");
    // 181 days of a 365-day year: £1.5m reduced by days (reg 3(10), D27).
    expect(instalments()!.message).toContain(
      "CTY prepares returns for taxable profits up to £743,835 for a period this short (£1,500,000 for a year). Use other");
    input.income.turnover = 400_000_00;
    input.company.associatedCompanies = 1;
    expect(instalments()!.message).toContain(
      "CTY prepares returns for taxable profits up to £371,917 for a period this short (£1,500,000 for a year) and for a company with one other company controlled by the same people. ");
  });

  it("refuses a long period's loans at the tick, with no loan entered", () => {
    const input = supportedReturnInput();
    input.company.periodStart = "2025-06-10";
    input.company.periodEnd = "2026-06-30";
    const refused = () => validate(input).filter((f) => f.code === "scope.long-period.ct600a").map((f) => [f.severity, f.field]);
    expect(refused()).toEqual([]);
    input.participatorLoans = { loans: [], repayments: [] };
    expect(refused()).toEqual([["error", "participatorLoans"]]);
    delete input.participatorLoans;
    expect(refused()).toEqual([]);
  });

  it("says a long period needs two returns without sending the owner away", () => {
    const input = supportedReturnInput();
    input.company.periodStart = "2025-06-10";
    input.company.periodEnd = "2026-06-30";
    const note = validate(input).find((f) => f.field === "company.period")!;
    expect(note.message).toMatch(/CTY prepares both, unless a director or shareholder owed the company money at the end of the period\.$/);
    expect(note.message).not.toContain("Use other Corporation Tax software");
  });
});
