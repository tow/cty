// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from "vitest";
import { FIGURE_LOST, validate } from "../engine/refusals.ts";
import { clearTaxOnlyFigures } from "../engine/casc.ts";
import { readSavedReturn } from "../model/savedReturn.ts";
import type { ReturnInput } from "../model/types.ts";
import { prepare } from "../prepare.ts";
import { copyViolations } from "../testing/copyRules.ts";
import { buildContext, type ContextFactors } from "../testing/questionContexts.ts";
import { supportedReturnInput } from "../testing/return.ts";

/**
 * A figure too large for the computer to hold is saved as null. Each is asked
 * for again at its own box, and the return can't be prepared until it is given.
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
const withNull = (input: ReturnInput, path: string[]): ReturnInput => {
  const copy = structuredClone(input);
  (at(copy, path.slice(0, -1)) as Parts)[path.at(-1)!] = null;
  return copy;
};
const lostIn = (input: ReturnInput) => validate(input).filter((f) => f.message === FIGURE_LOST).map((f) => f.field);
const errorsIn = (input: ReturnInput) => validate(input).filter((f) => f.severity === "error");

const context = (over: Partial<ContextFactors>) => buildContext({
  entity: "register", form: "shares", status: "ordinary", period: "ordinary", property: "incidental", loans: "none", result: "profit", equipment: "none", ...over,
});
/** A return with every optional figure there, so each can be lost. */
function everyFigure(input: ReturnInput): ReturnInput {
  const long = input.company.periodEnd === "2025-09-30";
  const zeros = (...names: string[]) => Object.fromEntries(names.map((n) => [n, 0]));
  input.capitalAllowances = {
    ...zeros("fixturesInAdditions", "equipmentBroughtIn", "zeroEmissionCarAdditions", "carAdditionsToMainPool", "carAdditionsToSpecialPool",
      "specialPoolBroughtForward", "specialPoolDisposalProceeds", "additionsInSecondPeriod", "fixturesInSecondPeriod", "equipmentBroughtInSecondPeriod",
      "zeroEmissionCarsInSecondPeriod", "carAdditionsToMainPoolInSecondPeriod", "carAdditionsToSpecialPoolInSecondPeriod", "disposalsInSecondPeriod",
      "specialPoolDisposalsInSecondPeriod"),
    ...input.capitalAllowances,
  };
  input.expenses.motorAndTravel.highEmissionCarHire ??= 0;
  input.expenses.notAllowable = { ...zeros("entertaining", "finesAndPenalties", "buildingOrLandFees", "unpaidPay", "other"), ...input.expenses.notAllowable };
  input.donations = {
    charitable: 0, grassrootsBody: 0, grassrootsDirect: 0, charitableInSecondPeriod: 0, grassrootsBodyInSecondPeriod: 0, grassrootsDirectInSecondPeriod: 0, ...input.donations,
  };
  input.dividendsPaid ??= 0;
  input.balanceSheet.current.calledUpShareCapitalNotPaid ??= 0;
  input.balanceSheet.otherCreditorsWithinOneYear ??= input.balanceSheet.current.creditorsDueWithinOneYear;
  if (!long) input.balanceSheet.prior ??= { ...input.balanceSheet.current };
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

describe("a figure saved as null", () => {
  it.each(RETURNS)("is asked for again at its own box, and nowhere else, until it is given: %s", async (kind, start, notAsked) => {
    everyFigure(start);
    expect(api.load(JSON.stringify({ input: start }))).toBe(true);
    const whole = structuredClone(api.state());
    const before = errorsIn(whole);
    const silent: string[] = [];
    for (const path of pathsOf(whole)) {
      const name = path.join(".");
      if (name === "schemaVersion") continue;
      const input = withNull(whole, path);
      const fields = lostIn(input);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(api.load(JSON.stringify({ input })), name).toBe(true);
      if (fields.length === 0) { silent.push(name); continue; }
      expect(fields, name).toHaveLength(1);
      await expect(prepare(input, { mode: "live", vendorId: "0000", productName: "CTY", productVersion: "0" }), name).rejects.toThrow(FIGURE_LOST);
      // No other error at that box, and no refusal made of a figure that isn't known.
      expect(errorsIn(api.state()).filter((f) => f.field === fields[0]).map((f) => f.message), name).toEqual([FIGURE_LOST]);
      const codes = (list: typeof before) => list.flatMap((f) => f.code ?? []);
      expect(codes(before), name).toEqual(expect.arrayContaining(codes(errorsIn(api.state()))));
      // On screen without a touch, over a blank box. Giving the figure puts everything back.
      let step = 0;
      const slot = () => [...document.querySelectorAll(".field-findings")].filter((s) => s.textContent!.includes(FIGURE_LOST));
      for (; step < 5; step++) { api.showStep(step); if (slot().length > 0) break; }
      expect(slot(), name).toHaveLength(1);
      const boxes = [...document.querySelectorAll<HTMLInputElement>('input[inputmode="decimal"], input[type="number"]')].filter((box) => box.value === "");
      expect(boxes.length, name).toBeGreaterThan(0);
      const was = at(whole, path) as number;
      const given = boxes.some((box) => {
        box.value = String(box.type === "number" ? was : was / 100);
        box.dispatchEvent(new Event("input", { bubbles: true }));
        if (lostIn(api.state()).length === 0 && at(api.state(), path) === was) return true;
        box.value = "0";
        box.dispatchEvent(new Event("input", { bubbles: true }));
        return false;
      });
      expect(given, name).toBe(true);
      expect(slot(), name).toHaveLength(0);
      expect(errorsIn(api.state()), name).toEqual(before);
    }
    const offScreen = pathsOf(whole).map((p) => p.join(".")).filter((name) =>
      WORKED_OUT.includes(name) || notAsked(name) || (kind === "a CASC" && /^(capitalAllowances|property|donations|expenses\.notAllowable)\.|highEmissionCarHire$/.test(name)));
    expect(silent.sort()).toEqual(offScreen.sort());
  }, 120_000);

  it("can't be a figure CTY works out either: an altered file without one is not prepared", () => {
    for (const path of WORKED_OUT) {
      const input = withNull(supportedReturnInput(), path.split("."));
      input.balanceSheet.otherCreditorsWithinOneYear = 0;
      expect(errorsIn(input).map((f) => f.field), path).toContain("balanceSheet");
    }
    const nothingLeft = supportedReturnInput();
    Object.assign(nothingLeft.balanceSheet.current, { fixedAssets: 0, stocks: 0, debtors: 0, cashAtBankAndInHand: 100, creditorsDueWithinOneYear: 0, creditorsDueAfterOneYear: 0, calledUpShareCapital: 100, profitAndLossReserve: 0 });
    expect(errorsIn(nothingLeft)).toEqual([]);
    expect(lostIn(withNull(nothingLeft, ["balanceSheet", "current", "profitAndLossReserve"]))).toEqual(["balanceSheet"]);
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
    const input = withNull(context({ result: "casc", property: "zero-figures" }), ["losses", "broughtForward"]);
    expect(errorsIn(input).map((f) => f.code)).toContain("input.casc-with-tax-figures");
    clearTaxOnlyFigures(input);
    expect(input.losses.broughtForward).toBe(0);
    expect(typeof readSavedReturn(JSON.stringify({ input }))).toBe("object");
  });

  it("is asked for in the owner's words", () => {
    expect(copyViolations("a lost figure", FIGURE_LOST)).toEqual([]);
  });
});
