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

interface Api {
  load: (text: string) => boolean; state: () => ReturnInput; showStep: (i: number) => void;
  setSaveFolder: (dir: string | null) => void; written: () => Record<string, string>;
}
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

  it.each(["cancelled", "finished"])("keeps the box, a space just typed and the cursor through an export that is %s", async (how) => {
    await fillAll();
    for (const [key, typed, at] of [["accountName", "JANE ", 5], ["bankName", "My  Bank", 3]] as const) {
      const box = bank(key);
      box.focus();
      type(box, typed);
      box.setSelectionRange(at, at);
      api.setSaveFolder(how === "finished" ? "/made-up" : null);
      // Nothing here moves the focus, as the menu and its keys don't.
      const before = document.querySelector(".shell");
      [...document.querySelectorAll<HTMLButtonElement>(".utility")].find((b) => b.textContent === "Export…")!.click();
      await vi.waitFor(() => {
        expect(document.querySelector(".shell")).not.toBe(before);
        expect([...document.querySelectorAll<HTMLButtonElement>(".utility")].find((b) => b.textContent === "Export…")!.disabled).toBe(false);
      });
      await settle();
      const now = document.activeElement as HTMLInputElement;
      expect(now).toBe(bank(key));
      expect([now.value, now.selectionStart, now.selectionEnd]).toEqual([typed, at, at]);
      expect(document.querySelector(".exported") !== null).toBe(how === "finished");
      // Still the box being typed in: the documents wait for what comes next, and follow it once it is left.
      type(now, `${typed}X`);
      expect(filingCard()).toBeNull();
      expect(ct600()).toBeUndefined();
      await leave(now);
      await built(`${typed}X`);
    }
  });

  it("gives the focus back to the second of two boxes for one thing, and never one return's text to another", async () => {
    const input = wholeReturn();
    input.participatorLoans = { loans: [{ name: "Jane", amount: 100_00 }], repayments: [] };
    expect(api.load(JSON.stringify({ input }))).toBe(true);
    api.showStep(3);
    const amount = () => document.querySelectorAll<HTMLInputElement>('[data-field-control="participatorLoans.loans[0]"]')[1]!;
    amount().focus();
    type(amount(), "1,2");
    api.showStep(3);
    expect(document.activeElement).toBe(amount());
    expect(amount().value).toBe("1,2");
    expect(api.load(JSON.stringify({ input }))).toBe(true);
    expect(amount().value).toBe("100");
  });

  it("lets one click, or Tab then Enter, work on a button in HMRC's reasons when a box was just typed in", async () => {
    for (const how of ["click", "keys", "elsewhere"]) {
      expect(api.load(JSON.stringify({ input: wholeReturn() }))).toBe(true);
      api.showStep(5);
      const pay = control("repayment");
      pay.checked = true;
      pay.dispatchEvent(new Event("change", { bubbles: true }));
      await settle();
      await fillAll();
      await file();
      hmrc.answer({ state: "rejected", errors: [{ number: "9999", text: "made-up reason", location: "", boxes: [] }, { number: "3001", text: "turnover", location: "Turnover/Total" }] });
      await vi.waitFor(() => expect(document.querySelector(".status.rejected")).not.toBeNull());
      const box = bank("accountName");
      box.focus();
      type(box, "OTHER LTD");
      const reasons = document.querySelector<HTMLElement>(".error-item")!;
      const press = (type: string, on: Element) => on.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { button: 0 }));
      if (how === "keys") {
        // A button there, reached by Tab, stays while it has the focus.
        const go = document.querySelector<HTMLButtonElement>(".error-item button") ?? reasons.appendChild(document.createElement("button"));
        // As WebKit does: the box has lost the focus, and the button hasn't it yet, when the change is told.
        box.blur();
        box.dispatchEvent(new Event("change", { bubbles: true }));
        go.focus();
        await new Promise((resolve) => setTimeout(resolve, 200));
        expect(go.isConnected && document.activeElement === go).toBe(true);
        continue;
      }
      // The press takes the focus from the box, and the click comes only when it is let go, however long that takes.
      const on = how === "click" ? reasons : document.querySelector("h1")!;
      press("pointerdown", on);
      await leave(box);
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(reasons.isConnected).toBe(true);
      press("pointerup", on);
      await built("OTHER LTD");
    }
  });

  it("makes no document of half a name when the page is drawn again round the box, however long the owner stops", async () => {
    await fillAll();
    const box = bank("accountName");
    box.focus();
    type(box, "OTH");
    api.showStep(5);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(bank("accountName")).toBe(box);
    expect(document.querySelector("[data-documents]")?.getAttribute("data-documents")).toBe("waiting");
    await leave(box);
    await built("OTH");
  });

  it.each(["pointerup", "pointercancel", "contextmenu", "keydown"])("follows the boxes again after a press that ends with %s", async (end) => {
    await fillAll();
    const box = bank("accountName");
    box.focus();
    type(box, "OTHER LTD");
    const press = (type: string) => document.querySelector("h1")!.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { button: 0 }));
    press("pointerdown");
    await leave(box);
    expect(ct600()).toBeUndefined();
    press(end);
    await built("OTHER LTD");
  });
});
