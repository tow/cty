// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { ReturnInput } from "../model/types.ts";
import { full } from "../testing/fullReturn.ts";
import { supportedReturnInput } from "../testing/return.ts";

/**
 * A box is tidied ("1000." to "1,000", a space at the end dropped) once the
 * owner has left it, and never while they are in it: what is typed next would
 * join what was tidied, and "1000." then "50" is £1,000.50, not £100,050.
 * The engine Windows uses reports a box as changed and left when the window
 * is, and when the box is taken out to draw the page again. The simulated
 * browser does neither, so these tests send what that engine sends.
 */
vi.mock("@tauri-apps/api/core", () => ({ invoke: () => Promise.resolve(null) }));

interface Api { load: (text: string) => boolean; state: () => ReturnInput; showStep: (i: number) => void }
let api: Api;
beforeAll(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  localStorage.setItem("cty-notice-accepted", "1");
  await import("./main.ts");
  api = (globalThis as unknown as { __ctyTest: Api }).__ctyTest;
});

const boxes = () => [...document.querySelectorAll<HTMLInputElement>('.content input:not([type="checkbox"]):not([type="radio"])')];
const report = (box: HTMLInputElement) => { for (const event of ["change", "blur"]) box.dispatchEvent(new Event(event, { bubbles: event === "change" })); };
/** The next time the page is drawn, the box is reported as left as it is taken out. */
function reportWhenTakenOut(box: HTMLInputElement): void {
  const app = document.getElementById("app")!;
  app.replaceChildren = (...nodes: (Node | string)[]) => {
    delete (app as { replaceChildren?: unknown }).replaceChildren;
    app.replaceChildren(...nodes);
    report(box);
  };
}
function typeIn(box: HTMLInputElement, value: string): void {
  box.focus();
  box.value = value;
  box.dispatchEvent(new Event("input", { bubbles: true }));
}
/** What is half typed in each kind of box, and how CTY shows it once the box is left. */
const half = (box: HTMLInputElement): [string, string] => box.inputMode === "decimal" || box.getAttribute("inputmode") === "decimal" ? ["1000.", "1,000"]
  : box.type === "number" ? ["05", "5"] : box.type === "date" ? ["2024-05-06", "2024-05-06"] : ["AB ", "AB"];
const input = (): ReturnInput => {
  const { participatorLoans, avoidanceSchemes, repayment, losses } = full();
  return { ...supportedReturnInput(), losses: losses!, ...structuredClone({ participatorLoans, avoidanceSchemes, repayment }) } as ReturnInput;
};

describe("a box the owner is still in", () => {
  it("is not tidied when the window is left or the page drawn again, and is once it is left, whatever kind it is", () => {
    const met = new Set<string>();
    for (let step = 0; step < 6; step++) {
      expect(api.load(JSON.stringify({ input: input() }))).toBe(true);
      api.showStep(step);
      for (let i = 0; i < boxes().length; i++) {
        const box = boxes()[i]!;
        const key = box.getAttribute("data-field-control");
        if (!key || box.disabled) continue;
        met.add(`${key} ${box.type}`);
        const [typed, tidied] = half(box);
        typeIn(box, typed);
        // To another window and back.
        report(box);
        expect(box.value, key).toBe(typed);
        // Drawn again around it: the box is taken out, and reported as left.
        reportWhenTakenOut(box);
        api.showStep(step);
        expect(document.activeElement, key).toBe(box);
        expect(box.value, key).toBe(typed);
        // Left with nothing more typed: reported as left, and not as changed.
        box.blur();
        expect(box.value, key).toBe(tidied);
      }
    }
    // Every kind: the two amounts of an expense, a loan's row, a repayment's, a count, the company's number and the bank's.
    for (const kind of ["expenses.generalAdmin text", "participatorLoans.loans[0] text", "participatorLoans.repayments[0] date", "avoidanceSchemes", "company.averageEmployees number", "company.associatedCompanies number",
      "company.registrationNumber text", "company.periodStart date", "income.turnover text", "repayment.accountName text"]) expect([...met].join("\n")).toContain(kind);
  });

  it("holds the figure the owner means, typed across two visits to another window", () => {
    expect(api.load(JSON.stringify({ input: input() }))).toBe(true);
    api.showStep(2);
    const turnover = document.querySelector<HTMLInputElement>('[data-field-control="income.turnover"]')!;
    typeIn(turnover, "1000.");
    report(turnover);
    typeIn(turnover, `${turnover.value}5`);
    report(turnover);
    typeIn(turnover, `${turnover.value}0`);
    expect(api.state().income.turnover).toBe(1_000_50);
    turnover.blur();
    expect(turnover.value).toBe("1,000.50");
  });

  it("keeps text it can't read, when it is left as well", () => {
    expect(api.load(JSON.stringify({ input: input() }))).toBe(true);
    api.showStep(2);
    const turnover = document.querySelector<HTMLInputElement>('[data-field-control="income.turnover"]')!;
    typeIn(turnover, "1,100 approx");
    report(turnover);
    turnover.blur();
    expect(turnover.value).toBe("1,100 approx");
  });

  it("puts nothing into another return opened while it is half typed", () => {
    const faults = vi.fn();
    window.addEventListener("error", faults);
    const first = input();
    const column = { ...first.balanceSheet.current };
    first.balanceSheet.prior = column;
    const other = input();
    for (const [step, key] of [[2, "income.turnover"], [4, "balanceSheet.prior.fixedAssets"], [0, "company.name"]] as const) {
      api.showStep(step);
      expect(api.load(JSON.stringify({ input: other }))).toBe(true);
      const clean = JSON.stringify(api.state());
      expect(api.load(JSON.stringify({ input: first }))).toBe(true);
      api.showStep(step);
      const box = document.querySelector<HTMLInputElement>(`[data-field-control="${key}"]`)!;
      typeIn(box, "777");
      reportWhenTakenOut(box);
      expect(api.load(JSON.stringify({ input: other }))).toBe(true);
      expect(JSON.parse(JSON.stringify(api.state())), key).toEqual(JSON.parse(clean));
    }
    window.removeEventListener("error", faults);
    expect(faults).not.toHaveBeenCalled();
  });
});
