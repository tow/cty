// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from "vitest";
import { FIGURE_LOST, validate } from "../engine/refusals.ts";
import { readSavedReturn } from "../model/savedReturn.ts";
import type { ReturnInput } from "../model/types.ts";
import { copyViolations } from "../testing/copyRules.ts";
import { full } from "../testing/fullReturn.ts";
import { supportedReturnInput } from "../testing/return.ts";

/**
 * What CTY can't read as a number is never counted as 0, or as some other
 * number. It is held as a figure too large to keep is (lostFigure.test.ts):
 * an error at its box, until it is given again.
 */
vi.mock("@tauri-apps/api/core", () => ({ invoke: () => Promise.resolve(null) }));

interface Api { load: (text: string) => boolean; save: () => string; state: () => ReturnInput; showStep: (i: number) => void }
let api: Api;
beforeAll(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  localStorage.setItem("cty-notice-accepted", "1");
  await import("./main.ts");
  api = (globalThis as unknown as { __ctyTest: Api }).__ctyTest;
});

/** A return with nothing wrong once CTY has added its tax: the owner's own part of the creditors is given. */
const wholeReturn = (): ReturnInput => {
  const input = supportedReturnInput();
  input.balanceSheet.otherCreditorsWithinOneYear = 9_900_00;
  return input;
};
const open = (input: ReturnInput, step: number) => {
  expect(api.load(JSON.stringify({ input }))).toBe(true);
  api.showStep(step);
};
const control = (key: string) => document.querySelector<HTMLInputElement>(`[data-field-control="${key}"]`)!;
function type(box: HTMLInputElement, value: string): void {
  box.value = value;
  box.dispatchEvent(new Event("input", { bubbles: true }));
}
const leave = (box: HTMLInputElement) => box.dispatchEvent(new Event("change", { bubbles: true }));
/** A browser gives a number box holding anything else no value, and says it is bad input. */
function typeInNumberBox(box: HTMLInputElement, value: string, badInput: boolean): void {
  Object.defineProperty(box, "validity", { configurable: true, value: { badInput } });
  type(box, badInput ? "" : value);
}
const errors = (input = api.state()) => validate(input).filter((f) => f.severity === "error");
const lost = (input?: ReturnInput) => errors(input).filter((f) => f.message === FIGURE_LOST).map((f) => f.field);
const DEBTORS = "balanceSheet.current.debtors";

const UNREADABLE = ["bad", "300o", "£3k", "(500)", "1.2.3", "-", ".", "£", ",", "1e3", "0x10", "1.000,50", "100,000 approx", "£500 £600", "10-20", "−500", "9".repeat(310), "Infinity", "NaN"];
const READABLE: [string, number][] = [
  ["", 0], ["  ", 0], ["0", 0], ["0.00", 0], ["£1,234.5", 1_234_50], ["1 000", 1_000_00], ["1\u00a0000", 1_000_00], [" 12.34 ", 12_34],
  ["-500", -500_00], ["-£500", -500_00], ["£-500", -500_00], ["+5", 5_00], [".5", 50], ["5.", 5_00],
];

describe("text in a box for money", () => {
  it.each(UNREADABLE)("is held as unreadable, at its box, at Review and when opened again: %s", (text) => {
    open(wholeReturn(), 4);
    const box = control(DEBTORS);
    type(box, text);
    leave(box);
    expect(lost()).toEqual([DEBTORS]);
    expect(box.getAttribute("aria-invalid")).toBe("true");
    expect(box.value).toBe(text); // There to be corrected.
    const file = api.save();
    expect(lost(readSavedReturn(file) as ReturnInput)).toEqual([DEBTORS]);
    for (const reopened of [false, true]) {
      if (reopened) expect(api.load(file)).toBe(true);
      api.showStep(5);
      expect(document.querySelector(`.finding.error[data-field="${DEBTORS}"]`)?.textContent).toContain(FIGURE_LOST);
      expect(document.querySelector("[data-documents], iframe, #confirm-accuracy")).toBeNull();
      api.showStep(6);
      expect(document.querySelector("[data-held]")).not.toBeNull();
      expect(document.querySelector(".walk")).toBeNull();
    }
    api.showStep(4);
    type(control(DEBTORS), "10,000");
    leave(control(DEBTORS));
    expect(errors()).toEqual([]);
    expect(control(DEBTORS).value).toBe("10,000");
  });

  it.each(READABLE)("is still read when it is a number, or nothing: %j", (text, pence) => {
    open(wholeReturn(), 4);
    const box = control(DEBTORS);
    type(box, text);
    leave(box);
    expect(api.state().balanceSheet.current.debtors).toBe(pence);
    expect(lost()).toEqual([]);
  });

  it("is held in every box for money on every step", () => {
    const tried = new Set<string>();
    for (const loans of [false, true]) {
      const input = wholeReturn();
      input.balanceSheet.prior = { ...input.balanceSheet.current };
      input.dividendsPaid = 0;
      if (loans) input.participatorLoans = structuredClone(full().participatorLoans!);
      for (let step = 1; step < 5; step++) {
        open(input, step);
        const boxes = document.querySelectorAll('input[inputmode="decimal"]').length;
        for (let i = 0; i < boxes; i++) {
          open(input, step);
          const box = document.querySelectorAll<HTMLInputElement>('input[inputmode="decimal"]')[i]!;
          const key = box.getAttribute("data-field-control")!;
          type(box, "bad");
          leave(box);
          expect(lost(), key).toHaveLength(1);
          expect(box.getAttribute("aria-invalid"), key).toBe("true");
          tried.add(key);
        }
      }
    }
    for (const key of ["income.turnover", "expenses.generalAdmin", "expenses.depreciationAndDisposalLosses", "capitalAllowances.equipmentBroughtIn",
      "balanceSheet.prior.profitAndLossReserve", "balanceSheet.current.creditorsDueWithinOneYear", "dividendsPaid"]) expect(tried).toContain(key);
    expect(tried.size).toBeGreaterThan(30);
  }, 60_000);

  it("in what the company owes, leaves the total right once corrected, even while the tax can't be worked out", () => {
    for (const [name, prepareInput] of [
      ["the tax known", () => {}],
      ["the dates wrong", (i: ReturnInput) => { i.company.periodEnd = "soon"; }],
      ["sent before CTY added the tax", () => { localStorage.setItem("cty-awaiting-hmrc", JSON.stringify({ sentAt: "2026-02-01T00:00:00Z", testInLive: false })); }],
    ] as [string, (i: ReturnInput) => void][]) {
      const input = supportedReturnInput();
      prepareInput(input);
      try {
        open(input, 4);
        const before = structuredClone(api.state().balanceSheet);
        const box = control("balanceSheet.current.creditorsDueWithinOneYear");
        const typed = box.value;
        for (const text of ["bad", typed]) type(box, text);
        leave(box);
        expect(api.state().balanceSheet, name).toEqual(before);
      } finally {
        localStorage.removeItem("cty-awaiting-hmrc");
      }
    }
  });
});

describe("what was typed and couldn't be read", () => {
  const CASH = "balanceSheet.current.cashAtBankAndInHand";
  it("is still in its box after another step and after a redraw, until it is put right or another return is opened", () => {
    open(wholeReturn(), 4);
    type(control(CASH), "1,100 approx");
    leave(control(CASH));
    api.showStep(5);
    document.querySelector<HTMLButtonElement>(`.finding[data-field="${CASH}"] button`)!.click();
    expect(document.activeElement).toBe(control(CASH));
    expect(control(CASH).value).toBe("1,100 approx");
    expect(control(CASH).getAttribute("aria-invalid")).toBe("true");
    const tick = control("balanceSheet.ownsResidentialProperty");
    tick.click();
    tick.dispatchEvent(new Event("change", { bubbles: true }));
    expect(control(CASH).value).toBe("1,100 approx");
    // The same file opened again is a return that never held the text.
    expect(api.load(api.save())).toBe(true);
    api.showStep(4);
    expect(control(CASH).value).toBe("");
    expect(lost()).toEqual([CASH]);
    type(control(CASH), "x");
    leave(control(CASH));
    type(control(CASH), "80,000");
    leave(control(CASH));
    api.showStep(4);
    expect(control(CASH).value).toBe("80,000");
  });

  it("stays with its own box where two share a place, and with its row when one above is removed", () => {
    const input = wholeReturn();
    input.expenses.generalAdmin.disallowable = 1_00;
    input.participatorLoans = { loans: [{ name: "A", amount: 1_00 }, { name: "B", amount: 2_00 }], repayments: [] };
    open(input, 2);
    const both = () => [...document.querySelectorAll<HTMLInputElement>('[data-field-control="expenses.generalAdmin"]')];
    for (const [i, text] of ["one?", "two?"].entries()) { type(both()[i]!, text); leave(both()[i]!); }
    api.showStep(2);
    expect(both().map((box) => box.value)).toEqual(["one?", "two?"]);
    api.showStep(3);
    const amount = (row: number) => document.querySelectorAll<HTMLInputElement>(`[data-field-control="participatorLoans.loans[${row}]"]`)[1]!;
    for (const row of [0, 1]) { type(amount(row), `row ${row}`); leave(amount(row)); }
    [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "Remove")!.click();
    expect(amount(0).value).toBe("row 1");
  });
});

describe("an unreadable figure and the size of the company", () => {
  it("never makes a refusal, alone or with another", () => {
    const start = wholeReturn();
    const paths: string[][] = [];
    const walk = (value: unknown, at: string[]) => {
      if (typeof value === "number") paths.push(at);
      else if (value && typeof value === "object") for (const [key, v] of Object.entries(value)) walk(v, [...at, key]);
    };
    const { schemaVersion: _, ...rest } = start;
    walk(rest, []);
    const lose = (input: ReturnInput, path: string[]) => {
      const part = path.slice(0, -1).reduce((o, key) => o[key], input as any);
      part[path.at(-1)!] = Infinity;
    };
    const refused = (input: ReturnInput) => errors(input).filter((f) => f.code?.startsWith("scope.") && !f.code.startsWith("scope.unanswered.")).map((f) => f.code);
    expect(refused(start)).toEqual([]);
    for (const a of paths) for (const b of paths) {
      const input = structuredClone(start);
      lose(input, a);
      lose(input, b);
      expect(refused(input), `${a.join(".")} and ${b.join(".")}`).toEqual([]);
    }
    // Two limits the company is known to be over still refuse it.
    const big = wholeReturn();
    big.company.averageEmployees = 11;
    big.income.turnover = 2_000_000_00;
    expect(refused(big)).not.toEqual([]);
    lose(big, ["balanceSheet", "current", "debtors"]);
    expect(refused(big)).not.toEqual([]);
  });
});

describe.each(["company.associatedCompanies", "company.averageEmployees"] as const)("text in the count box %s", (key) => {
  const held = () => api.state().company[key.split(".")[1] as "averageEmployees"];
  it("is held as unreadable until a number is given", () => {
    const input = wholeReturn();
    input.company.associatedCompanies = 2;
    input.company.averageEmployees = 2;
    for (const [text, badInput] of [["two", true], ["2-", true], ["1e3", false]] as const) {
      open(input, 1);
      const box = control(key);
      typeInNumberBox(box, text, badInput);
      leave(box);
      expect(lost(), text).toEqual([key]);
      expect(box.getAttribute("aria-invalid"), text).toBe("true");
      expect(lost(readSavedReturn(api.save()) as ReturnInput), text).toEqual([key]);
      api.showStep(5);
      expect(document.querySelector(`.finding.error[data-field="${key}"]`), text).not.toBeNull();
      api.showStep(1);
      for (const [given, count] of [["3", 3], ["", 0], ["0", 0]] as const) {
        typeInNumberBox(control(key), given, false);
        leave(control(key));
        expect(held()).toBe(count);
        expect(errors()).toEqual([]);
      }
    }
  });

  it("is an error, not another number, when it isn't a whole number of them", () => {
    for (const text of ["-3", "2.5"]) {
      open(wholeReturn(), 1);
      typeInNumberBox(control(key), text, false);
      leave(control(key));
      expect(held()).toBe(Number(text));
      expect(control(key).value).toBe(text);
      expect(errors().map((f) => f.field), text).toEqual([key]);
      expect(control(key).getAttribute("aria-invalid")).toBe("true");
      for (const f of errors()) expect(copyViolations(key, f.message)).toEqual([]);
    }
  });
});
