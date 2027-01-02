// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from "vitest";
import { validate } from "../engine/refusals.ts";
import type { ReturnInput } from "../model/types.ts";
import { copyViolations } from "../testing/copyRules.ts";
import { supportedReturnInput } from "../testing/return.ts";

/**
 * Accounts are filed at Companies House once the directors have approved
 * them (D32). Until the approval date is right the step gives no figures to
 * copy and nothing to mark as filed, and leads to where that is put right.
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

/** A return with nothing wrong once CTY has added its tax: the owner's own part of the creditors is given. */
const wholeReturn = (): ReturnInput => {
  const input = supportedReturnInput();
  input.balanceSheet.otherCreditorsWithinOneYear = 9_900_00;
  return input;
};
const DATE = "company.accountsApprovedOn";
const show = (input: ReturnInput) => {
  expect(api.load(JSON.stringify({ input }))).toBe(true);
  api.showStep(6);
};
const held = () => document.querySelector("[data-held]");
const buttons = () => [...document.querySelectorAll<HTMLButtonElement>(".content button")];
/** Steps through every Companies House screen to the last. */
function walkThrough(): void {
  for (let next; (next = buttons().find((b) => b.textContent!.startsWith("Next: ")));) next.click();
}
const markAsFiled = () => buttons().find((b) => b.textContent!.startsWith("Mark as filed"));
const expectOpen = () => {
  expect(held()).toBeNull();
  walkThrough();
  expect(markAsFiled()).toBeDefined();
};
const expectHeld = () => {
  expect(held()).not.toBeNull();
  expect(document.querySelector(".copyable, .walk")).toBeNull();
  expect(markAsFiled()).toBeUndefined();
  for (const el of held()!.querySelectorAll("p, .finding")) expect(copyViolations("held", el.firstChild!.textContent!)).toEqual([]);
};
const nothingEntered = () => {
  const input = wholeReturn();
  input.income.turnover = 0;
  input.expenses.generalAdmin.total = 0;
  for (const key of Object.keys(input.balanceSheet.current) as (keyof typeof input.balanceSheet.current)[]) input.balanceSheet.current[key] = 0;
  input.balanceSheet.otherCreditorsWithinOneYear = 0;
  return input;
};

describe("the Companies House step and the approval date", () => {
  it.each([["missing", undefined], ["before the period end", "2025-01-01"], ["on the period end", "2025-03-31"], ["in the future", "2999-01-01"], ["not a date", "soon"]])(
    "gives nothing to copy while the date is %s, says why, and leads to its box", (_, date) => {
      const input = wholeReturn();
      delete input.company.accountsApprovedOn;
      if (date) input.company.accountsApprovedOn = date;
      show(input);
      expectHeld();
      const [finding] = validate(api.state()).filter((f) => f.field === DATE);
      expect(held()!.textContent).toContain(finding!.message);
      held()!.querySelector("button")!.click();
      const box = document.activeElement as HTMLInputElement;
      expect(box.getAttribute("data-field-control")).toBe(DATE);
      box.value = "2025-04-01";
      for (const type of ["input", "change"]) box.dispatchEvent(new Event(type, { bubbles: true }));
      api.showStep(6);
      expectOpen();
    });

  it("is open for an approved return, one ticked dormant and one already filed with HMRC", () => {
    show(wholeReturn());
    expectOpen();
    const dormant = nothingEntered();
    delete dormant.company.accountsApprovedOn;
    dormant.company.dormant = true;
    show(dormant);
    expectOpen();
    const filed = wholeReturn();
    delete filed.company.accountsApprovedOn;
    filed.hmrcFiling = { filedOn: "2026-02-01", source: "owner" };
    show(filed);
    expectOpen();
  });

  it("with nothing entered and the dormant box unticked, leads to that box", () => {
    const input = nothingEntered();
    delete input.company.accountsApprovedOn;
    show(input);
    expectHeld();
    // Asked, not an error: it may never need the date.
    expect(held()!.querySelector(".error")).toBeNull();
    held()!.querySelector("button")!.click();
    const box = document.activeElement as HTMLInputElement;
    expect(box.getAttribute("data-field-control")).toBe("company.dormant");
    box.checked = true;
    box.dispatchEvent(new Event("change", { bubbles: true }));
    api.showStep(6);
    expectOpen();
  });

  it("keeps a record of accounts already filed there, and nothing to copy", () => {
    const input = wholeReturn();
    delete input.company.accountsApprovedOn;
    input.companiesHouse = { accountsFiledOn: "2026-02-01", method: "WebFiling" };
    show(input);
    expectHeld();
    expect(api.state().companiesHouse).toEqual(input.companiesHouse);
    expect(document.querySelector(".status.accepted")).not.toBeNull();
  });

  it.each(["company.averageEmployees", "company.associatedCompanies"])("gives nothing to copy while %s is no number of things, and leads to its box", (key) => {
    for (const text of ["-1", "2.5", "1e3"]) {
      show(wholeReturn());
      expectOpen();
      api.showStep(1);
      const box = () => document.querySelector<HTMLInputElement>(`[data-field-control="${key}"]`)!;
      const give = (value: string) => {
        box().value = value;
        for (const type of ["input", "change"]) box().dispatchEvent(new Event(type, { bubbles: true }));
      };
      give(text);
      api.showStep(6);
      expectHeld();
      held()!.querySelector("button")!.click();
      expect(document.activeElement).toBe(box());
      give("2");
      api.showStep(6);
      expectOpen();
    }
  });

  it.each([
    ["company.associatedCompanies", "-1", "0", "company.periodStart", "2024-04-01"],
    ["income.turnover", "1,0OO", "100,000", "company.periodStart", "2024-04-01"],
    ["company.associatedCompanies", "-1", "0", "company.periodEnd", "2025-03-31"],
  ])("gives nothing to copy while the period's dates are wrong, though %s was put right since", (key, wrong, right, date, given) => {
    const input = wholeReturn();
    input.income.turnover = 100_000_00;
    show(input);
    // Balanced on the figures CTY works out, as an owner leaves it.
    const { current } = api.state().balanceSheet;
    current.cashAtBankAndInHand += current.creditorsDueWithinOneYear + current.calledUpShareCapital + current.profitAndLossReserve
      - current.fixedAssets - current.debtors - current.cashAtBankAndInHand;
    api.showStep(6);
    expectOpen();
    const give = (field: string, value: string) => {
      api.showStep(field.startsWith("income") ? 2 : 1);
      const box = document.querySelector<HTMLInputElement>(`[data-field-control="${field}"]`)!;
      box.value = value;
      for (const type of ["input", "change"]) box.dispatchEvent(new Event(type, { bubbles: true }));
      api.showStep(6);
    };
    give(key, wrong);
    expectHeld();
    give(date, "");
    give(key, right);
    // CTY can't work the tax out again without the date: what it has is from the wrong entry.
    expectHeld();
    held()!.querySelector("button")!.click();
    expect(document.activeElement!.getAttribute("data-field-control")).toBe("company.periodStart");
    give(date, given);
    expect(validate(api.state()).filter((f) => f.severity === "error")).toEqual([]);
    expectOpen();
  });
});
