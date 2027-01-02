/**
 * App UI (plan §2, §3.7, §3.8): guided form → review → submit, with the
 * explicit submission state machine and error mapping. All tax logic lives
 * in src/ (pure, Tauri-free); this file is only wiring and rendering.
 */

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { ask, message, open as openDialog } from "@tauri-apps/plugin-dialog";
import { exists, mkdir, readTextFile, remove, writeTextFile } from "@tauri-apps/plugin-fs";
import { documentDir } from "@tauri-apps/api/path";
import logoUrl from "./logo.png";
import packageJson from "../../package.json";
import LICENSE_TEXT from "../../LICENSE?raw";
import { SCHEMA_VERSION, type CompanyLegalForm, type NotAllowableExpenses, type ReturnInput } from "../model/types.ts";
import { accountsFiled, identityFromProfile, lastAccountsType, officerDisplayName, registerDefaults, type CompanyProfile as RegisterProfile } from "../ch/lookup.ts";
import { REFUSED_ENTITY_LABELS } from "../engine/eligibility.ts";
import { isDormant, noFiguresEntered } from "../engine/dormant.ts";
import { CASC_PROPERTY_LIMIT, CT600E_ASSETS_ADDED_FROM, clearTaxOnlyFigures, emptyCasc } from "../engine/casc.ts";
import { periodStartsAtIncorporation, priorYearContradictsRegister, registerPriorYear } from "../engine/register.ts";
import {
  CASC_EXCLUSIONS,
  CASC_SIGNPOST,
  EQUIPMENT_CONFIRMATION,
  LOAN_EXCLUSIONS,
  LOAN_SIGNPOST,
  PRIOR_YEAR_LABEL,
  OTHER_SOFTWARE,
  PROPERTY_EXCLUSIONS,
  RETURN_CONFIRMATION,
  SITUATION_EXCLUSIONS,
  situationExclusionsFor,
  type Exclusion,
} from "../engine/exclusions.ts";
import { SHEET_NAMES } from "../engine/sheetNames.ts";
import { readReturnInput } from "../model/migrate.ts";
import { parseSaved, readSavedReturn } from "../model/savedReturn.ts";
import { compute, donationsName } from "../engine/compute.ts";
import { balanceSheetSides, FIGURE_LOST, MICRO_ENTITY_FIELD, microEntityTest, sheetGap, sheetMoney, stopsTax, validate } from "../engine/refusals.ts";
import { prepare, type PreparedReturn } from "../prepare.ts";
import { explainError } from "../govtalk/rejections.ts";
import {
  compareWithInput,
  directorNote,
  namesMatch,
  parseCompanyPage,
  parseOfficersPage,
  type ChNote,
  type CompanyProfile,
  type Officer,
} from "../ch/lookup.ts";
import { computeLongPeriod, isLongPeriod } from "../engine/longPeriod.ts";
import { ZERO_EMISSION_CAR_FYA_LAST_DAY } from "../engine/financialYears.ts";
import { balanceSheetColumn, splitFirstPeriod, yearFraction } from "../engine/dates.ts";
import { FIGURES } from "../engine/statutoryFigures.ts";
import { WALK_INSTRUCTIONS, webfilingFigures } from "../ch/webfiling.ts";
import { wholePoundBalanceSheet } from "../engine/balanceSheet.ts";
import { wholePoundExpenses } from "../engine/incomeStatement.ts";
import type { Computation } from "../engine/compute.ts";
import { TIP_COPY, askAfterFiling } from "./tip.ts";
import { UPDATES_COPY, UPDATES_PAGE } from "./updates.ts";
import { ct600Html } from "../docs/ct600Readable.ts";
import { filingPlan } from "../docs/filingPlan.ts";
import { accountsDueDate, taxToPayLine } from "../engine/payment.ts";
import { reliefWindowLastDay } from "../engine/participatorLoans.ts";
import { buildEvent, newEventId, osName, withoutKnown } from "./errorReport.ts";
import {
  forgetReturn, installId, minutesSinceStart, noteReturnKept, noteSession, setStatisticsAvailable, setStatisticsOn,
  sentEvents, statisticsAvailable, statisticsOn, stepCode, track, trackOutcome, trackSubmitted,
} from "./telemetry.ts";
import { isCasc } from "../engine/casc.ts";
import { accuracyDeclaration, exportLine } from "./documentsNamed.ts";
import { GOTCHA_CARDS, GOTCHA_GUIDANCE, GOTCHAS, type GotchaCard } from "./gotchas.ts";
import { GUIDANCE, type GuidancePage } from "./guidance.ts";
import { NOT_OPENED, NOT_OPENED_TITLE } from "./notOpened.ts";

/** True when the entered dates parse and describe a long (>12mo) period. */
function stateIsLong(): boolean {
  try {
    return isLongPeriod(state);
  } catch {
    return false;
  }
}

/** The first day of a long period's second return, as the owner writes it. */
function secondPeriodStart(): string {
  return longDate(splitFirstPeriod(state.company.periodStart, state.company.periodEnd).ap2.start);
}

/**
 * How much of a figure falls in a long period's second return, named by the
 * day that return starts. Asked once the figure it splits is entered, and
 * kept on screen while it holds a figure of its own (D14).
 */
function secondPeriodSplit(of: () => number, label: string, get: () => number, set: (v: number) => void, key: string): HTMLElement[] {
  // The period's dates are on another step: a 12-month period never asks.
  if (!stateIsLong()) return [];
  const asked = () => of() !== 0 || get() !== 0;
  return [liveRegion(() => String(asked()),
    () => (asked() ? [labelled(`${label} from ${secondPeriodStart()} (£)`, moneyInput(get, set), key)] : []))];
}

/** The same question as a row of a column of figures, set in under the row it splits. */
function secondPeriodSplitRow(of: () => number, label: string, get: () => number, set: (v: number) => void, key: string): HTMLElement[] {
  if (!stateIsLong()) return [];
  const asked = () => of() !== 0 || get() !== 0;
  return [liveRegion(() => String(asked()),
    () => (asked() ? columnCells(`${label} from ${secondPeriodStart()} (£)`, moneyInput(get, set), key, undefined, "sub-row") : []))];
}

/**
 * Software identity. The vendor ID is issued by SDST to each registered
 * developer and identifies THEIR software to HMRC — so it is never committed
 * here. Official release builds inject it at build time via the
 * VITE_HMRC_VENDOR_ID environment variable; forks must register with SDST
 * (SDSTeam@hmrc.gov.uk) for their own. The "0000" placeholder is not a
 * usable registration.
 */
const VENDOR_ID: string = import.meta.env.VITE_HMRC_VENDOR_ID ?? "0000";
const PRODUCT_NAME = "CTY";
/** One version, from package.json: shown in About and sent to HMRC with each submission. */
const PRODUCT_VERSION: string = packageJson.version;

function prepareOptions() {
  return {
    mode: testInLive ? "test-in-live" : "live",
    vendorId: VENDOR_ID,
    productName: PRODUCT_NAME,
    productVersion: PRODUCT_VERSION,
  } as const;
}

function emptyInput(): ReturnInput {
  const zero = () => ({ total: 0, disallowable: 0 });
  return {
    schemaVersion: SCHEMA_VERSION,
    eligibility: {},
    taxPath: {},
    company: {
      // The form is intentionally invalid until the user answers the scope gate.
      status: undefined,
      legalForm: undefined,
      name: "",
      registrationNumber: "",
      utr: "",
      periodStart: "",
      periodEnd: "",
      associatedCompanies: 0,
      directorName: "",
      averageEmployees: 1,
      principalActivity: "",
    },
    income: { turnover: 0, otherIncome: 0 },
    property: { grossReceipts: 0, expenses: 0 },
    expenses: {
      costOfSales: zero(),
      staffCosts: zero(),
      premisesCosts: zero(),
      repairsAndMaintenance: zero(),
      generalAdmin: zero(),
      motorAndTravel: zero(),
      advertising: zero(),
      legalAndProfessional: zero(),
      bankChargesAndInterest: zero(),
      depreciationAndDisposalLosses: 0,
      otherExpenses: zero(),
    },
    capitalAllowances: {
      mainPoolBroughtForward: 0,
      additionsQualifyingForAIA: 0,
      disposalProceeds: 0,
    },
    losses: { broughtForward: 0 },
    donations: { charitable: 0, grassrootsBody: 0, grassrootsDirect: 0 },
    dividendsPaid: 0,
    balanceSheet: {
      current: {
        calledUpShareCapitalNotPaid: 0,
        fixedAssets: 0,
        stocks: 0,
        debtors: 0,
        cashAtBankAndInHand: 0,
        creditorsDueWithinOneYear: 0,
        creditorsDueAfterOneYear: 0,
        calledUpShareCapital: 0,
        profitAndLossReserve: 0,
      },
      otherCreditorsWithinOneYear: 0,
    },
  };
}

let state: ReturnInput = emptyInput();
let step = 0;
let confirmedAccuracy = false;
let confirmedNoLiability = false;
let submitting = false;
/** The return being sent, or its reply fetched: nothing in it changes until HMRC answers, so the record is of what was sent (D21). */
const withHmrc = (): boolean => submitting || recovering;
let submissionState = "";
/** What the gateway's progress means to the owner. */
function progressText(state: string): string {
  if (state === "" || state === "submitting") return "Sending the return to HMRC";
  if (state === "acknowledged") return "HMRC has the return and is checking it";
  if (state === "accepted" || state === "rejected" || state === "gateway-error") return "HMRC has answered";
  return state;
}
let outcomes: { label: string; outcome: any }[] = [];
let submittingPart = "";
let prepared: PreparedReturn | null = null;
let preparedInputFingerprint: string | null = null;
let preparing = false;
let prepareError: string | null = null;
let prepareErrorFor: string | null = null;

const STEPS = ["Your company", "Company details", "Income & expenses", "Allowances & losses", "Balance sheet", "Review & file", "Companies House"];

const app = document.getElementById("app")!;

// ---------- inline validation ----------

/** Fields the user has interacted with; findings only show once touched. */
const touched = new Set<string>();
/** field key → the error slot element rendered next to it (per render pass) */
const errorSlots = new Map<string, HTMLElement>();

function fieldErrorSlot(key: string): HTMLElement {
  const slot = h("div", { class: "field-findings", id: slotId(key), "aria-live": "polite" });
  errorSlots.set(key, slot);
  return slot;
}

function markTouched(key: string, leaving = false): void {
  touched.add(key);
  refreshFindings(leaving);
}

/**
 * Validation triggers: input (as you type), change, and blur — blur so that
 * visiting and leaving an empty required field surfaces its error even
 * though no change event ever fires.
 */
function wireTouch(control: HTMLElement, key: string, of: unknown = key): void {
  const its = state;
  control.setAttribute("data-field-control", key);
  keepUnread(control, of);
  for (const ev of ["input", "change", "blur"]) {
    control.addEventListener(ev, () => its === state && markTouched(key, ev !== "input" && document.activeElement !== control));
  }
}

const controlsOf = (key: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(`[data-field-control="${CSS.escape(key)}"]`)];

/**
 * What the owner typed that CTY couldn't read, for each return, by the box it
 * is in: its field, or the row it belongs to. So the text is there to correct
 * when its step is drawn again. Never saved: a reopened return's box is empty.
 */
const unreadText = new WeakMap<ReturnInput, Map<unknown, string>>();
function keepUnread(control: HTMLElement, of: unknown): void {
  const lost = lostBoxes.get(control);
  if (!lost || !(control instanceof HTMLInputElement)) return;
  if (!unreadText.has(state)) unreadText.set(state, new Map());
  const its = state;
  const texts = unreadText.get(its)!;
  if (lost()) control.value = texts.get(of) ?? "";
  for (const ev of ["input", "change"]) control.addEventListener(ev, () => { if (its !== state) return; if (lost()) texts.set(of, control.value); else texts.delete(of); });
}

function slotId(key: string): string {
  return `ff-${key.replace(/[^a-zA-Z0-9]/g, "-")}`;
}

function stepOfField(field: string): number {
  if (field === "eligibility.returnType" || field === "company.dormant") return 5;
  if (field.startsWith("eligibility") || field === "company.legalForm" || field === "company.status" || field === "company.cic" || field === "company.casc") return 0;
  if (field.startsWith("casc")) return 2;
  if (field === "company.name" || field === "company.registrationNumber") return 0;
  if (field === "company.cic.dividendsSubjectToCap") return 4;
  if (field.startsWith("taxPath")) return 3;
  if (field.startsWith("company")) return 1;
  if (
    field.startsWith("income") ||
    field.startsWith("property") ||
    field.startsWith("expenses") ||
    field.startsWith("donations")
  ) return 2;
  if (
    field.startsWith("capitalAllowances") ||
    field.startsWith("losses") ||
    field.startsWith("participatorLoans") ||
    field.startsWith("avoidanceSchemes")
  ) {
    return 3;
  }
  if (field.startsWith("balanceSheet") || field.startsWith("dividends")) return 4;
  return 5;
}

/** A legal form the register settled and CTY refuses (a PLC, an LLP…). */
function registerRefusedEntity(): boolean {
  const e = state.eligibility;
  return e?.identity?.source === "register" && e.legalEntity !== undefined && e.legalEntity !== "uk-private-company";
}

/** A legal form CTY refuses, read from the register or from a saved return. */
function refusedEntity(): keyof typeof REFUSED_ENTITY_LABELS | undefined {
  const entity = state.eligibility?.legalEntity;
  return entity === undefined || entity === "uk-private-company" ? undefined : entity;
}

type Shown = { severity: "error" | "warning"; field: string; message: string; code?: string };

/**
 * A refusal: a valid company or return outside what CTY prepares. It is not
 * a mistake to fix and not a question still to answer, so it is never
 * called an error and is drawn in its own style.
 */
function isRefusal(f: { severity: string; code?: string }): boolean {
  const code = f.code ?? "";
  return f.severity === "error" && code.startsWith("scope.") && !code.startsWith("scope.unanswered.");
}

/** A long period's two returns are a fact told, with nothing to check. */
const isNote = (f: { field: string }) => f.field === "company.period";

/**
 * A question still to answer: the owner has made no mistake, so it is not
 * called an error and is drawn as a note.
 */
const isUnanswered = (f: { code?: string }) => (f.code ?? "").startsWith("scope.unanswered.");

function findingText(f: Shown): string {
  if (isRefusal(f) || isNote(f) || isUnanswered(f)) return f.message;
  return `${f.severity === "error" ? "Error: " : "Check: "}${f.message}`;
}

/**
 * A finding as it is drawn: a sentence, or, when its message has several
 * things to try, what is wrong and then those in order. The words are the
 * message's own wherever it shows.
 */
function findingBody(f: Shown): (Node | string)[] {
  const [lead, ...steps] = findingText(f).split("\n");
  if (steps.length === 0) return [lead!];
  // The line ends stay in the text, for a screen reader reading it as one.
  return [h("div", {}, `${lead!}\n`, h("ol", {}, ...steps.flatMap((s, i) => (i === 0 ? [h("li", {}, s)] : ["\n", h("li", {}, s)]))))];
}

function findingClass(f: Shown): string {
  return isRefusal(f) ? "refusal" : isNote(f) || isUnanswered(f) ? "note" : f.severity;
}

/** The box a field's finding marks: of several, the one whose figure was lost. */
function controlOf(field: string): HTMLElement | undefined {
  const controls = controlsOf(field);
  return controls.find((control) => lostBoxes.get(control)?.()) ?? controls[0];
}

/** The box for a field is on screen with something in it. */
function fieldHoldsValue(field: string): boolean {
  const control = document.querySelector(`[data-field-control="${CSS.escape(field)}"]`);
  return (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) && control.value.trim() !== "";
}

function isVisible(f: { severity: string; field: string; message: string; code?: string }): boolean {
  // Said the moment it is known, untouched: a long period's two returns,
  // and a refusal, which no later answer on this field will change.
  if (isNote(f) || isRefusal(f) || f.message === FIGURE_LOST) return true;
  // A sheet with figures in it that does not balance is a mistake whenever
  // the owner comes to it, a return opened with one included (D33).
  if (f.field === "balanceSheet" && f.severity === "error" && sheetEntered()) return true;
  // A check on a figure that is there shows whenever the owner comes to
  // it, a reopened return's included; an empty box's error waits for a touch.
  if (f.severity === "warning" && fieldHoldsValue(f.field)) return true;
  // Exact-field findings show once that field is touched; aggregate findings
  // (e.g. "balanceSheet" must balance) show once anything under them is.
  // Touching a section's tick does not touch the fields it opens: each shows
  // its error once the owner leaves it or presses Next.
  for (const t of touched) {
    if (t === f.field || t.startsWith(`${f.field}.`)) return true;
  }
  return false;
}

/**
 * Parts of a step that follow the figures as they are typed (a limit
 * passed, a question or a box that the figures bring on screen). Each is
 * rebuilt in place when what it says changes, so the box being typed in and
 * the one Tab goes to next are never replaced. A part holding the focus
 * waits until the focus has left it.
 */
const liveRegions: { el: HTMLElement; said: string; says: () => string; build: () => Node[] }[] = [];
function liveRegion(says: () => string, build: () => Node[]): HTMLElement {
  const el = h("div", { class: "live" }, ...build());
  liveRegions.push({ el, said: says(), says, build });
  return el;
}
/** Once the event at hand is over, and the focus is where it was going. */
function refreshSoon(): void {
  setTimeout(() => { if (errorSlots.size > 0 || liveRegions.length > 0) refreshFindings(); }, 0);
}
/** A press not yet let go. What is under it stays until then, or the click would be lost. */
let pressing = false;
function refreshLiveRegions(): void {
  if (pressing) return;
  for (const region of liveRegions) {
    if (!region.el.isConnected || region.el.contains(document.activeElement)) continue;
    const says = region.says();
    if (says === region.said) continue;
    region.said = says;
    region.el.replaceChildren(...region.build());
  }
}

/**
 * What only the accounts need: the day they were approved and the activity
 * they describe. A dormant company sends no accounts (D15), and dormancy is
 * asked on Review once nothing is entered. So while nothing is entered and
 * the box is unticked, these two left empty are not yet errors: Next passes
 * them, and Review says what a company that was not dormant still owes.
 * The validator requires them all along; a wrong date is an error at once.
 */
const ACCOUNTS_ONLY: Record<string, string> = {
  "company.accountsApprovedOn": "the date the directors approved them",
  "company.principalActivity": "the company's principal activity",
};
function waitsOnDormant(f: { field: string }): boolean {
  const c = state.company;
  const empty = f.field === "company.accountsApprovedOn" ? (c.accountsApprovedOn ?? "").trim() === ""
    : f.field === "company.principalActivity" ? (c.principalActivity ?? "").trim() === "" : false;
  return empty && !cascReturn() && !isDormant(state) && noFiguresEntered(state);
}

/**
 * Next pressed: every error on this step shows, as if each field had been
 * left. True when that brought an error into view, so the press stays here
 * and the owner sees it; the next press moves on.
 */
function revealStepErrors(): boolean {
  const errors = standingFindings().filter((f) => f.severity === "error" && stepOfField(f.field) === step && !waitsOnDormant(f));
  const fresh = errors.filter((f) => !isVisible(f) && errorSlots.get(f.field)?.isConnected);
  for (const f of errors) touched.add(f.field);
  refreshFindings();
  const first = fresh[0];
  if (!first) return false;
  // A column that does not balance is told so only while the focus is outside
  // the sheet, so the focus is not put in one of its boxes.
  const control = BALANCE_KEYS.has(first.field) ? null
    : document.querySelector(`[data-field-control="${CSS.escape(first.field)}"]`) as HTMLElement | null;
  (control ?? errorSlots.get(first.field)!).scrollIntoView({ block: "center" });
  control?.focus({ preventScroll: true });
  return true;
}

/** What the owner says the company owes within a year. The rest of this year's creditors is the tax CTY added. */
function typedCreditors(): number {
  return state.balanceSheet.otherCreditorsWithinOneYear ?? state.balanceSheet.current.creditorsDueWithinOneYear;
}
function setTypedCreditors(v: number): void {
  const sheet = state.balanceSheet;
  // With the tax already there, so the total follows even while the tax can't be worked out.
  const tax = taxInCreditors();
  if (Number.isFinite(tax)) taxBeside.set(sheet, tax);
  sheet.current.creditorsDueWithinOneYear = v + (taxBeside.get(sheet) ?? 0);
  if (sheet.otherCreditorsWithinOneYear !== undefined) sheet.otherCreditorsWithinOneYear = v;
}
/** That tax, kept for each sheet while the owner's own figure can't be read, and the total with it. */
const taxBeside = new WeakMap<object, number>();
const taxInCreditors = (): number => state.balanceSheet.current.creditorsDueWithinOneYear - typedCreditors();

/**
 * A draft from before CTY added the tax, already sent to HMRC: its figures
 * stay as sent until the answer has been read, or an acceptance could not be
 * matched to the return it accepts. A draft with a typed figure of its own
 * never needs this.
 */
function sentBeforeTaxAdded(): boolean {
  return state.balanceSheet.otherCreditorsWithinOneYear === undefined
    && (submitting || recovering || outcomes.length > 0 || awaiting() !== null);
}

/**
 * The figures of this year's sheet that CTY works out, never typed: the
 * closing P&L reserve (opening reserve + profit after tax − owner
 * distributions) and the creditors total (what the owner typed + this
 * period's tax). Brought up to date before every screen is drawn and on
 * every input event. A filed return keeps the figures it was filed with.
 */
let reserveWhyLines: string[] = [];
function syncDerivedFigures(): void {
  let why = reserveWhyLines;
  const sheet = state.balanceSheet;
  // A figure typed before CTY added the tax stays as the owner typed it.
  if (!state.hmrcFiling && !sentBeforeTaxAdded()) sheet.otherCreditorsWithinOneYear ??= sheet.current.creditorsDueWithinOneYear;
  try {
    const comp = stateIsLong() ? computeLongPeriod(state).combined : compute(state);
    const opening = sheet.prior?.profitAndLossReserve ?? 0;
    const paidOut = state.dividendsPaid ?? 0;
    if (!state.hmrcFiling) {
      sheet.current.profitAndLossReserve = opening + comp.profitAfterTax - paidOut;
      if (sheet.otherCreditorsWithinOneYear !== undefined) {
        sheet.current.creditorsDueWithinOneYear = sheet.otherCreditorsWithinOneYear + comp.totalTaxPayable;
      }
    }
    why = reserveWhy(opening, comp.profitAfterTax, paidOut);
  } catch {
    /* dates not valid yet; the reserve and the tax keep their last values */
    why = [];
  }
  const display = document.getElementById("derived-reserve");
  if (display) display.textContent = sheetMoney(state.balanceSheet.current.profitAndLossReserve);
  const taxCell = document.getElementById("derived-tax");
  if (taxCell) taxCell.textContent = sheetMoney(taxInCreditors());
  reserveWhyLines = why;
  const whyLine = document.getElementById("derived-reserve-why");
  if (whyLine) whyLine.replaceChildren(...noteLines(why));
  syncSheetSides();
}

/**
 * The two sides of each year's balance sheet and the gap between them, kept
 * in step with every figure typed: plain figures, since a half-filled sheet
 * is not a mistake. `validate` refuses a gap once the owner has left the sheet.
 */
const SHEET_SIDES = ["netAssets", "capitalAndReserves", "diff"] as const;

/** The owner has typed a figure into this year's sheet (the reserve and the tax are worked out, never typed). */
function sheetEntered(): boolean {
  return Object.entries({ ...state.balanceSheet.current, creditorsDueWithinOneYear: typedCreditors() }).some(([key, v]) => key !== "profitAndLossReserve" && typeof v === "number" && v !== 0);
}
function syncSheetSides(within: ParentNode = document): void {
  const isGuarantee = state.company.legalForm === "guarantee";
  for (const year of ["current", "prior"] as const) {
    const column = state.balanceSheet[year];
    if (!column) continue;
    // The two sides as the accounts print them (D38); the gap is the exact
    // one, since the sides must agree to the penny.
    const printed = wholePoundBalanceSheet(column, isGuarantee);
    const shown = { netAssets: sheetMoney(printed.netAssets), capitalAndReserves: sheetMoney(printed.equity), diff: sheetGap(balanceSheetSides(column, isGuarantee).diff) };
    for (const side of SHEET_SIDES) {
      const cell = within.querySelector(`#sheet-${year}-${side}`);
      if (cell) cell.textContent = shown[side];
    }
  }
}

/**
 * How the reserve was reached, so an owner whose sheet won't balance can see
 * which figure to change: the reserve itself can't be typed.
 */
function reserveWhy(opening: number, profitAfterTax: number, paidOut: number): string[] {
  const guarantee = state.company.legalForm === "guarantee";
  const out = guarantee ? "distributions" : "dividends";
  // The figure paid out is typed below the sheet, so the note says where;
  // where there is no box for it (a club paying none, a guarantee CIC) it is left out.
  const box = !(state.company.status === "cic" && guarantee) && !(cascReturn() && paidOut === 0);
  const hasPrior = state.balanceSheet.prior !== undefined;
  // A loss is subtracted. Last year's reserve is added as its box shows it, minus sign and all.
  const loss = profitAfterTax < 0;
  const result = loss ? "loss" : "profit";
  const change = `this period's ${result} after tax ${sheetMoney(Math.abs(profitAfterTax))}`;
  const add = [...(hasPrior ? [`last year's reserve ${sheetMoney(opening)}`] : []), ...(loss ? [] : [change])];
  const subtract = [...(loss ? [change] : []), ...(box ? [`${out} ${sheetMoney(paidOut)}`] : [])];
  return [
    ...addSubtract(add, subtract),
    `The figures come from “${STEPS[2]}” and “${STEPS[3]}”${box ? `, the ${out} from the box below` : ""}.`,
    ...(hasPrior && opening === 0
      ? [`The “${balanceSheetColumn(state.company, "prior")}” column's reserve is empty: copy it, with the rest of that column, from the balance sheet in the last accounts.`]
      : []),
  ];
}

/** What feeds a figure CTY works out, as a line of what is added and one of what is taken off. */
function addSubtract(add: readonly string[], subtract: readonly string[]): string[] {
  return [
    ...(add.length > 0 ? [`Add: ${add.join(", ")}`] : []),
    ...(subtract.length > 0 ? [`Subtract: ${subtract.join(", ")}`] : []),
  ];
}
/** A note of several short lines, each on its own. */
const noteLines = (lines: readonly string[]): HTMLElement[] => lines.map((line) => h("span", { class: "note-line" }, line));

/**
 * What the validator finds in the return now. A filed return's figures are
 * kept as filed, so nothing found in them now is said on any step.
 */
function standingFindings(): ReturnType<typeof validate> {
  return state.hmrcFiling ? [] : validate(state);
}

/** Where each year's column is told it does not balance. */
const BALANCE_KEYS = new Set(["balanceSheet", "balanceSheet.prior.profitAndLossReserve"]);

/** What else an error at must be put right before the accounts' figures are copied, besides what stops the tax: what is filed, and the approval (D32). */
const ACCOUNTS_HELD_BY = new Set([...BALANCE_KEYS, "company.accountsApprovedOn", "company.averageEmployees"]);

/** Re-run validation and update every slot in place — no re-render, no lost focus. */
function refreshFindings(leaving = false): void {
  syncDerivedFigures();
  // As a box is left, the focus is not yet where it is going, and a part
  // drawn again now could take that place away.
  if (leaving) refreshSoon();
  else refreshLiveRegions();
  const findings = standingFindings().filter(isVisible);
  trackFindings(findings);
  // The sheet is checked once the owner has left it: mid-entry, with half
  // the figures in, it cannot balance yet and saying so is noise.
  const inSheet = (document.activeElement?.getAttribute("data-field-control") ?? "").startsWith("balanceSheet.");
  // The difference figure is marked as the error is: held back the same.
  for (const [year, key] of [["current", "balanceSheet"], ["prior", "balanceSheet.prior.profitAndLossReserve"]] as const) {
    const shown = !inSheet && findings.some((f) => f.field === key && f.severity === "error");
    document.getElementById(`sheet-${year}-diff`)?.classList.toggle("error", shown);
  }
  for (const [key, slot] of errorSlots) {
    const own = findings.filter((f) => f.field === key && !(BALANCE_KEYS.has(key) && inSheet && f.message !== FIGURE_LOST));
    slot.replaceChildren(
      ...own.map((f) =>
        h("div", { class: `field-finding ${findingClass(f)}` }, ...findingBody(f)),
      ),
    );
    // Mark the control invalid and point screen readers at its finding.
    const marked = controlOf(key);
    for (const control of document.querySelectorAll(`[data-field-control="${CSS.escape(key)}"]`)) {
      if (control === marked && own.some((f) => f.severity === "error")) {
        // A refusal is read out with its control, which is not thereby invalid.
        if (own.some((f) => f.severity === "error" && !isRefusal(f))) control.setAttribute("aria-invalid", "true");
        else control.removeAttribute("aria-invalid");
        control.setAttribute("aria-describedby", slotId(key));
      } else {
        control.removeAttribute("aria-invalid");
        control.removeAttribute("aria-describedby");
      }
    }
  }
  // Flag step buttons that contain live errors the user has already caused;
  // a step counts as done only when nothing at all is wrong on it, touched
  // or not, so an untouched step never shows a tick.
  const stepErrors = new Set(
    findings.filter((f) => f.severity === "error").map((f) => stepOfField(f.field)),
  );
  const anyErrors = new Set(
    standingFindings().filter((f) => f.severity === "error").map((f) => stepOfField(f.field)),
  );
  document.querySelectorAll("nav.steps button[data-step]").forEach((b) => {
    const idx = Number((b as HTMLElement).dataset["step"]);
    b.classList.toggle("has-error", stepErrors.has(idx) && idx !== step);
    b.classList.toggle("done", idx < step && !anyErrors.has(idx));
  });
  const next = document.querySelector<HTMLButtonElement>("button[data-next]");
  if (next) next.disabled = withHmrc() || (step === 0 && registerRefusedEntity());
  // Keep the Companies House panel current: refetch on a changed number,
  // re-evaluate the comparison when the name or period fields change.
  if (chPanel?.isConnected || chBoxSlotsShown()) {
    if (chCheck?.crn !== crnNormalized()) scheduleChCheck();
    else updateChPanel();
  }
}

// ---------- small helpers ----------

function poundsToDisplay(pence: number): string {
  if (pence === 0 || !Number.isFinite(pence)) return "";
  const s = (pence / 100).toLocaleString("en-GB", { minimumFractionDigits: 2 });
  return s.replace(/\.00$/, "");
}

const countToDisplay = (n: number): string => (Number.isFinite(n) ? String(n) : "");

/** An amount as typed, in pence. An empty box is 0. What can't be read is Infinity, never a guess: `validate` asks for it again. */
function displayToPence(v: string): number {
  if (v.trim() === "") return 0;
  const typed = v.replace(/\s/g, "");
  return /^£?[+-]?£?[\d,]*\.?\d*$/.test(typed) && /\d/.test(typed) ? Math.round(Number(typed.replace(/[£,]/g, "")) * 100) : Infinity;
}

function h(tag: string, attrs: Record<string, string> = {}, ...children: (Node | string)[]): HTMLElement {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...children);
  return e;
}

/** The box the owner is in: it has the focus, or is out while the page is drawn again around it. */
const inUse = (box: Element): boolean => (typingIn ?? document.activeElement) === box;

/**
 * Reads a box as it is typed in, and shows it as CTY reads it once the owner
 * has left it, never while they are in it. The engine Windows uses reports a
 * change when only the window is left, and nothing more if the box then is,
 * so being left counts too. It also reports one for a box taken off the page,
 * which another return may by then have replaced: that box is no longer heard.
 */
function wireBox(input: HTMLInputElement, read: () => void, tidied: () => string | null): void {
  const its = state;
  for (const ev of ["input", "change"]) input.addEventListener(ev, () => { if (its === state) read(); });
  for (const ev of ["change", "blur"]) input.addEventListener(ev, () => {
    const shown = its !== state || inUse(input) ? null : tidied();
    if (shown !== null && input.value !== shown) input.value = shown;
  });
}

/** Each box for money, and whether its figure is one CTY couldn't read or hold. */
const lostBoxes = new WeakMap<Element, () => boolean>();
function moneyInput(get: () => number, set: (pence: number) => void): HTMLInputElement {
  const input = h("input", { type: "text", inputmode: "decimal", placeholder: "0.00" }) as HTMLInputElement;
  lostBoxes.set(input, () => !Number.isFinite(get()));
  input.value = poundsToDisplay(get());
  // State tracks every keystroke so inline validation sees the current text;
  // the display only reformats once the box is left, and what can't be read
  // stays as typed, to be corrected.
  wireBox(input, () => set(displayToPence(input.value)), () => (Number.isFinite(get()) ? poundsToDisplay(get()) : null));
  return input;
}

/** A box for a number of things. An empty one is 0, and text is held as unreadable, as in a box for money. */
function countInput(get: () => number, set: (n: number) => void): HTMLInputElement {
  const input = h("input", { type: "number" }) as HTMLInputElement;
  input.value = countToDisplay(get());
  // A number box gives no value for text, and says so: that is not an empty box.
  const read = (): number => input.validity.badInput ? Infinity
    : input.value.trim() === "" ? 0
    : /^-?\d+(\.\d+)?$/.test(input.value.trim()) ? Number(input.value) : Infinity;
  wireBox(input, () => set(read()), () => (Number.isFinite(get()) ? countToDisplay(get()) : null));
  return shortInput(input);
}

function textInput(get: () => string, set: (v: string) => void, type = "text"): HTMLInputElement {
  const input = h("input", { type }) as HTMLInputElement;
  input.value = get();
  wireBox(input, () => set(input.value.trim()), get);
  return input;
}

function shortInput(input: HTMLInputElement): HTMLInputElement {
  input.classList.add("short");
  return input;
}

/** Help's entry to open at, once Help is rendered (D34). */
let helpAnchor: string | null = null;
/** Where the owner was on the form when Help or About opened, to go back to. */
let leftForm: { step: number; scroll: number; link: GotchaCard | null } | null = null;

/** The guidance page the browser could not be opened at, so its address is shown instead. */
let guidanceUnopened: GuidancePage | null = null;

/**
 * A link to the HMRC guidance CTY's text summarises (D36). The Rust core
 * opens the page: the webview names it and passes no address.
 */
function guidanceLink(page: GuidancePage): HTMLElement {
  const link = h("button", { class: "link guidance", "data-guidance": page }, GUIDANCE[page].link);
  link.addEventListener("click", () => {
    invoke("open_guidance_page", { page }).then(
      () => { if (guidanceUnopened === page) { guidanceUnopened = null; render(); } },
      () => { guidanceUnopened = page; render(); });
  });
  return guidanceUnopened === page
    ? h("span", {}, link, " ", h("span", { class: "muted" }, "Your browser did not open. The page is:"), " ", h("code", {}, GUIDANCE[page].url))
    : link;
}

/**
 * A sentence that says how a figure is classified, closed by the HMRC
 * guidance it summarises (D36).
 */
function withGuidance(sentence: string, page: GuidancePage): (Node | string)[] {
  return [`${sentence.replace(/\.$/, "")} `, h("span", { class: "guided" }, "(", guidanceLink(page), ").")];
}

/** The text of a card's link to its entries in Help: where it goes. */
const LESS_COMMON_CASES = "Less common cases in Help";

/** The last line of a card with tax gotchas, on its own: its entries in Help (D34). */
function lessCommonCases(card: GotchaCard): HTMLElement {
  const link = h("button", { class: "link less-common", "data-gotchas": card }, LESS_COMMON_CASES);
  link.addEventListener("click", () => { auxView = "help"; helpAnchor = `gotchas-${card}`; render(); });
  return h("p", { class: "card-links" }, link);
}

/**
 * Figures of one kind, read down a column (D33): label and hint on the
 * left, the box in the column. A row's error shows under its label.
 */
function columnRows(rows: readonly (readonly [label: string, control: HTMLElement, field: string, hint?: string | undefined, after?: readonly HTMLElement[] | undefined])[]): HTMLElement {
  const grid = h("div", { class: "grid two" }, h("span", { class: "head" }, ""), h("span", { class: "head" }, ""));
  // What follows a row (a question about its figure) sits straight under it.
  for (const [label, control, field, hint, after] of rows) grid.append(...columnCells(label, control, field, hint), ...(after ?? []));
  return grid;
}

/**
 * One row of a column of figures: its label, a body-text line that decides
 * what goes in the box, a grey hint, its findings, then its box.
 */
function columnCells(label: string, control: HTMLElement, field: string, hint?: string, cls?: string, says?: string): HTMLElement[] {
  const id = `column-${field.replace(/[^A-Za-z0-9]/g, "-")}`;
  control.id = id;
  wireTouch(control, field);
  return [
    h("div", cls ? { class: cls } : {},
      h("label", { class: "row-label", for: id }, label),
      ...(says ? [h("span", { class: "row-says" }, says)] : []),
      ...(hint ? [h("span", { class: "row-hint" }, hint)] : []),
      fieldErrorSlot(field)),
    control,
  ];
}

function labelled(text: string, control: HTMLElement, fieldKey?: string): HTMLElement {
  if (!fieldKey) return h("label", {}, text, control);
  wireTouch(control, fieldKey);
  return h("div", {}, h("label", {}, text, control), fieldErrorSlot(fieldKey));
}

function choiceSelect<T extends string>(
  get: () => T | undefined,
  set: (value: T | undefined) => void,
  choices: readonly (readonly [T, string])[],
): HTMLSelectElement {
  const select = h("select", {}) as HTMLSelectElement;
  select.append(h("option", { value: "" }, "Choose…"));
  for (const [value, label] of choices) select.append(h("option", { value }, label));
  select.value = get() ?? "";
  select.addEventListener("change", () => {
    set((select.value || undefined) as T | undefined);
    render();
  });
  return select;
}

function yesNoSelect(get: () => boolean | undefined, set: (value: boolean | undefined) => void): HTMLSelectElement {
  return choiceSelect(
    () => get() === undefined ? undefined : get() ? "yes" : "no",
    (value) => set(value === undefined ? undefined : value === "yes"),
    [["no", "No"], ["yes", "Yes"]] as const,
  );
}

// ---------- steps ----------

/**
 * Automatic, advisory Companies House check. Runs (debounced) whenever a
 * well-formed registration number is present; the fetched profile is cached
 * per CRN and the comparison re-evaluates live as the name and period
 * fields change. Results update in place — never a re-render, never stolen
 * focus — and nothing from the check feeds into the return.
 */
interface ChState {
  crn: string;
  pending: boolean;
  httpStatus?: number;
  profile?: CompanyProfile | null;
  officers?: Officer[];
  failedAt?: number;
  error?: string;
}
let chCheck: ChState | null = null;
let chTimer: ReturnType<typeof setTimeout> | undefined;
let chPanel: HTMLElement | null = null;

const crnNormalized = () => state.company.registrationNumber.trim().toUpperCase();
const crnWellFormed = (crn: string) => /^(\d{8}|[A-Z]{2}\d{6})$/.test(crn);

function scheduleChCheck(delayMs = 700): void {
  clearTimeout(chTimer);
  chTimer = setTimeout(() => void runChCheck(), delayMs);
}

async function runChCheck(): Promise<void> {
  const crn = crnNormalized();
  if (!crnWellFormed(crn)) {
    chCheck = null;
    updateChPanel();
    return;
  }
  if (chCheck?.crn === crn) {
    // Cached; only retry a fetch that failed or left the last accounts'
    // type unread (the micro-entity refusal sends the owner back here to
    // read it again, D35), and not more than every 30s.
    const unread = chCheck.error !== undefined || chCheck.failedAt !== undefined;
    if (chCheck.pending || !unread || Date.now() - (chCheck.failedAt ?? 0) < 30_000) return;
  }
  chCheck = { crn, pending: true };
  updateChPanel();
  // The user has moved on, or the return is with HMRC and the register may
  // not change it: it is asked again when a step next needs it.
  const moot = (): boolean => {
    if (crnNormalized() !== crn) return true;
    if (withHmrc()) chCheck = null;
    return withHmrc();
  };
  try {
    const page = await invoke<{ status: number; body: string }>("companies_house_page", { crn });
    if (moot()) return;
    chCheck = {
      crn,
      pending: false,
      httpStatus: page.status,
      profile: page.status === 200 ? parseCompanyPage(page.body) : null,
      // A page that could not be read is read again; a missing company is not.
      ...(page.status !== 200 && page.status !== 404 ? { failedAt: Date.now() } : {}),
    };
    // The filing history says what type the last accounts were (D35). Read
    // before the register's facts are adopted, so the question it settles
    // never shows and then goes; its failure is silent, and the question
    // is then asked.
    if (chCheck.profile?.lastAccountsMadeUpTo !== undefined) {
      try {
        const history = await invoke<{ status: number; body: string }>("companies_house_filing_history", { crn });
        if (moot()) return;
        const type = history?.status === 200 ? lastAccountsType(history.body, chCheck.profile.lastAccountsMadeUpTo) : undefined;
        if (type !== undefined) {
          const last = chCheck.profile.lastAccountsMadeUpTo;
          chCheck.profile.lastAccountsType = type;
          // Last year's, when the last accounts are this period's own.
          chCheck.profile.earlierAccounts = accountsFiled(history.body).filter((a) => a.madeUpTo < last);
        }
      } catch {
        /* no accounts type this time */
      }
      if (chCheck.profile.lastAccountsType === undefined) chCheck.failedAt = Date.now();
    }
    // The register is authoritative for who the company is (D14).
    adoptRegisterIdentity(crn, chCheck.profile ?? null);
    // The registered name is now known: fill an empty name field with it.
    if (chCheck.profile && state.company.name.trim() === "") adoptRegisteredName();
    if (chCheck.profile) adoptRegisterDefaults(chCheck.profile);
    // The officers list feeds the director-name check; its failure is
    // silent — the main check stands on its own.
    if (chCheck.profile) {
      try {
        const off = await invoke<{ status: number; body: string }>("companies_house_officers", { crn });
        if (moot()) return;
        if (chCheck?.crn === crn && off.status === 200) {
          chCheck.officers = parseOfficersPage(off.body);
          // One active director is the answer to "who approves"; fill it in
          // if nothing has been typed. More than one is left to the owner,
          // with the existing check that lists them.
          const active = chCheck.officers.filter((o) => o.active);
          if (active.length === 1 && state.company.directorName.trim() === "") {
            state.company.directorName = officerDisplayName(active[0]!.name);
            const control = document.querySelector('[data-field-control="company.directorName"]') as HTMLInputElement | null;
            if (control) control.value = state.company.directorName;
            refreshFindings();
          }
        }
      } catch {
        /* no officers check this time */
      }
    }
  } catch (e) {
    if (moot()) return;
    chCheck = { crn, pending: false, error: String(e), failedAt: Date.now() };
    markRegisterUnavailable(crn);
  }
  updateChPanel();
}

/**
 * Adopt the register's identity facts into the return, or drop facts that
 * came from the register for a different number or a page that no longer
 * maps. A network failure changes nothing: the last known facts stand.
 */
function adoptRegisterIdentity(crn: string, profile: RegisterProfile | null): void {
  const e = (state.eligibility ??= {});
  const identity = profile ? identityFromProfile(profile) : null;
  if (!identity) {
    // The register answered, but not with a type CTY recognises (or 404).
    if (e.identity?.source === "register") clearIdentityFacts();
    if (!e.identity) e.identity = { source: "unavailable", registerNumber: crn };
    updateIdentityPanel();
    refreshFindings();
    return;
  }
  e.identity = {
    source: "register",
    registerNumber: crn,
    ...(profile!.type !== undefined ? { registerType: profile!.type } : {}),
    ...(profile!.subtype !== undefined ? { registerSubtype: profile!.subtype } : {}),
    ...(profile!.incorporated !== undefined ? { registerIncorporated: profile!.incorporated } : {}),
    ...(profile!.lastAccountsMadeUpTo !== undefined ? { registerLastAccountsMadeUpTo: profile!.lastAccountsMadeUpTo } : {}),
    ...(profile!.lastAccountsType !== undefined ? { registerLastAccountsType: profile!.lastAccountsType } : {}),
    ...(profile!.earlierAccounts?.length ? { registerEarlierAccounts: profile!.earlierAccounts } : {}),
  };
  e.legalEntity = identity.legalEntity;
  if (identity.legalForm) {
    setLegalForm(identity.legalForm);
    setCicStatus(identity.cic);
  } else {
    delete state.company.legalForm;
    delete state.company.guaranteeAmountPerMember;
    delete state.company.status;
    delete state.company.cic;
  }
  updateIdentityPanel();
  refreshFindings();
}

/**
 * The register could not be reached: the last known facts stand; with none,
 * or with facts read for a different number, the facts are asked.
 */
function markRegisterUnavailable(crn: string): void {
  const e = (state.eligibility ??= {});
  if (e.identity?.source === "register" && e.identity.registerNumber !== crn) clearIdentityFacts();
  if (e.identity) return;
  e.identity = { source: "unavailable", registerNumber: crn };
  updateIdentityPanel();
  refreshFindings();
}

function clearIdentityFacts(): void {
  const e = (state.eligibility ??= {});
  delete e.identity;
  delete e.legalEntity;
  delete state.company.legalForm;
  delete state.company.guaranteeAmountPerMember;
  delete state.company.status;
  delete state.company.cic;
}

function setLegalForm(value: CompanyLegalForm): void {
  const c = state.company;
  c.legalForm = value;
  if (value === "guarantee") {
    c.guaranteeAmountPerMember ??= 0;
    for (const column of [state.balanceSheet.current, state.balanceSheet.prior]) {
      if (!column) continue;
      column.calledUpShareCapital = 0;
      column.calledUpShareCapitalNotPaid = 0;
    }
  } else {
    delete c.guaranteeAmountPerMember;
  }
}

function setCicStatus(cic: boolean): void {
  const c = state.company;
  if (cic) {
    c.status = "cic";
    c.cic ??= {};
  } else {
    c.status = "ordinary";
    delete c.cic;
  }
}

/**
 * Fill what the register can supply and the owner has not typed: principal
 * activity from the nature of business, the accounting period from the
 * accounts dates. Rendered controls update in place; nothing typed is
 * overwritten.
 */
function adoptRegisterDefaults(profile: RegisterProfile): void {
  const defaults = registerDefaults(profile);
  const c = state.company;
  const fill = (key: "principalActivity" | "periodStart" | "periodEnd", value: string | undefined) => {
    if (value === undefined || c[key].trim() !== "") return;
    c[key] = value;
    const control = document.querySelector(`[data-field-control="company.${key}"]`) as HTMLInputElement | null;
    if (control) control.value = value;
  };
  fill("principalActivity", defaults.principalActivity);
  fill("periodStart", defaults.periodStart);
  fill("periodEnd", defaults.periodEnd);
  syncPriorYear();
  refreshFindings();
}

/**
 * Whether the accounts carry a prior-year column is a fact the register
 * settles when it can (D14): open an empty column it requires, and drop one
 * it rules out while nothing has been typed there. A typed column is never
 * dropped; the box comes back on screen, refused, to be unticked.
 */
function syncPriorYear(): void {
  const settled = registerPriorYear(state);
  const prior = state.balanceSheet.prior;
  if (settled === "required") state.balanceSheet.prior ??= emptyPriorColumn();
  if (settled === "none" && prior !== undefined && Object.values(prior).every((v) => v === 0)) delete state.balanceSheet.prior;
}

function emptyPriorColumn(): NonNullable<ReturnInput["balanceSheet"]["prior"]> {
  return {
    calledUpShareCapitalNotPaid: 0,
    fixedAssets: 0, stocks: 0, debtors: 0, cashAtBankAndInHand: 0,
    creditorsDueWithinOneYear: 0, creditorsDueAfterOneYear: 0,
    calledUpShareCapital: 0, profitAndLossReserve: 0,
  };
}

/** A finding on a group of figures lands on the box it is shown under. */
const FINDING_CONTROL: Record<string, string> = { income: "income.turnover" };

/**
 * Take the user to the place a finding is fixed: the step, then the control
 * for the field (or the group's message slot), scrolled into view, focused,
 * with its message shown and a brief highlight so the eye lands on it.
 */
function goToFinding(field: string): void {
  const target = stepOfField(field);
  if (target !== step || auxView) {
    step = target;
    auxView = null;
    render();
  }
  markTouched(field);
  // A box in the sheet would hide that a column does not balance.
  const box = controlOf(FINDING_CONTROL[field] ?? field);
  const control = BALANCE_KEYS.has(field) && !(box && lostBoxes.get(box)?.()) ? null : box;
  const slot = document.getElementById(slotId(field));
  const where = control ?? slot ?? (field.includes(".") ? document.getElementById(slotId(field.split(".")[0]!)) : null);
  if (!where) return;
  where.scrollIntoView({ block: "center" });
  if (control && typeof control.focus === "function") control.focus({ preventScroll: true });
  else if (where.classList.contains("field-findings")) {
    // No one box to land on (the balance sheet as a whole): the keyboard
    // lands on the message itself, which stays shown while focus is on it.
    where.tabIndex = -1;
    where.focus({ preventScroll: true });
  }
  const flash = where.closest("label, .confirm, .field-findings") ?? where;
  flash.classList.add("flash");
  setTimeout(() => flash.classList.remove("flash"), 1600);
}

/** Take the registered name from Companies House into the name field. */
function adoptRegisteredName(): void {
  const name = chCheck?.profile?.name;
  if (!name) return;
  state.company.name = name;
  const control = document.querySelector('[data-field-control="company.name"]') as HTMLInputElement | null;
  if (control) control.value = name;
  touched.add("company.name");
  refreshFindings();
}

function chNotes(): ChNote[] {
  if (!chCheck || chCheck.pending) return [];
  if (chCheck.error) {
    return [{ level: "warning", message: "Couldn't reach Companies House to check the company number." }];
  }
  if (chCheck.httpStatus === 404) {
    return [{ level: "error", message: "Companies House has no company with this registration number — check it for typos." }];
  }
  if (chCheck.httpStatus !== 200 || !chCheck.profile) {
    return [{ level: "warning", message: "Couldn't read the Companies House page just now." }];
  }
  const notes = compareWithInput(chCheck.profile, {
    name: state.company.name,
    companyStatus: state.company.status ?? "ordinary",
    ...(state.company.legalForm ? { legalForm: state.company.legalForm } : {}),
    periodEnd: state.company.periodEnd,
    periodStart: state.company.periodStart,
    broughtForward:
      state.losses.broughtForward + state.capitalAllowances.mainPoolBroughtForward,
  });
  if (chCheck.officers) {
    const d = directorNote(chCheck.officers, state.company.directorName);
    if (d) notes.push(d);
  }
  return notes;
}

/** Refill the panel in place from current state; safe during typing. */
function updateChPanel(): void {
  updateChIntel();
  updateChBoxSlots();
  if (!chPanel || !chPanel.isConnected) return;
  chPanel.replaceChildren();
  if (!chCheck) return;
  if (chCheck.pending) {
    chPanel.append(h("div", { class: "muted" }, `Checking company ${chCheck.crn} at Companies House…`));
    return;
  }
  // A legal form CTY refuses: the refusal below the name says so, and
  // nothing here suggests the company is otherwise fine.
  if (registerRefusedEntity() && chCheck.profile) return;
  // Mismatched name: one click adopts the registered one, directly under
  // the notice it acts on.
  const profile = chCheck.profile;
  const adopt =
    profile && !namesMatch(profile.name, state.company.name) && state.company.name.trim() !== ""
      ? h("button", { class: "secondary" }, `Use the registered name: ${profile.name}`)
      : null;
  adopt?.addEventListener("click", () => {
    adoptRegisteredName();
    updateChPanel();
  });
  let placed = false;
  // A note about a box on Company details shows under that box instead.
  for (const n of chNotes().filter((n) => !isBoxNote(n))) {
    // What the register holds is the ordinary grey note under the box, worded
    // as the stored facts' note is; only what disagrees is a finding.
    // What disagrees with the register is a check at the figure, drawn as
    // every check under a box is, on this step and on Company details.
    chPanel.append(n.level === "ok"
      ? h("p", { class: "muted" }, n.message)
      : n.level === "warning" && profile
        ? chCheckNote(n)
        : h("div", { class: `finding ${n.level}` }, n.message));
    if (adopt && n.kind === "name-mismatch") {
      chPanel.append(adopt);
      placed = true;
    }
  }
  if (adopt && !placed) chPanel.append(adopt);
}

/** The register's notes about a box on Company details, by the box they are about. */
type ChBoxKind = "period-start" | "period-end" | "director";
const isBoxNote = (n: ChNote): boolean => n.kind === "period-start" || n.kind === "period-end" || n.kind === "director";
const chBoxSlots = new Map<ChBoxKind, HTMLElement>();

/** Where the register's checks on one box show: straight under it, as its own checks do. */
function chBoxSlot(kind: ChBoxKind): HTMLElement {
  const slot = h("div", { class: "field-findings", "aria-live": "polite" });
  chBoxSlots.set(kind, slot);
  fillChBoxSlot(kind, slot);
  return slot;
}

/** A register check, drawn and worded as the validator's checks under a box are. */
function chCheckNote(n: ChNote): HTMLElement {
  return h("div", { class: "field-finding warning" }, `Check: ${n.message}`);
}

function fillChBoxSlot(kind: ChBoxKind, slot: HTMLElement): void {
  slot.replaceChildren(...chNotes().filter((n) => n.kind === kind && n.level !== "ok").map(chCheckNote));
}

function updateChBoxSlots(): void {
  for (const [kind, slot] of chBoxSlots) if (slot.isConnected) fillChBoxSlot(kind, slot);
}

const chBoxSlotsShown = (): boolean => [...chBoxSlots.values()].some((slot) => slot.isConnected);

function chBlock(): HTMLElement {
  chPanel = h("div", { class: "ch-check", "aria-live": "polite" });
  updateChPanel();
  if (crnWellFormed(crnNormalized())) scheduleChCheck(50);
  return chPanel;
}

let identityPanel: HTMLElement | null = null;

/**
 * A signpost (D14): the situations CTY cannot prepare a return for, then one
 * confirmation that none applies. CTY never asks which. The list is what the
 * tick answers, so it is body text, and the two are one group, set apart
 * from what follows.
 */
function gate(lead: string, exclusions: readonly Exclusion[], tick: HTMLElement, ...between: Node[]): HTMLElement {
  return h("div", { class: "gate" },
    h("p", {}, lead),
    h("ul", {}, ...exclusions.map(({ text }) => h("li", {}, text))),
    ...between,
    tick);
}

/**
 * The identity facts: shown as a statement when the register supplied them,
 * asked when it could not (D14). Rebuilt in place when a lookup lands, so a
 * user typing elsewhere keeps their focus.
 */
function identityContent(): Node[] {
  const e = (state.eligibility ??= {});
  const c = state.company;
  if (e.identity?.source === "register") {
    // A refused legal form shows only its refusal (always visible). A
    // private company is described by the lookup's one line; until that
    // lands (opened offline, say) the stored facts say it.
    const lookedUp = chCheck?.profile && chCheck.crn === e.identity.registerNumber;
    const form = c.legalForm === "guarantee" ? "limited by guarantee" : "limited by shares";
    const described = e.legalEntity === "uk-private-company" && !lookedUp
      ? [h("p", { class: "muted" },
          `Companies House: a ${c.status === "cic" ? "community interest company" : "private company"} ${form}.`)]
      : [];
    return [
      ...described,
      fieldErrorSlot("eligibility.legalEntity"),
      fieldErrorSlot("eligibility"),
    ];
  }
  // Nothing asked until the register has been asked and could not answer.
  if (e.identity === undefined) return [fieldErrorSlot("eligibility")];
  const nodes: Node[] = [
    h("p", { class: "muted" },
      "CTY prepares returns for private limited companies (Ltd) only, not a PLC, LLP, partnership, " +
        `sole trader, registered society or unincorporated body. ${OTHER_SOFTWARE}`),
    checkbox("identity-private", "This is a private limited company",
      () => e.legalEntity === "uk-private-company",
      (v) => {
        if (v) e.legalEntity = "uk-private-company";
        else delete e.legalEntity;
        e.identity = { source: "answered" };
      },
      "eligibility.legalEntity"),
    fieldErrorSlot("eligibility.legalEntity"),
    fieldErrorSlot("eligibility"),
  ];
  if (e.legalEntity === "uk-private-company") {
    nodes.push(
      labelled("Is it limited by shares or by guarantee?", choiceSelect(
        () => c.legalForm,
        (value) => {
          if (!value) return;
          setLegalForm(value);
          e.identity = { source: "answered" };
        },
        [["shares", "Limited by shares — the usual kind"], ["guarantee", "Limited by guarantee — no shareholders, usually a club or community body"]] as const,
      ), "company.legalForm"),
      labelled("Is it a community interest company (CIC)?",
        yesNoSelect(() => (c.status === undefined ? undefined : c.status === "cic"), (value) => {
          if (value === undefined) {
            delete c.status;
            delete c.cic;
          } else {
            setCicStatus(value);
          }
          e.identity = { source: "answered" };
        }),
        "company.status"),
    );
  }
  return nodes;
}

function updateIdentityPanel(): void {
  if (!identityPanel || !identityPanel.isConnected) return;
  identityPanel.replaceChildren(...identityContent());
  // The scope screen below depends on the entity; rebuild it too.
  const scope = document.getElementById("scope-screen");
  if (scope) scope.replaceChildren(...scopeContent());
}

/**
 * The period's start where it is known before the period is entered: the
 * entered one, else the day after the register's last accounts (D14).
 */
function knownPeriodStart(): string | undefined {
  const start = state.company.periodStart;
  if (/^\d{4}-\d{2}-\d{2}$/.test(start)) return start;
  const last = state.eligibility?.identity?.registerLastAccountsMadeUpTo;
  if (last === undefined) return undefined;
  const t = Date.parse(`${last}T00:00:00Z`);
  return Number.isFinite(t) ? new Date(t + 86_400_000).toISOString().slice(0, 10) : undefined;
}

function scopeContent(): Node[] {
  const e = (state.eligibility ??= {});
  if (e.legalEntity !== "uk-private-company") return [];
  const nodes: Node[] = [
    h("h2", {}, "Can CTY prepare this return?"),
    gate("CTY can't prepare the return for a company that:", situationExclusionsFor(knownPeriodStart()),
      checkbox("situations-none", "None of these apply",
        () => e.confirmedNoSituations === true,
        (v) => { if (v) e.confirmedNoSituations = true; else delete e.confirmedNoSituations; },
        "eligibility.confirmedNoSituations"),
      h("p", {}, OTHER_SOFTWARE)),
    // An exempt CASC is served (D24): ticked, its CT600E replaces the tax
    // figures. Set apart, so it does not read as a second confirmation.
    h("div", { class: "separate" }, checkbox("casc", "It's a Community Amateur Sports Club (CASC) registered with HMRC",
      () => state.company.casc === true,
      (v) => {
        if (v) {
          state.company.casc = true;
          state.casc ??= emptyCasc();
          clearTaxOnlyFigures(state);
        } else {
          delete state.company.casc;
          delete state.casc;
        }
      },
      "company.casc")),
  ];
  if (state.company.status === "cic") {
    nodes.push(h("div", { class: "walk" },
      h("h3", {}, "CIC filing responsibilities"),
      h("p", { class: "muted" },
        "A CIC must also file form CIC34 with its Companies House accounts each year. CTY does not prepare it."),
    ));
  }
  // Last year's length changes its turnover limit: uncommon, so in Help (D34, D35).
  nodes.push(lessCommonCases("scope"));
  return nodes;
}

function renderEligibility(): HTMLElement {
  const c = state.company;
  identityPanel = h("div", { id: "identity-panel" }, ...identityContent());
  return h("div", {},
    h("div", { class: "card" },
      labelled("Company registration number", textInput(() => c.registrationNumber, (v) => (c.registrationNumber = v.toUpperCase())), "company.registrationNumber"),
      chBlock(),
      labelled("Company name", textInput(() => c.name, (v) => (c.name = v)), "company.name"),
      identityPanel,
    ),
    h("div", { class: "card", id: "scope-screen" }, ...scopeContent()),
  );
}

function renderCompany(): HTMLElement {
  const c = state.company;
  const dormant = isDormant(state);
  const associated = countInput(() => c.associatedCompanies, (n) => (c.associatedCompanies = n));
  // The register's checks on this step's boxes need the lookup; a return
  // opened here has made none yet, so it is made when the step opens.
  const crn = crnNormalized();
  if (crnWellFormed(crn) && chCheck?.crn !== crn) scheduleChCheck(50);
  return h(
    "div",
    { class: "card" },
    ...(c.legalForm === "guarantee"
      ? [
          labelled(
            "Maximum amount guaranteed by each member (£)",
            moneyInput(
              () => c.guaranteeAmountPerMember ?? 0,
              (v) => (c.guaranteeAmountPerMember = v),
            ),
            "company.guaranteeAmountPerMember",
          ),
          h("p", { class: "muted" }, "The amount each member agreed to contribute if the company is wound up — usually £1."),
        ]
      : []),
    labelled("Unique Taxpayer Reference, or UTR (10 digits)", textInput(() => c.utr, (v) => (c.utr = v)), "company.utr"),
    labelled("Accounting period start", textInput(() => c.periodStart, (v) => { c.periodStart = v; syncPriorYear(); }, "date"), "company.periodStart"),
    chBoxSlot("period-start"),
    labelled("Accounting period end", textInput(() => c.periodEnd, (v) => (c.periodEnd = v), "date"), "company.periodEnd"),
    chBoxSlot("period-end"),
    fieldErrorSlot("company.period"),
    labelled("Other companies controlled by the same people — for example another company you or your fellow shareholders own (0 if none)", associated, "company.associatedCompanies"),
    // A company with no trade or business in the period is not associated
    // (CTA 2010 s18E(4)). Only an owner who counted one needs it (D34).
    liveRegion(() => String(c.associatedCompanies > 0), () => (c.associatedCompanies > 0
      ? [h("p", { class: "muted" }, "Leave out a company that did no business at all in the period, such as a dormant one.")]
      : [])),
    labelled("Average employees during the period", countInput(
      () => c.averageEmployees, (n) => (c.averageEmployees = n)), "company.averageEmployees"),
    liveRegion(microSays, microRefusal),
    // A dormant company's return goes alone (D15): no accounts for the
    // director to approve, and nothing that carries a date or an activity.
    labelled(dormant ? "Director approving the return" : "Director approving the accounts and return",
      textInput(() => c.directorName, (v) => (c.directorName = v)), "company.directorName"),
    chBoxSlot("director"),
    ...(dormant ? [] : [
      // Printed in the accounts and typed into Companies House (D32).
      // Said only where the register lists the company as dormant (D15).
      ...(registerListsDormant() && !cascReturn() && noFiguresEntered(state)
        ? [h("p", { class: "muted" }, DORMANT_APPROVAL_HINT)]
        : []),
      labelled("Date the directors approved the accounts", textInput(
        () => c.accountsApprovedOn ?? "",
        (v) => { if (v.trim() === "") delete c.accountsApprovedOn; else c.accountsApprovedOn = v; },
        "date",
      ), "company.accountsApprovedOn"),
      h("p", { class: "muted" }, ACCOUNTS_APPROVED_HINT),
      labelled("Principal activity of the company (e.g. “software development”)", textInput(() => c.principalActivity, (v) => (c.principalActivity = v)), "company.principalActivity"),
    ]),
    fieldErrorSlot("company"),
  );
}

/** What the approval date is, for an owner whose accounts CTY is about to build (D32). */
const ACCOUNTS_APPROVED_HINT =
  "The day you, as director, sign off these accounts as final.";

const DORMANT_APPROVAL_HINT = "Was the company dormant for the whole period? Leave the approval date empty and go to Review & file.";

/** What the micro-entity refusal says now: its notices are rebuilt when it changes. */
function microSays(): string {
  return standingFindings().find((f) => f.field === MICRO_ENTITY_FIELD)?.message ?? "";
}

/**
 * The micro-entity refusal (s384A, D35), under the employee count, the one
 * limit asked on this step: said the moment this period's figures are over
 * two limits, unless the register shows the company was a micro-entity
 * last year. Nothing is asked about earlier years.
 */
function microRefusal(): Node[] {
  return microEntityTest(state).over ? [fieldErrorSlot(MICRO_ENTITY_FIELD)] : [];
}

/**
 * The same refusal, said at the figure that takes the company over a limit
 * (turnover, the balance sheet), on its own step.
 */
function microNotice(limit: "turnover" | "balanceSheet"): Node[] {
  const micro = microEntityTest(state);
  if (!micro.over || !micro.passed[limit]) return [];
  const standing = standingFindings().find((f) => f.field === MICRO_ENTITY_FIELD);
  return standing ? [h("div", { class: "field-finding refusal" }, standing.message)] : [];
}

const EXPENSE_ROWS: [keyof ReturnInput["expenses"], string][] = [
  ["costOfSales", "Cost of sales / raw materials"],
  ["staffCosts", "Staff costs (wages, employer's National Insurance, pensions, subcontractors)"],
  ["premisesCosts", "Premises costs (rent, rates, utilities, insurance)"],
  ["repairsAndMaintenance", "Repairs and maintenance"],
  ["generalAdmin", "General administrative expenses"],
  ["motorAndTravel", "Motor and travel"],
  ["advertising", "Advertising and promotion"],
  ["legalAndProfessional", "Legal and professional fees"],
  ["bankChargesAndInterest", "Bank charges and interest payable"],
  ["otherExpenses", "Other expenses"],
];

/**
 * The costs within the expenses that HMRC doesn't allow, one figure each
 * (D30 as amended 2026-12-07), CATO's adjustments in the owner's terms plus
 * the car hire and anything else. The car hire's 15% is CTY's working,
 * shown in the computation on review, never on the form.
 */
type DonationKey = "charitable" | "grassrootsBody" | "grassrootsDirect";
const DONATION_KEYS: readonly string[] = ["charitable", "grassrootsBody", "grassrootsDirect"] satisfies DonationKey[];
const NOT_ALLOWABLE_ROWS: [Exclude<keyof NotAllowableExpenses, "other"> | DonationKey | "carHire" | "other", string, string?][] = [
  ["entertaining", "Entertaining clients"],
  ["finesAndPenalties", "Fines and penalties"],
  // The donations are asked here, once, by kind: each kind is relieved its
  // own way after the profits are worked out (D30 as amended 2026-12-08).
  ["charitable", "Donations to charities and Community Amateur Sports Clubs (CASCs) where the company got nothing back"],
  ["grassrootsBody", "Grassroots sport payments through a qualifying sport governing body"],
  ["grassrootsDirect", "Direct grassroots sport payments"],
  ["buildingOrLandFees", "Fees for buying a building or land"],
  ["unpaidPay", "Pay or bonuses still unpaid nine months after the period end"],
  ["carHire", "Lease or hire payments in the whole period for a car over 50g/km of CO2", "The CO2 is on its V5C logbook."],
  ["other", "Anything else in the expenses that HMRC doesn't allow, such as a director's personal costs or improvements to a building"],
];

/**
 * Pay unpaid nine months after the period end is allowed only when paid
 * (CTA 2009 s1288), so the label names this company's date (D14). A return
 * made before then counts what is unpaid when it is made, so the label says
 * that too.
 */
function unpaidPayDate(): string | undefined {
  try {
    return reliefWindowLastDay(state.company.periodEnd).toISOString().slice(0, 10);
  } catch {
    return undefined; // no period end yet, or not one to reckon from
  }
}

/** What each donation's long-period question calls it. */
const DONATION_SPLITS: Record<DonationKey, string> = {
  charitable: "Of the charity donations, the amount paid",
  grassrootsBody: "Of the governing-body payments, the amount paid",
  grassrootsDirect: "Of the direct grassroots payments, the amount paid",
};

/** The folded question that holds the two grassroots sport rows. */
const GRASSROOTS_QUESTION = "Did the company pay towards grassroots sport?";
/** Set once the owner opens the grassroots sport rows; a new or opened return starts without. */
let grassrootsOpened = false;

/** How much of the expenses went on each cost HMRC doesn't allow against tax. */
function renderNotAllowable(): HTMLElement {
  const d = (state.donations ??= { charitable: 0, grassrootsBody: 0, grassrootsDirect: 0 });
  // Few companies pay towards grassroots sport, so its two rows are folded
  // under a question, as other rare questions are, until the owner opens it
  // or one holds a figure (D30 as amended 2026-12-09, D34).
  const grassrootsShown = grassrootsOpened || d.grassrootsBody !== 0 || d.grassrootsDirect !== 0
    || (d.grassrootsBodyInSecondPeriod ?? 0) !== 0 || (d.grassrootsDirectInSecondPeriod ?? 0) !== 0
    // A finding the validator files against a row needs the row to sit beside.
    || validate(state).some((f) => f.field === "donations.grassrootsBody" || f.field === "donations.grassrootsDirect");
  const isGrassroots = (key: string) => key === "grassrootsBody" || key === "grassrootsDirect";
  const row = ([key, label, hint]: (typeof NOT_ALLOWABLE_ROWS)[number]) => {
    const motor = state.expenses.motorAndTravel;
    const donation = DONATION_KEYS.includes(key) ? key as DonationKey : undefined;
    const field = key === "carHire" ? "expenses.motorAndTravel.highEmissionCarHire"
      : donation ? `donations.${donation}` : `expenses.notAllowable.${key}`;
    const control = key === "carHire"
      ? moneyInput(() => motor.highEmissionCarHire ?? 0, (v) => (motor.highEmissionCarHire = v))
      : donation
        ? moneyInput(() => d[donation], (v) => (d[donation] = v))
        : moneyInput(() => state.expenses.notAllowable?.[key as keyof NotAllowableExpenses] ?? 0,
          (v) => ((state.expenses.notAllowable ??= {})[key as keyof NotAllowableExpenses] = v));
    // In a long period, how much was paid in the second return is asked
    // straight under the donation it splits.
    const split = donation === undefined ? [] : secondPeriodSplitRow(() => d[donation], DONATION_SPLITS[donation],
      () => d[`${donation}InSecondPeriod`] ?? 0, (v) => (d[`${donation}InSecondPeriod`] = v), `donations.${donation}InSecondPeriod`);
    const payBy = key === "unpaidPay" ? unpaidPayDate() : undefined;
    return payBy
      ? [`Pay or bonuses still unpaid on ${longDate(payBy)}, or on the day you file if that is sooner (£)`, control, field, hint, split] as const
      : [`${label} (£)`, control, field, hint, split] as const;
  };
  // The rows are built only once the question is open, so a closed one holds nothing to tab into.
  const grassroots = h("details", { class: "rare", ...(grassrootsShown ? { open: "" } : {}) },
    h("summary", {}, GRASSROOTS_QUESTION),
    ...(grassrootsShown ? [columnRows(NOT_ALLOWABLE_ROWS.filter(([key]) => isGrassroots(key)).map(row))] : []));
  grassroots.addEventListener("toggle", () => {
    const open = (grassroots as HTMLDetailsElement).open;
    grassrootsOpened = open;
    if (open && !grassrootsShown) {
      render();
      document.querySelector<HTMLElement>('[data-field-control="donations.grassrootsBody"]')?.focus();
    }
  });
  const card = h("div", { class: "card" },
    h("h2", {}, GOTCHA_CARDS.costs),
    h("p", {},
      ...withGuidance("HMRC doesn't allow some costs in the accounts to reduce the tax.", "costs"),
      " Enter how much of the expenses above went on each. CTY does the sums."),
    // The folded question comes before the catch-all, so "Anything else" ends the list.
    columnRows(NOT_ALLOWABLE_ROWS.filter(([key]) => !isGrassroots(key) && key !== "other").map(row)),
    grassroots,
    columnRows(NOT_ALLOWABLE_ROWS.filter(([key]) => key === "other").map(row)),
  );
  card.append(
    fieldErrorSlot("donations"),
    fieldErrorSlot("expenses.notAllowable"),
    lessCommonCases("costs"),
  );
  return card;
}

/** The register's nature of business is "Dormant Company" (SIC 99999). A hint only: dormancy is confirmed, never derived (D15). */
function registerListsDormant(): boolean {
  return chCheck?.crn === crnNormalized() && (chCheck.profile?.natureOfBusiness ?? []).some((n) => /^dormant company$/i.test(n.trim()));
}

/** An exempt CASC's return (D24): a private company with the CASC box ticked. */
function cascReturn(): boolean {
  return state.eligibility?.legalEntity === "uk-private-company" && state.company.casc === true;
}

function renderIncome(): HTMLElement {
  const casc = cascReturn();
  // The part of each row that HMRC doesn't allow is asked as the list below
  // (D30 as amended 2026-12-07). A save from before the list keeps its
  // column, shown while any of it is non-zero so the owner can see and clear it.
  const legacyColumn = !casc && EXPENSE_ROWS.some(([key]) => (state.expenses[key] as { disallowable: number }).disallowable !== 0);
  const grid = h("div", { class: legacyColumn ? "grid" : "grid two" },
    h("span", { class: "head" }, ""), h("span", { class: "head" }, "Total (£)"),
    ...(legacyColumn ? [h("span", { class: "head" }, "of which HMRC doesn't allow (£)")] : []),
  );
  for (const [key, label] of EXPENSE_ROWS) {
    const entry = state.expenses[key] as { total: number; disallowable: number };
    const fieldKey = `expenses.${key}`;
    const total = moneyInput(() => entry.total, (v) => (entry.total = v));
    const disallowable = moneyInput(() => entry.disallowable, (v) => (entry.disallowable = v));
    wireTouch(total, fieldKey);
    wireTouch(disallowable, fieldKey, `${fieldKey}.disallowable`);
    grid.append(
      h("div", {}, h("span", { class: "row-label" }, label), fieldErrorSlot(fieldKey)),
      total,
      ...(legacyColumn ? [disallowable] : []),
    );
  }
  const depreciation = moneyInput(
    () => state.expenses.depreciationAndDisposalLosses,
    (v) => (state.expenses.depreciationAndDisposalLosses = v),
  );
  wireTouch(depreciation, "expenses.depreciationAndDisposalLosses");
  grid.append(
    h("div", {},
      h("span", { class: "row-label" }, "Depreciation and losses on disposal"),
      fieldErrorSlot("expenses.depreciationAndDisposalLosses")),
    depreciation,
    ...(legacyColumn ? [h("span", { class: "muted" }, "never claimed")] : []),
  );
  // The running total, kept current as each figure is typed.
  const totalCell = h("span", { class: "grid-total", "data-total": "expenses" });
  const disallowableCell = h("span", { class: "grid-total", "data-total": "disallowable" });
  const showTotals = (): void => {
    const rows = EXPENSE_ROWS.map(([key]) => state.expenses[key] as { total: number; disallowable: number });
    const depreciationPence = state.expenses.depreciationAndDisposalLosses;
    // The cost lines the accounts print, each rounded as they round it, added (D38).
    totalCell.textContent = wholeGbp(wholePoundExpenses(state.expenses));
    disallowableCell.textContent = wholeGbp(rows.reduce((sum, r) => sum + r.disallowable, 0) + depreciationPence);
  };
  showTotals();
  grid.addEventListener("input", showTotals);
  grid.addEventListener("change", showTotals);
  grid.append(
    h("div", { class: "row-label grid-total" }, "Total expenses", h("span", { class: "row-hint" }, "The categories above, added")),
    totalCell, ...(legacyColumn ? [disallowableCell] : []));
  return h(
    "div",
    {},
    h("div", { class: "card" },
      h("h2", {}, "Income"),
      // Said only where CTY has a reason to think it: the register lists the
      // company as dormant, or the owner has said so (D15).
      // Once the owner has said it, the line no longer asks.
      ...(casc ? [] : isDormant(state)
        ? [h("p", { class: "muted" }, "You have said the company was dormant, so every figure here stays at zero.")]
        : registerListsDormant()
          ? [h("p", { class: "muted" }, "Was the company dormant for the whole period? Leave everything at zero and go to Review & file.")]
          : []),
      labelled("Turnover (£)", moneyInput(() => state.income.turnover, (v) => (state.income.turnover = v)), "income.turnover"),
      // The refusal on the profit (D35) is about turnover less costs: said here.
      fieldErrorSlot("income"),
      ...(casc ? [] : [liveRegion(microSays, () => microNotice("turnover"))]),
      labelled(casc ? "Other income — subscriptions, grants, donations, interest, rent (£)" : "Bank and other interest received (£)",
        moneyInput(() => state.income.otherIncome, (v) => (state.income.otherIncome = v)), "income.otherIncome"),
    ),
    ...(casc ? [] : [renderPropertyIncome()]),
    h("div", { class: "card" }, h("h2", {}, "Expenses"),
      // Bookkeeping often has the tax as an expense. A club claiming exemption pays none.
      h("p", {}, `For each category, give the total from your accounts.${casc ? "" : " Leave out Corporation Tax."}`),
      grid),
    ...(casc ? [renderCasc()] : [renderNotAllowable()]),
  );
}

/**
 * The exempt CASC's CT600E (D24): the club's income, spending and assets by
 * the page's own lines, and the cases that would make some of it taxable.
 */
function renderCasc(): HTMLElement {
  const casc = (state.casc ??= emptyCasc());
  const money = (label: string, get: () => number, set: (v: number) => void, field: string) =>
    labelled(label, moneyInput(get, (v) => { set(v); }), field);
  const assetsAdded = state.company.periodStart >= CT600E_ASSETS_ADDED_FROM;
  return h("div", { class: "card" },
    h("h2", {}, "The club's exemption"),
    h("p", { class: "muted" },
      "To claim the exemption, HMRC needs the period's income and spending again, sorted into its own lines (form CT600E). " +
        "Take them from the club's accounts. They need not add up to the boxes above."),
    h("h3", {}, "Income"),
    // Parts of one whole, so a column (D33).
    columnRows([
      ["Bar, catering, events, sponsorship and other trading (£)", moneyInput(() => casc.income.trading, (v) => (casc.income.trading = v)), "casc.income.trading"],
      ["Bank interest and other investment income (£)", moneyInput(() => casc.income.investment, (v) => (casc.income.investment = v)), "casc.income.investment"],
      [`Rent and other income from land or buildings — up to ${gbp(CASC_PROPERTY_LIMIT)} a year (£)`, moneyInput(() => casc.income.property, (v) => (casc.income.property = v)), "casc.income.property"],
      ["Gift Aid claimed (£)", moneyInput(() => casc.income.giftAid, (v) => (casc.income.giftAid = v)), "casc.income.giftAid"],
      ["Membership subscriptions, grants, donations and anything else (£)", moneyInput(() => casc.income.otherSources, (v) => (casc.income.otherSources = v)), "casc.income.otherSources"],
    ]),
    h("h3", {}, "Spending"),
    columnRows([
      ["Costs of the bar, catering, events and other trading (£)", moneyInput(() => casc.expenditure.trading, (v) => (casc.expenditure.trading = v)), "casc.expenditure.trading"],
      ["Costs of the land or buildings that earn the rent (£)", moneyInput(() => casc.expenditure.property, (v) => (casc.expenditure.property = v)), "casc.expenditure.property"],
      ["General running and administration costs (£)", moneyInput(() => casc.expenditure.generalAdmin, (v) => (casc.expenditure.generalAdmin = v)), "casc.expenditure.generalAdmin"],
      ["Everything else, including the costs of the sport itself (£)", moneyInput(() => casc.expenditure.other, (v) => (casc.expenditure.other = v)), "casc.expenditure.other"],
    ]),
    h("h3", {}, "Equipment, buildings and other fixed assets"),
    money("Received for any sold this period (£)", () => casc.assets.tangibleDisposals, (v) => (casc.assets.tangibleDisposals = v), "casc.assets.tangibleDisposals"),
    money(assetsAdded ? "Bought or added this period, at their accounts value (£)" : "Held at the end of the period, at their accounts value (£)",
      () => casc.assets.tangibleAddedOrHeld, (v) => (casc.assets.tangibleAddedOrHeld = v), "casc.assets.tangibleAddedOrHeld"),
    // The gate covers the whole exemption, not the fixed assets above it:
    // its own heading, after the figures as on the other cards (D14, D33).
    h("h3", {}, "Before you claim"),
    gate(CASC_SIGNPOST, CASC_EXCLUSIONS,
      checkbox("casc-none", "None of these apply",
        () => casc.confirmedAllExempt === true,
        (v) => { if (v) casc.confirmedAllExempt = true; else delete casc.confirmedAllExempt; },
        "casc.confirmedAllExempt")),
    fieldErrorSlot("casc"),
  );
}

/** Set once the owner opens the property question; a new or opened return starts without. */
let propertyOpened = false;

/** CATO's incidental-property case: exactly two figures and explicit edges. */
function renderPropertyIncome(): HTMLElement {
  const property = (state.property ??= { grossReceipts: 0, expenses: 0 });
  const gross = moneyInput(
    () => property.grossReceipts,
    (v) => (property.grossReceipts = v),
  );
  const expenses = moneyInput(() => property.expenses, (v) => (property.expenses = v));
  // Asked the moment either figure is typed.
  const entered = () => property.grossReceipts !== 0 || property.expenses !== 0;
  // Few companies have property income, so the card is folded under a
  // question, as other rare questions are, until the owner opens it, a
  // figure is there, or the validator has a finding to show beside it (D34).
  const shown = propertyOpened || entered()
    || validate(state).some((f) => f.field === "property" || f.field.startsWith("property."));
  const card = h(
    "details",
    { class: "card rare", ...(shown ? { open: "" } : {}) },
    h("summary", {}, "Did the company have income from UK property, such as rent?"),
    h(
      "p",
      { class: "muted" },
      // The scope line in what CTY can prepare, never as a rule of tax: a
      // property loss is a valid case CTY refuses at the figure (D5).
      "For incidental rent alongside the company's UK trade. CTY can prepare the return when " +
        "gross property income is £5,200 or less and property expenses are no more than that income.",
    ),
    labelled(
      "Gross property income, including rent (£)",
      gross,
      "property.grossReceipts",
    ),
    labelled(
      "Property expenses — excluding interest on property borrowing (£)",
      expenses,
      "property.expenses",
    ),
  );
  card.addEventListener("toggle", () => { propertyOpened = (card as HTMLDetailsElement).open; });
  card.append(liveRegion(() => String(entered()), () => (entered()
    ? [
        gate("CTY can't prepare the return if any of these apply to the property income:", PROPERTY_EXCLUSIONS,
          checkbox("property-none", "None of these apply",
            () => property.confirmedIncidental === true,
            (v) => { if (v) property.confirmedIncidental = true; else delete property.confirmedIncidental; },
            "property.confirmedIncidental")),
      ]
    : [])));
  card.append(fieldErrorSlot("property"));
  return card;
}

/** The last qualifying day for the car allowance, as a user would write it. */
function fyaLastDay(): string {
  return new Date(`${ZERO_EMISSION_CAR_FYA_LAST_DAY}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/**
 * Cars never qualify for the AIA (s38B CAA 2001) and had nowhere correct to
 * go before this card existed. See D6.
 */
function renderCars(): HTMLElement {
  const ca = state.capitalAllowances;
  const tax = (state.taxPath ??= {});
  const zero = moneyInput(() => ca.zeroEmissionCarAdditions ?? 0, (v) => (ca.zeroEmissionCarAdditions = v));
  const other = moneyInput(() => ca.carAdditionsToMainPool ?? 0, (v) => (ca.carAdditionsToMainPool = v));
  const over50 = moneyInput(() => ca.carAdditionsToSpecialPool ?? 0, (v) => (ca.carAdditionsToSpecialPool = v));
  // Only a period running past the allowance's last day can hold a car
  // bought after it (D34); ISO dates compare as text.
  const fyaClause = state.company.periodEnd > ZERO_EMISSION_CAR_FYA_LAST_DAY ? ` bought on or before ${fyaLastDay()}` : "";
  // Money for something sold reveals the car exclusion; a car bought does not (D6).
  const revealed = () => ca.disposalProceeds !== 0 || (ca.specialPoolDisposalProceeds ?? 0) !== 0;
  return h("div", { class: "card" },
    h("h2", {}, "Cars"),
    // Three parts of what was spent on cars, so a column (D33).
    // In a long period, each split sits straight under the car row it splits.
    columnRows([
      [`New electric cars (zero emissions)${fyaClause} (£)`, zero, "capitalAllowances.zeroEmissionCarAdditions", undefined,
        secondPeriodSplitRow(() => ca.zeroEmissionCarAdditions ?? 0, "Of the electric cars, the amount bought",
          () => ca.zeroEmissionCarsInSecondPeriod ?? 0, (v) => (ca.zeroEmissionCarsInSecondPeriod = v),
          "capitalAllowances.zeroEmissionCarsInSecondPeriod")],
      ["Any other car emitting 50g/km of CO2 or less, including a second-hand electric one (£)", other, "capitalAllowances.carAdditionsToMainPool", undefined,
        secondPeriodSplitRow(() => ca.carAdditionsToMainPool ?? 0, "Of the other cars of 50g/km or less, the amount bought",
          () => ca.carAdditionsToMainPoolInSecondPeriod ?? 0, (v) => (ca.carAdditionsToMainPoolInSecondPeriod = v),
          "capitalAllowances.carAdditionsToMainPoolInSecondPeriod")],
      ["Any car emitting more than 50g/km of CO2 (£)", over50, "capitalAllowances.carAdditionsToSpecialPool", "The CO2 is on its V5C logbook.",
        secondPeriodSplitRow(() => ca.carAdditionsToSpecialPool ?? 0, "Of the cars over 50g/km, the amount bought",
          () => ca.carAdditionsToSpecialPoolInSecondPeriod ?? 0, (v) => (ca.carAdditionsToSpecialPoolInSecondPeriod = v),
          "capitalAllowances.carAdditionsToSpecialPoolInSecondPeriod")],
    ]),
    // The one exclusion left is a car sold (D6): asked here, under the
    // cars, whichever sale figure revealed it.
    liveRegion(() => String(revealed()), () => (revealed()
      ? [checkbox("equipment-none", EQUIPMENT_CONFIRMATION,
          () => tax.confirmedNoExclusions === true,
          (v) => { if (v) tax.confirmedNoExclusions = true; else delete tax.confirmedNoExclusions; },
          "taxPath.confirmedNoExclusions")]
      : [])),
    // A double cab pick-up is a car from 1 April 2025 (D6): the Equipment
    // card routes it here; the transition before then is a gotcha (D34).
    lessCommonCases("cars"),
  );
}

function renderAllowances(): HTMLElement {
  // An exempt CASC pays no tax (D24): nothing on this step applies.
  if (cascReturn()) {
    return h("div", { class: "card" },
      h("p", {}, "A CASC claiming exemption pays no Corporation Tax, so there are no allowances, losses or loans to enter. Go on to the balance sheet."));
  }
  const ca = state.capitalAllowances;
  const tax = (state.taxPath ??= {});
  const broughtForward = moneyInput(() => ca.mainPoolBroughtForward, (v) => (ca.mainPoolBroughtForward = v));
  const additions = moneyInput(() => ca.additionsQualifyingForAIA, (v) => (ca.additionsQualifyingForAIA = v));
  const disposals = moneyInput(() => ca.disposalProceeds, (v) => (ca.disposalProceeds = v));
  const specialBroughtForward = moneyInput(() => ca.specialPoolBroughtForward ?? 0, (v) => (ca.specialPoolBroughtForward = v));
  const broughtIn = moneyInput(() => ca.equipmentBroughtIn ?? 0, (v) => (ca.equipmentBroughtIn = v));
  // What follows a figure shows as the figure is typed, each in a part of
  // its own, so the box in use and the next one stay where they are.
  // Cars over 50g/km and things built into a building go to the special
  // rate pool (D6): money for one sold comes out of that pool, so it is
  // asked once the pool exists.
  const specialPoolExists = () => (ca.specialPoolBroughtForward ?? 0) !== 0
    || (ca.carAdditionsToSpecialPool ?? 0) !== 0 || (ca.fixturesInAdditions ?? 0) !== 0
    || (ca.specialPoolDisposalProceeds ?? 0) !== 0;
  const fixturesAsked = () => ca.additionsQualifyingForAIA !== 0 || (ca.fixturesInAdditions ?? 0) !== 0;
  // A first period, by the register, has nothing carried forward (D14); a
  // figure already entered keeps its box so it can be cleared.
  const firstPeriod = periodStartsAtIncorporation(state);
  const showBroughtForward = !firstPeriod || ca.mainPoolBroughtForward !== 0;
  const showSpecialBroughtForward = !firstPeriod || (ca.specialPoolBroughtForward ?? 0) !== 0;
  return h(
    "div",
    {},
    h("div", { class: "card" },
      h("h2", {}, "Equipment"),
      // What decides the box is body text above it (D28, D36), at the
      // size of the labels and card intros around it.
      h("p", { class: "says" },
        ...withGuidance("Computers, tools, machinery, furniture, vans, lorries and motorcycles: things the company bought to keep and use in the business.", "equipment"),
        // The space opens the next sentence's own text, so it is never a lone node.
        ...withGuidance(" Cars, and pick-ups with a back seat, go in the next section.", "cars")),
      // What the AIA does not take (D28): a building, land or a structure.
      // Equipment owned before or brought in has its own figure below, with
      // no AIA. Entertaining-only equipment is a gotcha (D34).
      h("p", { class: "says" },
        "Leave out buildings and land, and work on them such as a car park, fencing or a road."),
      // Fixtures are special-rate expenditure inside the equipment (D6),
      // asked only once there is equipment for them to be part of. A part
      // of one figure is a row set in under it, in the same column (D33,
      // standard 15); the card's other figures stay under their labels.
      // What counts as built in decides the box, so it is body text (D6).
      columnRows([
        ["Equipment bought this period (£)", additions, "capitalAllowances.additionsQualifyingForAIA", undefined,
          [liveRegion(() => String(fixturesAsked()), () => (fixturesAsked()
            ? columnCells("Of that, things built into a building (£)",
                moneyInput(() => ca.fixturesInAdditions ?? 0, (v) => (ca.fixturesInAdditions = v)),
                "capitalAllowances.fixturesInAdditions", undefined, "sub-row",
                "Its electrical system or lighting, cold-water pipes, heating or hot water, air conditioning, lifts, insulation, solar panels or shading.")
            : []))]],
      ]),
      // Long-life assets join the fixtures only past s99's limit, so
      // the line is read only by an owner who spent past it.
      liveRegion(() => longLifeLine(ca.additionsQualifyingForAIA) ?? "", () => {
        const longLife = longLifeLine(ca.additionsQualifyingForAIA);
        return longLife ? [h("p", { class: "muted" }, longLife)] : [];
      }),
      ...secondPeriodSplit(() => ca.additionsQualifyingForAIA, "Of the equipment bought, the amount bought",
        () => ca.additionsInSecondPeriod ?? 0, (v) => (ca.additionsInSecondPeriod = v),
        "capitalAllowances.additionsInSecondPeriod"),
      ...secondPeriodSplit(() => ca.fixturesInAdditions ?? 0, "Of the things built into a building, the amount bought",
        () => ca.fixturesInSecondPeriod ?? 0, (v) => (ca.fixturesInSecondPeriod = v),
        "capitalAllowances.fixturesInSecondPeriod"),
      // Owned before, given, or brought in from a sole trade: the main pool
      // at its value then, with no AIA (CAA 2001 ss13, 14, 218, 265; D28).
      labelled("Things a director or the company owned before the business started using them, such as a van or laptop brought in when it began. Enter the lowest of what they would have sold for then, what the director or company first paid for them and, if the company bought them, what it paid (£)",
        broughtIn, "capitalAllowances.equipmentBroughtIn"),
      // Read only by an owner who has something brought in (D34). Past the
      // first period the figure could be last year's equipment, already in
      // the value carried forward: the check shows with the figure (D28).
      liveRegion(() => String((ca.equipmentBroughtIn ?? 0) !== 0), () => ((ca.equipmentBroughtIn ?? 0) !== 0
        ? [h("p", { class: "muted" },
            "Cars brought in go in the next section."),
          ...(showBroughtForward
            ? [h("p", { class: "muted" }, "Leave out equipment from earlier periods: it is in the value carried forward below.")]
            : [])]
        : [])),
      ...secondPeriodSplit(() => ca.equipmentBroughtIn ?? 0, "Of the things brought in, the amount brought into use",
        () => ca.equipmentBroughtInSecondPeriod ?? 0, (v) => (ca.equipmentBroughtInSecondPeriod = v),
        "capitalAllowances.equipmentBroughtInSecondPeriod"),
      labelled("Money received for equipment sold or scrapped this period, including a car of 50g/km or less (£)", disposals, "capitalAllowances.disposalProceeds"),
      ...secondPeriodSplit(() => ca.disposalProceeds, "Of the money for equipment sold, the amount received",
        () => ca.disposalsInSecondPeriod ?? 0, (v) => (ca.disposalsInSecondPeriod = v),
        "capitalAllowances.disposalsInSecondPeriod"),
      ...(showBroughtForward
        ? [
            labelled("Equipment value carried forward from last year's tax computation — 0 if none (£)", broughtForward, "capitalAllowances.mainPoolBroughtForward"),
            // The pool's name as a computation prints it, CTY's or anyone's, quoted.
            h("p", { class: "muted" }, "On last year's tax computation, look for the “main pool” value carried forward."),
          ]
        : []),
      ...(showSpecialBroughtForward
        ? [
            labelled("Cars over 50g/km and things built into a building: value carried forward from last year's tax computation — 0 if none (£)", specialBroughtForward, "capitalAllowances.specialPoolBroughtForward"),
            h("p", { class: "muted" }, "On last year's tax computation, look for the “special rate pool” value carried forward."),
          ]
        : []),
      liveRegion(() => String(specialPoolExists()), () => (specialPoolExists()
        ? [labelled("Money received for cars over 50g/km or things built into a building, sold or scrapped this period (£)",
            moneyInput(() => ca.specialPoolDisposalProceeds ?? 0, (v) => (ca.specialPoolDisposalProceeds = v)),
            "capitalAllowances.specialPoolDisposalProceeds")]
        : [])),
      ...secondPeriodSplit(() => ca.specialPoolDisposalProceeds ?? 0, "Of the money for cars over 50g/km or things built into a building sold, the amount received",
        () => ca.specialPoolDisposalsInSecondPeriod ?? 0, (v) => (ca.specialPoolDisposalsInSecondPeriod = v),
        "capitalAllowances.specialPoolDisposalsInSecondPeriod"),
      fieldErrorSlot("capitalAllowances"),
      lessCommonCases("equipment"),
    ),
    renderCars(),
    // The loss follows the equipment figures above it.
    liveRegion(lossSays, () => { const losses = renderLosses(); return losses === "" ? [] : [losses]; }),
    renderParticipatorLoans(),
    renderAvoidanceSchemes(),
    liveRegion(() => taxWorkingHere().map((e) => e.textContent).join(), taxWorkingHere),
  );
}

/**
 * The line asking for long-life equipment (CAA 2001 s91) with the things
 * built into a building, once the equipment bought passes s99's limit:
 * £100,000 a year, reduced by days for a shorter return (s99(3), D27). A
 * long period's second return has its own, smaller limit.
 */
function longLifeLine(spent: number): string | undefined {
  const full = FIGURES.longLifeDeMinimis;
  const whole = (pence: number) => `£${Math.floor(pence / 100).toLocaleString("en-GB")}`;
  const tail = "on equipment expected to last 25 years or more, include that here too.";
  const { periodStart: start, periodEnd: end } = state.company;
  const dated = /^\d{4}-\d{2}-\d{2}$/;
  if (!dated.test(start) || !dated.test(end) || end < start) {
    return spent > full ? `If the company spent more than ${whole(full)} this period ${tail}` : undefined;
  }
  if (stateIsLong()) {
    const { ap2 } = splitFirstPeriod(start, end);
    const second = Math.floor(full * yearFraction(ap2.start, ap2.end));
    if (spent <= second) return undefined;
    return `If the company spent more than ${whole(full)} before ${longDate(ap2.start)}, or more than ${whole(second)} from then, ${tail}`;
  }
  const limit = Math.floor(full * yearFraction(start, end));
  return spent > limit ? `If the company spent more than ${whole(limit)} this period ${tail}` : undefined;
}

/**
 * A checkbox with a label, re-rendering the step on change. Given a field
 * key it also carries its own findings slot, the way labelled() does.
 */
function checkbox(
  id: string,
  label: string,
  get: () => boolean,
  set: (v: boolean) => void,
  fieldKey?: string,
): HTMLElement {
  const box = h("input", { type: "checkbox", id }) as HTMLInputElement;
  box.checked = get();
  box.addEventListener("change", () => { set(box.checked); render(); });
  const row = h("div", { class: "confirm" }, box, h("label", { for: id }, label));
  if (!fieldKey) return row;
  wireTouch(box, fieldKey);
  return h("div", {}, row, fieldErrorSlot(fieldKey));
}

/**
 * Losses: brought forward, plus the two claims for a loss arising THIS
 * period — set against this period's other income (s37(3)(a)) and carried
 * back to the previous period (s37(3)(b)). Both only appear once the
 * figures actually show a loss; there is nothing to claim otherwise.
 */
function lossSays(): string {
  try {
    const c = stateIsLong() ? computeLongPeriod(state).combined : compute(state);
    return `${c.tradingLossArising}/${c.nonTradingProfits}`;
  } catch {
    return "";
  }
}

function renderLosses(): HTMLElement | "" {
  // A first period, by the register, has no earlier losses (D14).
  const showBroughtForward = !periodStartsAtIncorporation(state) || state.losses.broughtForward !== 0;
  const card = h("div", { class: "card" },
    h("h2", {}, "Losses"),
    ...(showBroughtForward
      ? [
          labelled("Trading losses carried forward on last year's tax computation — 0 if none (£)",
            moneyInput(() => state.losses.broughtForward, (v) => (state.losses.broughtForward = v)),
            "losses.broughtForward"),
        ]
      : []),
  );

  let loss = 0;
  let computed = false;
  try {
    loss = (stateIsLong() ? computeLongPeriod(state).combined : compute(state)).tradingLossArising;
    computed = true;
  } catch {
    /* dates not valid yet — say so rather than asserting a profit */
  }
  const claiming = !!state.losses.claimAgainstSamePeriod || !!state.losses.carryBack;
  if ((loss === 0 || !Number.isFinite(loss)) && !claiming) {
    return showBroughtForward ? card : "";
  }

  card.append(
    h("h2", {}, "Using this period's loss"),
    h("p", { class: "muted" },
      `These figures show a trading loss of ${gbp(loss)}. Unclaimed, it carries forward ` +
        "automatically against future profits. You can instead use it now:"),
  );
  // Only worth offering when there is non-trading profit for the loss to use;
  // an existing claim stays visible so it can be removed.
  let nonTradingProfits = 0;
  try {
    nonTradingProfits = (stateIsLong() ? computeLongPeriod(state).combined : compute(state)).nonTradingProfits;
  } catch {
    /* dates not valid yet */
  }
  if (nonTradingProfits > 0 || claiming) {
    card.append(checkbox("loss-same-period",
      "Set it against this period's other income, such as bank interest",
      () => !!state.losses.claimAgainstSamePeriod || !!state.losses.carryBack,
      (v) => {
        state.losses.claimAgainstSamePeriod = v;
        // The Act requires the same-period claim before any carry-back.
        if (!v) delete state.losses.carryBack;
      },
      "losses.claimAgainstSamePeriod"));
  }

  const cb = state.losses.carryBack;
  if (stateIsLong() && !cb) {
    card.append(h("p", { class: "muted" },
      "A first period longer than 12 months has no earlier period to carry a loss back to."));
  } else {
    card.append(checkbox("loss-carry-back",
      "Carry what's left back against last year's profits (a repayment)",
      () => !!cb,
      (v) => {
        if (v) {
          state.losses.claimAgainstSamePeriod = true;
          state.losses.carryBack = {
            priorPeriodStart: "",
            priorPeriodEnd: previousDayOf(state.company.periodStart),
            priorTaxableProfits: 0,
          };
        } else {
          delete state.losses.carryBack;
        }
      },
      "losses.carryBack"));
  }

  if (cb) {
    card.append(
      h("p", { class: "muted" }, "From last year's Corporation Tax return."),
      labelled("Start of last year",
        textInput(() => cb.priorPeriodStart, (v) => (cb.priorPeriodStart = v), "date"),
        "losses.carryBack.start"),
      labelled("End of last year",
        textInput(() => cb.priorPeriodEnd, (v) => (cb.priorPeriodEnd = v), "date"),
        "losses.carryBack.end"),
      labelled("Its profits chargeable to corporation tax — box 315 of that return (£)",
        moneyInput(() => cb.priorTaxableProfits, (v) => (cb.priorTaxableProfits = v)),
        "losses.carryBack.profits"),
    );
    card.append(h("p", { class: "muted" },
      "A carry-back normally produces a repayment. Review & file asks where HMRC should pay it."));
  }
  card.append(fieldErrorSlot("losses.carryBack"));
  return card;
}

/**
 * Boxes 920–940, asked on Review & file beside the tax (D14). A loss
 * carried back makes a repayment, so with a carry-back the card is open;
 * otherwise a repayment comes only from tax already paid that CTY cannot
 * see, and the card stays folded for the owner who paid more. Details
 * already given keep it open. What is below it on Review follows what is
 * typed here (renderReviewBelow); the card itself is not redrawn for it.
 */
let repaymentDisclosureOpen = false;
/** The bank box last typed in. While the owner is still in it, the documents below wait. */
let bankBoxTyped: HTMLElement | null = null;

function renderRepayment(): HTMLElement | string {
  if (cascReturn() || state.hmrcFiling || refusedEntity() !== undefined) return "";
  const rep = state.repayment;
  const carryBack = !!state.losses.carryBack;
  const box = checkbox("repay-bank", "Pay any repayment into the company's bank account",
    () => !!rep,
    (v) => {
      if (v) state.repayment ??= { bankName: "", sortCode: "", accountNumber: "", accountName: "" };
      else delete state.repayment;
      // Unticked, the box folds away with the card still open under the hand.
      repaymentDisclosureOpen = !v;
    },
    "repayment");
  let card: HTMLElement;
  if (carryBack || rep) {
    card = h("div", { class: "card" },
      h("h2", {}, carryBack ? "Where HMRC should pay the repayment" : "Where HMRC should pay any repayment"),
      ...(carryBack ? [h("p", { class: "muted" }, "Carrying the loss back means HMRC repays tax it charged for last year.")] : []),
      box);
  } else {
    card = h("details", { class: "card rare", ...(repaymentDisclosureOpen ? { open: "" } : {}) },
      h("summary", {}, "Has the company paid HMRC more Corporation Tax than this return shows?"),
      box);
    card.addEventListener("toggle", () => { repaymentDisclosureOpen = (card as HTMLDetailsElement).open; });
  }
  if (rep) {
    const bankBox = (key: keyof typeof rep): HTMLInputElement => {
      const input = textInput(() => rep[key], (v) => (rep[key] = v));
      input.addEventListener("input", () => { bankBoxTyped = input; });
      return input;
    };
    card.append(
      labelled("Bank or building society name", bankBox("bankName"), "repayment.bankName"),
      labelled("Sort code (6 digits)", shortInput(bankBox("sortCode")), "repayment.sortCode"),
      labelled("Account number (8 digits)", shortInput(bankBox("accountNumber")), "repayment.accountNumber"),
      labelled("Name on the account", bankBox("accountName"), "repayment.accountName"),
    );
  }
  card.append(fieldErrorSlot("repayment"));
  return card;
}

/** The period end as the owner writes it, or a description while it isn't a date yet. */
/** The loans card's box for money lent before this period, as labelled. */
const EARLIER_LOANS = "Loans from earlier periods still outstanding at the end of this one";

function periodEndText(): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(state.company.periodEnd) ? longDate(state.company.periodEnd) : "the period end date";
}

/** The day before an ISO date, or "" if it isn't a usable date. */
function previousDayOf(iso: string): string {
  const t = Date.parse(`${iso}T00:00:00Z`);
  return Number.isFinite(t) ? new Date(t - 86_400_000).toISOString().slice(0, 10) : "";
}

/**
 * CT600A — loans to participators. Off by default: the section only exists
 * once the user says the company lent a director or shareholder money.
 */
function renderParticipatorLoans(): HTMLElement {
  const on = state.participatorLoans !== undefined;
  const card = h("div", { class: "card" },
    h("h2", {}, "Loans to directors and shareholders"),
    h("p", {}, "Including an overdrawn director's loan account, if the director owns shares."),
    // Trustees and loan creditors (CTA 2010 ss448, 453, 454(2)(b)) and
    // s456's small loan to a working shareholder are gotchas (D31, D34).
    checkbox("has-participator-loans",
      "A shareholder, or a relative or business partner of one, owed the company money at the end of the period",
      () => on,
      (v) => {
        if (v) state.participatorLoans = { loans: [], repayments: [] };
        else delete state.participatorLoans;
      },
      "participatorLoans"),
  );
  // The card ends with its less common cases, open or not (D34).
  const closing = lessCommonCases("loans");
  const pl = state.participatorLoans;
  if (!pl) { card.append(closing); return card; }

  // A long period's loans are refused at the tick, by the validator, so
  // the card asks nothing more.
  if (stateIsLong()) {
    card.append(closing);
    return card;
  }

  card.append(
    gate(LOAN_SIGNPOST, LOAN_EXCLUSIONS,
      checkbox("loans-no-part3", "None of these apply",
        () => pl.confirmedNoPart3Claim === true,
        (v) => { if (v) pl.confirmedNoPart3Claim = true; else delete pl.confirmedNoPart3Claim; },
        "participatorLoans.confirmedNoPart3Claim")),
    checkbox("loans-repaid-before-end",
      "Some loans made during the period were repaid, released or written off before the period ended",
      () => !!pl.repaidBeforePeriodEnd,
      (v) => (pl.repaidBeforePeriodEnd = v),
      "participatorLoans.repaidBeforePeriodEnd"),
    // Box A5 is a yes or no with nothing more to enter; what the owner does
    // next is leave those loans out of the rows.
    ...(pl.repaidBeforePeriodEnd
      ? [h("p", { class: "muted" }, "Exclude from the rows below any loans repaid, released or written off in full before the period ended.")]
      : []),
    h("h2", {}, "Loans outstanding at the end of the period"),
    // What decides which loans go in the rows is body text above them.
    h("p", {},
      "One row per person, for money lent during this period. " +
        `Money lent in an earlier period goes in “${EARLIER_LOANS}”.`),
  );

  pl.loans.forEach((loan, i) => {
    const row = `participatorLoans.loans[${i}]`;
    const nameInput = textInput(() => loan.name, (v) => (loan.name = v));
    const amountInput = moneyInput(() => loan.amount, (v) => (loan.amount = v));
    for (const c of [nameInput, amountInput]) wireTouch(c, row, loan);
    const remove = h("button", { class: "secondary" }, "Remove");
    remove.addEventListener("click", () => { pl.loans.splice(i, 1); render(); });
    // The date is this company's period end (D14); the figure is read off
    // the loan account, never worked out by the owner.
    card.append(h("div", { class: "walk-row boxes-aligned" },
      h("label", {}, "Name", nameInput),
      h("label", {}, `Amount they still owed the company on ${periodEndText()}, as shown in their loan account (£)`, amountInput),
      remove), fieldErrorSlot(row));
  });
  const addLoan = h("button", { class: "secondary" }, "Add a loan");
  addLoan.addEventListener("click", () => { pl.loans.push({ name: "", amount: 0 }); render(); });
  card.append(addLoan);

  card.append(
    labelled(`${EARLIER_LOANS} (£)`,
      moneyInput(() => pl.outstandingFromEarlierPeriods ?? 0, (v) => (pl.outstandingFromEarlierPeriods = v)),
      "participatorLoans.earlier"),
    h("h2", {}, "Repaid since the period ended"),
    h("p", { class: "muted" },
      // Which of them cancel tax in this return is CTY's working, from each
      // one's date, shown in the computation at review (D34).
      "Repayments, releases or write-offs made after the period end."),
  );
  pl.repayments.forEach((r, i) => {
    const row = `participatorLoans.repayments[${i}]`;
    const nameInput = textInput(() => r.name, (v) => (r.name = v));
    const amountInput = moneyInput(() => r.amount, (v) => (r.amount = v));
    const dateInput = textInput(() => r.date, (v) => (r.date = v), "date");
    for (const c of [nameInput, amountInput, dateInput]) wireTouch(c, row, r);
    const kind = h("select", {}) as HTMLSelectElement;
    kind.append(
      h("option", { value: "repaid" }, "Repaid"),
      h("option", { value: "written-off" }, "Released or written off"),
    );
    kind.value = r.releasedOrWrittenOff ? "written-off" : "repaid";
    kind.setAttribute("data-field-control", "participatorLoans.repayments[].releasedOrWrittenOff");
    kind.addEventListener("change", () => {
      r.releasedOrWrittenOff = kind.value === "written-off";
      touched.add(`${row}.releasedOrWrittenOff`);
      refreshFindings();
    });
    const remove = h("button", { class: "secondary" }, "Remove");
    remove.addEventListener("click", () => { pl.repayments.splice(i, 1); render(); });
    card.append(h("div", { class: "walk-row" },
      h("label", {}, "Name", nameInput),
      h("label", {}, "Amount (£)", amountInput),
      h("label", {}, "Date", dateInput),
      h("label", {}, "What happened", kind),
      remove), fieldErrorSlot(row), fieldErrorSlot(`${row}.releasedOrWrittenOff`));
  });
  const addRepayment = h("button", { class: "secondary" }, "Add a repayment");
  addRepayment.addEventListener("click", () => {
    pl.repayments.push({ name: pl.loans[0]?.name ?? "", amount: 0, date: "" });
    render();
  });
  card.append(addRepayment, fieldErrorSlot("participatorLoans"), closing);
  return card;
}

/**
 * CT600J — disclosure of tax avoidance scheme/promoter references. Off by
 * default and intentionally advisory: whether an arrangement is reportable
 * is a legal/tax question that cannot be derived from the return figures.
 */
let avoidanceDisclosureOpen = false;

function renderAvoidanceSchemes(): HTMLElement {
  const on = state.avoidanceSchemes !== undefined;
  // Rare enough to stay folded away (2.9): the owners it concerns were sent
  // a number to put on the return and look for exactly that.
  const card = h("details", { class: "card rare", ...(on || avoidanceDisclosureOpen ? { open: "" } : {}) },
    h("summary", {}, "Have you been given a scheme reference number to put on the return?"),
    h("p", { class: "muted" },
      "An eight-digit Scheme Reference Number (SRN) or Promoter Reference Number (PRN), " +
        "sent by HMRC or a scheme's promoter for a tax avoidance arrangement."),
    checkbox("has-avoidance-schemes",
      "The company has an SRN or PRN to report",
      () => on,
      (v) => {
        if (v) {
          state.avoidanceSchemes = [{ referenceNumber: "", accountingPeriodEnd: "" }];
        } else {
          delete state.avoidanceSchemes;
        }
      },
      "avoidanceSchemes"),
  );
  card.addEventListener("toggle", () => { avoidanceDisclosureOpen = (card as HTMLDetailsElement).open; });
  const schemes = state.avoidanceSchemes;
  if (!schemes) return card;

  card.append(
    h("p", { class: "muted" },
      "Add one row for each reference. For the date, enter the last day of the earliest " +
        "accounting period in which you currently expect an advantage from that " +
        "arrangement to arise. HMRC allows up to 10 rows on CT600J; report any excess " +
        "scheme references separately on form AAG4."),
  );
  schemes.forEach((scheme, index) => {
    const refKey = `avoidanceSchemes.${index}.referenceNumber`;
    const dateKey = `avoidanceSchemes.${index}.accountingPeriodEnd`;
    const refInput = shortInput(textInput(
      () => scheme.referenceNumber,
      (v) => (scheme.referenceNumber = v),
    ));
    refInput.inputMode = "numeric";
    refInput.maxLength = 8;
    const dateInput = textInput(
      () => scheme.accountingPeriodEnd,
      (v) => (scheme.accountingPeriodEnd = v),
      "date",
    );
    wireTouch(refInput, refKey);
    wireTouch(dateInput, dateKey);
    const remove = h("button", { class: "secondary" }, "Remove");
    remove.addEventListener("click", () => {
      schemes.splice(index, 1);
      touched.add("avoidanceSchemes");
      render();
    });
    card.append(
      h("div", { class: "walk-row" },
        h("div", {}, h("label", {}, "Eight-digit SRN or PRN", refInput), fieldErrorSlot(refKey)),
        h("div", {}, h("label", {}, "Earliest advantage accounting-period end", dateInput), fieldErrorSlot(dateKey)),
        remove,
      ),
    );
  });

  const add = h(
    "button",
    schemes.length >= 10 ? { class: "secondary", disabled: "" } : { class: "secondary" },
    schemes.length >= 10 ? "Maximum 10 references" : "Add another reference",
  );
  add.addEventListener("click", () => {
    if (schemes.length >= 10) return;
    schemes.push({ referenceNumber: "", accountingPeriodEnd: "" });
    render();
  });
  card.append(add, fieldErrorSlot("avoidanceSchemes"));
  return card;
}

/**
 * The balance sheet's rows: field, label, the short name for a note listing
 * several rows, and, where owners commonly don't know which row a thing goes
 * in, a body-text line saying so (D34).
 */
const BS_ROWS: [keyof ReturnInput["balanceSheet"]["current"], string, string, string?][] = [
  ["calledUpShareCapitalNotPaid", "Money shareholders still owe for their shares (called-up share capital not paid)", SHEET_NAMES.calledUpShareCapitalNotPaid],
  ["fixedAssets", "Things the company keeps and uses (fixed assets)", SHEET_NAMES.fixedAssets],
  ["stocks", "Stock", SHEET_NAMES.stocks],
  ["debtors", "Money owed to the company (debtors)", SHEET_NAMES.debtors,
    "Include money a director owes the company (an overdrawn director's loan account)."],
  ["cashAtBankAndInHand", "Cash at bank and in hand", SHEET_NAMES.cashAtBankAndInHand],
  ["creditorsDueWithinOneYear", "Money the company owes, due within one year (creditors)", SHEET_NAMES.creditorsDueWithinOneYear,
    "Include money a director has lent the company. Exclude this period's Corporation Tax."],
  ["creditorsDueAfterOneYear", "Money the company owes, due after one year (creditors)", SHEET_NAMES.creditorsDueAfterOneYear],
  ["calledUpShareCapital", "Called-up share capital", SHEET_NAMES.calledUpShareCapital],
];

/** The row CTY fills in, under what the owner says is owed within a year. */
const TAX_ROW = "This period's Corporation Tax";
/** The same creditors row's line for a return filed, or sent, before CTY added the tax. */
const CREDITORS_WITH_TAX = "Include the Corporation Tax the company owes at the period end, and money a director has lent the company.";
/** And where there is no tax to exclude: an exempt club, or a filed return with the tax on its own row. */
const CREDITORS_NO_TAX = "Include money a director has lent the company.";

/** A balance sheet row named as its label reads, in quotes. */
function bsRowNamed(key: keyof ReturnInput["balanceSheet"]["current"]): string {
  return `“${BS_ROWS.find(([k]) => k === key)![1]}”`;
}

function renderBalanceSheet(): HTMLElement {
  const isCic = (state.company.status ?? "ordinary") === "cic";
  const isGuarantee = state.company.legalForm === "guarantee";
  const hasPrior = state.balanceSheet.prior !== undefined;
  const grid = h("div", { class: "grid" },
    h("span", { class: "head" }, ""), h("span", { class: "head" }, balanceSheetColumn(state.company, "current")),
    h("span", { class: "head" }, hasPrior ? balanceSheetColumn(state.company, "prior") : ""),
  );
  // A club (D24) pays no dividends and has no unpaid shares: those two are
  // shown only while a figure is there to clear.
  const casc = cascReturn();
  const unpaidHeld = (state.balanceSheet.current.calledUpShareCapitalNotPaid ?? 0) !== 0
    || (state.balanceSheet.prior?.calledUpShareCapitalNotPaid ?? 0) !== 0;
  const rows = state.company.legalForm === "guarantee"
    ? BS_ROWS.filter(([key]) => key !== "calledUpShareCapitalNotPaid" && key !== "calledUpShareCapital")
    : casc && !unpaidHeld
      ? BS_ROWS.filter(([key]) => key !== "calledUpShareCapitalNotPaid")
      : BS_ROWS;
  // An exempt club has no tax to add; a return filed before CTY added it holds the total alone.
  const taxAdded = state.balanceSheet.otherCreditorsWithinOneYear !== undefined;
  const taxRow = taxAdded && !casc;
  // A filed return's boxes can't be typed in, so its lines say what is in them.
  const filed = state.hmrcFiling !== undefined;
  for (const [key, label, , rowSays] of rows) {
    const owedSoon = key === "creditorsDueWithinOneYear";
    const line = !owedSoon || (taxRow && !filed) ? rowSays : casc || taxRow ? CREDITORS_NO_TAX : CREDITORS_WITH_TAX;
    const says = filed ? line?.replace(/^Include /, "Includes ") : line;
    const cur = owedSoon
      ? moneyInput(typedCreditors, setTypedCreditors)
      : moneyInput(() => state.balanceSheet.current[key] ?? 0, (v) => (state.balanceSheet.current[key] = v));
    wireTouch(cur, `balanceSheet.current.${key}`);
    const prior = hasPrior
      ? moneyInput(() => state.balanceSheet.prior![key] ?? 0, (v) => (state.balanceSheet.prior![key] = v))
      : h("span", {});
    if (hasPrior) wireTouch(prior, `balanceSheet.prior.${key}`);
    grid.append(h("div", {}, h("span", { class: "row-label" }, label), ...(says ? [h("span", { class: "row-says" }, says)] : [])), cur, prior);
    // Each cell's own messages sit under its row.
    grid.append(h("div", { class: "row-findings" },
      fieldErrorSlot(`balanceSheet.current.${key}`),
      ...(hasPrior ? [fieldErrorSlot(`balanceSheet.prior.${key}`)] : [])));
    if (owedSoon && taxRow) {
      // Where the figure comes from, while that step has something to show.
      const hint = taxWorkingHere().length === 0 ? [] : [h("span", { class: "row-hint" }, taxStops().length > 0
        ? `This may change. “${STEPS[3]}” says what to put right first.`
        : `The total at the end of “${STEPS[3]}”`)];
      grid.append(
        h("div", {}, h("span", { class: "row-label" }, TAX_ROW), ...hint),
        h("span", { class: "derived", id: "derived-tax" }, sheetMoney(taxInCreditors())), h("span", {}));
    }
  }
  // The closing reserve is derived (opening + profit after tax − distributions),
  // shown, never typed; a prior-year reserve is typed from last year's accounts.
  const priorReserve = hasPrior
    ? moneyInput(() => state.balanceSheet.prior!.profitAndLossReserve, (v) => (state.balanceSheet.prior!.profitAndLossReserve = v))
    : h("span", {});
  if (hasPrior) wireTouch(priorReserve, "balanceSheet.prior.profitAndLossReserve");
  const reserveLabel = isGuarantee ? "Members’ funds / profit and loss reserve" : "Profit and loss reserve";
  grid.append(
    h("span", { class: "row-label" }, reserveLabel),
    h("span", { class: "derived", id: "derived-reserve" }, sheetMoney(state.balanceSheet.current.profitAndLossReserve)),
    priorReserve,
    h("div", { class: "row-findings" }, h("p", { class: "muted", id: "derived-reserve-why" }, ...noteLines(reserveWhyLines))),
    h("div", { class: "row-findings" }, ...(hasPrior ? [fieldErrorSlot("balanceSheet.prior.profitAndLossReserve")] : [])),
  );
  // Both sides and the gap between them, for each year, as the owner types.
  const sideLabels = { netAssets: "Net assets", capitalAndReserves: isGuarantee ? "Members’ funds" : "Capital and reserves", diff: "Difference" };
  // Each side lists the rows shown above that feed it, by short name (D34's
  // full labels made these three unreadable: Toby, 30 December 2026).
  const named = (...keys: (typeof rows)[number][0][]): string[] => [...new Set(rows.filter(([k]) => keys.includes(k)).map(([, , short]) => short))];
  const reserveName = SHEET_NAMES.profitAndLossReserve;
  const sideNotes = {
    netAssets: addSubtract(
      named("calledUpShareCapitalNotPaid", "fixedAssets", "stocks", "debtors", "cashAtBankAndInHand"),
      [...named("creditorsDueWithinOneYear", "creditorsDueAfterOneYear"), ...(taxRow ? [TAX_ROW.replace("This", "this")] : [])]),
    capitalAndReserves: isGuarantee ? [`The ${reserveName}`] : addSubtract([...named("calledUpShareCapital"), reserveName], []),
    diff: [`Net assets minus ${isGuarantee ? "members’ funds" : "capital and reserves"}. £0 when the sheet balances.`],
  };
  for (const side of SHEET_SIDES) {
    const cls = side === "netAssets" ? " sides-start" : "";
    grid.append(
      h("div", { class: `row-label side${cls}` }, sideLabels[side], h("span", { class: "row-hint" }, ...noteLines(sideNotes[side]))),
      h("span", { class: `derived${cls}`, id: `sheet-current-${side}` }, ""),
      hasPrior ? h("span", { class: `derived${cls}`, id: `sheet-prior-${side}` }, "") : h("span", {}),
    );
  }
  // A sheet that does not balance is said where its difference is shown.
  grid.append(h("div", { class: "row-findings" }, fieldErrorSlot("balanceSheet")));
  // Whether there is a prior-year column is a fact the register settles when
  // it can (D14); it is asked when the register could not, and shown again,
  // refused, while the stored column disagrees with it.
  const toggle = registerPriorYear(state) !== undefined && !priorYearContradictsRegister(state)
    ? h("span", {})
    : checkbox("has-prior-year", PRIOR_YEAR_LABEL,
        () => hasPrior,
        (v) => {
          if (v) state.balanceSheet.prior ??= emptyPriorColumn();
          else delete state.balanceSheet.prior;
        },
        "balanceSheet.prior");
  const dividendInput = moneyInput(() => state.dividendsPaid ?? 0, (v) => (state.dividendsPaid = v));
  const distributions = isCic && isGuarantee
    ? h("p", { class: "muted" }, "A CIC limited by guarantee cannot pay owner distributions, so this amount is fixed at £0.")
    : casc && (state.dividendsPaid ?? 0) === 0
    ? h("span", {})
    : labelled(
    isGuarantee
      ? "Distributions paid to members in the period (£)"
      : "Dividends paid to shareholders in the period (£)",
    dividendInput,
    "dividendsPaid",
  );
  const capAsked = () => (state.dividendsPaid ?? 0) > 0 || state.company.cic?.dividendsSubjectToCap === Infinity;
  const cicCappedDividends = isCic && !isGuarantee
    ? liveRegion(() => String(capAsked()), () => (capAsked()
      ? [labelled(
          "Of those dividends, amount subject to the CIC 35% cap (£)",
          moneyInput(
            () => state.company.cic?.dividendsSubjectToCap ?? 0,
            (v) => { state.company.cic!.dividendsSubjectToCap = v; },
          ),
          "company.cic.dividendsSubjectToCap",
        )]
      : []))
    : h("span", {});
  const distributionGuidance = isCic && !isGuarantee
    ? h("p", { class: "muted" },
        "Enter only the portion paid to shareholders for which the CIC dividend cap applies. Dividends to a CIC or charity, or another qualifying asset-locked body specified in the articles or approved by the Regulator, can be exempt. CTY checks the entered capped portion against 35% of distributable profits; it does not decide whether a recipient is exempt.")
    : isGuarantee && !isCic
    ? h("p", { class: "muted" },
        "Most guarantee companies retain their profits. Enter a distribution only if the " +
          "company’s articles permit payments to members; otherwise leave this at zero.")
    : h("span", {});
  const residential = checkbox(
    "owns-residential-property",
    "The company owns residential property (a house or flat), whether or not it is let",
    () => !!state.balanceSheet.ownsResidentialProperty,
    (v) => (state.balanceSheet.ownsResidentialProperty = v),
    "balanceSheet.ownsResidentialProperty",
  );
  const sheet = h("div", { class: "card" }, h("h2", {}, "Balance sheet"),
    grid, liveRegion(microSays, () => microNotice("balanceSheet")), h("div", {}, toggle),
    ...(taxRow ? [lessCommonCases("balanceSheet")] : []));
  syncSheetSides(sheet);
  // Figures under their labels and a tick, so a card of their own: the
  // sheet's card keeps to its column (D33). A club with no dividend to
  // clear is asked only about property.
  const paidOutShown = !(casc && (state.dividendsPaid ?? 0) === 0);
  const paidOutHeading = !paidOutShown ? "Property" : isGuarantee ? "Distributions and property" : "Dividends and property";
  const paidOut = h("div", { class: "card" }, h("h2", {}, paidOutHeading),
    distributions, cicCappedDividends, distributionGuidance, residential);
  return h("div", {}, sheet, paidOut);
}

// ---------- review & submit ----------

function gbp(pence: number): string {
  if (!Number.isFinite(pence)) return sheetMoney(pence);
  const amount = "£" + (Math.abs(pence) / 100).toLocaleString("en-GB", { minimumFractionDigits: 2 });
  return pence < 0 ? "−" + amount : amount;
}

function wholeGbp(pence: number): string {
  if (!Number.isFinite(pence)) return sheetMoney(pence);
  return (pence < 0 ? "−" : "") + "£" + Math.abs(Math.round(pence / 100)).toLocaleString("en-GB");
}

/** A box whose value is a code reads as what the code means. */
function compRow(label: string, pence: number, cls = ""): HTMLElement {
  return h("tr", { class: cls }, h("td", {}, label), h("td", { class: "num" }, gbp(pence)));
}

const TAX_WORKING = "How the tax is worked out";

/** One return's working, from its profit to its tax. */
function compTable(comp: Computation): HTMLElement {
  const rows: HTMLElement[] = [
    compRow("Profit per accounts (before tax)", comp.profitPerAccountsBeforeTax),
    compRow("Add back: depreciation and costs HMRC doesn't allow", comp.totalAddBacks),
    compRow("Less: non-trading income (bank and other interest received)", -comp.nonTradeIncomeDeducted),
    compRow("Less: allowances for equipment and cars", -comp.totalCapitalAllowances),
  ];
  if (comp.tradingLossArising > 0) {
    rows.push(compRow("Trading loss for the period", -comp.tradingLossArising));
  } else {
    rows.push(compRow("Trading profit", comp.tradingProfit));
  }
  if (comp.lossesUsed > 0) rows.push(compRow("Losses brought forward used", -comp.lossesUsed));
  rows.push(compRow("Non-trading income (bank and other interest received)", comp.otherIncome));
  if (comp.propertyReceipts > 0) {
    rows.push(compRow("UK property-business profit", comp.propertyBusinessProfit));
  }
  if (comp.lossSetAgainstSamePeriod > 0) {
    rows.push(compRow("This period's loss set against other income", -comp.lossSetAgainstSamePeriod));
  }
  if (comp.qualifyingDonationsUsed > 0) {
    rows.push(compRow(`Less: ${donationsName(state.donations)}`, -comp.qualifyingDonationsUsed));
  }
  rows.push(
    compRow("Profits chargeable to corporation tax", comp.taxableTotalProfits, "total"),
    ...comp.fyParts.map((p) =>
      compRow(`Tax at ${(p.rateApplied * 100).toFixed(0)}% on ${gbp(p.profits)} (financial year ${p.fy})`, p.taxBeforeMarginalRelief),
    ),
    compRow("Marginal relief", -comp.totalMarginalRelief),
    compRow("Corporation tax due", comp.corporationTaxDue, comp.s455TaxPayable > 0 ? "" : "total"),
  );
  if (comp.participatorLoans) {
    const pl = comp.participatorLoans;
    rows.push(
      compRow(`Tax on loans to directors and shareholders at ${(0.3375 * 100).toFixed(2)}%`, pl.taxChargeable),
    );
    if (pl.reliefDue > 0) {
      rows.push(compRow("Less: relief for loans repaid within nine months", -pl.reliefDue));
    }
    rows.push(compRow("Total tax payable", comp.totalTaxPayable, "total"));
  }
  if (comp.lossCarriedBack > 0) {
    rows.push(compRow("Loss carried back to last year", comp.lossCarriedBack));
    if (comp.carryBackRepaymentEstimate !== undefined) {
      rows.push(
        compRow("Estimated repayment for that period", comp.carryBackRepaymentEstimate),
      );
    }
  }
  if (comp.lossesCarriedForward > 0) {
    rows.push(compRow("Losses carried forward to the next period", comp.lossesCarriedForward));
  }
  return h("table", { class: "comp" }, ...rows);
}

/** How the tax is worked out: one card, on Allowances & losses, where the last figure it needs is given, and on Review. */
function renderTaxWorking(): HTMLElement {
  const card = h("div", { class: "card", "data-working": "shown" }, h("h2", {}, TAX_WORKING));
  if (cascReturn()) {
    // An exempt club (D24): nothing is taxed, so there is no trading computation to show.
    card.append(h("p", {}, "All of the club's income is exempt. No Corporation Tax to pay."));
  } else if (stateIsLong()) {
    const lp = computeLongPeriod(state);
    card.append(h("p", { class: "muted" },
      "This long period is two Corporation Tax accounting periods — one return each, one set of accounts."));
    for (const part of lp.parts) {
      card.append(h("h2", {}, part.label), compTable(part.computation));
    }
    card.append(
      h("h2", {}, "Whole period"),
      h("table", { class: "comp" },
        compRow("Total corporation tax due", lp.totalCorporationTaxDue, "total")),
    );
  } else {
    card.append(compTable(compute(state)));
  }
  return card;
}

/** What stops the tax being worked out, once there are figures to tax. */
function taxStops(): ReturnType<typeof validate> {
  return noFiguresEntered(state) ? [] : standingFindings().filter(stopsTax);
}

/**
 * The working at the end of the step that settles the tax, or what to put
 * right first. Nothing before any figure is entered, or for a return CTY
 * will not prepare.
 */
function taxWorkingHere(): HTMLElement[] {
  if (noFiguresEntered(state) || refusedEntity() !== undefined || standingFindings().some(isRefusal)) return [];
  const stops = taxStops();
  if (stops.length === 0) return [renderTaxWorking()];
  return [h("div", { class: "card", "data-working": "stopped" }, h("h2", {}, TAX_WORKING),
    h("p", {}, `CTY can work out the tax once ${stops.length === 1 ? "this is" : "these are"} ${stops.every(isUnanswered) ? "answered" : "put right"}.`),
    ...stops.map((f) => {
      const target = stepOfField(f.field);
      const go = h("button", { class: "secondary" }, target === step ? "Show me" : `Go to ${STEPS[target]}`);
      go.addEventListener("click", () => goToFinding(f.field));
      return h("div", { class: `finding ${findingClass(f)}`, "data-field": f.field }, findingText(f), go);
    }))];
}

const NOT_DORMANT_OWES = "If the company was not dormant, its accounts go with the return. On Company details, enter";

function renderReview(): HTMLElement {
  // A filed return shows as filed and nothing else.
  const refusals = standingFindings().filter(isRefusal);
  const container = h("div", {});
  let dormantHere = false;
  // Confirmed here, at the point of filing (D14); CTY files original returns
  // only. Not asked while a refusal stands: there is no return to confirm.
  if (state.eligibility?.legalEntity === "uk-private-company" && !state.hmrcFiling) {
    const e = state.eligibility;
    const card = h("div", { class: "card" });
    if (refusals.length === 0) {
      card.append(checkbox("return-original", RETURN_CONFIRMATION,
        () => e.returnType === "original",
        (v) => { if (v) e.returnType = "original"; else delete e.returnType; },
        "eligibility.returnType"));
    }
    // Dormant (D15): asked once nothing is entered; a tick stays on screen so
    // it can be cleared, and with figures it is refused beside the box.
    if (!cascReturn() && (noFiguresEntered(state) || isDormant(state))) {
      card.append(checkbox("dormant", "The company was dormant — it did not trade and had no income of any kind in this period",
        () => isDormant(state),
        (v) => {
          if (!v) { delete state.company.dormant; return; }
          state.company.dormant = true;
          // A dormant company employs no one; 1 is only a new return's default.
          if (state.company.averageEmployees === 1) state.company.averageEmployees = 0;
        },
        "company.dormant"));
      // Its findings show beside the box, so the list below leaves them out.
      dormantHere = true;
      touched.add("company.dormant");
    }
    // The dormant tick stays while a refusal stands, so it can be cleared.
    if (card.childElementCount > 0) container.append(card);
  }
  // Where HMRC pays a repayment (D14): above the findings, so its own
  // errors never hide it. Not asked of a return CTY will not prepare.
  if (refusals.length === 0) container.append(renderRepayment());
  container.append(liveRegion(() => JSON.stringify(standingFindings()), () => renderReviewBelow(dormantHere)));
  return container;
}

/**
 * Review below the bank card: what is still wrong, or the tax and the
 * documents. Drawn again on its own when that changes, so the bank boxes
 * are never replaced while the owner types in them.
 */
function renderReviewBelow(dormantHere: boolean): Node[] {
  const findings = standingFindings();
  const errors = findings.filter((f) => f.severity === "error");
  const refusals = findings.filter(isRefusal);
  const container = h("div", {});

  // A refusal stands alone: CTY will not prepare this return, so no input
  // error sends the owner off to fix a figure, and no check questions one.
  // They come back if the refusal goes.
  if (refusals.length > 0) {
    for (const f of refusals) {
      const item = h("div", { class: "finding refusal", "data-field": f.field }, f.message);
      // What the register says the company is cannot be changed here.
      if (f.field !== "eligibility.legalEntity") {
        const go = h("button", { class: "secondary" }, `Go to ${STEPS[stepOfField(f.field)]}`);
        go.addEventListener("click", () => goToFinding(f.field));
        item.append(go);
      }
      container.append(item);
    }
    if (refusedEntity() === undefined) {
      container.append(h("p", { class: "muted", "data-review": "refused" },
        "CTY can't prepare this return. If a figure or answer above is wrong, correct it. Otherwise there is nothing to fix."));
    }
    return [...container.childNodes];
  }

  // A question asked right here, not yet answered, is the next thing to do,
  // not an error: the tick box above says it, so it is not repeated below.
  const askedHere = (f: { code?: string; field: string }) =>
    isUnanswered(f) && (f.field === "eligibility.returnType" || f.field === "company.dormant");
  for (const f of findings) {
    // A long period's two returns are said at the dates; nothing to check here.
    if (askedHere(f) || (dormantHere && f.field === "company.dormant") || isNote(f)) continue;
    // Not an error while the dormant box above could still answer it.
    const waits = waitsOnDormant(f);
    const item = waits
      ? h("div", { class: "finding note", "data-field": f.field }, `${NOT_DORMANT_OWES} ${ACCOUNTS_ONLY[f.field]!}.`)
      : h("div", { class: `finding ${findingClass(f)}`, "data-field": f.field }, ...findingBody(f));
    const target = stepOfField(f.field);
    if (target <= 5) {
      const go = h("button", { class: "secondary" }, target < 5 ? `Go to ${STEPS[target]}` : "Show me");
      go.addEventListener("click", () => goToFinding(f.field));
      item.append(go);
    }
    container.append(item);
  }
  if (errors.length > 0) {
    // Questions waiting on other steps are answered, not fixed.
    const listed = errors.filter((f) => !askedHere(f));
    // What waits on the dormant box says for itself what to do.
    if (listed.length > 0 && listed.every(waitsOnDormant)) return [...container.childNodes];
    // Errors stop filing, not the steps: say what they block, counted as listed.
    const toFix = listed.filter((f) => !isUnanswered(f) && !waitsOnDormant(f)).length;
    container.append(h("p", { ...(toFix > 0 ? {} : { class: "muted" }), "data-review": "continue" }, listed.length === 0
      ? "Tick the box above to continue."
      : toFix === 1 ? "Fix the error above to file the return."
      : toFix > 1 ? "Fix the errors above to file the return."
      : listed.length === 1 ? "Answer the question above to continue."
      : "Answer the questions above to continue."));
    return [...container.childNodes];
  }

  container.append(state.hmrcFiling ? renderFiled() : renderTaxToPay());

  container.append(renderTaxWorking());

  documentsRegion = liveRegion(documentsStand, renderDocuments);
  container.append(documentsRegion);
  return [...container.childNodes];
}

/** The part of Review holding the documents and the filing card. */
let documentsRegion: HTMLElement | null = null;

/**
 * The documents are built on arrival, and rebuilt when a figure has changed
 * since; a filed return's are built once, from the figures it was filed with.
 * Those out of date because of what is being typed in a bank box wait for the
 * owner to leave it.
 */
function documentsStand(): "current" | "waiting" | "out of date" {
  const filedAlready = askAfterFiling(testInLive, outcomes, prepared?.parts.length ?? 0);
  const stale = preparedInputFingerprint !== JSON.stringify(state) && !filedAlready && !state.hmrcFiling;
  if (prepared && !stale) return "current";
  return bankBoxTyped && inUse(bankBoxTyped) ? "waiting" : "out of date";
}

/** How tall each document was when last shown, by its title. */
const frameHeights = new Map<string, string>();

function renderDocuments(): Node[] {
  const container = h("div", {});
  const stand = documentsStand();
  if (stand === "waiting") {
    container.append(h("p", { class: "muted", "data-documents": "waiting" }, "Leave the box you are typing in to see the documents and file the return."));
    // HMRC's reasons for a rejection stay in sight while they are put right.
    for (const o of outcomes) container.append(renderOutcome(o.outcome));
    return [...container.childNodes];
  }
  if (!prepared || stand === "out of date") {
    const tried = prepareError !== null && prepareErrorFor === JSON.stringify(state);
    if (!preparing && !tried) {
      preparing = true;
      prepared = null;
      confirmedAccuracy = false;
      const fingerprint = JSON.stringify(state);
      prepare(state, prepareOptions())
        .then((p) => {
          // Another return, or a later figure: the next render builds its own.
          if (JSON.stringify(state) !== fingerprint) return;
          prepared = p; preparedInputFingerprint = fingerprint; sentSubmissions = undefined; prepareError = null;
        })
        .catch((e) => { prepareError = String(e); prepareErrorFor = fingerprint; reportError(new Error(NOT_BUILT)); })
        .finally(() => {
          preparing = false;
          // Drawn in place, or begun again if a figure changed meanwhile.
          const region = liveRegions.find(({ el }) => el === documentsRegion);
          if (region) { region.said = ""; refreshFindings(); }
        });
    }
    // A filed return whose documents can't be built again says only that:
    // the reason is about figures that are kept as filed.
    container.append(h("p", { class: "muted", "data-documents": !tried ? "building" : state.hmrcFiling ? "unavailable" : "failed" }, !tried
      ? "Building the accounts, tax computation and CT600…"
      : state.hmrcFiling
        ? `CTY can't show this return's documents again.${state.hmrcFiling.files ? " The copies kept when it was filed are in the export." : ""}`
        : `CTY could not build the documents: ${prepareError}`));
    return [...container.childNodes];
  }

  // Document previews in sandboxed iframes: no scripts, no IPC. The frame
  // shares the window's origin only so it can be sized to show the whole
  // document; without allow-scripts nothing in it runs.
  const docs = h("div", { class: "card" }, h("h2", {}, "Documents"));
  const fullHeight = (frame: HTMLIFrameElement, details: HTMLElement) => {
    const title = details.querySelector("summary")!.textContent!;
    // Until it has loaded, as tall as it was: the place on the page is put back before then.
    frame.style.height = frameHeights.get(title) ?? "";
    const fit = () => {
      const height = frame.contentDocument?.documentElement?.scrollHeight ?? 0;
      if (height > 0) frameHeights.set(title, frame.style.height = `${height + 2}px`);
    };
    frame.addEventListener("load", fit);
    details.addEventListener("toggle", fit);
    return details;
  };
  const docFrame = (title: string, html: string) => {
    const frame = h("iframe", { sandbox: "allow-same-origin" }) as HTMLIFrameElement;
    frame.srcdoc = html;
    return fullHeight(frame, h("details", { class: "doc" }, h("summary", {}, title), frame));
  };
  if (prepared.accountsHtml === undefined) {
    docs.append(h("p", { class: "muted" }, "Nothing is attached. The return gives HMRC's reason “Company dormant” for both the accounts and the tax computation."));
  } else {
    docs.append(docFrame("Accounts", prepared.accountsHtml));
  }
  const multi = prepared.parts.length > 1;
  // The export line and the declaration name only the documents this return has.
  const named = {
    accounts: prepared.accountsHtml !== undefined,
    computation: prepared.parts.some((p) => p.computationsHtml !== undefined),
    note: prepared.parts.some((p) => p.explanationText !== undefined),
    returns: prepared.parts.length,
  };
  for (const part of prepared.parts) {
    const tag = multi ? ` — ${part.label}` : "";
    if (part.computationsHtml !== undefined) docs.append(docFrame(`Tax computation${tag}`, part.computationsHtml));
    if (part.explanationText !== undefined) {
      docs.append(h("details", { class: "doc" },
        h("summary", {}, "Note filed in place of a tax computation (PDF)"),
        ...part.explanationText.map((p) => h("p", {}, p))));
    }
    const frame = h("iframe", { sandbox: "allow-same-origin", class: "ct600" }) as HTMLIFrameElement;
    frame.srcdoc = ct600Html(part.boxes, documentStatus(), part.label, taxToPayLine(part.computation.totalTaxPayable, part.periodEnd));
    docs.append(fullHeight(frame,
      h("details", { class: "doc", ...(multi ? {} : { open: "" }) },
        h("summary", {}, `Tax return (CT600)${tag}: every box as HMRC will receive it`), frame)),
    );
  }
  if (!state.hmrcFiling) {
    const exportBtn = h("button", { class: "secondary" }, "Export…") as HTMLButtonElement;
    exportBtn.disabled = exporting;
    exportBtn.addEventListener("click", () => void exportReturn());
    docs.append(
      h("p", { class: "muted" }, exportLine(named)),
      exportBtn);
  }
  container.append(docs);

  if (state.hmrcFiling) return [...container.childNodes];

  // Declaration + submit. The record is saved once HMRC has replied (renderSubmission).

  const tick = (id: string, get: () => boolean, set: (v: boolean) => void, text: string) => {
    const box = h("input", { type: "checkbox", id, "data-non-return": "declaration" }) as HTMLInputElement;
    box.checked = get();
    box.addEventListener("change", () => { set(box.checked); render(); });
    return h("div", { class: "confirm" }, box, h("label", { for: id }, text));
  };
  const decl = h("div", {},
    tick("confirm-accuracy", () => confirmedAccuracy, (v) => (confirmedAccuracy = v),
      accuracyDeclaration(named)),
    tick("confirm-liability", () => confirmedNoLiability, (v) => (confirmedNoLiability = v),
      "I understand that CTY's authors accept no responsibility for errors in what is submitted."));

  container.append(h("div", { class: "card" }, h("h2", {}, "File with HMRC"), decl, renderSubmission()));
  if (!submitting && outcomes.length === 0 && awaiting() === null) container.append(renderRecordFiled());
  return [...container.childNodes];
}

/**
 * Step 6 — Companies House. A walk-along co-pilot for filing the accounts
 * at WebFiling: one WebFiling screen at a time, figures in large type,
 * a keep-on-top compact mode, due-date intelligence from
 * the public register, and a mark-as-filed record for the evidence bundle.
 * The user drives WebFiling with their own sign-in; nothing is automated.
 */
let chWalkIndex = 0;
let miniMode = false;

async function setMiniMode(on: boolean): Promise<void> {
  miniMode = on;
  document.body.classList.toggle("mini", on);
  try {
    const { getCurrentWindow, LogicalSize } = await import("@tauri-apps/api/window");
    const win = getCurrentWindow();
    await win.setAlwaysOnTop(on);
    await win.setSize(on ? new LogicalSize(430, 760) : new LogicalSize(1080, 800));
  } catch {
    /* plain browser: CSS-only compact mode */
  }
  render();
}

let chIntelPanel: HTMLElement | null = null;

/**
 * The register's dates for these accounts. The lookup is not kept between
 * sessions, so with a number known it is made again when the step opens.
 */
function chIntel(): HTMLElement {
  chIntelPanel = h("div", { "aria-live": "polite" });
  updateChIntel();
  const crn = crnNormalized();
  if (crnWellFormed(crn) && chCheck?.crn !== crn) scheduleChCheck(50);
  return chIntelPanel;
}

function updateChIntel(): void {
  if (!chIntelPanel || !chIntelPanel.isConnected) return;
  const wrap = chIntelPanel;
  wrap.replaceChildren();
  const crn = crnNormalized();
  const p = chCheck?.crn === crn ? chCheck.profile : undefined;
  if (!p) {
    if (!crnWellFormed(crn)) {
      wrap.append(h("p", { class: "muted" },
        "Enter your company number on Your company and the register's dates will show here."));
    } else if (!chCheck || chCheck.crn !== crn || chCheck.pending) {
      wrap.append(h("p", { class: "muted" }, `Checking company ${crn} at Companies House…`));
    } else {
      wrap.append(h("p", { class: "muted" }, "Couldn't read the register's dates for these accounts from Companies House just now."));
    }
    return;
  }
  if (p.lastAccountsMadeUpTo === state.company.periodEnd) {
    wrap.append(h("div", { class: "finding warning" },
      `The register already shows accounts made up to ${longDate(p.lastAccountsMadeUpTo)}. These accounts may already have been filed.`));
  } else if (p.nextAccountsDueBy) {
    const overdue = p.nextAccountsDueBy < new Date().toISOString().slice(0, 10);
    wrap.append(h("div", { class: `finding ${overdue ? "warning" : "ok"}` },
      overdue
        ? `Companies House expected these accounts by ${longDate(p.nextAccountsDueBy)}. That date has passed, so file them as soon as you can: late filing penalties apply.`
        : `Companies House expects these accounts by ${longDate(p.nextAccountsDueBy)}.`));
  }
}

function renderCompaniesHouse(): HTMLElement {
  const container = h("div", {});
  const isCic = (state.company.status ?? "ordinary") === "cic";
  // A refused company has no accounts from CTY to file. A return already
  // filed keeps its figures to copy.
  const entity = refusedEntity();
  const standing = standingFindings();
  const refusals = standing.filter(isRefusal);
  if (!state.hmrcFiling && (entity !== undefined || refusals.length > 0)) {
    // A return refused on its tax has accounts CTY could have prepared, so
    // the reason given here is the one the owner was given: the return.
    const ofAccounts = entity !== undefined || refusals.some((f) => (f.code ?? "").startsWith("scope.accounts."));
    container.append(h("div", { class: "card" },
      // Nothing to file from here: the heading doesn't tell the owner to.
      h("h2", {}, "Your accounts at Companies House"),
      h("p", { "data-refused": entity !== undefined && entity !== "other" ? "entity" : ofAccounts ? "accounts" : "return" }, entity !== undefined && entity !== "other"
        ? `CTY can't prepare accounts for ${REFUSED_ENTITY_LABELS[entity]}, so there is nothing here to file. ${OTHER_SOFTWARE}`
        : ofAccounts
          ? `CTY can't prepare this company's accounts, so there is nothing here to file at Companies House. ${OTHER_SOFTWARE}`
          : `CTY can't prepare this company's return, so it has no accounts for you to file at Companies House. ${OTHER_SOFTWARE}`)));
    return container;
  }
  const groups = webfilingFigures(state);
  if (groups.length === 0) {
    const go = h("button", { class: "secondary" }, `Go to ${STEPS[0]}`);
    go.addEventListener("click", () => goToFinding("company.legalForm"));
    container.append(h("div", { class: "card" },
      h("h2", {}, "File your accounts at Companies House"),
      h("p", {}, "Complete Your company first. The figures to copy into Companies House depend on whether the company is limited by shares or by guarantee."),
      go));
    return container;
  }
  if (chWalkIndex >= groups.length) chWalkIndex = groups.length - 1;
  // WebFiling takes whole pounds, and webfilingFigures gives them.
  const copyText = (pence: number) => String(Math.round(pence / 100));

  // Header card: what this is, register intelligence, filed state, mini mode.
  const head = h("div", { class: "card" },
    h("h2", {}, "File your accounts at Companies House"),
    h("p", { class: "says" },
      isCic
        ? "WebFiling does not accept CIC accounts. A CIC files its accounts and form CIC34 together through the Companies House CIC accounts service."
        : isDormant(state)
          ? "A dormant company still files accounts at Companies House. In WebFiling choose dormant company accounts if the company has never traded, otherwise micro-entity accounts."
          : "Your accounts also need filing at Companies House. Sign in to WebFiling and choose micro-entity accounts."),
    chIntel());
  const mini = h("button", { class: "secondary" },
    miniMode ? "Restore full window" : "Keep on top beside your browser");
  mini.addEventListener("click", () => void setMiniMode(!miniMode));
  head.append(mini);
  if (state.companiesHouse) {
    head.append(h("div", { class: "status accepted" },
      `Recorded as filed at Companies House on ${longDate(state.companiesHouse.accountsFiledOn)} (${state.companiesHouse.method}). This is saved with your return.`));
    const undo = h("button", { class: "secondary" }, "Undo");
    undo.addEventListener("click", () => { delete state.companiesHouse; render(); });
    head.append(undo);
  }
  container.append(head);

  // Figures from a sheet that does not balance, in either column, or with
  // one CTY couldn't read or a count that can't be one, are not ones to file,
  // nor are accounts the directors haven't approved (D32). While CTY can't
  // work out the tax, whatever stops it, the sheet has the last it could. A
  // return already filed has no standing findings, and keeps its figures.
  const out = standing.filter((f) => f.severity === "error"
    && (stopsTax(f) || ACCOUNTS_HELD_BY.has(f.field) || f.message === FIGURE_LOST));
  if (out.length > 0) {
    container.append(h("div", { class: "card", "data-held": "" },
      h("p", {}, `You can copy the figures once ${out.length === 1 ? "this is" : "these are"} ${out.every((f) => waitsOnDormant(f) || isUnanswered(f)) ? "answered" : "put right"}.`),
      ...out.map((f) => {
        // While the dormant box could still answer it, the owner goes there first.
        const waits = waitsOnDormant(f);
        const field = waits ? "company.dormant" : f.field;
        const go = h("button", { class: "secondary" }, `Go to ${STEPS[stepOfField(field)]}`);
        go.addEventListener("click", () => goToFinding(field));
        return waits
          ? h("div", { class: "finding note" }, `If the company was dormant, tick that on “${STEPS[5]}”. If it was not, its accounts need ${ACCOUNTS_ONLY[f.field]!}, on “${STEPS[1]}”.`, go)
          : h("div", { class: `finding ${findingClass(f)}` }, ...findingBody(f), go);
      })));
    return container;
  }

  // Walk-along card: one WebFiling screen at a time.
  const g = groups[chWalkIndex]!;
  const walk = h("div", { class: "card walk" },
    h("p", { class: "muted" }, `Screen ${chWalkIndex + 1} of ${groups.length}`),
    h("h2", {}, g.screen));
  // Every row one way, as a box sits under its label: the WebFiling line's
  // name, then what goes in it (the value to copy), then any note in grey, as
  // the form's notes are, unless it says what to do there, which is body text.
  // A screen of figures alone keeps them in one column.
  const figures = g.rows.every((r) => r.pence !== undefined);
  g.rows.forEach((r) => {
    const row = h("div", { class: figures ? "walk-line walk-figures" : "walk-line" }, h("div", {}, r.label));
    if (r.pence !== undefined || r.copy) {
      const btn = h("button", { class: "copyable walk-value", title: "Click to copy" }, r.copy ? r.note! : wholeGbp(r.pence!));
      btn.addEventListener("click", () => {
        void navigator.clipboard?.writeText(r.copy ? r.note! : copyText(r.pence!));
        btn.classList.add("copied");
        setTimeout(() => btn.classList.remove("copied"), 800);
      });
      row.append(h("div", {}, btn));
    }
    if (r.note && !r.copy) row.append(h("div", { class: WALK_INSTRUCTIONS.has(r.label) ? "walk-note" : "muted walk-note" }, r.note));
    walk.append(row);
  });
  const nav2 = h("div", { class: "step-actions" });
  if (chWalkIndex > 0) {
    // Named for where it goes, as Next is: the step's own Back is beside it (D34).
    const back = h("button", { class: "secondary" }, `Back: ${groups[chWalkIndex - 1]!.screen}`);
    back.addEventListener("click", () => { chWalkIndex--; render(); });
    nav2.append(back);
  }
  nav2.append(h("span", { class: "spacer" }));
  if (chWalkIndex < groups.length - 1) {
    const next = h("button", { class: "primary" }, `Next: ${groups[chWalkIndex + 1]!.screen}`);
    next.addEventListener("click", () => { chWalkIndex++; render(); });
    nav2.append(next);
  } else if (!state.companiesHouse) {
    const done = h("button", { class: "primary" }, "Mark as filed at Companies House");
    done.addEventListener("click", () => {
      state.companiesHouse = {
        accountsFiledOn: new Date().toISOString().slice(0, 10),
        method: isCic ? "CIC accounts service" : "WebFiling",
      };
      if (miniMode) void setMiniMode(false); else render();
    });
    nav2.append(done);
  }
  walk.append(nav2);
  container.append(walk);
  if (isCic) container.append(h("p", { class: "muted" }, "Prepare form CIC34 yourself, from the Companies House CIC guidance."));
  return container;
}

/**
 * Test in Live (HMRC-CT-CT600-TIL) is not offered to owners (D18): a live
 * rejection files nothing, so a rehearsal adds a step without adding safety.
 * Developer builds keep the switch for the pilot dress rehearsal (plan 1.3).
 */
const TEST_IN_LIVE_AVAILABLE = import.meta.env.DEV;
let testInLive = false;
let senderId = "";
let recovering = false;
/** The last "Get HMRC's reply": still pending, or it failed. */
let replyCheck: "answered" | "pending" | "none" | { error: string } | null = null;
/** The outstanding note a reply was fetched for, kept on screen when HMRC had nothing to give. */
let recoveredFrom: Awaiting | null = null;
/** The exact submissions sent, when the documents on screen were rebuilt after a reopen. */
let sentSubmissions: string[] | undefined;

/**
 * A return sent to HMRC whose answer CTY has not yet seen — set when a
 * submission goes out, cleared when its answer arrives. Still set when the
 * app opens means it closed, or lost its connection, while HMRC was
 * processing; the owner is then offered HMRC's reply (data_request) rather
 * than left wondering whether to file again.
 */
const AWAITING_KEY = "cty-awaiting-hmrc";
interface Awaiting {
  sentAt: string;
  testInLive: boolean;
  /** The exact submissions sent, so the saved record holds what HMRC received. */
  submissions?: string[];
  /** HMRC's answers to the parts already answered (the first of two returns). */
  settled?: unknown[];
}

type StatusRecord = { correlation_id: string; timestamp: string; outcome: any | null };

/**
 * Ask HMRC for its answer to a sent return (data_request, then poll and
 * delete). An answer is put on the filing screen as if CTY had never lost
 * it: accepted (save and keep) or rejected (fix and file again).
 */
async function fetchReply(sent: Awaiting, password: string, final = true): Promise<"answered" | "pending" | "none"> {
  const list = await invoke<StatusRecord[]>("recover_submissions", {
    senderId,
    password,
    messageClass: sent.testInLive ? "HMRC-CT-CT600-TIL" : "HMRC-CT-CT600",
  });
  const answered = list.filter((r) => r.outcome);
  // Answered, or (when this is the last ask) HMRC holds nothing in progress.
  if (answered.length > 0 ? list.every((r) => r.outcome) : list.length === 0 && final) setAwaiting(null);
  if (answered.length === 0) return list.length > 0 ? "pending" : "none";
  testInLive = sent.testInLive;
  prepared = await prepare(state, prepareOptions());
  preparedInputFingerprint = JSON.stringify(state);
  sentSubmissions = sent.submissions;
  const parts = prepared.parts;
  const settled = (sent.settled ?? []).slice(0, parts.length);
  const replies = [...answered].sort((a, b) => a.timestamp.localeCompare(b.timestamp))
    .slice(-(parts.length - settled.length)).map((r) => r.outcome);
  outcomes = [...settled, ...replies].map((outcome, i) => ({ label: parts.length > 1 ? parts[i]!.label : "", outcome }));
  if (!sent.testInLive) replies.forEach((r) => trackOutcome(r));
  confirmedAccuracy = confirmedNoLiability = true;
  recordAcceptance();
  return "answered";
}
function awaiting(): Awaiting | null {
  try { return JSON.parse(localStorage.getItem(AWAITING_KEY) ?? "null"); } catch { return null; }
}
function setAwaiting(value: Awaiting | null): void {
  if (value) localStorage.setItem(AWAITING_KEY, JSON.stringify(value));
  else localStorage.removeItem(AWAITING_KEY);
}

function renderAwaitingReply(): HTMLElement | null {
  const sent = awaiting() ?? recoveredFrom;
  if (!sent || submitting) return null;
  if (recoveredFrom && !awaiting()) {
    return h("div", { class: "card", "data-hmrc": "" }, h("h2", {}, "HMRC has no reply waiting"),
      h("p", {}, "HMRC has no record of an unanswered return. If you are not sure it was filed, check your HMRC online account before filing again."));
  }
  const when = new Date(sent.sentAt).toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short" });
  const card = h("div", { class: "card", "data-hmrc": "" }, h("h2", {}, "HMRC hasn't replied yet"),
    h("p", {},
      `You sent the return on ${when} and HMRC's reply hasn't arrived. ` +
      (sent.testInLive ? "Sign in to get the result." : "Don't send it again: sign in to get HMRC's reply.")));
  const user = textInput(() => senderId, (v) => (senderId = v));
  const pass = h("input", { type: "password", autocomplete: "off" }) as HTMLInputElement;
  card.append(labelled("Government Gateway user ID", user), labelled("Government Gateway password", pass));
  const get = h("button", { class: "primary" }, "Get HMRC's reply") as HTMLButtonElement;
  get.disabled = recovering;
  get.addEventListener("click", async () => {
    recovering = true;
    replyCheck = null;
    render();
    try {
      replyCheck = await fetchReply(sent, pass.value);
      if (replyCheck === "answered") { replyCheck = null; recoveredFrom = null; step = 5; auxView = null; }
      else if (replyCheck === "none") recoveredFrom = sent;
    } catch (e) {
      replyCheck = { error: String(e) };
    } finally {
      pass.value = "";
      recovering = false;
      render();
      showHmrc();
    }
  });
  card.append(get);
  if (recovering) card.append(h("div", { class: "status" }, "Asking HMRC…"));
  if (replyCheck && typeof replyCheck === "object") {
    card.append(h("div", { class: "status gateway-error" }, `Could not reach HMRC: ${replyCheck.error}`));
  } else if (replyCheck === "pending") {
    card.append(h("p", {}, "HMRC has the return but hasn't answered yet. Try again in a few minutes."));
  }
  return card;
}

/** HMRC answered, or CTY stopped waiting, with Help or About over the form. */
let hmrcUnseen = false;

/**
 * Brings on screen what the owner is waiting for: the sending line, then
 * HMRC's answer, or the card that says there is none. Called once for each,
 * and moves the page no further than it must. While Help or About is open
 * there is nothing to bring: it is shown when the form is back.
 */
function showHmrc(): void {
  hmrcUnseen = !app.querySelector("[data-hmrc]");
  if (hmrcUnseen) return;
  const show = () => app.querySelector("[data-hmrc]")?.scrollIntoView({ block: "nearest" });
  show();
  // Documents drawn for the first time push down what is under them.
  for (const frame of app.querySelectorAll("iframe")) frame.addEventListener("load", show, { once: true });
}

/** About four minutes of asking, then the reply card takes over. */
async function waitForReply(sent: Awaiting, password: string): Promise<void> {
  for (let attempt = 0; attempt < 8; attempt++) {
    submissionState = "HMRC hasn't answered yet. Waiting for its reply, which can take a few minutes";
    render();
    await new Promise((resolve) => setTimeout(resolve, attempt === 0 ? 10_000 : 30_000));
    try {
      const result = await fetchReply(sent, password, attempt >= 2);
      if (result === "answered") return;
      // Listed nowhere after a minute or more: HMRC never received it.
      if (result === "none" && attempt >= 2) {
        recoveredFrom = sent;
        return;
      }
    } catch { /* no connection this time: keep trying */ }
  }
}

function renderSubmission(): HTMLElement {
  const div = h("div", {});
  if (TEST_IN_LIVE_AVAILABLE) {
    const modeToggle = h("input", { type: "checkbox", id: "til", "data-non-return": "mode" }) as HTMLInputElement;
    modeToggle.checked = testInLive;
    modeToggle.addEventListener("change", () => { testInLive = modeToggle.checked; prepared = null; outcomes = []; render(); });
    div.append(h("div", { class: "confirm" }, modeToggle,
      h("label", { for: "til" }, "Developer build: Test in Live (HMRC validates the return; nothing is filed)")));
  }

  // Once HMRC has accepted, the return is filed: no sign-in, no button to file it twice.
  const filed = !submitting && askAfterFiling(testInLive, outcomes, prepared?.parts.length ?? 0);
  const user = textInput(() => senderId, (v) => (senderId = v));
  const pass = h("input", { type: "password", autocomplete: "off" }) as HTMLInputElement;
  if (!filed) div.append(labelled("Government Gateway user ID", user), labelled("Government Gateway password", pass));

  const multi = (prepared?.parts.length ?? 1) > 1;
  const btn = h("button", { class: "primary" },
    testInLive
      ? multi ? "Run Test in Live (both returns)" : "Run Test in Live"
      : multi ? "File both returns" : "File the return") as HTMLButtonElement;
  const bothConfirmed = confirmedAccuracy && confirmedNoLiability;
  const owed = awaiting() !== null;
  btn.disabled = !bothConfirmed || submitting || owed;
  if (owed && !submitting && !filed) {
    div.append(h("p", { class: "muted" }, "Get HMRC's reply to the return you sent (at the top of this page) before filing again."));
  } else if (!bothConfirmed && !filed) {
    div.append(h("p", { class: "muted" }, "Tick both declarations above to file."));
  }
  btn.addEventListener("click", async () => {
    if (!prepared) return;
    if (
      validate(state).some(({ severity }) => severity === "error") ||
      preparedInputFingerprint !== JSON.stringify(state)
    ) {
      prepared = null;
      preparedInputFingerprint = null;
      confirmedAccuracy = false;
      render();
      return;
    }
    submitting = true;
    outcomes = [];
    render();
    if (!testInLive) void trackSubmitted(state, submittedFacts(prepared));
    try {
      for (let i = 0; i < prepared.parts.length; i++) {
        const part = prepared.parts[i]!;
        submittingPart = prepared.parts.length > 1 ? `${i + 1} of ${prepared.parts.length}` : "";
        submissionState = "";
        render();
        if (i === 0) showHmrc();
        let out: any;
        setAwaiting({
          sentAt: new Date().toISOString(), testInLive,
          submissions: prepared.parts.map((p) => p.submissionXml),
          settled: outcomes.map((o) => o.outcome),
        });
        try {
          out = await invoke("submit_return", {
            submissionXml: part.submissionXml,
            senderId,
            password: pass.value,
            messageClass: testInLive ? "HMRC-CT-CT600-TIL" : "HMRC-CT-CT600",
          });
          // An answer, or a refusal at the gateway: nothing is left waiting.
          setAwaiting(null);
        } catch (e) {
          // Not sent at all: nothing is waiting. Otherwise HMRC may have the
          // return, and the reply card (top of every screen) fetches its answer.
          if (/^(could not reach HMRC|bad submission xml|submission xml has no credential)/.test(String(e))) {
            setAwaiting(null);
            out = String(e).startsWith("could not reach HMRC")
              ? { state: "gateway-error", errors: [{ number: "", kind: "connection", text: "CTY could not connect to HMRC. Check your internet connection, then file again." }] }
              : { state: "gateway-error", errors: [{ number: "", kind: "fatal", text: String(e) }] };
          } else {
            // HMRC may have the return. Wait for its answer here, with the
            // sign-in still in hand, rather than leave the owner guessing.
            await waitForReply(awaiting()!, pass.value);
            return;
          }
        }
        outcomes.push({ label: part.label, outcome: out });
        if (!testInLive) trackOutcome(out);
        // A failed first return means the figures (or sign-in) need fixing;
        // filing the second regardless would only compound it.
        if (out.state !== "accepted") break;
      }
    } finally {
      pass.value = "";
      submitting = false;
      submittingPart = "";
      recordAcceptance();
      render();
      showHmrc();
    }
  });
  if (!filed) div.append(btn);

  if (submitting) {
    div.append(h("div", { class: "status", "data-hmrc": "" },
      `${submittingPart ? `Return ${submittingPart}: ` : ""}${progressText(submissionState)}…`));
  }
  for (const o of outcomes) {
    if (o.label) div.append(h("h2", {}, o.label));
    const answer = renderOutcome(o.outcome);
    // The last is the one that ended the filing.
    if (!submitting && o === outcomes.at(-1)) answer.setAttribute("data-hmrc", "");
    div.append(answer);
  }
  if (outcomes.length > 0 && prepared && outcomes.length < prepared.parts.length) {
    div.append(h("p", { class: "muted" },
      "The other return was not sent. Fix the problem above and file again: both returns are sent together."));
  }
  if (!submitting && askAfterFiling(testInLive, outcomes, prepared?.parts.length ?? 0)) {
    const ask = renderTip(TIP_COPY.afterFiling);
    if (ask) div.append(ask);
    div.append(renderUpdates());
  }
  return div;
}

// ---------- error reports (D22) ----------

/** True only in a build with a report destination (`CTY_SENTRY_DSN`). */
let errorReportsOn = false;
const REPORTS_KEY = "cty-error-reports";
/** The owner's one choice, asked once: "on", "off", or null until asked. */
let reportsChoice: "on" | "off" | null = (() => {
  const v = localStorage.getItem(REPORTS_KEY);
  return v === "on" || v === "off" ? v : null;
})();
/** Errors already reported this session, so one fault sends once. */
const reportedErrors = new Set<string>();
/** Reports handed to the Rust core, for the tests. */
const testSentReports: Record<string, unknown>[] = [];

function reportContext(): { version: string; os: string; screen: string } {
  return { version: packageJson.version, os: osName(navigator.userAgent), screen: auxView ?? STEPS[step] ?? "" };
}

function setReportsChoice(choice: "on" | "off"): void {
  reportsChoice = choice;
  try { localStorage.setItem(REPORTS_KEY, choice); } catch { /* refused: asked again next time */ }
  render();
}

/** Sent without asking, but only once the owner has chosen to send reports. */
function reportError(error: unknown): void {
  if (!errorReportsOn || reportsChoice !== "on") return;
  const event = withoutKnown(buildEvent(withoutPaths(error), reportContext(), newEventId()), knownToTheReturn());
  const values = (event.exception as { values: { type: string; value: string }[] }).values[0]!;
  const key = `${values.type}: ${values.value}`;
  if (reportedErrors.has(key)) return;
  reportedErrors.add(key);
  if (import.meta.env.MODE === "test") testSentReports.push(event);
  Promise.resolve().then(() => invoke("send_error_report", { event, installId: installId() })).catch(() => {});
}

/** Every path the owner has picked, to export to or to open: this session's, and a filed return's last export. */
function ownersPaths(): string[] {
  return [...pathsPicked, state.hmrcFiling?.exportedTo ?? ""].filter((path) => path !== "");
}

/**
 * The error with each of those paths, and the folder it is in, cut from its
 * message, longest first, so the reason can be sent without the path.
 */
function withoutPaths(error: unknown): unknown {
  const paths = ownersPaths().flatMap((path) => [path, path.replace(/[\\/][^\\/]*$/, "")])
    .filter((path) => path !== "").sort((a, b) => b.length - a.length);
  const cut = (text: string) => paths.reduce((said, path) => said.replaceAll(path, "…"), text);
  if (typeof error === "string") return cut(error);
  if (!(error instanceof Error)) return error;
  return Object.assign(new Error(cut(error.message)), { name: error.name, stack: error.stack });
}

/** The owner's words in a path: not those folderName adds, nor the name and ending of a return's file. */
function ownersWords(path: string): string {
  return path.replace(/ — CT600(, period to \d+ \w+ \d+)?( \(draft\))?( \(\d+\))?(?=[\\/]|$)/g, "")
    .replace(/([\\/]return)?\.(cty|json)$/i, "");
}

/** The names and references a report is checked for, and the sign-in on screen: one holding a word of theirs goes without its message. */
function knownToTheReturn(): string[] {
  const c = state.company;
  const loans = state.participatorLoans;
  return [
    c.name, c.registrationNumber, c.utr, c.directorName, c.principalActivity, senderId,
    ...[...document.querySelectorAll<HTMLInputElement>("input[type=password]")].map((i) => i.value),
    ...(loans?.loans ?? []).map((l) => l.name),
    ...(loans?.repayments ?? []).map((r) => r.name),
    // For a message that puts the path another way.
    ...ownersPaths().map(ownersWords),
  ].filter((v): v is string => typeof v === "string" && v !== "");
}

/** All a report says when documents can't be built: the reasons are made from the return and may quote it. */
const NOT_BUILT = "the documents could not be built";

const REPORTS_COPY = {
  what: "A report contains the error and where in CTY it happened, never your return.",
  on: "CTY sends an error report when something goes wrong.",
  off: "CTY does not send error reports.",
};

function reportExample(): HTMLElement {
  const example = buildEvent(new Error("The documents could not be built"), reportContext(), "0".repeat(32));
  return h("details", {}, h("summary", {}, "An example report"),
    h("pre", { class: "report-json" }, JSON.stringify(example, null, 2)));
}

const CAME_FROM_KEY = "cty-came-from";
const CAME_FROM: [string, string][] = [
  ["cato", "HMRC's free online service (CATO)"],
  ["accountant", "An accountant"],
  ["software", "Other software"],
  ["first", "This is the company's first return"],
];

/**
 * Asked once, in a pop-up over the form after the notice, in a build that
 * can send: how the owner filed last year (optional, D25) and whether to
 * send error reports (D22). The question already answered is left out.
 */
function renderReportsAsk(): HTMLElement | null {
  if (!errorReportsOn) return null;
  const askReports = reportsChoice === null;
  let askCameFrom = false;
  try { askCameFrom = statisticsOn() && localStorage.getItem(CAME_FROM_KEY) === null; } catch { askCameFrom = false; }
  if (!askReports && !askCameFrom) return null;
  const parts: HTMLElement[] = [];
  let chosen: string | null = null;
  if (askCameFrom) {
    const options = CAME_FROM.map(([value, label]) => {
      const input = h("input", { type: "radio", name: "came-from", value }) as HTMLInputElement;
      input.addEventListener("change", () => { chosen = value; });
      return h("label", { class: "choice" }, input, " ", label);
    });
    parts.push(h("h2", {}, "How did you file last year?"), h("div", { class: "choices" }, ...options),
      h("p", { class: "muted" }, "Optional."));
  }
  const finish = (reports: "on" | "off" | null) => {
    if (askCameFrom) {
      try { localStorage.setItem(CAME_FROM_KEY, chosen ?? "skipped"); } catch { /* asked again next time */ }
      if (chosen) track("came_from", { answer: chosen });
    }
    if (reports) setReportsChoice(reports);
    else render();
  };
  if (askReports) {
    const yes = h("button", { class: "primary" }, "Send error reports");
    yes.addEventListener("click", () => finish("on"));
    const no = h("button", { class: "secondary" }, "Don't send");
    no.addEventListener("click", () => finish("off"));
    parts.push(
      h("h2", {}, "Error reports"),
      h("p", {}, `If something goes wrong in CTY, it can send an error report so the fault can be fixed. ${REPORTS_COPY.what}`),
      reportExample(),
      h("p", {}, "You can change this later in About."),
      h("div", { class: "step-actions" }, yes, no));
  } else {
    const go = h("button", { class: "primary" }, "Continue");
    go.addEventListener("click", () => finish(null));
    parts.push(h("div", { class: "step-actions" }, go));
  }
  return h("div", { class: "error-report" }, ...parts);
}

/** The statistics switch in About (D25). */
function renderStatisticsSetting(): HTMLElement[] {
  if (!statisticsAvailable()) return [];
  const on = statisticsOn();
  const toggle = h("button", { class: "secondary" }, on ? "Stop sending statistics" : "Send statistics");
  toggle.addEventListener("click", () => { setStatisticsOn(!on); render(); });
  return [
    h("h3", {}, "Statistics"),
    h("p", {}, on
      ? "CTY sends anonymous statistics about how it is used: which steps are reached, which checks come up, and whether HMRC accepted a return. They never contain your figures, names, references or anything you type."
      : "CTY does not send statistics."),
    toggle,
  ];
}

/** The same choice in About, to change it. */
function renderReportsSetting(): HTMLElement[] {
  if (!errorReportsOn) return [];
  const on = reportsChoice === "on";
  const toggle = h("button", { class: "secondary" }, on ? "Stop sending error reports" : "Send error reports");
  toggle.addEventListener("click", () => setReportsChoice(on ? "off" : "on"));
  return [
    h("h3", {}, "Error reports"),
    h("div", { class: "error-report" },
      h("p", {}, `${on ? REPORTS_COPY.on : REPORTS_COPY.off} ${REPORTS_COPY.what}`),
      reportExample(),
      toggle),
  ];
}

window.addEventListener("error", (ev) => reportError(ev.error ?? ev.message));
window.addEventListener("unhandledrejection", (ev) => reportError(ev.reason));

// ---------- updates ----------

/**
 * Set while an update the owner accepted at launch downloads and installs
 * (the Rust core asks before the window opens); CTY then restarts.
 */
let updatingTo: { version: string; percent: number | null } | null = null;

function renderUpdating(u: { version: string; percent: number | null }): HTMLElement {
  return h("div", { class: "updating" },
    h("h2", {}, `Updating to CTY ${u.version}`),
    h("p", {}, u.percent === null ? "Downloading…" : `Downloading… ${u.percent}%`),
    h("p", { class: "muted" }, "CTY restarts when the update is installed. Your return in progress is kept."));
}

// ---------- the tip ask (D17) ----------

/** The compile-time tip page, from the Rust core; null asks for nothing. */
let tipUrl: string | null = null;
/** Set while the browser could not be opened, so the page address is shown instead. */
let tipOpenFailed = false;

function renderTip(lead: string): HTMLElement | null {
  if (!tipUrl) return null;
  const give = h("button", { class: "secondary" }, TIP_COPY.button);
  give.addEventListener("click", () => {
    track("tip_opened");
    invoke("open_tip_page").then(
      () => { if (tipOpenFailed) { tipOpenFailed = false; render(); } },
      () => { tipOpenFailed = true; render(); });
  });
  const card = h("div", { class: "card tip" },
    h("h3", {}, TIP_COPY.heading),
    h("p", {}, lead),
    give,
    h("p", { class: "muted" }, TIP_COPY.small));
  if (tipOpenFailed) card.append(h("p", { class: "muted" }, TIP_COPY.fallback, " ", h("code", {}, tipUrl)));
  return card;
}

// ---------- the updates list (D39) ----------

/** Set while the browser could not be opened, so the page address is shown instead. */
let updatesOpenFailed = false;

/** The way to the updates list on CTY's website. Nothing is counted or sent. */
function renderUpdates(): HTMLElement {
  const open = h("button", { class: "secondary" }, UPDATES_COPY.button);
  open.addEventListener("click", () => {
    invoke("open_updates_page").then(
      () => { if (updatesOpenFailed) { updatesOpenFailed = false; render(); } },
      () => { updatesOpenFailed = true; render(); });
  });
  const card = h("div", { class: "card updates" },
    h("h3", {}, UPDATES_COPY.heading),
    h("p", {}, UPDATES_COPY.lead),
    open,
    h("p", { class: "muted" }, UPDATES_COPY.small));
  if (updatesOpenFailed) card.append(h("p", { class: "muted" }, UPDATES_COPY.fallback, " ", h("code", {}, UPDATES_PAGE)));
  return card;
}

function renderOutcome(outcome: any): HTMLElement {
  const div = h("div", {});
  if (outcome.state === "accepted") {
    div.append(h("div", { class: "status accepted" },
      testInLive
        ? "Test in Live passed — HMRC validated the return in full. Nothing was filed."
        : `HMRC accepted the return: it is filed. HMRC's reference: ${outcome.correlation_id}.`));
  } else if (outcome.state === "rejected") {
    div.append(h("div", { class: "status rejected" }, "HMRC rejected the return. Nothing was filed. The errors:"));
    for (const err of outcome.errors ?? []) {
      const ex = explainError(err);
      const shownText = err.text || ex.ruleText || "(no message)";
      const item = h("div", { class: "error-item" },
        h("div", {}, `${err.number ? `[${err.number}] ` : ""}${shownText}`));
      // HMRC's canonical rule text, when it adds to what the response said.
      if (ex.ruleText && err.text && ex.ruleText !== err.text) {
        item.append(h("div", { class: "muted" }, `Rule: ${ex.ruleText}`));
      }
      if (ex.guidance) item.append(h("div", { class: "muted" }, ex.guidance));
      if (ex.boxes.length > 0) {
        item.append(h("div", { class: "muted" }, `CT600 box${ex.boxes.length > 1 ? "es" : ""} ${ex.boxes.join(", ")}`));
      }
      if (ex.step !== undefined && ex.stepLabel && ex.stepLabel !== STEPS[step]) {
        const target = ex.step;
        const go = h("button", { class: "secondary" }, `Go to ${ex.stepLabel}`);
        go.addEventListener("click", () => { step = target; prepared = null; outcomes = []; render(); });
        item.append(go);
      }
      div.append(item);
    }
    div.append(h("p", { class: "muted" }, "Fix it and file again. A rejected return is not filed, so filing again is safe."));
  } else {
    div.append(h("div", { class: "status gateway-error" },
      "The return was not sent. This is a connection or sign-in problem, not an error in your return."));
    let explained = false;
    for (const err of outcome.errors ?? []) {
      const item = h("div", { class: "error-item" }, `${err.number ? `[${err.number}] ` : ""}${err.text}`);
      const ex = explainError(err);
      if (ex.guidance) { item.append(h("div", { class: "muted" }, ex.guidance)); explained = true; }
      div.append(item);
    }
    const connection = (outcome.errors ?? []).every((e: { kind?: string }) => e.kind === "connection");
    if (!explained && !connection) div.append(h("p", { class: "muted" },
      "Check your Government Gateway user ID and password (the ones used for Corporation Tax online), and your internet connection, then file again."));
  }
  return div;
}

// ---------- the filing record (D21) ----------

/** Where this session's last export went, until dismissed or another fails. */
let lastExport: { dir: string; complete: boolean } | null = null;
/** Every folder this session tried to export to and file it tried to open, kept only so that error reports leave them out, and never cleared. */
const pathsPicked: string[] = [];
/** Set while an export is being written. */
let exporting = false;
/** Why the last export, or showing its folder, failed. */
let exportError = "";
/** Test build only: the folder the picker "returns", and what a save wrote. */
let testSaveFolder: string | null = null;
let testWritten: Record<string, string> = {};

function longDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

const DRAFT_STATE = "Draft — not filed.";

/** The return's state alone, as the sidebar shows it on every screen (D21). The date is kept on one line. */
function returnState(): string {
  const filing = state.hmrcFiling;
  // True from File until HMRC answers or CTY stops asking, and while a reply is fetched.
  if (!filing) return withHmrc() ? "Waiting for HMRC's answer." : DRAFT_STATE;
  const on = longDate(filing.filedOn).replace(/ /g, "\u00a0");
  return `Filed with HMRC on ${on}${filing.source === "hmrc" ? "" : ", as recorded by the company"}.`;
}

/** The status line at the top of every document: draft, or filed and how we know. */
function documentStatus(): string {
  const filing = state.hmrcFiling;
  if (!filing) return DRAFT_STATE;
  if (filing.source === "hmrc") {
    const refs = filing.references ?? [];
    return `Filed with HMRC on ${longDate(filing.filedOn)}.${refs.length ? ` HMRC's reference: ${refs.join(", ")}.` : ""}`;
  }
  return `Filed with HMRC on ${longDate(filing.filedOn)}, as recorded by the company. HMRC's acknowledgment is in the company's HMRC online account.`;
}

/**
 * The readable documents, and with HMRC's acceptance the exact submissions
 * and replies, named as the exported folder holds them.
 */
function recordFiles(evidence?: { sent: string[]; replies: (string | undefined)[] }): Record<string, string> {
  const files: Record<string, string> = {};
  if (!prepared) return files;
  if (prepared.accountsHtml !== undefined) files["accounts.html"] = prepared.accountsHtml;
  const multi = prepared.parts.length > 1;
  prepared.parts.forEach((part, i) => {
    const suffix = multi ? `-${i + 1}` : "";
    files[`ct600${suffix}.html`] = ct600Html(part.boxes, documentStatus(), part.label, taxToPayLine(part.computation.totalTaxPayable, part.periodEnd));
    if (part.computationsHtml !== undefined) files[`computations${suffix}.html`] = part.computationsHtml;
    if (part.explanationText !== undefined) files[`note-in-place-of-computation${suffix}.txt`] = part.explanationText.join("\n\n") + "\n";
    if (evidence) {
      files[`submission${suffix}.xml`] = evidence.sent[i] ?? part.submissionXml;
      const reply = evidence.replies[i];
      if (reply) files[`response${suffix}.xml`] = reply;
    }
  });
  return files;
}

/**
 * HMRC has accepted every return: keep the filing at once, with the files
 * as filed, so closing CTY cannot lose it and the return cannot be sent twice.
 */
function recordAcceptance(): void {
  if (state.hmrcFiling || testInLive || !prepared) return;
  if (outcomes.length !== prepared.parts.length || !outcomes.every((o) => o.outcome?.state === "accepted")) return;
  const references = outcomes.map((o) => String(o.outcome.correlation_id ?? "")).filter(Boolean);
  state.hmrcFiling = { filedOn: new Date().toISOString().slice(0, 10), source: "hmrc", references };
  state.hmrcFiling.files = recordFiles({
    sent: sentSubmissions ?? prepared.parts.map((p) => p.submissionXml),
    replies: outcomes.map((o) => o.outcome.response_xml || undefined),
  });
  preparedInputFingerprint = JSON.stringify(state);
  keepReturn();
}

/**
 * A folder name in words, from the company and period, safe on macOS and
 * Windows. A full stop in front would hide the folder on macOS and Linux, and
 * Tauri refuses the page such a name there, so those are left off.
 */
function folderName(): string {
  const name = (state.company.name || "Company").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim()
    .replace(/^[. ]+$/, "Company").replace(/^[. ]+/, "");
  const end = state.company.periodEnd ?? "";
  const period = /^\d{4}-\d{2}-\d{2}$/.test(end) ? `, period to ${longDate(end)}` : "";
  return `${name} — CT600${period}${state.hmrcFiling ? "" : " (draft)"}`;
}

/**
 * Ask where to put the folder (Documents by default), then make a new
 * folder there named for the return, so the files never land loose. None is
 * made once another return is on screen.
 */
async function newFolder(exported: ReturnInput): Promise<string | null> {
  let parent: string | null;
  if (import.meta.env.MODE === "test") {
    parent = testSaveFolder;
  } else {
    let start: string | undefined;
    try { start = await documentDir(); } catch { start = undefined; }
    // Recursive: the files go in a new folder beneath the one chosen, and the
    // page may touch only what the owner picks (capabilities/default.json).
    const picked = await openDialog({ directory: true, recursive: true, title: "Choose where to put the return's folder", ...(start ? { defaultPath: start } : {}) });
    parent = typeof picked === "string" ? picked : null;
  }
  if (!parent || state !== exported) return null;
  const base = `${parent}/${folderName()}`;
  // Each name is kept before anything can fail there: no word of it may reach an error report.
  pathsPicked.push(base);
  if (import.meta.env.MODE === "test") return base;
  let dir = base;
  for (let n = 2; await exists(dir); n++) {
    dir = `${base} (${n})`;
    pathsPicked.push(dir);
  }
  // Not recursive, so it fails if the folder is there after all: CTY takes
  // away only a folder it made.
  await mkdir(dir);
  return dir;
}

/** Writes an export into the folder just made for it, whole or not at all. */
async function writeFiles(dir: string, files: Record<string, string>): Promise<void> {
  if (import.meta.env.MODE === "test") {
    testWritten = Object.fromEntries(Object.entries(files).map(([name, text]) => [`${dir}/${name}`, text]));
    return;
  }
  try {
    for (const [name, text] of Object.entries(files)) await writeTextFile(`${dir}/${name}`, text);
  } catch (e) {
    // The folder is this export's own: a part-written one is taken away again.
    await remove(dir, { recursive: true }).catch(() => undefined);
    throw e;
  }
}

/** The return itself, which Open reads back: the figures, any filing record, and the computation. */
function returnFile(): string {
  return JSON.stringify({ input: state, ...(prepared ? { computation: prepared.computation } : {}) }, null, 2);
}

/**
 * Export (D21): a new folder of copies. The return file always; the
 * readable documents once the return is complete; the files as filed, with
 * HMRC's acknowledgment, once HMRC has accepted it.
 */
async function exportReturn(): Promise<void> {
  if (exporting) return;
  exporting = true;
  exportError = "";
  const exported = state;
  let notBuilt = false;
  try {
    const filing = state.hmrcFiling;
    const complete = !validate(state).some((f) => f.severity === "error");
    const current = prepared !== null && (preparedInputFingerprint === JSON.stringify(state) || filing !== undefined);
    if (complete && !current && !filing?.files) {
      const fingerprint = JSON.stringify(state);
      const built = await prepare(state, prepareOptions()).catch((e) => { notBuilt = true; throw e; });
      // Another return is on screen now, and its export has not been asked for.
      if (state !== exported) return;
      prepared = built;
      preparedInputFingerprint = fingerprint;
      sentSubmissions = undefined;
      confirmedAccuracy = false;
    }
    const files: Record<string, string> = filing?.files ? { ...filing.files } : complete ? recordFiles() : {};
    files["return.cty"] = returnFile();
    const dir = await newFolder(exported);
    if (!dir) return;
    await writeFiles(dir, files);
    if (filing) filing.exportedTo = dir;
    lastExport = { dir, complete };
    keepReturn();
    track("exported");
  } catch (e) {
    reportError(notBuilt ? new Error(NOT_BUILT) : e);
    if (notBuilt && state !== exported) return;
    exportError = `The return could not be exported: ${String(e)}`;
    lastExport = null;
  } finally {
    exporting = false;
    render();
  }
}

function showFolderButton(dir: string): HTMLElement {
  const show = h("button", { class: "secondary" }, "Show the folder") as HTMLButtonElement;
  show.addEventListener("click", () => {
    invoke("show_folder", { path: dir }).catch((e) => { exportError = `The folder could not be shown: ${String(e)}`; render(); });
  });
  return show;
}

/** Where the export went, at the top of whichever screen it was made from. */
function renderExported(): HTMLElement | null {
  if (!lastExport && !exportError) return null;
  const card = h("div", { class: "card exported" });
  if (lastExport) {
    card.append(h("p", {}, `Exported to ${lastExport.dir}`));
    if (!lastExport.complete) card.append(h("p", { class: "muted" }, "The CT600, accounts and tax computation are added once the return is complete."));
  }
  if (exportError) card.append(h("p", { class: "status rejected" }, exportError));
  const done = h("button", { class: "secondary" }, "Done") as HTMLButtonElement;
  done.addEventListener("click", () => { lastExport = null; exportError = ""; render(); });
  card.append(h("div", { class: "step-actions" }, ...(lastExport ? [showFolderButton(lastExport.dir)] : []), done));
  return card;
}

/**
 * What the company owes, and by when, one line per return (plan 1.8): a long
 * period's two returns each have their own date.
 */
function taxToPayLines(): HTMLElement[] {
  const parts = filingPlan(state).parts;
  return parts.map((part) => h("p", { class: "to-pay" },
    `${parts.length > 1 ? `${part.label}: ` : ""}${taxToPayLine(part.computation.totalTaxPayable, part.input.company.periodEnd)}`));
}

function renderTaxToPay(): HTMLElement {
  return h("div", { class: "card" }, ...taxToPayLines());
}

/**
 * When these accounts are due at Companies House: the register's date when
 * it is for this period, otherwise worked out from the dates (s442).
 */
function accountsDueBy(): string {
  const p = chCheck?.profile;
  if (p?.nextAccountsDueBy && p.nextAccountsMadeUpTo === state.company.periodEnd) return p.nextAccountsDueBy;
  return accountsDueDate(state.company.periodStart, state.company.periodEnd, state.eligibility?.identity?.registerIncorporated);
}

/** After filing: what to pay and how, then what is still to do. */
function afterFilingLines(): HTMLElement[] {
  const lines: HTMLElement[] = [];
  const parts = filingPlan(state).parts;
  if (parts.some((part) => part.computation.totalTaxPayable > 0)) {
    lines.push(h("p", { class: "pay-how" },
      "Pay HMRC from the company's bank account, using the 17-character payment reference on HMRC's " +
        "notice to file or in the company's HMRC online account." +
        (parts.length > 1 ? " Each return has its own reference." : "") +
        " Search GOV.UK for “Pay your Corporation Tax bill”."));
  }
  let due = "";
  try {
    const iso = accountsDueBy();
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) due = longDate(iso);
  } catch {
    /* dates not usable: say what to do without a date */
  }
  lines.push(h("p", { class: "next-step" }, due
    ? `Next: file the accounts at Companies House by ${due}.`
    : "Next: file the accounts at Companies House."));
  return lines;
}

function renderFiled(): HTMLElement {
  const filing = state.hmrcFiling!;
  const card = h("div", { class: "card", "data-hmrc": "" }, h("h2", {}, "Filed with HMRC"),
    h("div", { class: "status accepted" }, documentStatus()), ...taxToPayLines(), ...afterFilingLines());
  card.append(h("p", {}, "Export the return for the company's records."));
  const exportBtn = h("button", { class: filing.exportedTo ? "secondary" : "primary" }, "Export…") as HTMLButtonElement;
  exportBtn.disabled = exporting;
  exportBtn.addEventListener("click", () => void exportReturn());
  card.append(exportBtn);
  if (filing.exportedTo && !lastExport) {
    card.append(h("div", { class: "saved-to" }, h("p", {}, `Last exported to ${filing.exportedTo}`), showFolderButton(filing.exportedTo)));
  }
  if (filing.source === "owner") {
    const undo = h("button", { class: "secondary" }, "This return was not filed") as HTMLButtonElement;
    undo.addEventListener("click", () => { delete state.hmrcFiling; render(); });
    card.append(h("p", { class: "muted" }, "Recorded as filed by mistake? Undo it to file the return."), undo);
  }
  if (!submitting && askAfterFiling(testInLive, outcomes, prepared?.parts.length ?? 0)) {
    const tip = renderTip(TIP_COPY.afterFiling);
    if (tip) card.append(tip);
    card.append(renderUpdates());
  }
  return card;
}

/** For a return filed before CTY kept a record, or filed another way. */
function renderRecordFiled(): HTMLElement {
  const date = h("input", { type: "date", value: new Date().toISOString().slice(0, 10), "data-non-return": "filing-record" }) as HTMLInputElement;
  const record = h("button", { class: "secondary" }, "Record as filed") as HTMLButtonElement;
  record.addEventListener("click", () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date.value)) return;
    state.hmrcFiling = { filedOn: date.value, source: "owner" };
    render();
  });
  return h("details", { class: "card record-filed" },
    h("summary", {}, "Have you already filed this return with HMRC?"),
    h("p", {}, "Record the date it was filed. The figures are then kept as filed, ready to export."),
    labelled("Date filed", date), record);
}

function renderLockedNotice(): HTMLElement {
  const filing = state.hmrcFiling!;
  const go = h("button", { class: "secondary" }, "Go to Review & file") as HTMLButtonElement;
  go.addEventListener("click", () => { step = STEPS.indexOf("Review & file"); render(); });
  return h("div", { class: "card filed-notice" },
    h("p", {}, `This return was filed with HMRC on ${longDate(filing.filedOn)}. Its figures are kept as filed. To start another return, choose New….`),
    go);
}

// ---------- save / load ----------

function serializeReturn(): string {
  return JSON.stringify({ input: state }, null, 2);
}

/**
 * Open and New replace the one return CTY keeps, so they ask first, unless
 * there is nothing to lose. A filed return not yet exported says so.
 */
async function confirmReplace(action: "open" | "new"): Promise<boolean> {
  if (JSON.stringify(state) === JSON.stringify(emptyInput())) return true;
  const opening = action === "open";
  const unexported = state.hmrcFiling && !state.hmrcFiling.exportedTo;
  const lead = unexported
    ? `This return is filed and has not been exported. ${opening ? "Opening another return" : "A new return"} replaces it.`
    : `${opening ? "Opening another return" : "A new return"} replaces the one CTY is keeping.`;
  return ask(`${lead} To keep it, choose Cancel, then Export.`, {
    title: opening ? "Open another return?" : "Start a new return?",
    kind: "warning",
    okLabel: opening ? "Open" : "Start a new return",
    cancelLabel: "Cancel",
  });
}

/** In a window of its own, so the owner sees it from any screen and nothing on screen is touched. */
async function sayNotOpened(why: keyof typeof NOT_OPENED): Promise<void> {
  await message(NOT_OPENED[why], { title: NOT_OPENED_TITLE, kind: "error" });
}

/** Asks to replace the return only once the file is known to hold another. */
async function loadReturn(): Promise<void> {
  const path = await openDialog({ filters: [{ name: "CTY return", extensions: ["cty", "json"] }] });
  if (typeof path !== "string") return;
  pathsPicked.push(path);
  let text: string;
  try {
    text = await readTextFile(path);
  } catch (e) {
    reportError(e);
    return sayNotOpened("unreadable");
  }
  const input = readSavedReturn(text);
  if (typeof input === "string") return sayNotOpened(input);
  if (!(await confirmReplace("open"))) return;
  if (!adoptSavedReturn(input)) await sayNotOpened("unusable");
}

/**
 * The return in progress is kept in CTY's own storage as it is typed, and
 * the app reopens on it (D19). The Gateway password is never part of it.
 */
const KEPT_KEY = "cty-return";
function keepReturn(): void {
  try { localStorage.setItem(KEPT_KEY, JSON.stringify({ input: state, step })); } catch { /* storage full or refused: the file save still works */ }
  noteReturnKept(Boolean(state.company.name) || !noFiguresEntered(state));
}
function restoreKeptReturn(): void {
  try {
    const kept = parseSaved(localStorage.getItem(KEPT_KEY) ?? "0");
    const input = kept && readReturnInput(kept.input);
    if (!input) return;
    state = input;
    if (Number.isInteger(kept.step) && kept.step >= 0 && kept.step < STEPS.length) step = kept.step;
  } catch { /* a kept return from another version is not read */ }
}

async function newReturn(): Promise<void> {
  if (!(await confirmReplace("new"))) return;
  state = emptyInput();
  grassrootsOpened = false;
  propertyOpened = false;
  forgetReturn();
  step = 0;
  auxView = null;
  prepared = null;
  preparedInputFingerprint = null;
  outcomes = [];
  replyCheck = null;
  recoveredFrom = null;
  confirmedAccuracy = false;
  confirmedNoLiability = false;
  lastExport = null;
  exportError = "";
  render();
}

/**
 * Puts a saved return in place of the one on screen. If it can't be shown,
 * the one before is put back, and the report says that alone: the error may
 * quote the file.
 */
function adoptSavedReturn(input: ReturnInput): boolean {
  const before = [
    state, grassrootsOpened, propertyOpened, prepared, preparedInputFingerprint, outcomes, sentSubmissions,
    confirmedAccuracy, confirmedNoLiability, lastExport, exportError,
  ] as const;
  state = input;
  grassrootsOpened = false;
  propertyOpened = false;
  prepared = null;
  preparedInputFingerprint = null;
  // Another return's answers, ticks and copies never carry over to this one.
  outcomes = [];
  sentSubmissions = undefined;
  confirmedAccuracy = false;
  confirmedNoLiability = false;
  lastExport = null;
  exportError = "";
  try {
    render();
    return true;
  } catch {
    [
      state, grassrootsOpened, propertyOpened, prepared, preparedInputFingerprint, outcomes, sentSubmissions,
      confirmedAccuracy, confirmedNoLiability, lastExport, exportError,
    ] = before;
    render();
    reportError(new Error("a saved return could be read but not shown"));
    return false;
  }
}

// ---------- shell ----------

const RENDERERS = [renderEligibility, renderCompany, renderIncome, renderAllowances, renderBalanceSheet, renderReview, renderCompaniesHouse];

// ---------- first-run notice, help & about ----------

let noticeAccepted = localStorage.getItem("cty-notice-accepted") === "1";
let auxView: "help" | "about" | null = null;

function renderNotice(): HTMLElement {
  const card = h("div", { class: "card" },
    h("p", {},
      "CTY is free software that helps you prepare and file your own company's " +
        "Corporation Tax return directly with HMRC. Everything runs on this computer. " +
        "Your figures and your sign-in are never sent to anyone except HMRC." +
        (statisticsAvailable()
          ? " CTY sends anonymous usage statistics, never your figures or details. You can switch them off in About."
          : "")),
    h("p", {},
      "CTY gives no tax advice and is not HMRC. You are responsible for the accuracy " +
        "of everything you file, exactly as if you had filled in the forms yourself. " +
        "When your company's affairs don't fit the cases CTY handles, CTY says so. " +
        `${OTHER_SOFTWARE}`),
    h("p", {},
      "CTY is licensed under the GNU General Public License v3. CTY comes with " +
        "ABSOLUTELY NO WARRANTY: to the extent permitted by law, the authors accept " +
        "no liability for damages arising from its use. The full licence is in the " +
        "LICENSE file distributed with CTY."),
  );
  const btn = h("button", { class: "primary" }, "Continue");
  btn.addEventListener("click", () => {
    localStorage.setItem("cty-notice-accepted", "1");
    noticeAccepted = true;
    render();
  });
  card.append(btn);
  return card;
}

function renderHelp(): HTMLElement {
  const section = (title: string, ...paragraphs: (string | HTMLElement)[]) =>
    h("section", {}, h("h2", {}, title), ...paragraphs.map((p) => (typeof p === "string" ? h("p", {}, p) : p)));
  return h("div", { class: "card help" },
    h("h1", {}, "Help"),

    section("What to have ready",
      h("ul", {},
        h("li", {}, "The company's registration number and its 10-digit UTR (on letters from HMRC)."),
        h("li", {}, "The Government Gateway sign-in enrolled for Corporation Tax for this company."),
        h("li", {}, "The period's figures: income, expenses by category, and the balance sheet."),
        h("li", {}, "If the company has filed before: last year's tax computation, for any losses and equipment value carried forward."),
      ),
    ),

    section("Your company",
      "Type the registration number and CTY fills in the company's name, kind and accounting period from the public Companies House page. It also fills in “Principal activity of the company”. You can change any of them.",
      `Then read the list of situations CTY can't prepare a return for and tick to confirm none applies. If one does, CTY can't prepare this return. ${OTHER_SOFTWARE}`),

    section("Company details",
      "Check the accounting period. The UTR is on any Corporation Tax letter from HMRC. The director named here signs off the accounts and the return."),

    section("Income & expenses",
      h("p", {}, "Enter each expense category's total from the accounts, leaving out Corporation Tax: it isn't a cost. ",
        ...withGuidance("Then enter how much of them went on costs HMRC doesn't allow, such as entertaining clients, fines or a director's personal costs.", "costs"),
        " CTY does the sums."),
      "Rent from property goes in “Gross property income, including rent”, up to £5,200 a year. Donations to charities and Community Amateur Sports Clubs (CASCs), and grassroots sport payments, go under “Costs HMRC doesn't allow against tax”. They don't count as costs, but they reduce the profit taxed, though not below zero.",
      "If the company was dormant — no trade and no income of any kind — leave every figure at zero. On Review & file, tick that it was dormant: HMRC then needs no accounts or tax computation with the return."),

    section("Allowances & losses",
      "Enter equipment the company bought to keep and use, anything it sold, and any value carried forward from last year's tax computation. Cars have their own boxes. CTY works out the allowances, and the step ends with the Corporation Tax for the period and how it is worked out. Review & file shows the same.",
      "If the period made a loss, CTY carries it forward against future profits. You can instead use it now: against this period's other income, or against last year's profits for a repayment.",
      "If a shareholder, or a relative or business partner of one, owed the company money at the period end, enter it under “Loans to directors and shareholders”. " +
        `It also goes in ${bsRowNamed("debtors")} on Balance sheet. ` +
        "The company pays tax on it at 33.75%, refunded when the loan is repaid."),

    section("Balance sheet",
      "Enter the period-end figures from the accounts. " +
        `Money a director has lent the company goes in ${bsRowNamed("creditorsDueWithinOneYear")}, with any Corporation Tax still owed for earlier periods. ` +
        "Leave out this period's Corporation Tax: CTY adds it. " +
        `Money a director owes the company (an overdrawn director's loan account) goes in ${bsRowNamed("debtors")}. ` +
        "The profit and loss reserve is worked out for you from the reserve at the end of the previous period, this period's profit after tax and any dividends. If this isn't the company's first period of accounts, the previous period's column is entered alongside."),

    section("Review & file",
      "Every box of the Corporation Tax return (the CT600) is shown by number, with the accounts and tax computation CTY has produced. Check them: HMRC checks that a return follows its rules, not that the figures are right. Nothing is sent until you tick the declarations and press File the return.",
      "Export puts the return, accounts and tax computation in a new folder, marked as drafts. They open in any web browser.",
      "If HMRC rejects the return, nothing was filed. Each error names the box and the step to fix. Fix it and file again.",
      "Once HMRC accepts the return, it is kept as filed, even if you close CTY. Export it for the company's records: the folder holds the return, accounts, tax computation and HMRC's acknowledgment.",
      "Did you file a return before CTY kept a record of it? Record it on Review & file with the date it was filed, then export it.",
      "CTY keeps your return as you type, so you can close it and carry on later. Export makes a folder with a copy of the return that Open brings back, on this computer or another. New… starts an empty one."),

    section("Companies House",
      "The accounts also need filing at Companies House, with your usual WebFiling sign-in. The last step lays your figures out in WebFiling's order to copy from. A community interest company files through the CIC service instead, with form CIC34, which CTY does not prepare.",
      "A dormant company files dormant company accounts there if it has never traded, otherwise micro-entity accounts."),

    // Headed as the link that brings the owner here (D34).
    h("section", { id: "gotchas" },
      h("h2", {}, "Less common cases"),
      ...(Object.keys(GOTCHAS) as GotchaCard[]).map((card) =>
        h("div", { id: `gotchas-${card}`, class: "gotchas" },
          h("h3", {}, GOTCHA_CARDS[card]),
          ...GOTCHAS[card].map((g) => h("div", { class: "gotcha" }, h("h4", {}, g.title), h("p", {}, g.text))),
          // The source the group's entries summarise (D36).
          ...(GOTCHA_GUIDANCE[card] ? [h("p", {}, ...withGuidance("Each answer above follows HMRC's rules.", GOTCHA_GUIDANCE[card]!))] : [])))),

    section("If CTY can't prepare your return",
      "Some companies need a return CTY doesn't prepare, such as one with audited accounts, or one that sold an investment for more than it paid. " +
        "When your answers or figures show this, CTY says so beside them and goes no further.",
      `Nothing is wrong with your figures: the return needs rules or pages CTY doesn't cover. ${OTHER_SOFTWARE}`),

    section("Problems and questions",
      "To report a problem with CTY, write it up at github.com/tow/cty/issues (you need a free GitHub account). For tax questions, see GOV.UK or ask an accountant."),
  );
}

/**
 * The About: what CTY is for, who it serves and who it refuses — the refusals
 * drawn from the same lists the form signposts, so the two cannot drift —
 * then the licence and attributions.
 */
function renderAbout(): HTMLElement {
  const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
  return h("div", { class: "card about" },
    h("h2", {}, `CTY ${PRODUCT_VERSION}`),
    h("p", {},
      "CTY prepares a UK micro-company's CT600, accounts and tax computation on your own computer, shows you every figure, " +
        "and files them with HMRC using the company's own Government Gateway sign-in. " +
        "The return and your sign-in go to HMRC and nowhere else."),
    h("p", {},
      "CTY exists because HMRC's free filing service closed on 31 March 2026. " +
        "Since then a company needs software to file, and the smallest companies were left to buy some. " +
        "CTY is free and open source, so that a legal duty does not come with a subscription."),
    h("h3", {}, "Who CTY is for"),
    h("p", {},
      "A private company limited by shares or by guarantee, including a community interest company that trades, preparing its own micro-entity accounts. " +
        "One business and a 12-month accounting period (a long first period is filed as the two returns HMRC expects). " +
        "The ordinary things that happen to such a company are covered: a loss, a director's loan, a donation, some equipment, a little rent. " +
        "A dormant company files its nil return the same way, and so does a Community Amateur Sports Club (CASC) set up as a company, with its CT600E."),
    h("h3", {}, "Who CTY is not for"),
    h("p", {}, "CTY prepares returns for private limited companies only, not for:"),
    h("ul", {}, ...Object.entries(REFUSED_ENTITY_LABELS).filter(([id]) => id !== "other").map(([, label]) => h("li", {}, capital(label)))),
    h("p", {}, "Nor can CTY prepare the return for a company that:"),
    h("ul", {}, ...SITUATION_EXCLUSIONS.map((x) => h("li", {}, x.text))),
    h("p", {}, OTHER_SOFTWARE),
    ...(tipUrl ? [renderTip(TIP_COPY.about)!] : []),
    renderUpdates(),
    ...renderStatisticsSetting(),
    ...renderReportsSetting(),
    h("h3", {}, "Licence and credits"),
    h("p", {}, "Free, open-source software. Not affiliated with, or endorsed by, HM Revenue & Customs or Companies House."),
    h("p", {},
      "Copyright © 2026 Datamediate Oy. Licensed under the GNU General Public " +
        "License v3: you may use, study, share and improve CTY, which comes with " +
        "ABSOLUTELY NO WARRANTY. The full licence is below."),
    h("details", { class: "licence" }, h("summary", {}, "Read the full licence"), h("pre", {}, LICENSE_TEXT)),
    h("p", {},
      "Built on the protocol work of cybermaggedon/ct600, © 2020–2026 Cyberapocalypse Limited (GPL-3.0). " +
        "CTY's GovTalk and IRmark code was adapted from that open-source implementation, and it checks CTY's output as an independent oracle in CI. " +
        "CT600 schemas and business rules © Crown copyright, from HMRC's published technical pack."),
    h("p", { class: "muted" }, "Download CTY from datamediate.com/cty, which links to the official releases, and from nowhere else."),
  );
}

let endpointBanner = "";
let endpointIsTest = false;

// ---------- product statistics (D25) ----------

/** The step on screen and since when, so leaving it says how long it took. */
let viewedStep: number | null = null;
let viewedSince = Date.now();
let viewedAux: string | null = null;

function trackView(): void {
  if (!noticeAccepted) return;
  if (auxView === "help" && viewedAux !== "help") track("help_opened", { from_step: stepCode(STEPS[step]!) });
  viewedAux = auxView;
  if (auxView || step === viewedStep) return;
  if (viewedStep !== null) {
    track("step_left", { step: stepCode(STEPS[viewedStep]!), seconds: Math.min(100_000, Math.round((Date.now() - viewedSince) / 1000)) });
  }
  viewedStep = step;
  viewedSince = Date.now();
}

/**
 * A refusal turns the return away: its code, where, and how long the owner
 * had spent. Any other finding with a code shows where owners stumble.
 * Unanswered questions are the return not yet finished, and are not sent.
 */
function trackFindings(findings: ReturnType<typeof validate>): void {
  if (!statisticsOn()) return;
  for (const f of findings) {
    if (f.severity !== "error" || !f.code || f.code.startsWith("scope.unanswered")) continue;
    const where = stepCode(STEPS[stepOfField(f.field)] ?? STEPS[step]!);
    if (f.code.startsWith("scope.")) track("refused", { code: f.code, step: where, minutes: minutesSinceStart() }, `refused:${f.code}`);
    else track("finding_shown", { code: f.code, step: where }, `finding:${f.code}`);
  }
  if (step === STEPS.indexOf("Review & file") && !validate(state).some((f) => f.severity === "error")) track("review_clean", {}, "review_clean");
}

/** The facts behind the submitted event's bands. */
function submittedFacts(p: PreparedReturn): { kind: "trading" | "dormant" | "club"; parts: number; periodDays: number; turnover: number } {
  const start = Date.parse(state.company.periodStart);
  const end = Date.parse(state.company.periodEnd);
  return {
    kind: isCasc(state) ? "club" : isDormant(state) ? "dormant" : "trading",
    parts: p.parts.length,
    periodDays: Number.isFinite(end - start) ? Math.round((end - start) / 86_400_000) + 1 : 365,
    turnover: p.parts.reduce((sum, part) => sum + (part.computation?.turnover ?? 0), 0),
  };
}

/** The return last drawn, and the box being typed in while the page is drawn again around it. */
let drawnReturn: ReturnInput | null = null;
let typingIn: HTMLInputElement | null = null;

function render(): void {
  syncDerivedFigures();
  trackView();
  // Compact keep-on-top mode belongs to the Companies House step only.
  if (miniMode && step !== 6) {
    void setMiniMode(false);
    return;
  }
  // A re-render of the same view (a box ticked, a section opened) must not
  // move the page: keep the scroll position and the focused control.
  const sameView = renderedView === `${step}/${auxView}/${noticeAccepted}`;
  const scrolled = app.querySelector<HTMLElement>(".content")?.scrollTop ?? 0;
  // Help and About open over the form and go back to the place they were
  // opened from: the same scroll position, and the link that was pressed.
  const formWasShown = renderedView.split("/")[1] === "null";
  if (auxView && formWasShown) {
    leftForm = { step, scroll: scrolled, link: helpAnchor ? helpAnchor.replace("gotchas-", "") as GotchaCard : null };
  }
  const returning = !auxView && !formWasShown && leftForm?.step === step ? leftForm : null;
  if (!auxView) leftForm = null;
  const previousScroll = sameView ? scrolled : returning ? returning.scroll : 0;
  const focused = sameView ? document.activeElement : null;
  const focusedKey = focused?.getAttribute("data-field-control") ?? null;
  // Two boxes can share a key (a loan's name and amount): which of them it is.
  const focusedAt = focusedKey === null ? 0 : controlsOf(focusedKey).indexOf(focused as HTMLElement);
  // A box being typed in is itself put back, so its text and cursor are as
  // the owner left them. Not on another return, whose box is its own.
  typingIn = drawnReturn === state && focused instanceof HTMLInputElement && focused.type !== "checkbox" ? focused : null;
  const cursor = typingIn?.type === "text" ? [typingIn.selectionStart, typingIn.selectionEnd] as const : null;
  drawnReturn = state;
  renderedView = `${step}/${auxView}/${noticeAccepted}`;
  keepReturn();
  errorSlots.clear();
  liveRegions.length = 0;
  app.replaceChildren();

  // ---- sidebar: brand, the stepper, and (without a native menu) the utilities ----
  const nav = h("nav", { class: "steps", "aria-label": "Steps" });
  STEPS.forEach((name, i) => {
    const attrs: Record<string, string> = { class: i === step && !auxView ? "active" : "", "data-step": String(i) };
    if (i === step) attrs["aria-current"] = "step";
    const b = h("button", attrs, h("span", { class: "n" }, String(i + 1)), name) as HTMLButtonElement;
    b.disabled = withHmrc() || !noticeAccepted;
    b.addEventListener("click", () => { step = i; auxView = null; render(); });
    nav.append(b);
  });
  const sidebar = h("aside", { class: "sidebar" },
    h("div", { class: "brand" }, h("img", { src: logoUrl, alt: "" }), h("span", {}, "CTY")),
    nav);
  if (noticeAccepted) {
    sidebar.append(
      h("p", { class: "return-state" }, returnState()),
      h("p", { class: "kept-note" }, "Your return is kept on this computer as you go."),
    );
  }
  if (!nativeMenu && noticeAccepted) {
    const newBtn = h("button", { class: "utility" }, "New…") as HTMLButtonElement;
    newBtn.addEventListener("click", () => void newReturn());
    const saveBtn = h("button", { class: "utility" }, "Export…") as HTMLButtonElement;
    saveBtn.addEventListener("click", () => void exportReturn());
    const loadBtn = h("button", { class: "utility" }, "Open…") as HTMLButtonElement;
    loadBtn.addEventListener("click", loadReturn);
    newBtn.disabled = saveBtn.disabled = loadBtn.disabled = submitting || exporting;
    const helpBtn = h("button", { class: `utility${auxView === "help" ? " active" : ""}` }, "Help");
    helpBtn.addEventListener("click", () => { auxView = auxView === "help" ? null : "help"; render(); });
    const aboutBtn = h("button", { class: `utility${auxView === "about" ? " active" : ""}` }, "About");
    aboutBtn.addEventListener("click", () => { auxView = auxView === "about" ? null : "about"; render(); });
    sidebar.append(h("div", { class: "utilities" }, newBtn, loadBtn, saveBtn, helpBtn, aboutBtn));
  }

  // ---- pane: title, content, status bar ----
  const title = updatingTo ? "Updating CTY" : !noticeAccepted ? "Before you start" : auxView === "help" ? "Help" : auxView === "about" ? "About CTY" : STEPS[step]!;
  const content = h("div", { class: "content" });
  const bar = h("footer", { class: "bar" });
  // The destination is compile-time and the owner cannot change it, so it
  // is stated once, beside the submit button. The bar carries it only when
  // it is a warning: a developer build that files to HMRC's test service.
  bar.append(h("span", { class: `status-line${endpointIsTest ? " test" : ""}` },
    endpointIsTest ? `Developer test build — submissions go to HMRC's test service: ${endpointBanner}` : ""));
  if (updatingTo) {
    content.append(renderUpdating(updatingTo));
  } else if (!noticeAccepted) {
    content.append(renderNotice());
  } else if (auxView) {
    content.append(auxView === "help" ? renderHelp() : renderAbout());
    const back = h("button", { class: "secondary" }, "Back to the form");
    back.addEventListener("click", () => { auxView = null; render(); });
    bar.append(back);
  } else {
    const exported = renderExported();
    if (exported) content.append(exported);
    const waiting = renderAwaitingReply();
    if (waiting) content.append(waiting);
    if (state.hmrcFiling && step < STEPS.indexOf("Review & file")) {
      const locked = h("fieldset", { class: "locked", disabled: "" }, RENDERERS[step]!());
      content.append(renderLockedNotice(), locked);
    } else {
      // A refused legal form is said on Your company and at Review; the
      // steps between keep one line, so no one enters a year of figures
      // for a return CTY will not prepare.
      if (refusedEntity() !== undefined && step > 0 && step < STEPS.indexOf("Review & file")) {
        // Its reason is on Your company: said, with a way there, as every other step's pointer is.
        const go = h("button", { class: "secondary" }, `Go to ${STEPS[0]}`);
        go.addEventListener("click", () => { step = 0; render(); });
        content.append(h("div", { class: "finding refusal" }, `CTY can't prepare a return for this company. ${STEPS[0]} says why. ${OTHER_SOFTWARE}`, go));
      } else if (refusedEntity() === undefined && step < STEPS.indexOf("Review & file")) {
        // The same for a return refused on its figures or answers: the
        // reason stays where it is given, and every other step points there.
        const refusal = validate(state).find(isRefusal);
        const saidHere = refusal !== undefined && (stepOfField(refusal.field) === step
          || (refusal.field === MICRO_ENTITY_FIELD && (step === 2 || step === 4) && microNotice(step === 2 ? "turnover" : "balanceSheet").length > 0));
        if (refusal && !saidHere) {
          const target = STEPS[stepOfField(refusal.field)]!;
          const go = h("button", { class: "secondary" }, `Go to ${target}`);
          go.addEventListener("click", () => goToFinding(refusal.field));
          content.append(h("div", { class: "finding refusal" }, `CTY can't prepare this return. ${target} says why. ${OTHER_SOFTWARE}`, go));
        }
      }
      const shown = RENDERERS[step]!();
      content.append(withHmrc() ? h("fieldset", { class: "locked", disabled: "" }, shown) : shown);
    }
    if (step > 0) {
      const back = h("button", { class: "secondary" }, `Back: ${STEPS[step - 1]}`) as HTMLButtonElement;
      back.disabled = withHmrc();
      back.addEventListener("click", () => { step--; render(); });
      bar.append(back);
    }
    if (step < STEPS.length - 1) {
      // On Review, filing is the thing to do; Companies House comes after it.
      const filingFirst = step === STEPS.indexOf("Review & file") && !state.hmrcFiling;
      const next = h("button", { class: filingFirst ? "secondary" : "primary", "data-next": "" }, `Next: ${STEPS[step + 1]}`) as HTMLButtonElement;
      next.addEventListener("click", () => {
        // Pressing Next shows this step's errors, as leaving each field would;
        // a second press moves on regardless.
        if (step < STEPS.indexOf("Review & file") && revealStepErrors()) return;
        step++;
        render();
      });
      bar.append(next);
    }
  }
  app.append(h("div", { class: "shell" }, sidebar,
    h("main", { class: "pane" }, h("header", { class: "pane-head" }, h("h1", {}, title)), content, bar)));
  // The error-report question is a pop-up over the form, asked once.
  const ask = noticeAccepted && !updatingTo ? renderReportsAsk() : null;
  if (ask) app.append(h("div", { class: "modal-backdrop" }, h("div", { class: "modal", role: "dialog", "aria-modal": "true" }, ask)));
  if (returning?.link) {
    document.querySelector<HTMLElement>(`button.less-common[data-gotchas="${returning.link}"]`)?.focus({ preventScroll: true });
  }
  if (focusedKey) {
    const again = controlsOf(focusedKey)[focusedAt];
    if (again && typingIn) {
      again.replaceWith(typingIn);
      typingIn.focus({ preventScroll: true });
      if (cursor) typingIn.setSelectionRange(...cursor);
    } else again?.focus({ preventScroll: true });
  }
  typingIn = null;
  refreshFindings();
  // After the findings and the Companies House lines are drawn: until then
  // the page is shorter, and the position kept may be past its end.
  content.scrollTop = previousScroll;
  if (hmrcUnseen) showHmrc();
  if (auxView === "help" && helpAnchor) {
    // The card's entries sit near the end of Help and can't always reach
    // the top of the screen, so they are marked as well as scrolled to.
    const entries = document.getElementById(helpAnchor);
    entries?.classList.add("arrived");
    entries?.scrollIntoView({ block: "start" });
    helpAnchor = null;
  }
}

/** True once the native menu bar carries File, Edit and Help; the sidebar then drops its links. */
let nativeMenu = false;
/** The view last rendered, so a re-render of the same one keeps its place. */
let renderedView = "";

/**
 * Under Tauri the file and help actions live where a desktop user looks for
 * them: the menu bar. An Edit menu is what makes copy and paste work in the
 * webview on macOS. Outside Tauri the sidebar keeps text links.
 */
async function installNativeMenu(): Promise<void> {
  const { Menu, Submenu, MenuItem, PredefinedMenuItem } = await import("@tauri-apps/api/menu");
  const item = (text: string, action: () => void, accelerator?: string) =>
    MenuItem.new({ text, action, ...(accelerator ? { accelerator } : {}) });
  const separator = () => PredefinedMenuItem.new({ item: "Separator" });
  const appMenu = await Submenu.new({ text: "CTY", items: [
    await item("About CTY", () => { auxView = "about"; render(); }),
    await separator(),
    await PredefinedMenuItem.new({ item: "Hide", text: "Hide CTY" }),
    await PredefinedMenuItem.new({ item: "HideOthers" }),
    await separator(),
    await PredefinedMenuItem.new({ item: "Quit", text: "Quit CTY" }),
  ] });
  const file = await Submenu.new({ text: "File", items: [
    await item("New…", () => void newReturn(), "CmdOrCtrl+N"),
    await item("Open…", () => void loadReturn(), "CmdOrCtrl+O"),
    await item("Export…", () => void exportReturn(), "CmdOrCtrl+E"),
  ] });
  const edit = await Submenu.new({ text: "Edit", items: [
    await PredefinedMenuItem.new({ item: "Undo" }),
    await PredefinedMenuItem.new({ item: "Redo" }),
    await separator(),
    await PredefinedMenuItem.new({ item: "Cut" }),
    await PredefinedMenuItem.new({ item: "Copy" }),
    await PredefinedMenuItem.new({ item: "Paste" }),
    await PredefinedMenuItem.new({ item: "SelectAll" }),
  ] });
  const help = await Submenu.new({ text: "Help", items: [
    await item("CTY Help", () => { auxView = "help"; render(); }),
  ] });
  const menu = await Menu.new({ items: [appMenu, file, edit, help] });
  await menu.setAsAppMenu();
  nativeMenu = true;
  render();
}

// Outside the Tauri webview (plain browser, tests) these APIs are absent;
// the app still renders, with submission disabled by the missing IPC.
if ("__TAURI_INTERNALS__" in globalThis) installNativeMenu().catch(() => { nativeMenu = false; });
try {
  listen<{ version: string; percent: number | null } | null>("update-progress", (ev) => {
    updatingTo = ev.payload;
    render();
  }).catch(() => {});
  listen<[string, string]>("submission-progress", (ev) => {
    submissionState = ev.payload[0];
    const el = app.querySelector(".status:not(.accepted):not(.rejected)");
    if (el) el.textContent = `${progressText(submissionState)}…`;
  }).catch(() => {});
} catch {
  /* not running under Tauri */
}
try {
  invoke<string | null>("tip_url")
    .then((url) => { tipUrl = url ?? null; render(); })
    .catch(() => {});
} catch {
  /* not running under Tauri */
}
try {
  invoke<boolean>("error_reports_enabled")
    .then((on) => {
      errorReportsOn = on === true;
      setStatisticsAvailable(errorReportsOn);
      noteSession();
      track("app_opened");
      if (errorReportsOn) render();
    })
    .catch(() => {});
} catch {
  /* not running under Tauri */
}
try {
  invoke<[string, boolean]>("endpoint_info")
    .then(([ep, isTest]) => { endpointBanner = ep; endpointIsTest = isTest; render(); })
    .catch(() => render());
} catch {
  /* not running under Tauri */
}

// The question-contract tests drive the real save/load path and read the
// stored answers; nothing here exists outside the test build.
if (import.meta.env.MODE === "test") {
  (globalThis as { __ctyTest?: unknown }).__ctyTest = {
    load: (text: string) => {
      const input = readSavedReturn(text);
      return typeof input !== "string" && adoptSavedReturn(input);
    },
    save: () => serializeReturn(),
    state: () => state,
    showStep: (index: number) => {
      auxView = null;
      step = index;
      render();
    },
    /** HMRC's answers, as a submission would leave them. */
    setOutcomes: (list: { label: string; outcome: unknown }[]) => {
      outcomes = list;
      recordAcceptance();
      render();
    },
    /** Error reports on or off, as the Rust core would report for a build with or without a DSN. */
    setErrorReports: (on: boolean) => {
      errorReportsOn = on;
      render();
    },
    /** Statistics in a build that can send them (D25). */
    setStatistics: (available: boolean) => {
      setStatisticsAvailable(available);
      render();
    },
    /** The statistics events sent this session. */
    statisticsSent: () => sentEvents,
    /** Forget the owner's choice, as on a first run. */
    clearReportsChoice: () => {
      reportsChoice = null;
      localStorage.removeItem(REPORTS_KEY);
      render();
    },
    /** An error, as if it had been thrown. */
    reportError: (e: unknown) => reportError(e),
    /** Reports handed to the Rust core to send. */
    sentReports: () => testSentReports,
    /** The folder the next save goes to, as the folder picker would return it. */
    setSaveFolder: (dir: string | null) => {
      testSaveFolder = dir;
    },
    /** Files the last save wrote: path → content. */
    written: () => testWritten,
    /** An accepted update downloading, as the Rust core reports it. */
    setUpdating: (u: { version: string; percent: number | null } | null) => {
      updatingTo = u;
      render();
    },
    /** Forget which fields were left, as on a fresh start. */
    untouch: () => {
      touched.clear();
      render();
    },
    /** A build's tip page, as the Rust core would report it. */
    setTipUrl: (url: string | null) => {
      tipUrl = url;
    },
    /** The ask on the About or after an accepted filing, for the copy rules. */
    tip: (where: "about" | "afterFiling") => renderTip(TIP_COPY[where]),
    /** The way to the updates list, for the copy rules. */
    updates: () => renderUpdates(),
    /** The balance sheet's rows: field, label and the line saying what goes in it. */
    balanceSheetRows: () => BS_ROWS,
    /** The help, about and first-run notice, rendered for the copy rules. */
    view: (name: "help" | "about" | "notice" | "reports") =>
      name === "help" ? renderHelp() : name === "about" ? renderAbout() : name === "reports" ? (renderReportsAsk() ?? h("div", {})) : renderNotice(),
  };
}

// Every edit is kept as it happens, after the field's own handler has run.
for (const type of ["input", "change"]) document.addEventListener(type, () => queueMicrotask(keepReturn));
// Leaving a field can reveal a check held back while it was being typed in.
document.addEventListener("focusout", refreshSoon);
document.addEventListener("pointerdown", (e) => { pressing = (e as PointerEvent).button === 0; });
// A menu, a drag or another window can take the press and never give it back.
for (const type of ["pointerup", "pointercancel", "contextmenu", "keydown"]) {
  document.addEventListener(type, () => { if (pressing) { pressing = false; refreshSoon(); } });
}
restoreKeptReturn();
render();
