// @vitest-environment happy-dom
import { readdirSync, readFileSync } from "node:fs";
import { invoke } from "@tauri-apps/api/core";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReturnInput } from "../model/types.ts";
import { webfilingFigures } from "../ch/webfiling.ts";
import { OTHER_SOFTWARE } from "../engine/exclusions.ts";
import { balanceSheetSides, OTHER_CREDITORS, periodTax, validate } from "../engine/refusals.ts";
import { compute } from "../engine/compute.ts";
import { computeLongPeriod, isLongPeriod } from "../engine/longPeriod.ts";
import { prepare } from "../prepare.ts";
import { approvedAfter, supportedReturnInput } from "../testing/return.ts";

/** Run while CTY rebuilds a return's documents, before it has them. */
let whileRebuilding: () => void = () => {};
vi.mock("../prepare.ts", async (original) => {
  const real = await original<typeof import("../prepare.ts")>();
  return { ...real, prepare: async (...given: Parameters<typeof real.prepare>) => {
    const built = await real.prepare(...given);
    whileRebuilding();
    return built;
  } };
});
vi.mock("@tauri-apps/plugin-dialog", () => ({ ask: () => Promise.resolve(true), open: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => Promise.reject(new Error("no Tauri"))) }));

/*
 * This period's Corporation Tax is shown before the balance sheet and placed
 * in creditors by CTY; the owner types only what else the company owes. A
 * figure from an earlier CTY, which asked for one total, is separated
 * without changing the accounts, or kept as typed.
 */

const OTHER = "balanceSheet.otherCreditorsDueWithinOneYear";
const TOTAL = "balanceSheet.current.creditorsDueWithinOneYear";
const AWAITING = "cty-awaiting-hmrc";
const [INCOME, ALLOWANCES, SHEET, REVIEW, HOUSE] = [2, 3, 4, 5, 6];

interface Api {
  load: (text: string) => boolean;
  save: () => string;
  state: () => ReturnInput;
  showStep: (i: number) => void;
  /** As on a fresh start: no field yet left. */
  untouch: () => void;
}
let api: Api;

beforeAll(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  localStorage.setItem("cty-notice-accepted", "1");
  await import("./main.ts");
  api = (globalThis as unknown as { __ctyTest: Api }).__ctyTest;
});
beforeEach(() => { localStorage.removeItem(AWAITING); });

const load = (input: ReturnInput, step = SHEET): void => {
  expect(api.load(JSON.stringify({ input }))).toBe(true);
  api.showStep(step);
};
const box = (key: string) => document.querySelector<HTMLInputElement>(`[data-field-control="${key}"]`);
function type(key: string, value: string): void {
  const el = box(key)!;
  el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
}
const text = (id: string): string | undefined => document.getElementById(id)?.textContent ?? undefined;
const press = (label: string): void => [...document.querySelectorAll("button")].find((b) => b.textContent === label)!.click();
const pence = (shown: string): number => Math.round(Number(shown.replace(/[£,]/g, "").replace("−", "-")) * 100);
const sheet = () => api.state().balanceSheet;
const taxOf = (input: ReturnInput) => (isLongPeriod(input) ? computeLongPeriod(input).combined : compute(input)).totalTaxPayable;
const gap = (input: ReturnInput) => balanceSheetSides(input.balanceSheet.current, input.company.legalForm === "guarantee").diff;
const holds = (): void => expect(sheet().current.creditorsDueWithinOneYear).toBe(sheet().otherCreditorsDueWithinOneYear! + taxOf(api.state()));
const notice = () => document.querySelector(".split-notice");
/** The tax as Review or the end of Allowances & losses shows it: the amount, its date and the working. */
const taxShown = () => [...document.querySelectorAll(".to-pay, table.comp")].map((e) => e.textContent);

/** An older return: one typed creditors figure, the tax in it, and a sheet that balances. */
function older(change: (input: ReturnInput) => void = () => {}, other = 30_000_00): ReturnInput {
  const input = supportedReturnInput();
  change(input);
  input.company.accountsApprovedOn = approvedAfter(input.company.periodEnd);
  const comp = isLongPeriod(input) ? computeLongPeriod(input).combined : compute(input);
  const col = input.balanceSheet.current;
  col.creditorsDueWithinOneYear = other + comp.totalTaxPayable;
  col.profitAndLossReserve = (input.balanceSheet.prior?.profitAndLossReserve ?? 0) + comp.profitAfterTax - (input.dividendsPaid ?? 0);
  col.cashAtBankAndInHand += -gap(input);
  if (col.cashAtBankAndInHand < 0) {
    // More owed than owned: the rest is owed for longer.
    col.creditorsDueAfterOneYear -= col.cashAtBankAndInHand;
    col.cashAtBankAndInHand = 0;
  }
  expect(gap(input)).toBe(0);
  return input;
}

/** Drafts typed into 0.9.0's own screens and kept by it, before CTY added the tax. */
const DRAFTS = "src/model/saves/0.9.0-drafts";
const draft = (name: string): ReturnInput => JSON.parse(readFileSync(`${DRAFTS}/${name}.json`, "utf8")).input;

const loan = (repaid: number) => (input: ReturnInput) => {
  input.participatorLoans = { loans: [{ name: "Jane Doe", amount: 20_000_00 }], confirmedNoPart3Claim: true,
    repayments: repaid ? [{ name: "Jane Doe", amount: repaid, date: "2025-06-01" }] : [] };
  input.balanceSheet.current.debtors = 20_000_00;
};
const nothing = (input: ReturnInput): void => { input.income.turnover = 0; input.expenses.generalAdmin.total = 0; };
const KINDS: Record<string, () => ReturnInput> = {
  ordinary: () => older(),
  "with pence": () => older((i) => { i.income.turnover = 100_000_57; i.expenses.generalAdmin.total = 11_111_11; }, 300_33),
  loss: () => older((i) => { i.expenses.generalAdmin.total = 130_000_00; }),
  "loss carried back": () => older((i) => {
    i.expenses.generalAdmin.total = 130_000_00;
    i.losses.carryBack = { priorPeriodStart: "2023-04-01", priorPeriodEnd: "2024-03-31", priorTaxableProfits: 40_000_00 };
  }),
  "long first period": () => older((i) => { i.company.periodStart = "2024-01-01"; }),
  "director's loan": () => older(loan(0)),
  "loan part repaid": () => older(loan(8_000_00)),
  dormant: () => older((i) => { nothing(i); i.company.dormant = true; i.company.averageEmployees = 0; }),
  "exempt club": () => older((i) => {
    i.company.casc = true;
    i.casc = { income: { trading: 100_000_00, investment: 0, property: 0, giftAid: 0, otherSources: 0 },
      expenditure: { trading: 0, property: 0, generalAdmin: 10_000_00, other: 0 },
      assets: { tangibleDisposals: 0, tangibleAddedOrHeld: 0 }, confirmedAllExempt: true };
  }),
  "limited by guarantee": () => older((i) => Object.assign(i, supportedReturnInput("ordinary", "guarantee"))),
  "with last year": () => older((i) => { i.balanceSheet.prior = { ...i.balanceSheet.current }; i.dividendsPaid = 5_000_00; }),
};
const OPTIONS = { mode: "live", vendorId: "0000", productName: "CTY", productVersion: "0", now: new Date("2026-01-20T12:00:00Z") } as const;
/** Everything sent, without the moment it was sent. */
const sent = async (input: ReturnInput) => {
  const p = await prepare(input, OPTIONS as unknown as Parameters<typeof prepare>[1]);
  return p.parts.map((part) => part.submissionXml.replace(/<(GatewayTimestamp|Timestamp|TransactionID)>[^<]*/g, "<$1>"));
};

describe("the tax at the end of Allowances & losses", () => {
  it.each(Object.keys(KINDS))("is what Review & file shows: %s", (kind) => {
    load(KINDS[kind]!(), REVIEW);
    const atReview = taxShown();
    expect(atReview.length).toBeGreaterThan(0);
    api.showStep(ALLOWANCES);
    // A club's card already says why nothing is taxed.
    expect(taxShown()).toEqual(atReview);
    expect(document.querySelector(".tax-blocked")).toBeNull();
    // It comes last: no question follows it.
    const pay = document.querySelector(".to-pay")!;
    for (const control of document.querySelectorAll(".content [data-field-control]")) {
      expect(control.compareDocumentPosition(pay) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it("follows the figures as they are typed", () => {
    load(older(), ALLOWANCES);
    const before = taxShown();
    type("capitalAllowances.additionsQualifyingForAIA", "10000");
    expect(taxShown()).not.toEqual(before);
    expect(taxShown().join()).toContain((taxOf(api.state()) / 100).toLocaleString("en-GB", { minimumFractionDigits: 2 }));
  });

  it("shows no tax while an error stops it, and says what to fix, with a way there", () => {
    load(older((i) => { i.expenses.notAllowable = { entertaining: 5_000_00 } as never; }), ALLOWANCES);
    api.state().expenses.generalAdmin.total = 1_000_00;
    api.showStep(ALLOWANCES);
    expect(taxShown()).toEqual([]);
    const items = [...document.querySelectorAll<HTMLElement>(".tax-blocked [data-field]")];
    const errors = validate(api.state()).filter((f) => f.field.startsWith("expenses"));
    expect(errors.length).toBeGreaterThan(0);
    for (const e of errors) expect(items.find((el) => el.dataset["field"] === e.field)?.textContent).toContain(e.message);
    // What the tax does not rest on is not listed: the sheet no longer balancing, say.
    expect(items.every((el) => !el.dataset["field"]!.startsWith("balanceSheet"))).toBe(true);
    items[0]!.querySelector("button")!.click();
    expect(document.querySelector("h1")!.textContent).toBe("Income & expenses");
  });

  it("shows no tax before the period is entered, and says where to enter it", () => {
    const input = older();
    input.company.periodStart = "";
    load(input, ALLOWANCES);
    expect(taxShown()).toEqual([]);
    expect(document.querySelector('.tax-blocked [data-field="company.periodStart"] button')!.textContent).toBe("Go to Company details");
  });

  it.each([
    ["on this step", ALLOWANCES, (i: ReturnInput) => { i.capitalAllowances.additionsQualifyingForAIA = -1; }],
    ["on an earlier step", INCOME, (i: ReturnInput) => { i.income.turnover = -1; }],
  ] as const)("is where the balance sheet's button lands, for a mistake %s", (_where, step, spoil) => {
    load(older(spoil));
    const seen = vi.spyOn(Element.prototype, "scrollIntoView");
    press("Go to Allowances & losses");
    const blocked = document.querySelector(".tax-blocked")!;
    expect(seen.mock.contexts).toEqual([blocked]);
    seen.mockRestore();
    // The next Tab reaches the way to the mistake.
    expect(document.activeElement).toBe(blocked);
    const go = blocked.querySelector("button")!;
    if (step === ALLOWANCES) {
      go.click();
      expect(document.activeElement).toBe(box("capitalAllowances.additionsQualifyingForAIA"));
    } else expect(go.textContent).toBe("Go to Income & expenses");
  });

  it("shows no tax for a return CTY refuses, only where the refusal is", () => {
    load(older((i) => { i.income.turnover = 2_000_000_00; i.company.averageEmployees = 11; }), ALLOWANCES);
    expect(validate(api.state()).some((f) => f.code === "scope.accounts.micro-size-limits")).toBe(true);
    expect(taxShown()).toEqual([]);
    expect(document.querySelector(".tax-blocked")).toBeNull();
    expect(document.querySelectorAll(".finding.refusal")).toHaveLength(1);
    api.showStep(SHEET);
    expect(text("period-tax")).toBeFalsy();
  });
});

describe("creditors due within one year", () => {
  /** A new return, its period and figures in, the balance sheet still empty. */
  function fresh(): void {
    load(older());
    const s = sheet();
    s.otherCreditorsDueWithinOneYear = 0;
    Object.assign(s.current, { fixedAssets: 0, stocks: 0, debtors: 0, cashAtBankAndInHand: 0, creditorsDueWithinOneYear: 0, calledUpShareCapital: 0 });
    api.untouch();
    api.showStep(INCOME);
    api.showStep(SHEET);
  }

  it("asks for what else the company owes, and adds the tax itself", () => {
    fresh();
    expect(box(TOTAL)).toBeNull();
    expect(pence(text("period-tax")!)).toBe(20_100_00);
    type(OTHER, "30000");
    expect(sheet().current.creditorsDueWithinOneYear).toBe(50_100_00);
    expect(pence(text("creditors-total")!)).toBe(50_100_00);
    // WebFiling and the accounts are given the same total.
    const walk = webfilingFigures(api.state()).flatMap((g) => g.rows).find((r) => r.label.includes("within one year"))!;
    expect(walk.pence).toBe(50_100_00);
    // A sheet the owner has not started is not yet a mistake.
    fresh();
    (document.activeElement as HTMLElement | null)?.blur();
    expect(document.querySelector('#ff-balanceSheet .error')).toBeNull();
  });

  it("follows the tax when an earlier figure changes", () => {
    load(older(), INCOME);
    type("income.turnover", "101000");
    holds();
    expect(sheet().otherCreditorsDueWithinOneYear).toBe(30_000_00);
    api.showStep(SHEET);
    type("balanceSheet.current.cashAtBankAndInHand", String((sheet().current.cashAtBankAndInHand + 1_000_00) / 100));
    expect(gap(api.state())).toBe(0);
  });

  it("keeps last year's one figure as copied from last year's accounts", () => {
    load(KINDS["with last year"]!());
    expect(box("balanceSheet.prior.creditorsDueWithinOneYear")).not.toBeNull();
    type("balanceSheet.prior.creditorsDueWithinOneYear", "1234");
    expect(sheet().prior!.creditorsDueWithinOneYear).toBe(1_234_00);
    holds();
  });

  it("refuses a negative figure beside its box", () => {
    load(older());
    type(OTHER, "-5");
    box(OTHER)!.dispatchEvent(new Event("blur"));
    const found = validate(api.state()).filter((f) => f.field === OTHER || f.field === TOTAL);
    expect(found.map((f) => [f.field, f.severity])).toEqual([[OTHER, "error"]]);
    expect(document.getElementById("ff-balanceSheet-otherCreditorsDueWithinOneYear")!.textContent).toContain(found[0]!.message);
  });

  it("says when the sheet is out by exactly the tax, and not when it is out by anything else", () => {
    load(older());
    const said = () => validate(api.state()).find((f) => f.field === "balanceSheet")!.message;
    const sentences = () => said().split(". ").length;
    type(OTHER, "30001");
    const plain = sentences();
    // The owner's own books had the tax in creditors: typed again, it is counted twice.
    type(OTHER, "50100");
    expect(gap(api.state())).toBe(-20_100_00);
    const twice = said();
    expect(sentences()).toBeGreaterThan(plain);
    expect(twice).toContain(`“${OTHER_CREDITORS}”`);
    // Too small to hold the tax: it can't be in that row.
    load(older(undefined, 5_000_00 - 20_100_00));
    expect(sheet().otherCreditorsDueWithinOneYear).toBe(5_000_00);
    expect(gap(api.state())).toBe(-20_100_00);
    const small = said();
    expect(sentences()).toBeGreaterThan(plain);
    expect(small).not.toContain(`“${OTHER_CREDITORS}”`);
    // Tax paid by the period end leaves the same gap whatever else is owed.
    for (const message of [twice, small]) expect(message).toContain(OTHER_SOFTWARE);
    // Out by as much the other way, the tax is not in twice.
    load(older());
    sheet().current.cashAtBankAndInHand += 20_100_00;
    expect(gap(api.state())).toBe(20_100_00);
    expect(sentences()).toBe(plain);
    // A figure not yet separated has had no tax added to it.
    const one = older();
    one.balanceSheet.current.cashAtBankAndInHand -= 20_100_00;
    expect(gap(one)).toBe(-20_100_00);
    expect(validate(one).find((f) => f.field === "balanceSheet")!.message.split(". ").length).toBe(plain);
    // Nothing is owed, so there is nothing to say.
    load(KINDS["loss"]!());
    type(OTHER, "30001");
    expect(sentences()).toBe(plain);
  });

  it("no longer warns that creditors are less than the tax once CTY adds it", () => {
    load(older(undefined, 0));
    expect(validate(api.state()).filter((f) => f.severity === "warning" && f.field === TOTAL)).toEqual([]);
  });

  it("blanks what rests on the tax while it can't be worked out, says where to go, and brings it back", () => {
    load(KINDS["with last year"]!());
    const ids = ["period-tax", "creditors-total", "derived-reserve", "sheet-current-netAssets", "sheet-current-capitalAndReserves", "sheet-current-diff"];
    const before = ids.map(text);
    expect(before.every(Boolean)).toBe(true);
    const saved = structuredClone(sheet());
    api.state().expenses.generalAdmin.disallowable = 99_000_00;
    api.showStep(SHEET);
    expect(ids.map(text).filter(Boolean)).toEqual([]);
    expect(text("derived-reserve-why")).toBe("");
    // Last year's column doesn't rest on it.
    expect(text("sheet-prior-diff")).toBeTruthy();
    // Nothing is said about a balance that isn't known.
    expect(validate(api.state()).filter((f) => f.field === "balanceSheet")).toEqual([]);
    expect(document.querySelectorAll(".tax-unknown")).toHaveLength(1);
    // The figures to copy to Companies House wait too.
    api.showStep(HOUSE);
    expect(document.querySelector(".walk-value")).toBeNull();
    api.showStep(SHEET);
    press("Go to Allowances & losses");
    expect(document.querySelector(".tax-blocked")).not.toBeNull();
    api.state().expenses.generalAdmin.disallowable = 0;
    api.showStep(SHEET);
    expect(ids.map(text)).toEqual(before);
    expect(sheet()).toEqual(saved);
    expect(document.querySelector(".tax-unknown")).toBeNull();
  });
});

describe("a draft from a CTY that asked for one creditors figure", () => {
  const TYPED: Record<string, { other: number; total: number; gap: number; noticed: boolean }> = {
    // Balanced with the tax in the figure: separated, and nothing else moves.
    "tax-included": { other: 30_000_00, total: 50_100_00, gap: 0, noticed: true },
    pence: { other: 30_000_33, total: 50_100_33, gap: 0, noticed: true },
    // Out by exactly the tax: the figure is kept, and the sheet balances.
    "tax-left-out": { other: 30_000_00, total: 50_100_00, gap: 0, noticed: true },
    // Anything else: the figure is kept, and the gap is shown.
    "creditors-below-tax": { other: 5_000_00, total: 25_100_00, gap: -20_100_00, noticed: true },
    "half-filled": { other: 50_100_00, total: 70_200_00, gap: -47_200_00, noticed: true },
  };

  it("covers every draft kept from 0.9.0", () => {
    expect(readdirSync(DRAFTS).map((f) => f.replace(".json", "")).sort()).toEqual([...Object.keys(TYPED), "filed-below-tax"].sort());
  });

  it.each(Object.entries(TYPED))("%s", (name, expected) => {
    const input = draft(name);
    expect(api.load(JSON.stringify({ input }))).toBe(true);
    expect(sheet().otherCreditorsDueWithinOneYear).toBe(expected.other);
    expect(sheet().current.creditorsDueWithinOneYear).toBe(expected.total);
    expect(gap(api.state())).toBe(expected.gap);
    expect(notice() !== null).toBe(expected.noticed);
    // Nothing else the owner typed has moved.
    const { creditorsDueWithinOneYear: _a, ...now } = sheet().current;
    const { creditorsDueWithinOneYear: _b, ...then } = input.balanceSheet.current;
    expect(now).toEqual({ ...then, stocks: 0 });
    // Opened again, it is as it was left, and nothing is said twice.
    const kept = api.save();
    expect(api.load(kept)).toBe(true);
    expect(api.save()).toBe(kept);
    expect(notice()).toBeNull();
  });

  it.each(Object.keys(KINDS))("sends HMRC exactly what it did: %s", async (kind) => {
    const input = KINDS[kind]!();
    expect(validate(input).filter((f) => f.severity === "error")).toEqual([]);
    const before = await sent(input);
    load(input);
    expect(sheet().otherCreditorsDueWithinOneYear).toBe(input.balanceSheet.current.creditorsDueWithinOneYear - taxOf(input));
    holds();
    expect(api.state().balanceSheet.current).toEqual({ calledUpShareCapitalNotPaid: undefined, ...input.balanceSheet.current });
    for (const step of [INCOME, ALLOWANCES, SHEET, REVIEW, HOUSE]) api.showStep(step);
    expect(await sent(api.state())).toEqual(before);
    expect(webfilingFigures(api.state())).toEqual(webfilingFigures(input));
  }, 30_000);

  it("gives the old figure, the two new ones and what CTY can't do, until dismissed", () => {
    load(older(undefined, 30_000_33), INCOME);
    const said = notice()!.textContent!;
    for (const figure of ["£50,100.33", "£30,000.33", "£20,100"]) expect(said).toContain(figure);
    expect(said).toContain("31 March 2025");
    api.showStep(ALLOWANCES);
    expect(notice()).not.toBeNull();
    notice()!.querySelector("button")!.click();
    expect(notice()).toBeNull();
    api.showStep(SHEET);
    expect(notice()).toBeNull();
    // No tax, nothing to say.
    load(KINDS["loss"]!());
    expect(notice()).toBeNull();
  });

  it.each([["expenses.generalAdmin", "10000", (i: ReturnInput) => { i.expenses.generalAdmin.total = 1_00; i.expenses.notAllowable = { entertaining: 50_00 } as never; }],
    ["income.turnover", "100000", (i: ReturnInput) => { i.income.turnover = -1; }],
  ] as const)("is not separated while a mistake in %s is being typed out", (field, value, spoil) => {
    const input = older();
    if (field === "expenses.generalAdmin") {
      input.expenses.notAllowable = { entertaining: 50_00 } as never;
      const comp = compute(input);
      input.balanceSheet.current.creditorsDueWithinOneYear = 30_000_00 + comp.totalTaxPayable;
      input.balanceSheet.current.cashAtBankAndInHand = 80_000_00 + comp.totalTaxPayable - 0;
      input.balanceSheet.current.profitAndLossReserve = comp.profitAfterTax;
      input.balanceSheet.current.cashAtBankAndInHand -= gap(input);
    }
    const total = input.balanceSheet.current.creditorsDueWithinOneYear;
    spoil(input);
    load(input, INCOME);
    expect(sheet().otherCreditorsDueWithinOneYear).toBeUndefined();
    for (let n = 0; n <= value.length; n++) {
      type(field, value.slice(0, n));
      expect(sheet().otherCreditorsDueWithinOneYear).toBeUndefined();
      expect(sheet().current.creditorsDueWithinOneYear).toBe(total);
    }
    // Something else redraws the same screen: still not separated.
    api.showStep(INCOME);
    expect(sheet().otherCreditorsDueWithinOneYear).toBeUndefined();
    api.showStep(SHEET);
    expect(sheet().otherCreditorsDueWithinOneYear).toBe(30_000_00);
    expect(sheet().current.creditorsDueWithinOneYear).toBe(total);
    expect(gap(api.state())).toBe(0);
  });

  it("keeps its one figure while the tax can't be worked out, and is separated once it can", () => {
    const input = older();
    const total = input.balanceSheet.current.creditorsDueWithinOneYear;
    input.company.periodStart = "";
    load(input);
    expect(sheet().otherCreditorsDueWithinOneYear).toBeUndefined();
    expect(box(TOTAL)!.value).toBe("50,100");
    expect(box(OTHER)).toBeNull();
    expect(text("derived-reserve")).toBe("");
    expect(document.querySelectorAll(".tax-unknown")).toHaveLength(1);
    api.showStep(1);
    type("company.periodStart", "2024-04-01");
    api.showStep(SHEET);
    expect(sheet().otherCreditorsDueWithinOneYear).toBe(total - 20_100_00);
    expect(box(OTHER)!.value).toBe("30,000");
  });

  /** An error in each area the tax is worked out from, by the field it is found in. */
  const SPOILT: Record<string, (i: ReturnInput) => void> = {
    income: (i) => { i.income.turnover = -1; },
    expenses: (i) => { i.expenses.generalAdmin.total = -1; },
    donations: (i) => { i.donations = { charitable: -1, grassrootsBody: 0, grassrootsDirect: 0 }; },
    property: (i) => { i.property = { grossReceipts: 1_000_00, expenses: -1, confirmedIncidental: true } as never; },
    capitalAllowances: (i) => { i.capitalAllowances.mainPoolBroughtForward = -1; },
    losses: (i) => { i.losses.broughtForward = -1; },
    participatorLoans: (i) => { loan(0)(i); i.participatorLoans!.loans[0]!.amount = -1; },
    casc: (i) => { i.company.casc = true; i.casc = structuredClone(KINDS["exempt club"]!().casc!); delete (i.casc as { confirmedAllExempt?: true }).confirmedAllExempt; },
    "company.periodStart": (i) => { i.company.periodStart = ""; },
    "company.periodEnd": (i) => { i.company.periodStart = "2023-04-01"; i.company.periodEnd = "2025-03-31"; },
    "company.associatedCompanies": (i) => { i.company.associatedCompanies = 1.5; },
    "company.dormant": (i) => { i.company.dormant = true; },
    "company.casc": (i) => { i.company.casc = true; },
  };
  it.each(Object.entries(SPOILT))("shows no tax and is not separated while there is an error in %s", (area, spoil) => {
    const input = older();
    spoil(input);
    const areas = new Set(validate(input).filter((f) => f.severity === "error").map((f) => f.field));
    expect([...areas].filter((f) => f === area || f.startsWith(`${area}.`))).not.toEqual([]);
    expect(periodTax(input).known).toBe(false);
    load(input, ALLOWANCES);
    expect(taxShown()).toEqual([]);
    api.showStep(SHEET);
    expect(sheet().otherCreditorsDueWithinOneYear).toBeUndefined();
    expect(sheet().current.creditorsDueWithinOneYear).toBe(input.balanceSheet.current.creditorsDueWithinOneYear);
  });

  it.each([["tax-included", "50100"], ["half-filled", "30000"]])("%s: the notice says no figure the owner has since changed", (name, corrected) => {
    const opened = () => {
      expect(api.load(JSON.stringify({ input: draft(name) }))).toBe(true);
      api.showStep(SHEET);
      return notice()!.textContent!;
    };
    const money = () => (notice()!.textContent!.match(/£[\d,.]*\d/g) ?? []);
    const full = opened();
    expect(money().length).toBeGreaterThan(2);
    // The other figure changes: said of nothing, at once and on every screen.
    type(OTHER, corrected);
    expect(money()).toEqual([]);
    for (const step of [INCOME, SHEET]) {
      api.showStep(step);
      expect(money()).toEqual([]);
      // What CTY can't do stays until dismissed.
      expect(notice()!.textContent).toContain("31 March 2025");
      expect(notice()!.textContent).toContain(OTHER_SOFTWARE);
    }
    // The tax changes, or stops being known.
    for (const turnover of ["50000", "-1"]) {
      expect(opened()).toBe(full);
      api.showStep(INCOME);
      type("income.turnover", turnover);
      expect(money()).toEqual([]);
      expect(notice()!.textContent).toContain(OTHER_SOFTWARE);
    }
    // No tax, none of it paid early.
    type("income.turnover", "0");
    expect(periodTax(api.state())).toMatchObject({ known: true, tax: 0 });
    expect(notice()!.textContent).not.toContain(OTHER_SOFTWARE);
    api.showStep(SHEET);
    expect(notice()!.textContent).not.toContain(OTHER_SOFTWARE);
    notice()!.querySelector("button")!.click();
    expect(notice()).toBeNull();
  });

  it("says nothing of it on a new return", async () => {
    load(older());
    expect(notice()).not.toBeNull();
    press("New…");
    await vi.waitFor(() => expect(api.state().company.name).toBe(""));
    for (const step of [0, INCOME, SHEET]) {
      api.showStep(step);
      expect(notice()).toBeNull();
    }
  });

  it("still warns that a figure not yet separated is less than the tax", () => {
    const input = older(undefined, 5_000_00 - 20_100_00);
    expect(input.balanceSheet.current.creditorsDueWithinOneYear).toBe(5_000_00);
    expect(validate(input).some((f) => f.severity === "warning" && f.field === TOTAL)).toBe(true);
  });
});

describe("a return that has gone to HMRC", () => {
  /** Creditors less than the tax, balanced: what adding the tax would unbalance. */
  const short = () => older(undefined, 5_000_00 - 20_100_00);
  const figures = () => JSON.stringify(sheet());
  const ACCEPTED = { state: "accepted", correlation_id: "ABC", response_xml: "<r/>" };
  const REJECTED = { state: "rejected", errors: [{ number: "1", text: "no", kind: "business" }] };

  it("is never recalculated once filed, and still says how the reserve was reached", () => {
    const filed = draft("filed-below-tax");
    load(filed);
    const before = figures();
    expect(sheet().otherCreditorsDueWithinOneYear).toBeUndefined();
    for (const step of [0, 1, INCOME, ALLOWANCES, SHEET, REVIEW, HOUSE, SHEET]) api.showStep(step);
    expect(figures()).toBe(before);
    expect(box(TOTAL)!.value).toBe("5,000");
    expect(text("derived-reserve-why")).toBeTruthy();
    expect(notice()).toBeNull();
    // A reserve CTY would now work out differently is kept, and not explained by sums it doesn't match.
    filed.balanceSheet.current.profitAndLossReserve = 12_345_00;
    load(filed);
    api.showStep(REVIEW);
    api.showStep(SHEET);
    expect(sheet().current.profitAndLossReserve).toBe(12_345_00);
    expect(text("derived-reserve")).toBe("£12,345");
    expect(text("derived-reserve-why")).toBe("");
  });

  it("shows a separated return's three figures as filed", () => {
    const input = older();
    input.balanceSheet.otherCreditorsDueWithinOneYear = 29_000_00;
    input.hmrcFiling = { filedOn: "2026-02-01", source: "owner" };
    load(input);
    expect(box(OTHER)!.value).toBe("29,000");
    expect(pence(text("period-tax")!)).toBe(21_100_00);
    expect(pence(text("creditors-total")!)).toBe(50_100_00);
  });

  it("is separated on the next screen when it turns out not to have been filed", () => {
    const input = short();
    input.hmrcFiling = { filedOn: "2026-02-01", source: "owner" };
    load(input, REVIEW);
    press("This return was not filed");
    expect(api.state().hmrcFiling).toBeUndefined();
    api.showStep(SHEET);
    expect(sheet().otherCreditorsDueWithinOneYear).toBe(5_000_00);
    holds();
  });

  /** Open a return HMRC hasn't answered, then fetch the answer, redrawing other screens meanwhile. */
  async function reply(input: ReturnInput, outcome: unknown, meanwhile: () => void = () => {}): Promise<string> {
    localStorage.setItem(AWAITING, JSON.stringify({ sentAt: "2026-02-01T10:00:00Z", testInLive: false, submissions: ["<sent/>"] }));
    load(input, SHEET);
    for (const step of [INCOME, SHEET, REVIEW, HOUSE, SHEET]) api.showStep(step);
    const waiting = figures();
    meanwhile();
    vi.mocked(invoke).mockImplementation(((command: string) =>
      command === "recover_submissions" ? Promise.resolve([{ correlation_id: "ABC", timestamp: "2026-02-01T10:05:00", outcome }]) : Promise.reject(new Error("no Tauri"))) as never);
    press("Get HMRC's reply");
    // The screen is changed at every turn while the answer is recorded.
    for (let n = 0; n < 400; n++) {
      if (document.querySelector("h1")!.textContent === "Review & file" && localStorage.getItem(AWAITING) === null && document.querySelector(".status.accepted, .status.rejected")) break;
      if (n % 2) api.showStep(n % 4 === 1 ? SHEET : INCOME);
      await new Promise((r) => setTimeout(r, 5));
    }
    vi.mocked(invoke).mockImplementation(() => Promise.reject(new Error("no Tauri")));
    return waiting;
  }

  it("keeps the figures sent while HMRC's acceptance is awaited and recorded", async () => {
    const waiting = await reply(short(), ACCEPTED);
    expect(JSON.parse(waiting).otherCreditorsDueWithinOneYear).toBeUndefined();
    expect(JSON.parse(waiting).current.creditorsDueWithinOneYear).toBe(5_000_00);
    expect(api.state().hmrcFiling?.references).toEqual(["ABC"]);
    expect(api.state().hmrcFiling?.files?.["submission.xml"]).toBe("<sent/>");
    expect(figures()).toBe(waiting);
    for (const step of [INCOME, SHEET, REVIEW, HOUSE]) api.showStep(step);
    expect(figures()).toBe(waiting);
  }, 30_000);

  it("keeps a separated return's figures through an acceptance too", async () => {
    load(older());
    const separated = structuredClone(api.state());
    const waiting = await reply(separated, ACCEPTED);
    expect(api.state().hmrcFiling).toBeDefined();
    expect(figures()).toBe(waiting);
    expect(JSON.parse(waiting).otherCreditorsDueWithinOneYear).toBe(30_000_00);
  }, 30_000);

  const nothingWaiting = () => vi.mocked(invoke).mockImplementation(((command: string) =>
    command === "recover_submissions" ? Promise.resolve([]) : Promise.reject(new Error("no Tauri"))) as never);
  const noTauri = () => vi.mocked(invoke).mockImplementation(() => Promise.reject(new Error("no Tauri")));
  /** HMRC lists nothing for a return that was sent: it may have been filed, or never have arrived. */
  async function noReply(input = short()): Promise<string> {
    localStorage.setItem(AWAITING, JSON.stringify({ sentAt: "2026-02-01T10:00:00Z", testInLive: false, submissions: ["<sent/>"] }));
    load(input, REVIEW);
    const waiting = figures();
    nothingWaiting();
    press("Get HMRC's reply");
    await vi.waitFor(() => expect([...document.querySelectorAll("button")].some((b) => b.textContent === "Get HMRC's reply")).toBe(false));
    noTauri();
    expect(localStorage.getItem(AWAITING)).toBeNull();
    for (const step of [INCOME, SHEET, HOUSE, SHEET, REVIEW]) {
      api.showStep(step);
      expect(figures()).toBe(waiting);
    }
    expect(JSON.parse(waiting).otherCreditorsDueWithinOneYear).toBeUndefined();
    return waiting;
  }
  /** The card that says the last return may have been filed, on whichever screen is open. */
  const mayBeFiled = () => [...document.querySelectorAll(".card")].filter((c) => c.textContent!.includes("unanswered return"));
  const readyToSign = () => vi.waitFor(() => expect(document.getElementById("confirm-accuracy")).not.toBeNull(), 5_000);
  const documentsBuilt = () => vi.waitFor(() => expect(document.querySelector(".record-filed")).not.toBeNull(), 5_000);

  it("keeps the figures sent while HMRC lists no reply, and can be recorded as filed with them", async () => {
    const waiting = await noReply();
    await documentsBuilt();
    press("Record as filed");
    expect(api.state().hmrcFiling?.source).toBe("owner");
    for (const step of [SHEET, HOUSE, REVIEW]) api.showStep(step);
    expect(figures()).toBe(waiting);
    // The owner settles that it was not filed after all: an ordinary draft again.
    press("This return was not filed");
    api.showStep(SHEET);
    expect(sheet().otherCreditorsDueWithinOneYear).toBe(5_000_00);
    holds();
  }, 30_000);

  it("separates another return opened while HMRC lists no reply for the last", async () => {
    await noReply();
    load(older());
    expect(sheet().otherCreditorsDueWithinOneYear).toBe(30_000_00);
  }, 30_000);

  /** Sign and send from Review, HMRC answering as given. */
  async function send(answer: (command: string) => Promise<unknown>): Promise<void> {
    await readyToSign();
    for (const id of ["confirm-accuracy", "confirm-liability"]) {
      const declared = document.getElementById(id) as HTMLInputElement;
      if (!declared.checked) declared.click();
    }
    vi.mocked(invoke).mockImplementation(((command: string) => answer(command)) as never);
    press([...document.querySelectorAll("button")].some((b) => b.textContent === "File both returns") ? "File both returns" : "File the return");
  }
  /** HMRC's answers to each return sent, in turn. */
  const answers = (...given: (() => Promise<unknown>)[]) => (command: string) =>
    command === "submit_return" ? given.shift()!() : Promise.reject(new Error("no Tauri"));
  const offline = () => Promise.reject("could not reach HMRC: dns error");
  const wrongPassword = () => Promise.resolve({ state: "gateway-error", errors: [{ number: "1046", kind: "fatal", text: "Authentication Failure" }] });
  const rejected = () => Promise.resolve(REJECTED);
  const notSent = () => vi.waitFor(() => expect(document.querySelector(".status.gateway-error")).not.toBeNull());

  it.each([["the connection fails", offline], ["the sign-in is refused", wrongPassword]])(
    "still may have been filed when %s on sending it again, until HMRC rejects it", async (_, failure) => {
      const waiting = await noReply();
      expect(mayBeFiled()).toHaveLength(1);
      await send(answers(failure));
      await notSent();
      expect(localStorage.getItem(AWAITING)).toBeNull();
      for (const step of [REVIEW, SHEET, INCOME, HOUSE, REVIEW]) {
        api.showStep(step);
        expect(mayBeFiled()).toHaveLength(1);
        expect(figures()).toBe(waiting);
      }
      await send(answers(rejected));
      await vi.waitFor(() => expect(document.querySelector(".status.rejected")).not.toBeNull());
      noTauri();
      expect(mayBeFiled()).toHaveLength(0);
      api.showStep(SHEET);
      expect(sheet().otherCreditorsDueWithinOneYear).toBe(5_000_00);
      holds();
    }, 30_000);

  it("still may have been filed when only the first of two returns is answered", async () => {
    const long = older((i) => { i.company.periodStart = "2024-01-01"; }, -10_000_00);
    const waiting = await noReply(long);
    await send(answers(() => Promise.resolve(ACCEPTED), offline));
    await notSent();
    noTauri();
    for (const step of [REVIEW, SHEET]) {
      api.showStep(step);
      expect(mayBeFiled()).toHaveLength(1);
      expect(figures()).toBe(waiting);
    }
  }, 30_000);

  /**
   * Fetch HMRC's acceptance, and change screen after CTY stops waiting for it
   * and before the filing is recorded: how often it did.
   */
  async function acceptedMeanwhile(fetch: () => Promise<void> | void, redraw: () => void): Promise<number> {
    let between = 0;
    whileRebuilding = () => {
      if (localStorage.getItem(AWAITING) !== null || api.state().hmrcFiling) return;
      redraw();
      between++;
    };
    try {
      await fetch();
      await vi.waitFor(() => expect(api.state().hmrcFiling?.references).toEqual(["ABC"]), 5_000);
    } finally {
      whileRebuilding = () => {};
      noTauri();
    }
    return between;
  }

  it("keeps the figures sent when the screen changes between HMRC's answer and its being recorded", async () => {
    localStorage.setItem(AWAITING, JSON.stringify({ sentAt: "2026-02-01T10:00:00Z", testInLive: false, submissions: ["<sent/>"] }));
    load(short());
    const waiting = figures();
    vi.mocked(invoke).mockImplementation(((command: string) => command === "recover_submissions"
      ? Promise.resolve([{ correlation_id: "ABC", timestamp: "2026-02-01T10:05:00", outcome: ACCEPTED }])
      : Promise.reject(new Error("no Tauri"))) as never);
    expect(await acceptedMeanwhile(() => press("Get HMRC's reply"), () => { api.showStep(INCOME); api.showStep(SHEET); })).toBe(1);
    expect(figures()).toBe(waiting);
  }, 30_000);

  it("keeps them too when the connection was lost while sending, and the reply is recorded with Help opened", async () => {
    const waiting = await noReply();
    await documentsBuilt();
    vi.useFakeTimers({ toFake: ["setTimeout"], shouldAdvanceTime: true });
    try {
      expect(await acceptedMeanwhile(async () => {
        await send((command) => (command === "recover_submissions"
          ? Promise.resolve([{ correlation_id: "ABC", timestamp: "2026-02-01T10:05:00", outcome: ACCEPTED }])
          : Promise.reject(new Error("connection lost"))));
        await vi.advanceTimersByTimeAsync(10_500);
      }, () => {
        // The steps are shut while a return is being sent. Help is not.
        expect(document.querySelector<HTMLButtonElement>("nav.steps button")!.disabled).toBe(true);
        press("Help");
        press("Back to the form");
      })).toBe(1);
    } finally {
      vi.useRealTimers();
    }
    expect(figures()).toBe(waiting);
    expect(mayBeFiled()).toHaveLength(0);
  }, 30_000);

  it("keeps them when a rejected return is sent again, the connection is lost and the reply is recorded with Help opened", async () => {
    localStorage.setItem(AWAITING, JSON.stringify({ sentAt: "2026-02-01T10:00:00Z", testInLive: false, submissions: ["<sent/>"] }));
    load(short(), REVIEW);
    vi.mocked(invoke).mockImplementation(((command: string) => command === "recover_submissions"
      ? Promise.resolve([{ correlation_id: "ABC", timestamp: "2026-02-01T10:05:00", outcome: REJECTED }]) : Promise.reject(new Error("no Tauri"))) as never);
    press("Get HMRC's reply");
    await vi.waitFor(() => expect(document.querySelector(".status.rejected")).not.toBeNull());
    noTauri();
    const waiting = figures();
    expect(sheet().otherCreditorsDueWithinOneYear).toBeUndefined();
    await readyToSign();
    vi.useFakeTimers({ toFake: ["setTimeout"], shouldAdvanceTime: true });
    try {
      expect(await acceptedMeanwhile(async () => {
        await send((command) => (command === "recover_submissions"
          ? Promise.resolve([{ correlation_id: "ABC", timestamp: "2026-02-01T10:05:00", outcome: ACCEPTED }])
          : Promise.reject(new Error("connection lost"))));
        await vi.advanceTimersByTimeAsync(10_500);
      }, () => { press("Help"); press("Back to the form"); })).toBe(1);
    } finally { vi.useRealTimers(); }
    expect(figures()).toBe(waiting);
  }, 30_000);

  it("is separated after a rejection, once the owner moves on to fix it", async () => {
    await reply(short(), REJECTED);
    expect(api.state().hmrcFiling).toBeUndefined();
    api.showStep(SHEET);
    expect(sheet().otherCreditorsDueWithinOneYear).toBe(5_000_00);
    expect(gap(api.state())).toBe(-20_100_00);
    expect(notice()).not.toBeNull();
  }, 30_000);
});

describe("the profit before tax", () => {
  it("ends the expenses, and starts the reserve's explanation, which adds up", () => {
    load(older((i) => { i.income.turnover = 100_000_57; i.expenses.generalAdmin.total = 11_111_11; i.dividendsPaid = 1_000_25; }, 300_33), INCOME);
    const profit = text("profit-before-tax")!;
    expect(pence(profit)).toBe(compute(api.state()).profitPerAccountsBeforeTax);
    api.showStep(SHEET);
    const why = text("derived-reserve-why")!;
    expect(why).toContain(profit);
    const [before, tax, paid] = why.match(/−?£[\d,.]*\d/g)!.map(pence) as [number, number, number];
    expect(before - tax - paid).toBe(sheet().current.profitAndLossReserve);
    expect(tax).toBe(taxOf(api.state()));
  });

  it("follows the figures typed, income and expenses alike, without a period", () => {
    const input = older();
    input.company.periodStart = "";
    load(input, INCOME);
    type("income.turnover", "50000");
    expect(pence(text("profit-before-tax")!)).toBe(40_000_00);
    type("expenses.depreciationAndDisposalLosses", "50000.50");
    expect(pence(text("profit-before-tax")!)).toBe(-10_000_50);
  });
});

describe("tax paid by the end of the period", () => {
  it("is said beside the question about having paid HMRC more, and is not asked", () => {
    load(older(), REVIEW);
    const card = () => box("repayment")!.closest(".card")!;
    const limit = () => [...card().querySelectorAll("p")].filter((p) => p.textContent!.includes(OTHER_SOFTWARE) && p.textContent!.includes("31 March 2025"));
    expect(limit()).toHaveLength(1);
    const boxes = card().querySelectorAll("input").length;
    expect(boxes).toBe(1);
    // Still there once a repayment is claimed.
    box("repayment")!.click();
    expect(limit()).toHaveLength(1);
    // A loss: no tax to have paid early, and CTY can prepare the accounts.
    const loss = KINDS["loss"]!();
    expect(taxOf(loss)).toBe(0);
    load(loss, REVIEW);
    expect(card().textContent).not.toContain(OTHER_SOFTWARE);
    box("repayment")!.click();
    expect(card().textContent).not.toContain(OTHER_SOFTWARE);
    // Not while the tax can't be worked out: there may be some.
    loss.income.turnover = -1;
    load(loss, REVIEW);
    expect(limit()).toHaveLength(1);
    // A dormant company sends no accounts.
    load(KINDS["dormant"]!(), REVIEW);
    if (box("repayment")) expect(card().textContent).not.toContain(OTHER_SOFTWARE);
  });
});
