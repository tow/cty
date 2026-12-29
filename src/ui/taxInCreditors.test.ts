// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReturnInput } from "../model/types.ts";
import { OTHER_SOFTWARE } from "../engine/exclusions.ts";
import { validate } from "../engine/refusals.ts";
import { webfilingFigures } from "../ch/webfiling.ts";
import { supportedReturnInput } from "../testing/return.ts";

/*
 * This period's Corporation Tax: worked out at the end of Allowances & losses,
 * then added by CTY to what the owner says is owed within a year. The return
 * used here owes £20,100, and as written its £30,000 of creditors already
 * includes it, as a draft from before CTY added the tax does.
 */

const TAX = 20_100_00;
const CREDITORS = "balanceSheet.current.creditorsDueWithinOneYear";
const [ALLOWANCES, SHEET, REVIEW, COMPANIES_HOUSE] = [3, 4, 5, 6];
const AWAITING = "cty-awaiting-hmrc";

/** HMRC's answers to recover_submissions; everything else the Rust core does is silent. */
let hmrcHolds: unknown[] = [];
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (command: string) => Promise.resolve(command === "recover_submissions" ? hmrcHolds : null),
}));
const dialogAsks = vi.fn((..._args: unknown[]) => Promise.resolve(false));
vi.mock("@tauri-apps/plugin-dialog", () => ({
  ask: (...args: unknown[]) => dialogAsks(...args), open: () => Promise.resolve(null), save: () => Promise.resolve(null),
}));

interface Api {
  load: (text: string) => boolean; save: () => string; state: () => ReturnInput; showStep: (i: number) => void;
  setOutcomes: (list: { label: string; outcome: unknown }[]) => void;
  setSaveFolder: (dir: string | null) => void; written: () => Record<string, string>;
}
const api = () => (globalThis as unknown as { __ctyTest: Api }).__ctyTest;
const sheet = () => api().state().balanceSheet;
const total = () => sheet().current.creditorsDueWithinOneYear;
const errors = (field?: string) => validate(api().state()).filter((f) => f.severity === "error" && (!field || f.field === field));

/** What the CTY running now listens to, let go when the next one starts, as closing the app does. */
const listening: [string, EventListenerOrEventListenerObject][] = [];
const listen = document.addEventListener.bind(document);
document.addEventListener = ((event: string, does: EventListenerOrEventListenerObject) => {
  listening.push([event, does]);
  listen(event, does);
}) as typeof document.addEventListener;

/** Nothing still being asked, built or drawn. */
const settled = async () => {
  await new Promise((resolve) => setTimeout(resolve, 5));
  await vi.waitFor(() => expect(document.querySelector('[data-documents="building"]')).toBeNull());
};

/** CTY started, as after an update, on whatever was kept. */
async function start(kept?: ReturnInput, step = SHEET): Promise<void> {
  await settled();
  document.body.innerHTML = '<div id="app"></div>';
  if (kept) localStorage.setItem("cty-return", JSON.stringify({ input: kept, step }));
  for (const [event, does] of listening.splice(0)) document.removeEventListener(event, does);
  vi.resetModules();
  await import("./main.ts");
  await settled();
}
function open(input: ReturnInput, step: number): void {
  expect(api().load(JSON.stringify(input))).toBe(true);
  api().showStep(step);
}
function type(key: string, value: string): void {
  const box = document.querySelector<HTMLInputElement>(`[data-field-control="${key}"]`)!;
  box.focus();
  box.value = value;
  box.dispatchEvent(new Event("input", { bubbles: true }));
  box.dispatchEvent(new Event("change", { bubbles: true }));
}
const press = (label: string | RegExp) => {
  const found = [...document.querySelectorAll("button")].find((b) => typeof label === "string" ? b.textContent === label : label.test(b.textContent!));
  expect(found, String(label)).toBeDefined();
  found!.click();
};
const taxRow = () => document.getElementById("derived-tax")?.textContent ?? null;
/** Every table of the working on screen, row by row. */
const working = () => [...document.querySelectorAll("table.comp")].map((t) => [...t.querySelectorAll("tr")].map((r) => [...r.children].map((c) => c.textContent)));
const lastRows = () => working().map((t) => t.filter((r) => /^£|^−£/.test(r[1]!)).at(-1)![1]);

/** What a new draft holds: the owner's £9,900 with the tax left out. */
function newDraft(): ReturnInput {
  const input = supportedReturnInput();
  input.balanceSheet.otherCreditorsWithinOneYear = 9_900_00;
  return input;
}

beforeEach(async () => {
  await settled();
  localStorage.clear();
  localStorage.setItem("cty-notice-accepted", "1");
  hmrcHolds = [];
  dialogAsks.mockClear();
  await start();
});

describe("this period's tax in creditors", () => {
  it("is added to what the owner typed, shown on its own row, and kept in step", () => {
    open(newDraft(), SHEET);
    expect(total()).toBe(9_900_00 + TAX);
    expect(taxRow()).toBe("£20,100");
    expect(errors()).toEqual([]);

    type(CREDITORS, "12000");
    expect(sheet().otherCreditorsWithinOneYear).toBe(12_000_00);
    expect(total()).toBe(12_000_00 + TAX);
    api().showStep(SHEET);
    expect(document.querySelector<HTMLInputElement>(`[data-field-control="${CREDITORS}"]`)!.value).toBe("12,000");

    api().showStep(ALLOWANCES);
    type("capitalAllowances.additionsQualifyingForAIA", "10000");
    expect(total()).toBe(12_000_00 + 17_450_00);
  });

  it("an old draft stays as typed, and changing the one figure it names balances it", () => {
    open(supportedReturnInput(), SHEET);
    expect(sheet().otherCreditorsWithinOneYear).toBe(30_000_00);
    expect(total()).toBe(30_000_00 + TAX);
    const [said] = errors("balanceSheet");
    expect(document.getElementById("ff-balanceSheet")!.textContent).toContain(said!.message);
    type(CREDITORS, "9900");
    expect(errors()).toEqual([]);
    // The accounts and Companies House are given the total, as before.
    expect(JSON.stringify(webfilingFigures(api().state()))).toContain("3000000");
  });

  it("is in the total before any screen is drawn, wherever a draft opens", async () => {
    for (const step of [0, REVIEW, COMPANIES_HOUSE]) {
      await start(supportedReturnInput(), step);
      expect(total(), `step ${step}`).toBe(30_000_00 + TAX);
      expect(document.querySelector("[data-documents]"), `step ${step}`).toBeNull();
    }
  });

  it("is never added twice, on reopening, export, or opening the export", async () => {
    open(newDraft(), REVIEW);
    for (let n = 0; n < 3; n++) open(JSON.parse(api().save()).input, SHEET);
    expect(total()).toBe(30_000_00);
    await start();
    expect(total()).toBe(30_000_00);

    api().setSaveFolder("/exports");
    press("Export…");
    await vi.waitFor(() => expect(Object.keys(api().written()).some((p) => p.endsWith("return.cty"))).toBe(true));
    const file = Object.entries(api().written()).find(([p]) => p.endsWith("return.cty"))![1];
    expect(JSON.parse(file).input.balanceSheet.current.creditorsDueWithinOneYear).toBe(30_000_00);
    expect(api().load(file)).toBe(true);
    expect(total()).toBe(30_000_00);
    expect(sheet().otherCreditorsWithinOneYear).toBe(9_900_00);
  });

  it("follows the owner's figure while the dates are missing, and is brought up to date with them", () => {
    const input = newDraft();
    input.company.periodEnd = "";
    input.balanceSheet.current.creditorsDueWithinOneYear = 9_900_00;
    open(input, SHEET);
    type(CREDITORS, "10000");
    expect(total()).toBe(10_000_00);
    expect(errors()).not.toEqual([]);
    api().state().company.periodEnd = "2025-03-31";
    api().showStep(SHEET);
    expect(total()).toBe(10_000_00 + TAX);
  });

  it("covers both returns of a long first period, and the tax on loans", () => {
    const long = newDraft();
    long.company.periodEnd = "2025-06-30";
    long.company.accountsApprovedOn = "2025-07-01";
    open(long, ALLOWANCES);
    const shown = Number(lastRows().at(-1)!.replace(/[£,]/g, ""));
    expect(total() - 9_900_00).toBe(Math.round(shown * 100));

    const loan = newDraft();
    loan.participatorLoans = { loans: [{ name: "A Person", amount: 10_000_00 }], repayments: [], confirmedNoPart3Claim: true };
    open(loan, SHEET);
    expect(total()).toBe(9_900_00 + TAX + 3_375_00);
  });

  it("adds nothing where nothing is owed", () => {
    const loss = newDraft();
    loss.income.turnover = 5_000_00;
    open(loss, SHEET);
    expect(total()).toBe(9_900_00);
    expect(taxRow()).toBe("£0");
  });

  it("does not call a sheet with nothing typed into it out", () => {
    const input = newDraft();
    for (const key of Object.keys(input.balanceSheet.current)) (input.balanceSheet.current as unknown as Record<string, number>)[key] = 0;
    input.balanceSheet.otherCreditorsWithinOneYear = 0;
    open(input, SHEET);
    expect(errors("balanceSheet")).toHaveLength(1);
    expect(document.getElementById("ff-balanceSheet")!.textContent).toBe("");
  });

  it("leaves an empty return empty, one kept from before included", async () => {
    press("New…");
    expect(dialogAsks).not.toHaveBeenCalled();
    const empty = JSON.parse(api().save()).input as ReturnInput;
    delete empty.balanceSheet.otherCreditorsWithinOneYear;
    await start(empty, 0);
    press("New…");
    expect(dialogAsks).not.toHaveBeenCalled();
  });

  it("refuses a negative figure where it is typed", () => {
    open(newDraft(), SHEET);
    type(CREDITORS, "-5000");
    expect(total()).toBeGreaterThan(0);
    expect(errors(CREDITORS)).toHaveLength(1);
    expect(document.getElementById("ff-balanceSheet-current-creditorsDueWithinOneYear")!.textContent).toContain(errors(CREDITORS)[0]!.message);
  });

  it("leaves a filed return exactly as filed, on every step", () => {
    const filed = supportedReturnInput();
    filed.hmrcFiling = { filedOn: "2026-02-01", source: "owner" };
    // A figure this version would work out differently is still the one filed.
    filed.balanceSheet.current.profitAndLossReserve -= 1;
    const before = JSON.stringify(filed.balanceSheet);
    for (const step of [0, ALLOWANCES, SHEET, REVIEW, COMPANIES_HOUSE]) {
      open(filed, step);
      expect(JSON.stringify(sheet()), `step ${step}`).toBe(before);
    }
    open(filed, SHEET);
    expect(taxRow()).toBeNull();
  });
});

describe("an old draft HMRC has not answered", () => {
  const answer = (state: string) => [{ correlation_id: "ABC123", timestamp: "2026-02-01T10:00:00Z",
    outcome: { state, correlation_id: "ABC123", response_xml: "<ok/>", errors: [{ number: "3001", kind: "business", text: "No" }] } }];
  const waiting = () => localStorage.setItem(AWAITING, JSON.stringify({ sentAt: "2026-02-01T09:00:00Z", testInLive: false, submissions: ["<sent/>"] }));

  it("keeps an acceptance that arrives after the update, with the figures as sent", async () => {
    waiting();
    await start(supportedReturnInput(), REVIEW);
    expect(sheet().otherCreditorsWithinOneYear).toBeUndefined();
    expect(total()).toBe(30_000_00);
    hmrcHolds = answer("accepted");
    press("Get HMRC's reply");
    // Focus leaving a box as the reply is read must not change the draft either.
    document.dispatchEvent(new Event("focusout"));
    await vi.waitFor(() => expect(api().state().hmrcFiling).toBeDefined());
    expect(api().state().hmrcFiling!.references).toEqual(["ABC123"]);
    expect(api().state().hmrcFiling!.files!["submission.xml"]).toBe("<sent/>");
    expect(localStorage.getItem(AWAITING)).toBeNull();
    await start();
    expect(api().state().hmrcFiling!.references).toEqual(["ABC123"]);
    expect(total()).toBe(30_000_00);
    expect(sheet().otherCreditorsWithinOneYear).toBeUndefined();
  });

  it("still shows HMRC's errors when the reply is a rejection, then is an ordinary draft", async () => {
    waiting();
    await start(supportedReturnInput(), REVIEW);
    hmrcHolds = answer("rejected");
    press("Get HMRC's reply");
    await vi.waitFor(() => expect(document.querySelector(".status.rejected")).not.toBeNull());
    expect(total()).toBe(30_000_00);
    await start();
    expect(sheet().otherCreditorsWithinOneYear).toBe(30_000_00);
    expect(total()).toBe(30_000_00 + TAX);
  });

  it("a draft CTY already adds the tax to is still kept up to date", async () => {
    waiting();
    await start(newDraft(), ALLOWANCES);
    type("capitalAllowances.additionsQualifyingForAIA", "10000");
    expect(total()).toBe(9_900_00 + 17_450_00);
  });
});

describe("how the tax is worked out", () => {
  it("ends Allowances & losses, the same as on Review, whatever the balance sheet says", () => {
    open(newDraft(), ALLOWANCES);
    const here = working();
    expect(here).toHaveLength(1);
    expect(lastRows()).toEqual(["£20,100.00"]);
    const cards = [...document.querySelectorAll(".content .card")];
    expect(cards.at(-1)!.querySelector("table.comp")).not.toBeNull();
    api().showStep(REVIEW);
    expect(working()).toEqual(here);

    open(supportedReturnInput(), ALLOWANCES);
    expect(errors("balanceSheet")).toHaveLength(1);
    expect(working()).toEqual(here);
  });

  it("gives a long first period's two returns and their total, the same as on Review", () => {
    const long = newDraft();
    long.company.periodEnd = "2025-06-30";
    long.company.accountsApprovedOn = "2025-07-01";
    open(long, ALLOWANCES);
    const here = working();
    expect(here).toHaveLength(3);
    // Cash follows the change of tax, so the sheet balances and Review shows its own.
    long.balanceSheet.current.creditorsDueWithinOneYear = total();
    open(long, SHEET);
    expect(errors()).toEqual([]);
    api().showStep(REVIEW);
    expect(working()).toEqual(here);
  });

  it("includes the tax on loans", () => {
    const loan = newDraft();
    loan.participatorLoans = { loans: [{ name: "A Person", amount: 10_000_00 }], repayments: [], confirmedNoPart3Claim: true };
    open(loan, ALLOWANCES);
    expect(lastRows()).toEqual(["£23,475.00"]);
  });

  it("follows the figures as they are typed", () => {
    open(newDraft(), ALLOWANCES);
    type("capitalAllowances.additionsQualifyingForAIA", "10000");
    expect(lastRows()).toEqual(["£17,450.00"]);
  });

  it("says what to put right first, in the finding's own words, with a way there", () => {
    const input = newDraft();
    input.expenses.generalAdmin.disallowable = input.expenses.generalAdmin.total + 1_00;
    open(input, ALLOWANCES);
    expect(working()).toEqual([]);
    const stop = errors().find((f) => f.field.startsWith("expenses"))!;
    const card = [...document.querySelectorAll(".content .card")].at(-1)!;
    expect(card.textContent).toContain(stop.message);
    card.querySelector("button")!.click();
    expect(document.querySelector("nav.steps button.active")!.getAttribute("data-step")).toBe("2");
  });

  it("asks an unanswered question as a question, not an error", () => {
    const input = newDraft();
    input.participatorLoans = { loans: [{ name: "A Person", amount: 10_000_00 }], repayments: [] };
    open(input, ALLOWANCES);
    expect(working()).toEqual([]);
    const card = [...document.querySelectorAll(".content .card")].at(-1)!;
    expect(card.querySelector(".finding.note")).not.toBeNull();
    expect(card.querySelector(".finding.error")).toBeNull();
  });

  it("dates that can't be worked with stop it without breaking the step", () => {
    for (const [from, to] of [["", ""], ["2025-04-01", "2024-03-31"], ["2010-04-01", "2011-03-31"], ["2024-04-01", "2027-03-31"], ["2060-04-01", "2061-03-31"]]) {
      const input = newDraft();
      input.company.periodStart = from!;
      input.company.periodEnd = to!;
      open(input, ALLOWANCES);
      expect(document.querySelector("nav.steps"), `${from} to ${to}`).not.toBeNull();
      expect(working(), `${from} to ${to}`).toEqual([]);
      api().showStep(SHEET);
      expect(taxRow(), `${from} to ${to}`).not.toBeNull();
    }
  });

  it("is not shown before any figure is entered, for a refused return, or for an exempt club", () => {
    const club = newDraft();
    club.company.casc = true;
    open(club, ALLOWANCES);
    expect(document.querySelector("[data-working]")).toBeNull();
    api().showStep(SHEET);
    expect(taxRow()).toBeNull();
    expect(total()).toBe(9_900_00);

    const none = newDraft();
    none.income.turnover = 0;
    none.expenses.generalAdmin.total = 0;
    open(none, ALLOWANCES);
    api().showStep(ALLOWANCES);
    expect(document.querySelector("[data-working]")).toBeNull();
    const refused = newDraft();
    refused.income.turnover = 3_000_000_00;
    open(refused, ALLOWANCES);
    expect(document.querySelector("[data-working]")).toBeNull();
  });
});

describe("last year's column out of balance", () => {
  it("is said under that column when Next is pressed, not hidden by the box Next goes to", async () => {
    const input = newDraft();
    input.balanceSheet.prior = { ...input.balanceSheet.current, fixedAssets: 0, stocks: 0, debtors: 0, cashAtBankAndInHand: 9_600_00,
      creditorsDueWithinOneYear: 0, creditorsDueAfterOneYear: 0, calledUpShareCapital: 100_00, profitAndLossReserve: 10_000_00 };
    input.balanceSheet.current.cashAtBankAndInHand += 10_000_00;
    open(input, SHEET);
    const errors = () => [...document.querySelectorAll(".field-finding.error")].map((e) => e.textContent!);
    const next = document.querySelector<HTMLButtonElement>("button[data-next]")!;
    next.focus();
    next.click();
    await new Promise((done) => setTimeout(done, 5));
    expect(document.querySelector("#derived-tax")).not.toBeNull();
    expect(errors()).toHaveLength(1);
    expect(errors()[0]).toContain("£500");
    expect(document.getElementById("sheet-prior-diff")!.classList.contains("error")).toBe(true);
  });
});

describe("tax paid before the period ended", () => {
  it("is a case the Balance sheet's Help link says CTY can't prepare, and never sends to debtors", () => {
    open(newDraft(), SHEET);
    document.querySelector<HTMLButtonElement>('button.less-common[data-gotchas="balanceSheet"]')!.click();
    const help = document.querySelector(".gotchas.arrived")!;
    expect(help.id).toBe("gotchas-balanceSheet");
    expect(help.textContent).toContain(OTHER_SOFTWARE);
    expect(help.textContent).not.toContain("debtors");
  });
});

describe("the Companies House figures", () => {
  const copies = () => document.querySelectorAll(".walk-value").length;
  const markable = () => [...document.querySelectorAll("button")].some((b) => b.textContent === "Mark as filed at Companies House");
  function walkToEnd(): number {
    let seen = copies();
    for (let n = 0; n < 12; n++) {
      const next = [...document.querySelectorAll<HTMLButtonElement>(".walk button")].find((b) => b.textContent!.startsWith("Next: "));
      if (!next) break;
      next.click();
      seen += copies();
    }
    return seen;
  }

  it("are held back while this year's sheet does not balance, saying why, with a way there", () => {
    open(supportedReturnInput(), COMPANIES_HOUSE);
    expect(walkToEnd()).toBe(0);
    expect(markable()).toBe(false);
    expect(document.querySelector(".content")!.textContent).toContain(errors("balanceSheet")[0]!.message);
    press("Go to Balance sheet");
    type(CREDITORS, "9900");
    api().showStep(COMPANIES_HOUSE);
    expect(walkToEnd()).toBeGreaterThan(0);
    expect(markable()).toBe(true);
  });

  it("stay for a filed return", () => {
    const filed = supportedReturnInput();
    filed.hmrcFiling = { filedOn: "2026-02-01", source: "owner" };
    open(filed, COMPANIES_HOUSE);
    expect(walkToEnd()).toBeGreaterThan(0);
  });
});
