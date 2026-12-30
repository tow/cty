// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import type { ReturnInput } from "../model/types.ts";
import { situationExclusionsFor } from "../engine/exclusions.ts";
import { microEntityTest, microLimitsPassed } from "../engine/refusals.ts";
import { supportedReturnInput } from "../testing/return.ts";

/*
 * The notes on the balance sheet name the rows that feed a figure by a short
 * name kept beside each row (Toby, 30 December 2026, in place of D34's full
 * labels where several rows are listed). What feeds a total is found by
 * typing in each row and seeing which total moves, and which way.
 */

const SHEET = 4;
type Form = "shares" | "guarantee";
type Change = (input: ReturnInput) => void;
interface Api {
  load: (text: string) => boolean; showStep: (i: number) => void; state: () => ReturnInput;
  balanceSheetRows: () => [string, string, string, string?][];
}
const api = () => (globalThis as unknown as { __ctyTest: Api }).__ctyTest;

beforeAll(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  localStorage.setItem("cty-notice-accepted", "1");
  await import("./main.ts");
});

const box = (key: string) => document.querySelector<HTMLInputElement>(`[data-field-control="balanceSheet.current.${key}"]`);
const pounds = (text: string) => Number(text.replace(/[^\d.]/g, "")) * (/[−-]/.test(text) ? -1 : 1);
const total = (side: string) => pounds(document.getElementById(`sheet-current-${side}`)!.textContent!);
const linesIn = (within: Element) => [...within.querySelectorAll(".note-line")].map((line) => line.textContent!);
/** A total's note, one text per line. */
const note = (side: string) => linesIn(document.getElementById(`sheet-current-${side}`)!.previousElementSibling!);
/** What a note lists after "Add:" or "Subtract:". */
const listed = (lines: string[], sign: "Add" | "Subtract") =>
  lines.filter((line) => line.startsWith(`${sign}: `)).flatMap((line) => line.slice(sign.length + 2).split(", "));
const named = (side: string, sign: "Add" | "Subtract") => listed(note(side), sign).sort();

const club: Change = (input) => { input.company.casc = true; };
const filed: Change = (input) => { input.hmrcFiling = { filedOn: "2026-02-01", source: "owner" }; };
const withLastYear: Change = (input) => { input.balanceSheet.prior = { ...input.balanceSheet.current }; };
const CASES: [string, Form, Change, { tax: boolean; unpaid: boolean; taxInside?: true }][] = [
  ["a company with shares", "shares", () => {}, { tax: true, unpaid: true }],
  ["one with last year's column", "shares", withLastYear, { tax: true, unpaid: true }],
  ["a guarantee company", "guarantee", () => {}, { tax: true, unpaid: false }],
  ["an exempt club", "shares", club, { tax: false, unpaid: false }],
  ["an exempt club with unpaid shares to clear", "shares", (i) => { club(i); i.balanceSheet.current.calledUpShareCapitalNotPaid = 1_00; }, { tax: false, unpaid: true }],
  ["an exempt club limited by guarantee", "guarantee", club, { tax: false, unpaid: false }],
  ["a filed exempt club", "shares", (i) => { club(i); filed(i); }, { tax: false, unpaid: false }],
  ["a return filed before CTY added the tax", "shares", (i) => { delete i.balanceSheet.otherCreditorsWithinOneYear; filed(i); }, { tax: false, unpaid: true, taxInside: true }],
  ["a return filed since", "shares", filed, { tax: true, unpaid: true }],
];

function open(form: Form, change: Change, status: "ordinary" | "cic" = "ordinary"): void {
  const input = supportedReturnInput(status, form);
  input.balanceSheet.otherCreditorsWithinOneYear = 9_900_00;
  change(input);
  expect(api().load(JSON.stringify(input))).toBe(true);
  api().showStep(SHEET);
}

describe("the notes under the balance sheet's totals", () => {
  for (const [name, form, change, shows] of CASES) {
    it(`name every row on the screen that feeds each total, and nothing else: ${name}`, () => {
      open(form, change);
      const add = new Set<string>(), subtract = new Set<string>(), capital = new Set<string>();
      for (const [key, , short] of api().balanceSheetRows()) {
        const control = box(key);
        if (!control) continue;
        const before = [total("netAssets"), total("capitalAndReserves")] as const;
        const was = control.value;
        const typed = (value: string) => { control.value = value; control.dispatchEvent(new Event("input", { bubbles: true })); };
        typed(String(Number(was.replace(/,/g, "")) + 1_000));
        const net = total("netAssets") - before[0], equity = total("capitalAndReserves") - before[1];
        typed(was);
        expect([Math.abs(net), Math.abs(equity)].sort((a, b) => a - b), key).toEqual([0, 1_000]);
        (equity ? capital : net > 0 ? add : subtract).add(short);
      }
      // The two rows CTY works out, by their own labels.
      const labels = [...document.querySelectorAll(".row-label")].map((l) => l.textContent!.toLowerCase());
      const tax = "this period's Corporation Tax", reserve = "profit and loss reserve";
      expect(document.getElementById("derived-tax") !== null).toBe(shows.tax);
      expect(labels.includes(tax.toLowerCase())).toBe(shows.tax);
      expect(labels.some((l) => l.endsWith(reserve))).toBe(true);
      expect(box("calledUpShareCapitalNotPaid") !== null).toBe(shows.unpaid);
      if (shows.tax) subtract.add(tax);

      expect(note("netAssets")).toHaveLength(2);
      expect(named("netAssets", "Add")).toEqual([...add].sort());
      expect(named("netAssets", "Subtract")).toEqual([...subtract].sort());
      if (form === "guarantee") {
        expect([...capital]).toEqual([]);
        expect(note("capitalAndReserves").join().toLowerCase()).toBe(`the ${reserve}`);
      } else {
        expect(named("capitalAndReserves", "Add")).toEqual([...capital, reserve].sort());
      }
      // The difference names the two totals above it, as this company has them.
      const other = document.getElementById("sheet-current-capitalAndReserves")!.previousElementSibling!.firstChild!.textContent!;
      expect(note("diff").join().toLowerCase()).toContain(`net assets minus ${other.toLowerCase()}`);
      for (const side of ["netAssets", "capitalAndReserves", "diff"]) expect(note(side).join()).not.toMatch(/[“”"]/);
    });
  }

  it("use names an owner can match: words of the row's own label", () => {
    const rows = api().balanceSheetRows();
    for (const [, , short] of rows) {
      // One name covers both creditors rows, so between them they hold its words.
      const labels = rows.filter(([, , s]) => s === short).map(([, label]) => label.toLowerCase()).join(" ");
      const words = short.replace("unpaid", "not paid").replace(/[()]/g, "").split(" ").filter((w) => w !== "and");
      for (const word of words) expect(labels, short).toContain(word);
    }
  });
});

describe("the size limit's assets", () => {
  const ASSETS = ["fixedAssets", "stocks", "debtors", "cashAtBankAndInHand"];
  const shortOf = (key: string) => api().balanceSheetRows().find(([k]) => k === key)![2];
  const NOT_ASSETS = ["creditorsDueWithinOneYear", "calledUpShareCapital"];

  it("are named by the balance sheet's short names in the opening list and in the refusal", () => {
    const over = supportedReturnInput();
    over.income.turnover = 2_000_000_00;
    over.balanceSheet.current.cashAtBankAndInHand = 900_000_00;
    const unpaid = structuredClone(over);
    unpaid.balanceSheet.current.calledUpShareCapitalNotPaid = 1_00;
    const list = (start?: string) => situationExclusionsFor(start).find((x) => x.id === "overMicroLimitsLastYear")!.text;
    for (const text of [list(), list("2024-04-01"), list("2025-04-06"), microLimitsPassed(over, microEntityTest(over)), microLimitsPassed(unpaid, microEntityTest(unpaid))]) {
      for (const key of ASSETS) expect(text).toContain(shortOf(key));
      for (const key of NOT_ASSETS) expect(text).not.toContain(shortOf(key));
      expect(text.includes(shortOf("calledUpShareCapitalNotPaid"))).toBe(text === microLimitsPassed(unpaid, microEntityTest(unpaid)));
      expect(text).not.toMatch(/[“”]/);
      // The list of assets is the whole of it: nothing owed comes into it.
      expect(text).not.toMatch(/\bow(e|es|ed)\b/);
    }
  });
});

describe("the reserve's note", () => {
  const lines = () => linesIn(document.getElementById("derived-reserve-why")!);
  const reserve = () => pounds(document.getElementById("derived-reserve")!.textContent!);
  const prior = (profitAndLossReserve: number): Change => (i) => { i.balanceSheet.prior = { ...i.balanceSheet.current, profitAndLossReserve }; };
  const loss: Change = (i) => { i.income.turnover = 5_000_00; };
  const directorOwes: Change = (i) => {
    i.income.turnover = 15_000_00;
    i.participatorLoans = { loans: [{ name: "A Director", amount: 20_000_00 }], repayments: [], confirmedNoPart3Claim: true };
  };
  const paid: Change = (i) => { i.dividendsPaid = 4_000_00; };
  const all = (...changes: Change[]): Change => (i) => changes.forEach((c) => c(i));
  /** Each case with how many amounts it adds and subtracts. */
  const EACH: [string, Form, "ordinary" | "cic", Change, number, number][] = [
    ["a first period", "shares", "ordinary", paid, 1, 1],
    ["a first period making a loss", "shares", "ordinary", loss, 0, 2],
    ["a later period", "shares", "ordinary", all(prior(7_000_00), paid), 2, 1],
    ["a later period making a loss", "shares", "ordinary", all(prior(7_000_00), loss, paid), 1, 2],
    // £5,000 profit, but £950 of tax on it and £6,750 on the loan.
    ["a profit making a loss once a director's loan is taxed", "shares", "ordinary", directorOwes, 0, 2],
    ["a reserve overdrawn last year", "shares", "ordinary", prior(-3_000_00), 2, 1],
    ["last year's reserve left empty", "shares", "ordinary", prior(0), 2, 1],
    ["a guarantee company's distributions", "guarantee", "ordinary", all(prior(7_000_00), paid), 2, 1],
    ["a guarantee CIC, with no box for a payout", "guarantee", "cic", prior(7_000_00), 2, 0],
    ["an exempt club paying nothing out", "shares", "ordinary", all(prior(7_000_00), club), 2, 0],
  ];
  for (const [name, form, status, change, adds, subtracts] of EACH) {
    it(`adds and subtracts to the reserve shown: ${name}`, () => {
      open(form, change, status);
      const [add, subtract] = [listed(lines(), "Add"), listed(lines(), "Subtract")];
      // An amount has its own comma, but no space after it.
      const amounts = (parts: string[]) => parts.map((part) => pounds(part.match(/−?£[\d,]+$/)![0]));
      expect([add.length, subtract.length]).toEqual([adds, subtracts]);
      const sum = (n: number[]) => n.reduce((a, b) => a + b, 0);
      expect(Math.abs(sum(amounts(add)) - sum(amounts(subtract)) - reserve())).toBeLessThanOrEqual(1);
      // A loss is a loss, subtracted, never a minus profit.
      expect([...add, ...subtract].filter((part) => part.includes("profit") && part.includes("−"))).toEqual([]);
      expect(subtract.some((part) => part.includes("loss"))).toBe(change === loss || name.includes("making a loss"));
      expect(lines().join().includes("distributions")).toBe(form === "guarantee" && status === "ordinary");
      if (change === directorOwes) {
        expect(amounts(subtract)).toEqual([2_700, 0]);
        expect(document.getElementById("derived-tax")!.textContent).toBe("£7,700");
      }
      // Where to change the figures: the tax, on a loan too, is worked out on the second step.
      for (const step of ["“Income & expenses”", "“Allowances & losses”"]) expect(lines().join(" ")).toContain(step);
      // The box below, only where there is one; and last year's column, only while it is empty.
      expect(lines().join(" ").includes("box below")).toBe(subtracts > 0);
      expect(lines().join(" ").includes("last accounts")).toBe(name.includes("left empty"));
    });
  }
});

describe("the loans card's note once some were repaid in the period", () => {
  it("excludes them from the rows below, not from the tick above", () => {
    open("shares", (i) => {
      i.participatorLoans = { loans: [{ name: "A Director", amount: 20_000_00 }], repayments: [], repaidBeforePeriodEnd: true, confirmedNoPart3Claim: true };
    });
    api().showStep(3);
    const tick = document.querySelector<HTMLInputElement>("#loans-repaid-before-end")!;
    expect(tick.checked).toBe(true);
    const card = tick.closest(".card")!;
    const note = [...card.querySelectorAll("p.muted")].find((p) => p.textContent!.startsWith("Exclude"))!;
    expect(note.textContent).toContain("rows below");
    expect(tick.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("the lines under the rows money goes in", () => {
  const says = (key: string) => box(key)!.previousElementSibling!.querySelector(".row-says")!.textContent!;
  const locked = () => document.querySelector("fieldset.locked") !== null;

  it("tell the owner what to include where they can type, and what is included once filed", () => {
    for (const [name, form, change] of CASES) {
      open(form, change);
      for (const key of ["debtors", "creditorsDueWithinOneYear"]) expect(says(key), `${name}, ${key}`).toMatch(locked() ? /^Includes / : /^Include /);
    }
  });

  it("have the tax excluded only where CTY's own row holds it, and the box can be typed in", () => {
    for (const [name, form, change, { tax, taxInside }] of CASES) {
      open(form, change);
      expect(/\bExclude\b.*Corporation Tax/.test(says("creditorsDueWithinOneYear")), name).toBe(tax && !locked());
      // In the figure itself only in a return from before CTY added it.
      expect(/^Include[^.]*Corporation Tax/.test(says("creditorsDueWithinOneYear")), name).toBe(taxInside === true);
    }
  });
});
