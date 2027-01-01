// @vitest-environment happy-dom
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { validate } from "../engine/refusals.ts";
import type { ReturnInput } from "../model/types.ts";
import { supportedReturnInput } from "../testing/return.ts";

/**
 * The bank details are typed on Review, above the list of what is still
 * wrong, the CT600 and the filing card. All of those follow the boxes without
 * the owner leaving the step, and the boxes are never touched while typed in.
 */
const hmrc = vi.hoisted(() => ({ answer: (_: unknown): void => undefined }));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (command: string) => command === "submit_return" ? new Promise((resolve) => { hmrc.answer = resolve; }) : Promise.resolve(null),
}));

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
const BOXES = { bankName: "Example Bank", sortCode: "123456", accountNumber: "12345678", accountName: "EXAMPLE LTD" };
type Box = keyof typeof BOXES;
const control = (key: string) => document.querySelector<HTMLInputElement>(`[data-field-control="${key}"]`)!;
const bank = (key: Box) => control(`repayment.${key}`);
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
function type(box: HTMLInputElement, value: string): void {
  box.value = value;
  box.dispatchEvent(new Event("input", { bubbles: true }));
}
/** Leaves a box, for another or for nowhere, as a browser does: the change, then the focus. */
async function leave(box: HTMLInputElement, to?: HTMLInputElement): Promise<void> {
  box.dispatchEvent(new Event("change", { bubbles: true }));
  if (to) to.focus(); else box.blur();
  await settle();
}
const listed = () => [...document.querySelectorAll(".finding.error")].map((f) => f.getAttribute("data-field"));
const wrong = () => validate(api.state()).filter((f) => f.severity === "error").map((f) => f.field);
const ct600 = () => document.querySelector<HTMLIFrameElement>("iframe.ct600")?.srcdoc;
const filingCard = () => document.querySelector("#confirm-accuracy");
const built = (text: string) => vi.waitFor(() => { expect(ct600()).toContain(text); expect(filingCard()).not.toBeNull(); });

beforeEach(async () => {
  expect(api.load(JSON.stringify({ input: wholeReturn() }))).toBe(true);
  api.showStep(5);
  const pay = control("repayment");
  pay.checked = true;
  pay.dispatchEvent(new Event("change", { bubbles: true }));
  await settle();
});
async function fillAll(): Promise<void> {
  for (const key of Object.keys(BOXES) as Box[]) {
    bank(key).focus();
    type(bank(key), BOXES[key]);
    await leave(bank(key));
  }
  await built(BOXES.accountName);
}

describe("the bank details on Review", () => {
  it("clears each error as its box is put right, and brings it back if the box is spoiled", async () => {
    const left = (Object.keys(BOXES) as Box[]).map((key) => `repayment.${key}`);
    expect(listed()).toEqual(left);
    for (const key of Object.keys(BOXES) as Box[]) {
      bank(key).focus();
      type(bank(key), BOXES[key]);
      left.shift();
      expect(listed(), key).toEqual(left);
      expect(listed()).toEqual(wrong());
      await leave(bank(key));
    }
    await built(BOXES.accountName);
    for (const [key, bad] of [["sortCode", "12"], ["bankName", ""], ["accountNumber", "1"], ["accountName", ""]] as const) {
      bank(key).focus();
      type(bank(key), bad);
      expect(listed(), key).toEqual([`repayment.${key}`]);
      expect(filingCard(), key).toBeNull();
      type(bank(key), BOXES[key]);
      expect(listed(), key).toEqual([]);
      await leave(bank(key));
      await built(BOXES.accountName);
    }
  });

  it("never replaces the box being typed in, its text or its cursor, however slowly a name is typed", async () => {
    for (const key of ["bankName", "sortCode", "accountNumber"] as const) type(bank(key), BOXES[key]);
    const box = bank("accountName");
    box.focus();
    let typed = "";
    for (const letter of "EXAMPLE AND SONS ") {
      typed += letter;
      type(box, typed);
      // Long enough for documents to be built, were they begun.
      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(bank("accountName") === box, typed).toBe(true);
      expect(document.activeElement === box, typed).toBe(true);
      expect(box.value).toBe(typed);
      // No document made from half a name.
      expect(ct600(), typed).toBeUndefined();
    }
    await leave(box);
    await built("EXAMPLE AND SONS");
    expect(bank("accountName")).toBe(box);
  });

  it("builds the CT600 again once a box is left, for another box too, and not before", async () => {
    await fillAll();
    const name = bank("accountName");
    name.focus();
    type(name, "OTHER LTD");
    // Nothing to file, tick or copy while what it would show is out of date.
    expect(ct600()).toBeUndefined();
    expect(filingCard()).toBeNull();
    expect(listed()).toEqual([]);
    const sort = bank("sortCode");
    await leave(name, sort);
    await built("OTHER LTD");
    expect(ct600()).not.toContain(BOXES.accountName);
    expect(document.activeElement).toBe(sort);
    // Visited and left unchanged, a box disturbs nothing.
    const shown = document.querySelector("iframe.ct600");
    await leave(sort, name);
    await leave(name);
    expect(document.querySelector("iframe.ct600")).toBe(shown);
    // Typed in and put back as it was, the documents are still the right ones.
    name.focus();
    type(name, "OTHER LT");
    type(name, "OTHER LTD");
    expect(ct600()).toContain("OTHER LTD");
  });

  it("shows the details last typed, when they change while the documents are being built", async () => {
    await fillAll();
    const name = bank("accountName");
    name.focus();
    type(name, "FIRST LTD");
    await leave(name);
    name.focus();
    type(name, "SECOND LTD");
    await leave(name);
    await built("SECOND LTD");
    expect(ct600()).not.toContain("FIRST LTD");
  });

  it("leaves a box on another step alone when the documents finish", async () => {
    for (const key of Object.keys(BOXES) as Box[]) type(bank(key), BOXES[key]);
    api.showStep(5); // Begins building them.
    expect(document.querySelector("[data-documents]")).not.toBeNull();
    api.showStep(1);
    const box = control("company.directorName");
    box.focus();
    type(box, "Jane ");
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(control("company.directorName")).toBe(box);
    expect(box.value).toBe("Jane ");
  });

  /** Files the return as it stands. HMRC's answer is simulated, and comes when the test gives it. */
  async function file(): Promise<void> {
    for (const id of ["confirm-accuracy", "confirm-liability"]) {
      const tick = document.querySelector<HTMLInputElement>(`#${id}`)!;
      tick.checked = true;
      tick.dispatchEvent(new Event("change", { bubbles: true }));
    }
    [...document.querySelectorAll<HTMLButtonElement>("button.primary")].find((b) => b.textContent === "File the return")!.click();
    await settle();
  }

  it("keeps the documents of a return being sent, so HMRC's acceptance is recorded whatever is typed meanwhile", async () => {
    await fillAll();
    await file();
    const sent = document.querySelector("iframe.ct600");
    expect(sent).not.toBeNull();
    for (const text of ["", "OTHER LTD"]) {
      bank("accountName").focus();
      type(bank("accountName"), text);
      await leave(bank("accountName"));
      expect(document.querySelector("iframe.ct600")).toBe(sent);
    }
    hmrc.answer({ state: "accepted", correlation_id: "ABC" });
    await vi.waitFor(() => expect(api.state().hmrcFiling?.references).toEqual(["ABC"]));
  });

  it("keeps HMRC's reasons for a rejection in sight while a box is corrected", async () => {
    await fillAll();
    await file();
    hmrc.answer({ state: "rejected", errors: [{ number: "9999", text: "made-up reason" }] });
    const reason = () => document.querySelector(".error-item")?.textContent ?? "";
    await vi.waitFor(() => expect(reason()).toContain("made-up reason"));
    bank("accountName").focus();
    type(bank("accountName"), "OTHER LTD");
    expect(filingCard()).toBeNull();
    expect(reason()).toContain("made-up reason");
    await leave(bank("accountName"));
    await built("OTHER LTD");
    expect(reason()).toContain("made-up reason");
  });
});
