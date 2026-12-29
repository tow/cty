import { describe, expect, it } from "vitest";
import type { ReturnInput } from "../model/types.ts";
import { supportedReturnInput } from "../testing/return.ts";
import { OTHER_SOFTWARE } from "./exclusions.ts";
import { validate } from "./refusals.ts";

/*
 * What an owner is told when the balance sheet is out. The return used here
 * owes £20,100 of Corporation Tax on £9,900 of other short-term debts. Each
 * message is checked by the figures and names in it, never by its sentences.
 */

const TAX = 20_100_00;
const NOT_ALLOWED = "“Costs HMRC doesn't allow against tax”";
const CREDITORS = "“Money the company owes, due within one year (creditors)”";

/** A return whose owner typed `typed`, with CTY's tax added, and cash moved by `cash`. */
function sheet(typed: number, cash = 0, form: "shares" | "guarantee" = "shares"): ReturnInput {
  const input = supportedReturnInput("ordinary", form);
  input.balanceSheet.otherCreditorsWithinOneYear = typed;
  input.balanceSheet.current.creditorsDueWithinOneYear = typed + TAX;
  input.balanceSheet.current.cashAtBankAndInHand += cash;
  return input;
}
const errorsOn = (input: ReturnInput, field: string) =>
  validate(input).filter((f) => f.severity === "error" && f.field === field).map((f) => f.message);
const outBy = (input: ReturnInput) => {
  const found = errorsOn(input, "balanceSheet");
  expect(found).toHaveLength(1);
  return found[0]!;
};
/**
 * What an owner with net assets too low is told, in order: the creditors box,
 * then that tax paid early is outside CTY, then any other cause. The tax is
 * never to be entered as a cost, and debtors are never suggested.
 */
function expectSafeOrder(message: string): void {
  const [lead, creditors, early, other, ...rest] = message.split("\n");
  expect(rest).toEqual([]);
  expect(lead).toContain("out by");
  expect(creditors).toContain(CREDITORS);
  expect(lead! + creditors!).toContain("Corporation Tax");
  expect(early).toContain(OTHER_SOFTWARE);
  expect(other).toContain("the company owns");
  expect(other).toContain("Corporation Tax");
  expect(message.slice(0, message.indexOf(other!))).not.toMatch(/\bcost\b/);
  expect(message).not.toMatch(/debtors|owed to the company/);
}
/**
 * What an owner with net assets too high is told, in order: Corporation Tax
 * is not to be in the expenses, nor added to what is owed; then an empty
 * reserve last year, when there is one; then anything else missing.
 */
function expectTaxOutOfExpenses(message: string, lines = 3): void {
  const [lead, tax, ...rest] = message.split("\n");
  expect(rest).toHaveLength(lines - 2);
  expect(lead).toContain("is more than");
  expect(tax).toContain("Corporation Tax");
  expect(tax).toContain("expenses");
  expect(tax).toContain(NOT_ALLOWED);
  expect(tax).toContain("the company owes");
  expect(rest.join()).not.toContain("Corporation Tax");
  expect(rest.at(-1)).toContain("income");
}
const amounts = (message: string) => message.match(/£[\d,.]*\d|\b\d+p\b/g) ?? [];

describe("a balance sheet that is out", () => {
  it("passes once the owner's own figure leaves the tax out", () => {
    expect(errorsOn(sheet(9_900_00), "balanceSheet")).toEqual([]);
  });

  it("gives the gap alone, once, and which side is lower", () => {
    const low = outBy(sheet(9_900_00, -5_000_00));
    const high = outBy(sheet(9_900_00, 5_000_00));
    expect(amounts(low)).toEqual(["£5,000"]);
    expect(amounts(high)).toEqual(["£5,000"]);
    expect(low).toContain("“Net assets” is less than “Capital and reserves”");
    expect(high).toContain("“Net assets” is more than “Capital and reserves”");
    expect(outBy(sheet(9_900_00, 50))).toContain("50p");
  });

  it("names a guarantee company's own side, and no share capital", () => {
    const input = sheet(9_900_00, 5_000_00, "guarantee");
    const said = outBy(input);
    expect(said).toContain("“Members’ funds”");
    expect(said).not.toContain("share");
  });

  it("out by exactly the tax: names the figure typed and the figure it would become", () => {
    const said = outBy(sheet(30_000_00));
    expect(said).toContain(CREDITORS);
    expect(amounts(said)).toEqual(["£20,100", "£30,000", "£9,900"]);
    // Only if it was included: the owner may never have put the tax in.
    expect(said).toMatch(/\bIf the £30,000\b/);
    expectSafeOrder(said);
  });

  it("gives the changed figure to the penny, so that typing it balances the sheet", () => {
    const input = sheet(30_000_00);
    input.income.turnover += 123_45;
    const tax = 20_132_59;
    // Turnover up £123.45 and tax up £32.59, in a draft whose £30,000 took the tax in.
    input.balanceSheet.current.profitAndLossReserve += 123_45 - (tax - TAX);
    input.balanceSheet.current.cashAtBankAndInHand += 123_45 - (tax - TAX);
    input.balanceSheet.current.creditorsDueWithinOneYear = 30_000_00 + tax;
    const before = errorsOn(input, "balanceSheet");
    const change = amounts(before[0]!).at(-1)!;
    const pence = Math.round(Number(change.replace(/[£,]/g, "")) * 100);
    expect(pence).toBe(30_000_00 - tax);
    input.balanceSheet.otherCreditorsWithinOneYear = pence;
    input.balanceSheet.current.creditorsDueWithinOneYear = pence + tax;
    expect(errorsOn(input, "balanceSheet")).toEqual([]);
  });

  it("lower by any gap: the creditors box first, then tax paid early, then what else is missing", () => {
    for (const gap of [1, 50, 5_000_00, 20_000_00, TAX - 1, TAX, TAX + 1, 60_000_00]) {
      const said = outBy(sheet(9_900_00, -gap));
      expect(amounts(said), String(gap)).toHaveLength(1);
      expectSafeOrder(said);
      expectSafeOrder(outBy(sheet(9_900_00, -gap, "guarantee")));
    }
  });

  it("gives a figure to change to only when the gap is the tax to the penny", () => {
    for (const off of [-50, -1, 1, 50]) {
      const said = outBy(sheet(30_000_00, off));
      expect(amounts(said), String(off)).toHaveLength(1);
      expectSafeOrder(said);
    }
  });

  it("a figure too small to include the tax is not said to", () => {
    // £5,000 typed, and the sheet is out by the tax for some other reason.
    const said = outBy(sheet(5_000_00, -TAX - 4_900_00));
    expect(amounts(said)).toEqual(["£20,100"]);
    expectSafeOrder(said);
    expect(amounts(outBy(sheet(TAX, -9_900_00)))).toEqual(["£20,100", "£20,100", "£0"]);
  });

  it("out by the tax the other way: never invites the owner to add it a second time", () => {
    for (const gap of [1, 5_000_00, TAX - 1, TAX, TAX + 1]) {
      const said = outBy(sheet(9_900_00, gap));
      expect(amounts(said), String(gap)).toHaveLength(1);
      expect(said).not.toContain(CREDITORS);
      expectTaxOutOfExpenses(said);
      expectTaxOutOfExpenses(outBy(sheet(9_900_00, gap, "guarantee")));
    }
    const empty = sheet(9_900_00, 5_000_00);
    empty.balanceSheet.prior = { ...empty.balanceSheet.current, fixedAssets: 0, debtors: 0, cashAtBankAndInHand: 100_00,
      creditorsDueWithinOneYear: 0, calledUpShareCapital: 100_00, profitAndLossReserve: 0 };
    expectTaxOutOfExpenses(outBy(empty), 4);
    expect(outBy(empty).split("\n")[2]).toContain("31 March 2024");
    empty.balanceSheet.current.cashAtBankAndInHand -= 10_000_00;
    expect(outBy(empty)).not.toContain("31 March 2024");
  });

  it("lower: a side typed too high is among the last things to check, share capital only where there is any", () => {
    for (const [form, share] of [["shares", true], ["guarantee", false]] as const) {
      const last = outBy(sheet(9_900_00, -5_000_00, form)).split("\n").at(-1)!;
      expect(last).toContain("after one year");
      expect(last.includes("share capital"), form).toBe(share);
    }
  });

  it("out by exactly the tax: the figure to change to is for the whole tax, not an unpaid part", () => {
    // £5,000 paid early, and the unpaid £15,100 in with £9,900 of other debts.
    const said = outBy(sheet(25_000_00, -5_000_00));
    expect(amounts(said)).toEqual(["£20,100", "£25,000", "£4,900"]);
    expect(said.split("\n")[1]).toMatch(/\bincludes all\b/);
    expectSafeOrder(said);
  });

  it("says nothing of CTY's tax where CTY added none", () => {
    const old = supportedReturnInput();
    old.balanceSheet.current.creditorsDueWithinOneYear += TAX;
    expect(outBy(old)).not.toContain("Corporation Tax");
    // Nor where the tax is nothing.
    const loss = supportedReturnInput();
    loss.balanceSheet.otherCreditorsWithinOneYear = loss.balanceSheet.current.creditorsDueWithinOneYear;
    loss.balanceSheet.current.cashAtBankAndInHand -= 5_000_00;
    expect(outBy(loss)).not.toContain("Corporation Tax");
    // Too high, another period's tax may be in the expenses, but CTY has added none.
    loss.balanceSheet.current.cashAtBankAndInHand += 10_000_00;
    const [, tax, last, ...rest] = outBy(loss).split("\n");
    expect(tax).toContain("Corporation Tax");
    expect(tax).toContain("expenses");
    expect(tax).toContain(NOT_ALLOWED);
    expect(tax).not.toMatch(/CTY|the company owes/);
    expect(last).toContain("the company owes");
    expect(rest).toEqual([]);
    // A club claiming exemption pays none.
    loss.company.casc = true;
    expect(outBy(loss)).not.toContain("Corporation Tax");
  });

  it("last year's column gives its gap and side the same way", () => {
    const input = sheet(9_900_00);
    input.balanceSheet.prior = {
      fixedAssets: 0, stocks: 0, debtors: 0, cashAtBankAndInHand: 50_00,
      creditorsDueWithinOneYear: 0, creditorsDueAfterOneYear: 0, calledUpShareCapital: 100_00, profitAndLossReserve: 0,
    };
    const [said] = errorsOn(input, "balanceSheet.prior.profitAndLossReserve");
    expect(amounts(said!)).toEqual(["£50"]);
    expect(said).toContain("“Net assets” is less than");
  });
});

describe("the owner's own creditors figure", () => {
  const FIELD = "balanceSheet.current.creditorsDueWithinOneYear";
  it("is refused when negative, though the tax makes the total positive", () => {
    const input = sheet(-5_000_00, -14_900_00);
    expect(input.balanceSheet.current.creditorsDueWithinOneYear).toBeGreaterThan(0);
    expect(errorsOn(input, FIELD)).toHaveLength(1);
    // Negative both ways is still one mistake.
    expect(errorsOn(sheet(-50_000_00), FIELD)).toHaveLength(1);
    expect(errorsOn(sheet(0), FIELD)).toEqual([]);
  });
});
