// @vitest-environment happy-dom
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReturnInput } from "../model/types.ts";
import { supportedReturnInput } from "../testing/return.ts";

/**
 * From pressing File until HMRC answers, and while a reply is fetched,
 * nothing in the return can change. So the return kept as filed, its files
 * and what HMRC was sent are all what was on screen when File was pressed
 * (D21). HMRC's answers are simulated.
 */
const AWAITING = "cty-awaiting-hmrc";
const hmrc = vi.hoisted(() => ({
  sent: [] as string[], answer: (_: unknown): void => undefined, fetched: (_: unknown): void => undefined,
  register: null as null | ((page: unknown) => void),
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (command: string, args: { submissionXml: string }) => {
    if (command === "submit_return") { hmrc.sent.push(args.submissionXml); return new Promise((resolve) => { hmrc.answer = resolve; }); }
    if (command === "recover_submissions") return new Promise((resolve) => { hmrc.fetched = resolve; });
    if (command === "companies_house_page") return new Promise((resolve) => { hmrc.register = resolve; });
    return Promise.resolve(null);
  },
}));

interface Api { load: (text: string) => boolean; save: () => string; state: () => ReturnInput; showStep: (i: number) => void }
let api: Api;
beforeAll(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  localStorage.setItem("cty-notice-accepted", "1");
  await import("./main.ts");
  api = (globalThis as unknown as { __ctyTest: Api }).__ctyTest;
});
beforeEach(() => { hmrc.sent = []; hmrc.register = null; localStorage.removeItem(AWAITING); });

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const NAME = "EXAMPLE LTD";
function whole(long: boolean): ReturnInput {
  const input = supportedReturnInput();
  if (long) { input.company.periodEnd = "2025-04-30"; input.company.accountsApprovedOn = "2025-07-01"; }
  input.repayment = { bankName: "Example Bank", sortCode: "123456", accountNumber: "12345678", accountName: NAME };
  return input;
}
/** Loads a return whose balance sheet balances once CTY has added its tax. */
async function open(long: boolean): Promise<void> {
  const input = whole(long);
  input.balanceSheet.otherCreditorsWithinOneYear = 9_900_00;
  expect(api.load(JSON.stringify({ input }))).toBe(true);
  const { current } = api.state().balanceSheet;
  current.cashAtBankAndInHand += current.creditorsDueWithinOneYear + current.calledUpShareCapital + current.profitAndLossReserve
    - current.fixedAssets - current.debtors - current.cashAtBankAndInHand;
  // Gone through, as an owner does: a step drawn first opens its empty parts.
  for (let step = 0; step < 6; step++) api.showStep(step);
  await vi.waitFor(() => expect(document.querySelector("#confirm-accuracy")).not.toBeNull());
}
const shown = () => [...document.querySelectorAll<HTMLIFrameElement>("iframe.ct600")].map((f) => f.srcdoc);
const button = (text: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent!.startsWith(text))!;
async function pressFile(): Promise<void> {
  for (const id of ["confirm-accuracy", "confirm-liability"]) {
    const tick = document.querySelector<HTMLInputElement>(`#${id}`)!;
    tick.checked = true;
    tick.dispatchEvent(new Event("change", { bubbles: true }));
  }
  button("File ").click();
  await settle();
}
/** Tries to change everything on every step, as an owner could: a browser gives nothing to a box that is disabled, or in a disabled part. */
async function tryEverything(): Promise<void> {
  // No way to another step either: drawing one can open a part the return lacked.
  const ways = [...document.querySelectorAll<HTMLButtonElement>("nav.steps button, .bar button")];
  expect(ways.filter((way) => !way.disabled).map((way) => way.textContent)).toEqual([]);
  for (let step = 0; step < 7; step++) {
    api.showStep(step);
    const count = document.querySelectorAll(".content [data-field-control]").length;
    for (let i = 0; i < count; i++) {
      const box = document.querySelectorAll<HTMLInputElement>(".content [data-field-control]")[i];
      if (!box || box.disabled || box.closest("fieldset[disabled]")) continue;
      if (box.type === "checkbox") box.checked = !box.checked; else box.value = "7";
      for (const type of ["input", "change"]) box.dispatchEvent(new Event(type, { bubbles: true }));
    }
    for (const text of ["Remove", "Mark as filed", "Record as filed", "Add "]) {
      const b = button(text);
      if (b && !b.disabled && !b.closest("fieldset[disabled]")) b.click();
    }
    await settle();
  }
  api.showStep(5);
}
/** Everything the record holds agrees with the return, the documents and the submissions there were when File was pressed. */
function expectRecorded(pressed: ReturnInput, ct600s: string[], submissions: string[]): void {
  const { hmrcFiling, ...kept } = JSON.parse(api.save()).input as ReturnInput;
  expect(kept).toEqual(pressed);
  const files = hmrcFiling!.files!;
  const of = (kind: RegExp) => Object.entries(files).filter(([name]) => kind.test(name)).sort(([a], [b]) => a.localeCompare(b)).map(([, text]) => text);
  expect(of(/^submission.*\.xml$/)).toEqual(submissions);
  // The kept CT600 differs from the one on screen only in saying that it is filed.
  const boxes = (html: string) => html.slice(html.indexOf("Company information"));
  expect(of(/^ct600.*\.html$/i).map(boxes)).toEqual(ct600s.map(boxes));
  for (const text of [...submissions, ...of(/^ct600.*\.html$/i)]) expect(text).toContain(NAME);
}

describe("while a return is being sent", () => {
  it("the register's answer, asked for before, changes nothing in it", async () => {
    // First in this file: CTY asks the register once for each company, and here it has not answered yet.
    await open(false);
    await vi.waitFor(() => expect(hmrc.register).not.toBeNull());
    api.showStep(5);
    const pressed = JSON.parse(api.save()).input;
    await pressFile();
    hmrc.register!({ status: 404, body: "" });
    await settle();
    expect(JSON.parse(api.save()).input).toEqual(pressed);
    hmrc.answer({ state: "rejected", errors: [] });
    await settle();
  });

  it.each([[1, false], [2, true]])("nothing in it can change, so the record is of what was sent: %i return(s)", async (count, long) => {
    await open(long);
    const pressed = JSON.parse(api.save()).input as ReturnInput;
    const ct600s = shown();
    expect(ct600s).toHaveLength(count);
    await pressFile();
    for (let i = 0; i < count; i++) {
      await vi.waitFor(() => expect(hmrc.sent).toHaveLength(i + 1));
      await tryEverything();
      expect(JSON.parse(api.save()).input).toEqual(pressed);
      hmrc.answer({ state: "accepted", correlation_id: `REF${i}` });
      await settle();
    }
    await vi.waitFor(() => expect(api.state().hmrcFiling?.references).toHaveLength(count));
    expectRecorded(pressed, ct600s, hmrc.sent);
  });

  it("can be changed again once HMRC rejects it", async () => {
    await open(false);
    await pressFile();
    const bank = () => document.querySelector<HTMLInputElement>('[data-field-control="repayment.accountName"]')!;
    expect(bank().closest("fieldset[disabled]")).not.toBeNull();
    hmrc.answer({ state: "rejected", errors: [{ number: "1", text: "made-up reason" }] });
    await vi.waitFor(() => expect(document.querySelector(".status.rejected")).not.toBeNull());
    expect(bank().closest("fieldset[disabled]")).toBeNull();
  });
});

describe("while HMRC's reply is fetched", () => {
  it("nothing in the return can change, and the record is of what was sent", async () => {
    await open(false);
    await pressFile();
    hmrc.answer({ state: "rejected", errors: [] });
    await settle();
    const pressed = JSON.parse(api.save()).input as ReturnInput;
    const ct600s = shown();
    localStorage.setItem(AWAITING, JSON.stringify({ sentAt: "2026-02-01T00:00:00Z", testInLive: false, submissions: hmrc.sent }));
    api.showStep(5);
    button("Get HMRC's reply").click();
    await settle();
    await tryEverything();
    expect(JSON.parse(api.save()).input).toEqual(pressed);
    hmrc.fetched([{ correlation_id: "ABC", timestamp: "2026-02-01T00:00:00Z", outcome: { state: "accepted", correlation_id: "ABC" } }]);
    await vi.waitFor(() => expect(api.state().hmrcFiling?.references).toEqual(["ABC"]));
    expectRecorded(pressed, ct600s, hmrc.sent);
  });
});
