// @vitest-environment happy-dom
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { parseISO } from "../engine/dates.ts";
import { readReturnInput } from "../model/migrate.ts";
import { readSavedReturn } from "../model/savedReturn.ts";
import { SCHEMA_VERSION, type ReturnInput } from "../model/types.ts";
import { copyViolations } from "../testing/copyRules.ts";
import { questionContexts } from "../testing/questionContexts.ts";
import { supportedReturnInput } from "../testing/return.ts";
import { NOT_OPENED, NOT_OPENED_TITLE, STILL_AS_IT_WAS } from "./notOpened.ts";

/** Open's own code, against a stand-in for Tauri: a file that can't be opened is said, and costs the owner nothing. */
const picker = vi.hoisted(() => ({ ask: vi.fn(), message: vi.fn(), open: vi.fn() }));
const disk = vi.hoisted(() => ({ exists: vi.fn(), mkdir: vi.fn(), writeTextFile: vi.fn(), remove: vi.fn(), readTextFile: vi.fn() }));
const core = vi.hoisted(() => ({ invoke: vi.fn((_command: string, _args?: unknown): Promise<unknown> => Promise.resolve(null)) }));
vi.mock("@tauri-apps/api/core", () => core);
vi.mock("@tauri-apps/api/path", () => ({ documentDir: () => Promise.resolve("/home/owner") }));
vi.mock("@tauri-apps/plugin-dialog", () => picker);
vi.mock("@tauri-apps/plugin-fs", () => disk);

type Api = { load: (t: string) => boolean; save: () => string; state: () => ReturnInput; showStep: (i: number) => void; setSaveFolder: (d: string) => void; setErrorReports: (on: boolean) => void; written: () => Record<string, string>; setOutcomes: (list: { label: string; outcome: unknown }[]) => void };
const api = () => (globalThis as unknown as { __ctyTest: Api }).__ctyTest;
const press = (text: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("#app button")].find((b) => b.textContent === text)!.click();

const PATH = "/media/usb/smith.cty";
/** All such a report says. */
const NOT_BUILT = "the documents could not be built";
const REVIEW = 5;
/** Everything the owner could lose: the return, the copy kept, and all that is on screen, the step and the export's line included. */
const everything = () => ({
  state: structuredClone(api().state()),
  kept: localStorage.getItem("cty-return"),
  step: document.querySelector("[aria-current]")!.textContent,
  exported: document.querySelector(".exported")?.textContent,
  screen: document.getElementById("app")!.innerHTML,
});
const reports = () => core.invoke.mock.calls.filter(([command]) => command === "send_error_report").map(([, args]) => (args as { event: unknown }).event);
const messages = () => (reports() as { exception: { values: { value: string }[] } }[]).map((e) => e.exception.values[0]!.value);

/** CTY as just opened, with nothing kept. */
async function start(): Promise<void> {
  // A spy left on would hold everything that passes through it: of createElement, every screen drawn since.
  vi.restoreAllMocks();
  vi.resetModules();
  vi.resetAllMocks();
  core.invoke.mockResolvedValue(null);
  document.body.innerHTML = '<div id="app"></div>';
  localStorage.clear();
  localStorage.setItem("cty-notice-accepted", "1");
  localStorage.setItem("cty-error-reports", "on");
  await import("./main.ts");
}

/** The owner's filed return, open at Review & file, its documents built and an export just made. */
async function startWithReturn(): Promise<void> {
  await start();
  const input = supportedReturnInput();
  input.balanceSheet.otherCreditorsWithinOneYear = 9_900_00;
  input.company.name = "Larkspur Ltd";
  input.hmrcFiling = { filedOn: "2026-02-01", source: "owner" };
  api().load(JSON.stringify({ input }));
  api().setErrorReports(true);
  api().showStep(REVIEW);
  await vi.waitFor(() => expect(document.querySelector("[data-documents=building]")).toBeNull(), { timeout: 20000 });
  api().setSaveFolder("/media/usb");
  press("Export…");
  await vi.waitFor(() => expect(document.querySelector(".exported")).not.toBeNull());
}

/** Picks a file holding this, or one that can't be read, and waits until CTY has said or done something. */
async function openFile(file: { holds: string } | { fails: unknown }): Promise<void> {
  picker.open.mockResolvedValue(PATH);
  if ("holds" in file) disk.readTextFile.mockResolvedValue(file.holds);
  else disk.readTextFile.mockRejectedValue(file.fails);
  press("Open…");
  await vi.waitFor(() => expect(picker.message.mock.calls.length + picker.ask.mock.calls.length).toBeGreaterThan(0));
  await new Promise((resolve) => setTimeout(resolve, 0));
}
const said = () => picker.message.mock.calls.map(([text]) => text);

const good = () => supportedReturnInput() as unknown as Record<string, unknown>;
const saved = (input: unknown) => JSON.stringify({ input });
const without = (part: string) => { const input = good(); delete input[part]; return saved(input); };

const UNUSABLE: [string, string][] = [
  ["empty", ""],
  ["cut short", saved(good()).slice(0, 400)],
  ["not JSON", "smith's wages, 'a' jo b"],
  ["null", "null"],
  ["a list", "[]"],
  ["a word", '"smith"'],
  ["a number", "2"],
  ["another program's", JSON.stringify({ name: "smith", version: 2 })],
  ["a return of nothing", saved(null)],
  ["only a version", saved({ schemaVersion: SCHEMA_VERSION })],
  ["only an old version", saved({ schemaVersion: 1 })],
  ["a version that isn't one", saved({ ...good(), schemaVersion: "2" })],
  ["without its company", without("company")],
  ["without its expenses", without("expenses")],
  ["without its balance sheet", without("balanceSheet")],
  ["words for a figure", saved({ ...good(), income: { turnover: "smith", otherIncome: 0 } })],
  ["loans without a list", saved({ ...good(), participatorLoans: {} })],
  ["words for a date CTY gives", saved({ ...good(), companiesHouse: { accountsFiledOn: "smith", method: "webfiling" } })],
  ["a day that doesn't exist", saved({ ...good(), company: { ...supportedReturnInput().company, periodEnd: "2025-02-30" } })],
  ["filed, without its period", saved({ ...good(), company: { ...supportedReturnInput().company, periodEnd: "" }, hmrcFiling: { filedOn: "2026-02-01", source: "owner" } })],
];

describe("a file that can't be opened", () => {
  beforeEach(startWithReturn, 30000);

  it.each(UNUSABLE)("is said to be one, asks nothing and changes nothing: %s", async (_, holds) => {
    const before = everything();
    await openFile({ holds });
    expect(said()).toEqual([NOT_OPENED.unusable]);
    expect(picker.ask).not.toHaveBeenCalled();
    expect(everything()).toEqual(before);
    expect(reports()).toEqual([]);
  });

  it("says so when it can't be read, and reports why without the path", async () => {
    const before = everything();
    await openFile({ fails: `failed to open file at path: ${PATH} with error: Permission denied (os error 13)` });
    expect(said()).toEqual([NOT_OPENED.unreadable]);
    expect(picker.ask).not.toHaveBeenCalled();
    expect(everything()).toEqual(before);
    expect(messages()).toEqual(["failed to open file at path: … with error: … denied (os error #"]);
  });

  it("says so when a newer CTY saved it, whatever that CTY changed", async () => {
    for (const input of [{ ...good(), schemaVersion: SCHEMA_VERSION + 1 }, { schemaVersion: SCHEMA_VERSION + 1 }]) {
      picker.message.mockClear();
      const before = everything();
      await openFile({ holds: saved(input) });
      expect(said()).toEqual([NOT_OPENED.newer]);
      expect(picker.ask).not.toHaveBeenCalled();
      expect(everything()).toEqual(before);
      expect(reports()).toEqual([]);
    }
  });

  it.each([
    ["Chrome", `Unexpected token 's', "smith's wages, a jo b" is not valid JSON`],
    ["Safari", "JSON Parse error: Unexpected identifier smith wages"],
    ["any engine, over several lines", "bad\n    at smith (wages.txt:1:2)\nsmith@wages:3:4"],
  ])("sends no word from inside it when the error is worded as by %s", async (_, words) => {
    vi.spyOn(JSON, "parse").mockImplementationOnce(() => { throw new SyntaxError(words); });
    await openFile({ holds: "x" });
    expect(said()).toEqual([NOT_OPENED.unusable]);
    expect(reports()).toEqual([]);
  });

  it("puts everything back when drawing it fails, and reports only that", async () => {
    const before = everything();
    picker.ask.mockImplementation(() => {
      // The first thing drawn, once the new return has been kept and the screen cleared.
      const create = document.createElement.bind(document);
      vi.spyOn(document, "createElement").mockImplementationOnce(() => {
        expect(localStorage.getItem("cty-return")).toContain("Scope Test Ltd");
        throw new TypeError("smith wages is not a function\n    at smith (wages.txt:1:2)");
      }).mockImplementation(create);
      return Promise.resolve(true);
    });
    await openFile({ holds: saved(good()) });
    expect(said()).toEqual([NOT_OPENED.unusable]);
    expect(everything()).toEqual(before);
    expect(messages()).toEqual(["a saved return could be read but not shown"]);
    expect(JSON.stringify(reports())).not.toMatch(/smith|wages/);
  });

  it("is told in a window of its own, in the owner's words, with the return's safety last", () => {
    for (const [why, text] of Object.entries(NOT_OPENED)) {
      expect(copyViolations(why, text), why).toEqual([]);
      expect(text.endsWith(STILL_AS_IT_WAS), why).toBe(true);
    }
    expect(new Set(Object.values(NOT_OPENED)).size).toBe(3);
  });

  it("has a title over what is said", async () => {
    await openFile({ holds: "" });
    expect(picker.message).toHaveBeenCalledWith(NOT_OPENED.unusable, { title: NOT_OPENED_TITLE, kind: "error" });
  });
});

describe("a file that can be opened", () => {
  beforeEach(startWithReturn, 30000);

  it("asks first, then replaces the return, and says nothing", async () => {
    picker.ask.mockResolvedValue(true);
    await openFile({ holds: saved(good()) });
    expect(picker.ask).toHaveBeenCalledTimes(1);
    expect(api().state().company.name).toBe("Scope Test Ltd");
    expect(JSON.parse(localStorage.getItem("cty-return")!).input.company.name).toBe("Scope Test Ltd");
    expect(document.querySelector(".exported")).toBeNull();
    expect(said()).toEqual([]);
    expect(reports()).toEqual([]);
  });

  it("changes nothing and says nothing when the question or the file window is cancelled", async () => {
    const before = everything();
    picker.ask.mockResolvedValue(false);
    await openFile({ holds: saved(good()) });
    expect(everything()).toEqual(before);
    disk.readTextFile.mockClear();
    picker.open.mockResolvedValue(null);
    press("Open…");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(disk.readTextFile).not.toHaveBeenCalled();
    expect(everything()).toEqual(before);
    expect(said()).toEqual([]);
    expect(reports()).toEqual([]);
  });
});

/** A draft ready to file, for this company, and the same return already filed. */
const draftFor = (name: string) => { const input = supportedReturnInput(); input.company.name = name; input.balanceSheet.otherCreditorsWithinOneYear = 9_900_00; return input; };
const filedFor = (name: string, files?: Record<string, string>): ReturnInput => ({ ...draftFor(name), hmrcFiling: { filedOn: "2026-02-01", source: "owner", ...(files ? { files } : {}) } });

describe("a return's documents", () => {
  beforeEach(startWithReturn, 30000);
  const settled = async () => {
    await vi.waitFor(() => expect(document.querySelector("[data-documents=building]")).toBeNull(), { timeout: 20000 });
    await new Promise((resolve) => setTimeout(resolve, 300)); // longer than a build takes
  };
  /** Every document on screen and every one exported names this company and no other. */
  const shownAndExportedFor = async (name: string, other: string) => {
    await settled();
    const shown = [...document.querySelectorAll("iframe")].map((frame) => frame.getAttribute("srcdoc")!);
    press("Export…");
    await vi.waitFor(() => expect(Object.entries(api().written()).find(([file]) => file.endsWith("return.cty"))?.[1]).toContain(name));
    const files = Object.entries(api().written()).filter(([file]) => file.endsWith(".html")).map(([, text]) => text);
    expect([shown.length, files.length]).toEqual([3, 3]);
    for (const text of [...shown, ...files]) { expect(text).toContain(name); expect(text).not.toContain(other); }
  };
  const build = (input: ReturnInput) => { api().load(saved(input)); api().showStep(REVIEW); expect(document.querySelector("[data-documents=building]")).not.toBeNull(); };

  it.each([["filed", filedFor], ["still to file", draftFor]])("are its own when it is opened, %s, while another's are being built", async (_, kind) => {
    build(draftFor("Alder Ltd"));
    api().load(saved(kind("Birch Ltd")));
    await shownAndExportedFor("Birch Ltd", "Alder Ltd");
  });

  it("are its own when it is opened after another's build has failed, or while one is failing", async () => {
    const unbuildable = filedFor("Alder Ltd");
    unbuildable.company.utr = "1";
    build(unbuildable);
    api().load(saved(filedFor("Birch Ltd")));
    await shownAndExportedFor("Birch Ltd", "Alder Ltd");
    build(unbuildable);
    await settled();
    api().load(saved(filedFor("Cedar Ltd")));
    expect(document.querySelector("[data-documents]")!.getAttribute("data-documents")).toBe("building");
    await shownAndExportedFor("Cedar Ltd", "Alder Ltd");
  });

  it("are its own when another is opened while an export is building them", async () => {
    api().load(saved(draftFor("Alder Ltd")));
    api().showStep(2);
    const before = api().written();
    press("Export…");
    api().load(saved(filedFor("Birch Ltd")));
    await settled();
    expect(api().written()).toEqual(before);
    api().showStep(REVIEW);
    await shownAndExportedFor("Birch Ltd", "Alder Ltd");
    // Nor is it told that the other's export failed.
    vi.spyOn(crypto.subtle, "digest").mockRejectedValue(new Error("magpie wages"));
    api().load(saved(draftFor("Alder Ltd")));
    api().showStep(2);
    press("Export…");
    api().load(saved(filedFor("Cedar Ltd")));
    await settled();
    expect(document.querySelector(".exported")).toBeNull();
  });

  /** Opens Alder's return, whose drawing fails on Review after its documents have begun to be built. */
  const failLate = () => {
    const create = document.createElement.bind(document);
    let begun = false;
    const spy = vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
      if (begun) { spy.mockRestore(); throw new Error("smith"); }
      const made = create(tag);
      const set = made.setAttribute.bind(made);
      made.setAttribute = (name: string, value: string) => { begun ||= name === "data-documents"; set(name, value); };
      return made;
    }) as typeof document.createElement);
    expect(api().load(saved(draftFor("Alder Ltd")))).toBe(false);
    expect(begun).toBe(true);
  };

  it("stay when it is filed and drawing another fails after that one's build has begun", async () => {
    failLate();
    expect(document.querySelector("[data-documents]")).toBeNull();
    await shownAndExportedFor("Larkspur Ltd", "Alder Ltd");
  });

  it("stay, with HMRC's answers and both ticks, when it is a draft and drawing another fails as late", async () => {
    build(draftFor("Birch Ltd"));
    await settled();
    const ticks = () => [...document.querySelectorAll<HTMLInputElement>("input[type=checkbox]")].filter((box) => box.id.startsWith("confirm"));
    for (const { id } of ticks()) ticks().find((box) => box.id === id)!.click();
    api().setOutcomes([{ label: "", outcome: { state: "rejected", errors: [{ number: "9999", text: "x" }] } }]);
    const shown = () => ({ html: document.getElementById("app")!.innerHTML, ticked: ticks().map((box) => box.checked) });
    const before = shown();
    expect(before.ticked).toEqual([true, true]);
    expect(document.querySelectorAll(".status.rejected")).toHaveLength(1);
    failLate();
    expect(shown()).toEqual(before);
    await settled();
    expect(shown()).toEqual(before);
    await shownAndExportedFor("Birch Ltd", "Alder Ltd");
  });
});

describe("a report that a return's documents can't be built", () => {
  beforeEach(startWithReturn, 30000);
  const settled = () => vi.waitFor(() => expect(document.querySelector("[data-documents=building]")).toBeNull(), { timeout: 20000 });

  it("has no word of the reasons, which quote the return, and the owner sees what they did", async () => {
    const input = filedFor("Birch Ltd");
    input.eligibility!.identity!.registerNumber = "zebedee wages";
    api().load(saved(input));
    await settled();
    expect(messages()).toEqual([NOT_BUILT]);
    expect(JSON.stringify(reports())).not.toMatch(/zebedee|wages/i);
    expect(document.querySelector("[data-documents=unavailable]")).not.toBeNull();
    // A draft whose build fails is told the reason on screen, as ever.
    vi.spyOn(crypto.subtle, "digest").mockRejectedValue(new Error("magpie wages"));
    api().load(saved(draftFor("Alder Ltd")));
    await settled();
    expect(document.querySelector("[data-documents=failed]")!.textContent).toContain("magpie wages");
    expect(JSON.stringify(reports())).not.toMatch(/magpie|wages/i);
  });

  it("has none when they are built for an export either, and the owner sees why", async () => {
    api().load(saved(draftFor("Birch Ltd")));
    api().showStep(2);
    vi.spyOn(crypto.subtle, "digest").mockRejectedValue(new Error("magpie wages"));
    press("Export…");
    await vi.waitFor(() => expect(document.querySelector(".exported .rejected")?.textContent).toContain("magpie wages"));
    expect(messages()).toEqual([NOT_BUILT]);
    expect(JSON.stringify(reports())).not.toMatch(/magpie|wages/i);
  });

  it("nor does an error about a date, from any screen, give the date", () => {
    for (const date of ["zebedee wages", "2025-02-30"]) expect(() => parseISO(date)).toThrow(/^Bad date$/);
  });
});

/** A return with every part a save can hold, more than any one return has. */
function full(): ReturnInput {
  const input = supportedReturnInput("cic");
  const amounts = (...names: string[]) => Object.fromEntries(names.map((n) => [n, 100]));
  Object.assign(input.eligibility!.identity!, {
    registerNumber: "12345678", registerType: "ltd", registerSubtype: "x", registerIncorporated: "2020-01-01",
    registerLastAccountsMadeUpTo: "2024-03-31", registerLastAccountsType: "micro-entity",
    registerEarlierAccounts: [{ madeUpTo: "2023-03-31", type: "micro-entity" }],
  });
  Object.assign(input.company, { guaranteeAmountPerMember: 100, dormant: true, casc: true });
  input.property = { grossReceipts: 100, expenses: 100, confirmedIncidental: true };
  input.expenses.motorAndTravel.highEmissionCarHire = 100;
  input.expenses.notAllowable = amounts("entertaining", "finesAndPenalties", "buildingOrLandFees", "unpaidPay", "other");
  Object.assign(input.capitalAllowances, amounts("additionsInSecondPeriod", "fixturesInAdditions", "fixturesInSecondPeriod",
    "equipmentBroughtIn", "equipmentBroughtInSecondPeriod", "zeroEmissionCarAdditions", "zeroEmissionCarsInSecondPeriod",
    "carAdditionsToMainPool", "carAdditionsToMainPoolInSecondPeriod", "carAdditionsToSpecialPool", "carAdditionsToSpecialPoolInSecondPeriod",
    "disposalsInSecondPeriod", "specialPoolBroughtForward", "specialPoolDisposalProceeds", "specialPoolDisposalsInSecondPeriod"));
  input.losses = { broughtForward: 0, claimAgainstSamePeriod: true, carryBack: { priorPeriodStart: "2023-04-01", priorPeriodEnd: "2024-03-31", priorTaxableProfits: 100 } };
  input.donations = { charitable: 1, grassrootsBody: 1, grassrootsDirect: 1, charitableInSecondPeriod: 1, grassrootsBodyInSecondPeriod: 1, grassrootsDirectInSecondPeriod: 1 };
  input.participatorLoans = {
    repaidBeforePeriodEnd: true, loans: [{ name: "Jane Doe", amount: 100 }],
    repayments: [{ name: "Jane Doe", amount: 100, releasedOrWrittenOff: true, date: "2025-05-01" }],
    outstandingFromEarlierPeriods: 100, confirmedNoPart3Claim: true,
  };
  input.casc = {
    income: { trading: 1, investment: 1, property: 1, giftAid: 1, otherSources: 1 },
    expenditure: { trading: 1, property: 1, generalAdmin: 1, other: 1 },
    assets: { tangibleDisposals: 1, tangibleAddedOrHeld: 1 }, confirmedAllExempt: true,
  };
  input.avoidanceSchemes = [{ referenceNumber: "12345678", accountingPeriodEnd: "2025-03-31" }];
  input.repayment = { bankName: "Bank", sortCode: "123456", accountNumber: "12345678", accountName: "Scope" };
  input.balanceSheet.current.calledUpShareCapitalNotPaid = 0;
  input.balanceSheet.prior = { ...input.balanceSheet.current };
  input.balanceSheet.otherCreditorsWithinOneYear = 0;
  input.balanceSheet.ownsResidentialProperty = true;
  input.dividendsPaid = 0;
  input.hmrcFiling = { filedOn: "2026-02-01", source: "hmrc", references: ["ABC"], files: { "ct600.html": "<p>" }, exportedTo: "/media/usb/x" };
  input.companiesHouse = { accountsFiledOn: "2026-02-01", method: "webfiling" };
  return input;
}

type Path = (string | number)[];
const pathsIn = (value: unknown, at: Path = []): Path[] => [
  ...(at.length ? [at] : []),
  ...(value && typeof value === "object" ? Object.keys(value).flatMap((k) => pathsIn((value as Record<string, unknown>)[k], [...at, k])) : []),
];

describe("the check that a file holds a return", () => {
  beforeAll(start, 30000);

  /** What the screens, one after another, say of a return. */
  async function drawnEverywhere(text: string): Promise<string> {
    // What was drawn before is let go only once the browser has a turn.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(api().load(text)).toBe(true);
    let words = "";
    for (let step = 0; step < 7; step++) {
      api().showStep(step);
      words += document.querySelector(".pane")!.textContent + [...document.querySelectorAll("input")].map((i) => i.value).join(" ");
    }
    return words;
  }

  it("refuses a return with any part of the wrong kind, and lets through only what every step can show", async () => {
    const accepted: string[] = [];
    // Filed, and the same not yet filed: a club's pages, dormancy and the rest of it are each drawn in one or both.
    const draft = full();
    for (const part of ["dormant", "casc"] as const) delete draft.company[part];
    for (const part of ["casc", "hmrcFiling"] as const) delete draft[part];
    for (const whole of [full(), draft]) {
      for (const path of pathsIn(whole)) {
        for (const instead of [undefined, null, "smith", "2025-02-30", 3, true, {}, [], [null]]) {
          const input = structuredClone(whole) as unknown as Record<string, unknown>;
          const parent = path.slice(0, -1).reduce((at, key) => at[key] as Record<string, unknown>, input);
          const was = parent[path.at(-1)!];
          // Another figure or tick is not of the wrong kind. Other words can be: no choice has them.
          if (typeof instead === typeof was && ["number", "boolean"].includes(typeof was)) continue;
          if (instead === undefined) delete parent[path.at(-1)!];
          else parent[path.at(-1)!] = instead;
          const text = JSON.stringify({ input });
          if (typeof readSavedReturn(text) === "string") continue;
          accepted.push(`${path.join(".")} = ${JSON.stringify(instead)}`);
          // Saved by CTY for a figure too large to hold, and for nothing else.
          if (instead === null) expect(typeof was, accepted.at(-1)).toBe("number");
          expect(await drawnEverywhere(text), accepted.at(-1)).not.toMatch(/\bNaN\b|\bundefined\b|\[object|Invalid Date/);
        }
      }
    }
    expect(accepted).toEqual(expect.arrayContaining(["property = undefined", "income.turnover = null"]));
  }, 300_000);

  /** What an owner could leave in a box. A date box gives only dates, its year part typed; where a browser has none, it takes words. */
  const LEFT = {
    figure: ["smith", "", "-", "-5", "1e", "1e307"],
    count: ["smith", "", "-5", "1e307", "1e400"],
    words: ["", "   ", "null", "'\"<b>"],
    date: ["", "0202-03-31", "12025-03-31", "smith", "31/03/2025"],
  };
  it.each([
    ["a figure", "income.turnover", 2, LEFT.figure],
    ["a figure the tax is worked out from, and the sheet's", "balanceSheet.current.creditorsDueWithinOneYear", 4, LEFT.figure],
    ["the one cost kept as a bare figure", "expenses.depreciationAndDisposalLosses", 2, LEFT.figure],
    ["a count", "company.averageEmployees", 1, LEFT.count],
    ["words", "company.name", 0, LEFT.words],
    ["the period's start", "company.periodStart", 1, LEFT.date],
    ["the period's end", "company.periodEnd", 1, LEFT.date],
    ["another date", "company.accountsApprovedOn", 1, LEFT.date],
  ])("opens what the form saves with anything left in a box for %s", async (_, field, step, values) => {
    const input = supportedReturnInput();
    input.balanceSheet.otherCreditorsWithinOneYear = 9_900_00;
    for (const value of values) {
      await drawnEverywhere(saved(input));
      api().showStep(step);
      const box = document.querySelector<HTMLInputElement>(`[data-field-control="${field}"]`)!;
      if (box.type !== "text") box.type = "text"; // So that the value is not tidied away here.
      box.value = value;
      const files = ["input", "change"].map((event) => { box.dispatchEvent(new Event(event, { bubbles: true })); return api().save(); });
      for (const file of files) {
        expect(readSavedReturn(file), value).toEqual(readReturnInput(JSON.parse(file).input));
        await drawnEverywhere(file);
      }
    }
  });

  it("reads every released save, and every return the form can make, as before", async () => {
    await start();
    const folder = join(import.meta.dirname, "../model/saves");
    const inputs = [
      ...readdirSync(folder).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(join(folder, f), "utf8")).input),
      ...questionContexts().map((c) => c.input),
      full(),
      api().state(), // One just started, with everything still blank.
    ];
    for (const input of inputs) {
      // On its own, as the first releases also read it, and as Export writes it.
      for (const file of [input, { input, computation: { profit: 1 } }]) {
        expect(readSavedReturn(JSON.stringify(file))).toEqual(readReturnInput(JSON.parse(JSON.stringify(input))));
      }
    }
  }, 120_000);
});
