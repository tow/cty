// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from "vitest";
import { FIGURE_LOST, validate } from "../engine/refusals.ts";
import { clearTaxOnlyFigures } from "../engine/casc.ts";
import { readSavedReturn } from "../model/savedReturn.ts";
import type { ReturnInput } from "../model/types.ts";
import { prepare } from "../prepare.ts";
import { copyViolations } from "../testing/copyRules.ts";
import { buildContext, type ContextFactors } from "../testing/questionContexts.ts";
import { full } from "../testing/fullReturn.ts";
import { supportedReturnInput } from "../testing/return.ts";

/**
 * A figure too large for the computer to hold is Infinity while it is typed,
 * null in a save, and Infinity again when that is opened. Each is asked for
 * again at its own box, and the return can't be prepared until it is given.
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

type Parts = Record<string, unknown>;
const pathsOf = (value: unknown, at: string[] = []): string[][] => typeof value === "number" ? [at]
  : value && typeof value === "object" ? Object.entries(value).flatMap(([key, v]) => pathsOf(v, [...at, key])) : [];
const at = (input: ReturnInput, path: string[]) => path.reduce((o, key) => o[key] as Parts, input as unknown as Parts) as unknown;
const withLost = (input: ReturnInput, path: string[]): ReturnInput => {
  const copy = structuredClone(input);
  (at(copy, path.slice(0, -1)) as Parts)[path.at(-1)!] = Infinity;
  return copy;
};
const lostIn = (input: ReturnInput) => validate(input).filter((f) => f.message === FIGURE_LOST).map((f) => f.field);
const errorsIn = (input: ReturnInput) => validate(input).filter((f) => f.severity === "error");

const context = (over: Partial<ContextFactors>) => buildContext({
  entity: "register", form: "shares", status: "ordinary", period: "ordinary", property: "incidental", loans: "none", result: "profit", equipment: "none", ...over,
});
/** Puts in, as 0, every figure the model has for a part this return has. */
function fill(part: Parts, whole: Parts): void {
  for (const [key, value] of Object.entries(whole)) {
    if (typeof value === "number") part[key] ??= 0;
    else if (!Array.isArray(value) && typeof part[key] === "object") fill(part[key] as Parts, value as Parts);
  }
}
/** A return with every optional figure there, so each can be lost. */
function everyFigure(input: ReturnInput): ReturnInput {
  const { balanceSheet } = input;
  balanceSheet.otherCreditorsWithinOneYear ??= balanceSheet.current.creditorsDueWithinOneYear;
  if (input.company.periodEnd !== "2025-09-30") balanceSheet.prior ??= { ...balanceSheet.current };
  input.expenses.notAllowable ??= {};
  input.donations ??= { charitable: 0, grassrootsBody: 0, grassrootsDirect: 0 };
  fill(input as unknown as Parts, full() as unknown as Parts);
  return input;
}

const SECOND = /InSecondPeriod$/;
const WORKED_OUT = ["balanceSheet.current.creditorsDueWithinOneYear", "balanceSheet.current.profitAndLossReserve"];
/** Each kind of return, and the figures it isn't asked for. */
const RETURNS: [string, ReturnInput, (path: string) => boolean][] = [
  ["an ordinary company, with loans and a repayment", context({ loans: "with-repayment", equipment: "cars" }), (p) => SECOND.test(p)],
  ["one carrying a loss back", context({ result: "loss-carried-back" }), (p) => SECOND.test(p)],
  ["one with a period over 12 months", context({ period: "long", equipment: "additions" }), () => false],
  ["one limited by guarantee", context({ form: "guarantee" }), (p) => SECOND.test(p) || /calledUpShareCapital(NotPaid)?$/.test(p)],
  ["a community interest company", ((input) => { input.company.cic = { dividendsSubjectToCap: 0 }; return input; })(context({ status: "cic" })), (p) => SECOND.test(p)],
  ["a CASC", context({ result: "casc", property: "zero-figures" }), (p) => SECOND.test(p) || /disallowable$|^losses\./.test(p)],
];

for (const [, input] of RETURNS) everyFigure(input);

const marked = () => [...document.querySelectorAll<HTMLInputElement>('[aria-invalid="true"]')];
const slots = () => [...document.querySelectorAll(".field-findings")].filter((s) => s.textContent!.includes(FIGURE_LOST));
/** All a step says, its boxes included: never a sum made with a figure that isn't known. */
function expectNoNonsense(name: string): void {
  const words = document.querySelector(".pane")!.textContent + [...document.querySelectorAll("input")].map((box) => ` ${box.value}`).join("");
  expect(words.match(/.{0,60}(?:NaN|∞|Infinity|null|undefined).{0,20}/gs), name).toBeNull();
}
/** Types this in a box, as an owner would before leaving it. A browser empties a number box of what it can't hold; here it is kept. */
function type(box: HTMLInputElement, value: string): void {
  if (box.type === "number") box.type = "text";
  box.value = value;
  box.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("a figure too large to hold", () => {
  it.each(RETURNS)("is asked for again at its own box, and nowhere else, until it is given: %s", async (kind, start, notAsked) => {
    expect(api.load(JSON.stringify({ input: start }))).toBe(true);
    const whole = structuredClone(api.state());
    const before = errorsIn(whole);
    const silent: string[] = [];
    for (const path of pathsOf(whole)) {
      const name = path.join(".");
      if (name === "schemaVersion") continue;
      const input = withLost(whole, path);
      await new Promise((resolve) => setTimeout(resolve, 0));
      const text = JSON.stringify({ input });
      expect(text, name).toContain("null");
      expect(api.load(text), name).toBe(true);
      const fields = lostIn(api.state());
      if (fields.length === 0) { silent.push(name); continue; }
      expect(fields, name).toHaveLength(1);
      await expect(prepare(input, { mode: "live", vendorId: "0000", productName: "CTY", productVersion: "0" }), name).rejects.toThrow(FIGURE_LOST);
      // No other error at that box, and none anywhere, nor a refusal, made of a figure that isn't known.
      const errors = errorsIn(api.state());
      expect(errors.filter((f) => f.field === fields[0]).map((f) => f.message), name).toEqual([FIGURE_LOST]);
      const about = (list: typeof before) => list.map(({ field, code }) => ({ field, code }));
      expect(about(before), name).toEqual(expect.arrayContaining(about(errors.filter((f) => f.message !== FIGURE_LOST))));
      // On screen without a touch, and only its own box marked: a blank one.
      let found = 0;
      for (let step = 0; step < 7; step++) {
        api.showStep(step);
        expectNoNonsense(`${name} on step ${step}`);
        if (step > 4 || slots().length === 0) continue;
        found += slots().length;
        expect(marked().map((box) => box.value), name).toEqual([""]);
      }
      expect(found, name).toBe(1);
      expect(document.querySelector("[data-held]"), name).not.toBeNull(); // None of the figures is offered to copy.
      // Review's "Go to" lands on that box.
      api.showStep(5);
      document.querySelector<HTMLButtonElement>(`.finding[data-field="${fields[0]}"] button`)!.click();
      const box = document.activeElement as HTMLInputElement;
      expect([box], name).toEqual(marked());
      // It is asked for just the same as it is typed. Giving the figure puts everything back.
      const was = at(whole, path) as number;
      const count = box.type === "number";
      for (const lost of [true, false]) {
        type(box, lost ? (count ? "1e400" : "1e307") : String(count ? was : was / 100));
        expect(at(api.state(), path), name).toBe(lost ? Infinity : was);
        expect(slots(), name).toHaveLength(lost ? 1 : 0);
        expect(marked(), name).toEqual(lost ? [box] : []);
        box.dispatchEvent(new Event("change", { bubbles: true }));
        expectNoNonsense(`${name} typed`);
      }
      expect(errorsIn(api.state()), name).toEqual(before);
    }
    const offScreen = pathsOf(whole).map((p) => p.join(".")).filter((name) =>
      WORKED_OUT.includes(name) || notAsked(name) || (name === "company.guaranteeAmountPerMember" && whole.company.legalForm !== "guarantee") || (kind === "a CASC" && /^(capitalAllowances|property|donations|expenses\.notAllowable)\.|highEmissionCarHire$/.test(name)));
    expect(silent.sort()).toEqual(offScreen.sort());
  }, 120_000);

  it("is asked for whichever of the model's figures it is, a new one included", () => {
    const asked = new Set(RETURNS.flatMap(([, input]) => pathsOf(input).filter((path) => lostIn(withLost(input, path)).length > 0).map((p) => p.join("."))));
    expect(pathsOf(full()).map((p) => p.join(".")).filter((name) => !asked.has(name))).toEqual([]);
  });

  it("is still asked for when CTY is started again, in the return it kept", async () => {
    const input = withLost(everyFigure(supportedReturnInput()), ["expenses", "staffCosts", "disallowable"]);
    localStorage.setItem("cty-return", JSON.stringify({ input, step: 2 }));
    document.body.innerHTML = '<div id="app"></div>';
    vi.resetModules();
    await import("./main.ts");
    const again = (globalThis as unknown as { __ctyTest: Api }).__ctyTest;
    try {
      expect(again.state().expenses.staffCosts).toEqual({ total: 0, disallowable: Infinity });
      expect(document.querySelector("[aria-current]")!.getAttribute("data-step")).toBe("2");
      expect(slots()).toHaveLength(1);
      expect(marked()).toEqual([document.querySelectorAll('[data-field-control="expenses.staffCosts"]')[1]]);
      expectNoNonsense("restored");
    } finally {
      document.body.innerHTML = '<div id="app"></div>';
      vi.resetModules();
      await import("./main.ts");
      api = (globalThis as unknown as { __ctyTest: Api }).__ctyTest;
    }
  });

  /** All a filed return says, step by step, and the tax to pay on its own. None of it is an error, or made of a figure that isn't known. */
  async function filedScreens(shown: Api, name: string) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    const steps = [];
    let toPay = "";
    for (let step = 0; step < 7; step++) {
      shown.showStep(step);
      expectNoNonsense(`${name} on step ${step}`);
      expect(document.querySelector('[aria-invalid="true"], .finding, .field-finding.error, .field-finding.refusal'), name).toBeNull();
      // The documents are built in their own time, so they are left out.
      const said = document.querySelector(".pane")!.cloneNode(true) as HTMLElement;
      for (const made of said.querySelectorAll("[data-documents], iframe")) (made.closest(".card") ?? made).remove();
      steps.push([said.innerHTML, ...[...document.querySelectorAll(".pane input")].map((box) => (box as HTMLInputElement).value)]);
      if (step === 5) toPay = [...document.querySelectorAll(".to-pay")].map((line) => line.textContent).join("\n");
    }
    return { steps, toPay };
  }
  /** Started again on a return it kept. */
  async function startedWith(input: ReturnInput): Promise<Api> {
    localStorage.setItem("cty-return", JSON.stringify({ input, step: 5 }));
    document.body.innerHTML = '<div id="app"></div>';
    vi.resetModules();
    await import("./main.ts");
    return (globalThis as unknown as { __ctyTest: Api }).__ctyTest;
  }
  const filed = (input: ReturnInput): ReturnInput => ({ ...structuredClone(input), hmrcFiling: { filedOn: "2026-02-01", source: "owner" } });

  it.each(RETURNS)("counts as nothing in a return already filed, as it did when that was filed, opened or kept: %s", async (_, start) => {
    const whole = filed(start);
    const paths = pathsOf(whole).filter(([name]) => name !== "schemaVersion");
    const set = (input: ReturnInput, path: string[], figure: number) => { (at(input, path.slice(0, -1)) as Parts)[path.at(-1)!] = figure; };
    for (const path of paths) {
      const name = path.join(".");
      const counted = structuredClone(whole);
      // The owner's own part of the creditors, missing, was read as the whole of them.
      set(counted, path, name === "balanceSheet.otherCreditorsWithinOneYear" ? whole.balanceSheet.current.creditorsDueWithinOneYear : 0);
      expect(api.load(JSON.stringify({ input: counted })), name).toBe(true);
      const expected = await filedScreens(api, name);
      expect(api.load(JSON.stringify({ input: withLost(whole, path) })), name).toBe(true);
      expect(await filedScreens(api, name), name).toEqual(expected);
    }
    // As the kept return, with every one of them lost: starting CTY for each would take minutes.
    const [none, all] = [structuredClone(whole), structuredClone(whole)];
    for (const path of paths) { set(none, path, 0); set(all, path, Infinity); }
    expect(api.load(JSON.stringify({ input: none }))).toBe(true);
    const expected = await filedScreens(api, "none");
    api = await startedWith(all);
    expect(await filedScreens(api, "every one, kept")).toEqual(expected);
  }, 120_000);

  it.each(["losses.broughtForward", "capitalAllowances.additionsQualifyingForAIA", "capitalAllowances.mainPoolBroughtForward", "capitalAllowances.disposalProceeds"])(
    "leaves the tax to pay on a return already filed as it was: %s", async (name) => {
      const whole = filed(everyFigure(supportedReturnInput()));
      expect(api.load(JSON.stringify({ input: withLost(whole, name.split(".")) }))).toBe(true);
      // 25% of £90,000, less £2,400 marginal relief.
      expect((await filedScreens(api, name)).toPay).toContain("£20,100.00");
    });

  it("makes no loss to claim of a profit that isn't known", () => {
    for (const path of [["income", "turnover"], ["income", "otherIncome"], ["expenses", "generalAdmin", "total"]]) {
      expect(api.load(JSON.stringify({ input: withLost(everyFigure(supportedReturnInput()), path) }))).toBe(true);
      api.showStep(3);
      expect(document.querySelector("#loss-same-period, #loss-carry-back"), path.join(".")).toBeNull();
    }
  });

  it("can't be a figure CTY works out either: an altered file without one is not prepared", () => {
    for (const path of WORKED_OUT) {
      const input = withLost(supportedReturnInput(), path.split("."));
      input.balanceSheet.otherCreditorsWithinOneYear = 0;
      expect(errorsIn(input).map((f) => f.field), path).toContain("balanceSheet");
    }
    // Nor can one be missing altogether, in either column.
    for (const year of ["current", "prior"] as const) {
      const input = everyFigure(supportedReturnInput());
      expect(errorsIn(input)).toEqual([]);
      delete (input.balanceSheet[year] as unknown as Parts)["stocks"];
      expect(lostIn(input), year).toEqual(["balanceSheet"]);
    }
    const nothingLeft = supportedReturnInput();
    Object.assign(nothingLeft.balanceSheet.current, { fixedAssets: 0, stocks: 0, debtors: 0, cashAtBankAndInHand: 100, creditorsDueWithinOneYear: 0, creditorsDueAfterOneYear: 0, calledUpShareCapital: 100, profitAndLossReserve: 0 });
    expect(errorsIn(nothingLeft)).toEqual([]);
    expect(lostIn(withLost(nothingLeft, ["balanceSheet", "current", "profitAndLossReserve"]))).toEqual(["balanceSheet"]);
  });

  it.each([["expenses.depreciationAndDisposalLosses", 2, "1e307"], ["company.averageEmployees", 1, "1e400"]] as const)(
    "is asked for as soon as it is typed, and the return can't be filed: %s", (field, step, typed) => {
      const input = supportedReturnInput();
      input.balanceSheet.otherCreditorsWithinOneYear = 9_900_00;
      api.load(JSON.stringify({ input }));
      api.showStep(step);
      const box = document.querySelector<HTMLInputElement>(`[data-field-control="${field}"]`)!;
      box.type = "text";
      box.value = typed;
      box.dispatchEvent(new Event("input", { bubbles: true }));
      expect(box.getAttribute("aria-invalid")).toBe("true");
      box.dispatchEvent(new Event("change", { bubbles: true }));
      expect(lostIn(api.state())).toEqual([field]);
      const reopened = readSavedReturn(api.save()) as ReturnInput;
      expect(lostIn(reopened)).toEqual([field]);
      for (const text of [undefined, api.save()]) {
        if (text) expect(api.load(text)).toBe(true);
        api.showStep(5);
        expect(document.querySelector(`.finding.error[data-field="${field}"]`)?.textContent).toContain(FIGURE_LOST);
        expect(document.querySelector("[data-documents]")).toBeNull();
        expect([...document.querySelectorAll("button")].map((b) => b.textContent)).not.toContain("File the return");
      }
    });

  it("in a CASC, when only a taxed company has it, is taken out by ticking CASC, and the return still opens", () => {
    const input = withLost(context({ result: "casc", property: "zero-figures" }), ["losses", "broughtForward"]);
    expect(errorsIn(input).map((f) => f.code)).toContain("input.casc-with-tax-figures");
    clearTaxOnlyFigures(input);
    expect(input.losses.broughtForward).toBe(0);
    expect(typeof readSavedReturn(JSON.stringify({ input }))).toBe("object");
  });

  it("is asked for in the owner's words", () => {
    expect(copyViolations("a lost figure", FIGURE_LOST)).toEqual([]);
  });
});
