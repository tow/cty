/**
 * App UI (plan §2, §3.7, §3.8): guided form → review → submit, with the
 * explicit submission state machine and error mapping. All tax logic lives
 * in src/ (pure, Tauri-free); this file is only wiring and rendering.
 */

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { save, open as openDialog } from "@tauri-apps/plugin-dialog";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import logoUrl from "./logo.png";
import { SCHEMA_VERSION, type ReturnInput } from "../model/types.ts";
import { compute } from "../engine/compute.ts";
import { validate } from "../engine/refusals.ts";
import { prepare, type PreparedReturn } from "../prepare.ts";
import { explainError } from "../govtalk/rejections.ts";
import { compareWithInput, parseCompanyPage, type ChNote, type CompanyProfile } from "../ch/lookup.ts";

/**
 * Software identity. The vendor ID is issued by SDST to each registered
 * developer and identifies THEIR software to HMRC — so it is never committed
 * here. Official release builds inject it at build time via the
 * VITE_HMRC_VENDOR_ID environment variable; forks must register with SDST
 * (SDSTeam@hmrc.gov.uk) for their own. The "0000" placeholder is not a
 * usable registration.
 */
const VENDOR_ID: string = import.meta.env.VITE_HMRC_VENDOR_ID ?? "0000";
const PRODUCT_NAME = "Cato the Younger";
const PRODUCT_VERSION = "0.0.1";

function emptyInput(): ReturnInput {
  const zero = () => ({ total: 0, disallowable: 0 });
  return {
    schemaVersion: SCHEMA_VERSION,
    company: {
      name: "",
      registrationNumber: "",
      utr: "",
      periodStart: "",
      periodEnd: "",
      associatedCompanies: 0,
      directorName: "",
      averageEmployees: 1,
    },
    income: { turnover: 0, otherIncome: 0 },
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
    balanceSheet: {
      current: {
        fixedAssets: 0,
        debtors: 0,
        cashAtBankAndInHand: 0,
        creditorsDueWithinOneYear: 0,
        creditorsDueAfterOneYear: 0,
        calledUpShareCapital: 0,
        profitAndLossReserve: 0,
      },
    },
  };
}

let state: ReturnInput = emptyInput();
let step = 0;
let confirmed = false;
let submitting = false;
let submissionState = "";
let outcome: any = null;
let prepared: PreparedReturn | null = null;

const STEPS = ["Company", "Income & expenses", "Allowances & losses", "Balance sheet", "Review & file"];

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

function markTouched(key: string): void {
  touched.add(key);
  refreshFindings();
}

/**
 * Validation triggers: input (as you type), change, and blur — blur so that
 * visiting and leaving an empty required field surfaces its error even
 * though no change event ever fires.
 */
function wireTouch(control: HTMLElement, key: string): void {
  control.setAttribute("data-field-control", key);
  for (const ev of ["input", "change", "blur"]) {
    control.addEventListener(ev, () => markTouched(key));
  }
}

function slotId(key: string): string {
  return `ff-${key.replace(/[^a-zA-Z0-9]/g, "-")}`;
}

function stepOfField(field: string): number {
  if (field.startsWith("company")) return 0;
  if (field.startsWith("income") || field.startsWith("expenses")) return 1;
  if (field.startsWith("capitalAllowances") || field.startsWith("losses")) return 2;
  if (field.startsWith("balanceSheet")) return 3;
  return 4;
}

function isVisible(field: string): boolean {
  // Exact-field findings show once that field is touched; aggregate findings
  // (e.g. "balanceSheet" must balance) show once anything under them is.
  for (const t of touched) {
    if (t === field || t.startsWith(`${field}.`) || field.startsWith(`${t}.`)) return true;
  }
  return false;
}

/** Re-run validation and update every slot in place — no re-render, no lost focus. */
function refreshFindings(): void {
  const findings = validate(state).filter((f) => isVisible(f.field));
  for (const [key, slot] of errorSlots) {
    const own = findings.filter((f) => f.field === key);
    slot.replaceChildren(
      ...own.map((f) =>
        h("div", { class: `field-finding ${f.severity}` },
          `${f.severity === "error" ? "Error: " : "Check: "}${f.message}`),
      ),
    );
    // Mark the control invalid and point screen readers at its finding.
    const control = document.querySelector(`[data-field-control="${CSS.escape(key)}"]`);
    if (control) {
      if (own.some((f) => f.severity === "error")) {
        control.setAttribute("aria-invalid", "true");
        control.setAttribute("aria-describedby", slotId(key));
      } else {
        control.removeAttribute("aria-invalid");
        control.removeAttribute("aria-describedby");
      }
    }
  }
  // Flag step buttons that contain live errors the user has already caused.
  const stepErrors = new Set(
    findings.filter((f) => f.severity === "error").map((f) => stepOfField(f.field)),
  );
  document.querySelectorAll("nav.steps button[data-step]").forEach((b) => {
    const idx = Number((b as HTMLElement).dataset["step"]);
    b.classList.toggle("has-error", stepErrors.has(idx) && idx !== step);
  });
  // Keep the Companies House panel current: refetch on a changed number,
  // re-evaluate the comparison when the name or period fields change.
  if (chPanel?.isConnected) {
    if (chCheck?.crn !== crnNormalized()) scheduleChCheck();
    else updateChPanel();
  }
}

// ---------- small helpers ----------

function poundsToDisplay(pence: number): string {
  if (pence === 0) return "";
  const s = (pence / 100).toLocaleString("en-GB", { minimumFractionDigits: 2 });
  return s.replace(/\.00$/, "");
}

function displayToPence(v: string): number {
  const n = Number(v.replace(/[,£\s]/g, ""));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

function h(tag: string, attrs: Record<string, string> = {}, ...children: (Node | string)[]): HTMLElement {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...children);
  return e;
}

function moneyInput(get: () => number, set: (pence: number) => void): HTMLInputElement {
  const input = h("input", { type: "text", inputmode: "decimal", placeholder: "0.00" }) as HTMLInputElement;
  input.value = poundsToDisplay(get());
  // State tracks every keystroke so inline validation sees the current text;
  // the display only reformats on change (i.e. when the user leaves).
  input.addEventListener("input", () => set(displayToPence(input.value)));
  input.addEventListener("change", () => {
    set(displayToPence(input.value));
    input.value = poundsToDisplay(get());
  });
  return input;
}

function textInput(get: () => string, set: (v: string) => void, type = "text"): HTMLInputElement {
  const input = h("input", { type }) as HTMLInputElement;
  input.value = get();
  input.addEventListener("input", () => set(input.value.trim()));
  input.addEventListener("change", () => {
    set(input.value.trim());
    input.value = get();
  });
  return input;
}

function shortInput(input: HTMLInputElement): HTMLInputElement {
  input.classList.add("short");
  return input;
}

function labelled(text: string, control: HTMLElement, fieldKey?: string): HTMLElement {
  if (!fieldKey) return h("label", {}, text, control);
  wireTouch(control, fieldKey);
  return h("div", {}, h("label", {}, text, control), fieldErrorSlot(fieldKey));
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
    // Cached; only retry a failed fetch, and not more than every 30s.
    if (!chCheck.error || Date.now() - (chCheck.failedAt ?? 0) < 30_000) return;
  }
  chCheck = { crn, pending: true };
  updateChPanel();
  try {
    const page = await invoke<{ status: number; body: string }>("companies_house_page", { crn });
    if (crnNormalized() !== crn) return; // the user has moved on
    chCheck = {
      crn,
      pending: false,
      httpStatus: page.status,
      profile: page.status === 200 ? parseCompanyPage(page.body) : null,
    };
  } catch (e) {
    if (crnNormalized() !== crn) return;
    chCheck = { crn, pending: false, error: String(e), failedAt: Date.now() };
  }
  updateChPanel();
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
  return compareWithInput(chCheck.profile, {
    name: state.company.name,
    periodEnd: state.company.periodEnd,
  });
}

/** Refill the panel in place from current state; safe during typing. */
function updateChPanel(): void {
  if (!chPanel || !chPanel.isConnected) return;
  chPanel.replaceChildren();
  if (!chCheck) return;
  if (chCheck.pending) {
    chPanel.append(h("div", { class: "muted" }, `Checking company ${chCheck.crn} at Companies House…`));
    return;
  }
  chPanel.append(h("div", { class: "muted" }, "Companies House:"));
  for (const n of chNotes()) {
    chPanel.append(h("div", { class: `finding ${n.level === "ok" ? "ok" : n.level}` }, n.message));
  }
}

function chBlock(): HTMLElement {
  chPanel = h("div", { class: "ch-check", "aria-live": "polite" });
  updateChPanel();
  if (crnWellFormed(crnNormalized())) scheduleChCheck(50);
  return chPanel;
}

function renderCompany(): HTMLElement {
  const c = state.company;
  return h(
    "div",
    { class: "card" },
    labelled("Company name", textInput(() => c.name, (v) => (c.name = v)), "company.name"),
    labelled("Company registration number", textInput(() => c.registrationNumber, (v) => (c.registrationNumber = v.toUpperCase())), "company.registrationNumber"),
    chBlock(),
    labelled("Unique Taxpayer Reference (10 digits)", textInput(() => c.utr, (v) => (c.utr = v)), "company.utr"),
    labelled("Accounting period start", textInput(() => c.periodStart, (v) => (c.periodStart = v), "date"), "company.periodStart"),
    labelled("Accounting period end", textInput(() => c.periodEnd, (v) => (c.periodEnd = v), "date"), "company.periodEnd"),
    labelled("Associated companies (0 if none)", shortInput(textInput(
      () => String(c.associatedCompanies),
      (v) => (c.associatedCompanies = Math.max(0, Math.floor(Number(v) || 0))),
      "number",
    )), "company.associatedCompanies"),
    labelled("Average employees during the period", shortInput(textInput(
      () => String(c.averageEmployees),
      (v) => (c.averageEmployees = Math.max(0, Math.floor(Number(v) || 0))),
      "number",
    )), "company.averageEmployees"),
    labelled("Director approving the accounts and return", textInput(() => c.directorName, (v) => (c.directorName = v)), "company.directorName"),
    fieldErrorSlot("company"),
  );
}

const EXPENSE_ROWS: [keyof ReturnInput["expenses"], string][] = [
  ["costOfSales", "Cost of sales / raw materials"],
  ["staffCosts", "Staff costs (wages, employer NIC, pensions, subcontractors)"],
  ["premisesCosts", "Premises costs (rent, rates, utilities, insurance)"],
  ["repairsAndMaintenance", "Repairs and maintenance"],
  ["generalAdmin", "General administrative expenses"],
  ["motorAndTravel", "Motor and travel"],
  ["advertising", "Advertising and promotion"],
  ["legalAndProfessional", "Legal and professional fees"],
  ["bankChargesAndInterest", "Bank charges and interest payable"],
  ["otherExpenses", "Other expenses"],
];

function renderIncome(): HTMLElement {
  const grid = h("div", { class: "grid" },
    h("span", { class: "head" }, ""), h("span", { class: "head" }, "Total (£)"), h("span", { class: "head" }, "of which disallowable (£)"),
  );
  for (const [key, label] of EXPENSE_ROWS) {
    const entry = state.expenses[key] as { total: number; disallowable: number };
    const fieldKey = `expenses.${key}`;
    const total = moneyInput(() => entry.total, (v) => (entry.total = v));
    const disallowable = moneyInput(() => entry.disallowable, (v) => (entry.disallowable = v));
    for (const inp of [total, disallowable]) wireTouch(inp, fieldKey);
    grid.append(
      h("div", {}, h("span", { class: "row-label" }, label), fieldErrorSlot(fieldKey)),
      total,
      disallowable,
    );
  }
  grid.append(
    h("span", { class: "row-label" }, "Depreciation and losses on disposal (added back automatically)"),
    moneyInput(
      () => state.expenses.depreciationAndDisposalLosses,
      (v) => (state.expenses.depreciationAndDisposalLosses = v),
    ),
    h("span", { class: "muted" }, "always disallowable"),
  );
  return h(
    "div",
    {},
    h("div", { class: "card" },
      h("h2", {}, "Income"),
      labelled("Turnover (£)", moneyInput(() => state.income.turnover, (v) => (state.income.turnover = v)), "income.turnover"),
      labelled("Other income, e.g. bank interest received (£)", moneyInput(() => state.income.otherIncome, (v) => (state.income.otherIncome = v)), "income.otherIncome"),
      fieldErrorSlot("income"),
    ),
    h("div", { class: "card" }, h("h2", {}, "Expenses"),
      h("p", { class: "muted" }, "For each category, give the total per your accounts and the part not allowable for tax (e.g. client entertaining, fines)."),
      grid),
  );
}

function renderAllowances(): HTMLElement {
  const ca = state.capitalAllowances;
  return h(
    "div",
    {},
    h("div", { class: "card" },
      h("h2", {}, "Capital allowances (main pool)"),
      labelled("Main pool written-down value brought forward (£)", moneyInput(() => ca.mainPoolBroughtForward, (v) => (ca.mainPoolBroughtForward = v)), "capitalAllowances.mainPoolBroughtForward"),
      labelled("Equipment bought this period qualifying for AIA (£)", moneyInput(() => ca.additionsQualifyingForAIA, (v) => (ca.additionsQualifyingForAIA = v)), "capitalAllowances.additionsQualifyingForAIA"),
      labelled("Proceeds from selling pool assets (£)", moneyInput(() => ca.disposalProceeds, (v) => (ca.disposalProceeds = v)), "capitalAllowances.disposalProceeds"),
      fieldErrorSlot("capitalAllowances"),
    ),
    h("div", { class: "card" },
      h("h2", {}, "Losses"),
      labelled("Trading losses brought forward from earlier periods (£)", moneyInput(() => state.losses.broughtForward, (v) => (state.losses.broughtForward = v)), "losses.broughtForward"),
    ),
  );
}

const BS_ROWS: [keyof ReturnInput["balanceSheet"]["current"], string][] = [
  ["fixedAssets", "Fixed assets"],
  ["debtors", "Debtors"],
  ["cashAtBankAndInHand", "Cash at bank and in hand"],
  ["creditorsDueWithinOneYear", "Creditors due within one year"],
  ["creditorsDueAfterOneYear", "Creditors due after one year"],
  ["calledUpShareCapital", "Called-up share capital"],
  ["profitAndLossReserve", "Profit and loss reserve"],
];

function renderBalanceSheet(): HTMLElement {
  const hasPrior = state.balanceSheet.prior !== undefined;
  const grid = h("div", { class: "grid" },
    h("span", { class: "head" }, ""), h("span", { class: "head" }, "This year (£)"),
    h("span", { class: "head" }, hasPrior ? "Prior year (£)" : ""),
  );
  for (const [key, label] of BS_ROWS) {
    const cur = moneyInput(() => state.balanceSheet.current[key], (v) => (state.balanceSheet.current[key] = v));
    wireTouch(cur, `balanceSheet.current.${key}`);
    const prior = hasPrior
      ? moneyInput(() => state.balanceSheet.prior![key], (v) => (state.balanceSheet.prior![key] = v))
      : h("span", {});
    if (hasPrior) wireTouch(prior, `balanceSheet.prior.${key}`);
    grid.append(h("span", { class: "row-label" }, label), cur, prior);
  }
  const toggle = h("button", { class: "secondary" }, hasPrior ? "This is a first year (remove comparatives)" : "Add prior-year comparatives");
  toggle.addEventListener("click", () => {
    if (hasPrior) delete state.balanceSheet.prior;
    else
      state.balanceSheet.prior = {
        fixedAssets: 0, debtors: 0, cashAtBankAndInHand: 0,
        creditorsDueWithinOneYear: 0, creditorsDueAfterOneYear: 0,
        calledUpShareCapital: 0, profitAndLossReserve: 0,
      };
    render();
  });
  return h("div", { class: "card" }, h("h2", {}, "Balance sheet"), grid, fieldErrorSlot("balanceSheet"), h("div", {}, toggle));
}

// ---------- review & submit ----------

function gbp(pence: number): string {
  return "£" + (pence / 100).toLocaleString("en-GB", { minimumFractionDigits: 2 });
}

function compRow(label: string, pence: number, cls = ""): HTMLElement {
  return h("tr", { class: cls }, h("td", {}, label), h("td", { class: "num" }, gbp(pence)));
}

function renderReview(): HTMLElement {
  const findings = validate(state);
  const errors = findings.filter((f) => f.severity === "error");
  const container = h("div", {});

  for (const f of findings) {
    const item = h("div", { class: `finding ${f.severity}`, "data-field": f.field },
      `${f.severity === "error" ? "Error: " : "Check: "}${f.message}`);
    const target = stepOfField(f.field);
    if (target < 4) {
      const go = h("button", { class: "secondary" }, `Go to ${STEPS[target]}`);
      go.addEventListener("click", () => { step = target; render(); });
      item.append(go);
    }
    container.append(item);
  }
  if (errors.length > 0) {
    container.append(h("p", { class: "muted" }, "Fix the errors above to continue. This tool refuses rather than filing wrong numbers."));
    return container;
  }

  const comp = compute(state);
  const table = h(
    "table",
    { class: "comp" },
    compRow("Profit per accounts (before tax)", comp.profitPerAccountsBeforeTax),
    compRow("Add back: depreciation and disallowables", comp.totalAddBacks),
    compRow("Less: non-trade income", -comp.nonTradeIncomeDeducted),
    compRow("Capital allowances", -comp.totalCapitalAllowances),
    compRow("Trading profit", comp.tradingProfit),
    compRow("Losses brought forward used", -comp.lossesUsed),
    compRow("Non-trading income (interest)", comp.nonTradingProfits),
    compRow("Taxable total profits", comp.taxableTotalProfits, "total"),
    ...comp.fyParts.map((p) =>
      compRow(`FY${p.fy}: ${gbp(p.profits)} at ${(p.rateApplied * 100).toFixed(0)}%`, p.taxBeforeMarginalRelief),
    ),
    compRow("Marginal relief", -comp.totalMarginalRelief),
    compRow("Corporation tax due", comp.corporationTaxDue, "total"),
  );
  container.append(h("div", { class: "card" }, h("h2", {}, "Computation"), table));

  const prepareBtn = h("button", { class: "primary" }, "Generate documents") as HTMLButtonElement;
  prepareBtn.addEventListener("click", async () => {
    prepareBtn.disabled = true;
    try {
      prepared = await prepare(state, {
        mode: testInLive ? "test-in-live" : "live",
        vendorId: VENDOR_ID,
        productName: PRODUCT_NAME,
        productVersion: PRODUCT_VERSION,
      });
    } finally {
      render();
    }
  });

  if (!prepared) {
    container.append(prepareBtn);
    return container;
  }

  // Document previews in sandboxed iframes: no scripts, no IPC.
  const docs = h("div", { class: "card" }, h("h2", {}, "Documents"));
  for (const [title, html] of [
    ["Accounts (iXBRL)", prepared.accountsHtml],
    ["Computations (iXBRL)", prepared.computationsHtml],
  ] as const) {
    const frame = h("iframe", { sandbox: "" }) as HTMLIFrameElement;
    frame.srcdoc = html;
    docs.append(h("details", { class: "doc" }, h("summary", {}, title), frame));
  }
  const boxTable = h(
    "table",
    { class: "comp" },
    h("tr", {}, h("td", { class: "muted" }, "Box"), h("td", { class: "muted" }, ""), h("td", { class: "muted num" }, "Value")),
    ...prepared.boxes.map((b) =>
      h("tr", {}, h("td", {}, b.box), h("td", {}, b.label), h("td", { class: "num" }, b.value)),
    ),
  );
  docs.append(
    h("details", { class: "doc", open: "" }, h("summary", {}, "CT600 — every box as HMRC will receive it"), boxTable),
  );
  docs.append(h("p", { class: "muted" },
    `IRmark: ${prepared.irmark} — the tamper-evident fingerprint of this submission; HMRC's acceptance will echo it back. It is stamped inside the saved submission.xml.`));
  container.append(docs);

  // Save bundle + declaration + submit
  const saveBtn = h("button", { class: "secondary" }, "Save return & submission files…");
  saveBtn.addEventListener("click", saveBundle);

  const check = h("input", { type: "checkbox", id: "confirm" }) as HTMLInputElement;
  check.checked = confirmed;
  check.addEventListener("change", () => { confirmed = check.checked; render(); });
  const decl = h("div", { class: "confirm" }, check,
    h("label", { for: "confirm" },
      "I have checked this return, the accounts and the computations, and confirm they are correct and complete. I understand I am submitting my own company's return and am responsible for its accuracy."));

  container.append(h("div", { class: "card" }, h("h2", {}, "File with HMRC"), saveBtn, decl, renderSubmission()));
  return container;
}

let testInLive = true;
let senderId = "";

function renderSubmission(): HTMLElement {
  const div = h("div", {});
  const modeToggle = h("input", { type: "checkbox", id: "til" }) as HTMLInputElement;
  modeToggle.checked = testInLive;
  modeToggle.addEventListener("change", () => { testInLive = modeToggle.checked; prepared = null; render(); });
  div.append(h("div", { class: "confirm" }, modeToggle,
    h("label", { for: "til" }, "Test in Live first (full HMRC validation, nothing is filed) — recommended before the real submission")));

  const user = textInput(() => senderId, (v) => (senderId = v));
  const pass = h("input", { type: "password", autocomplete: "off" }) as HTMLInputElement;
  div.append(labelled("Government Gateway user ID", user), labelled("Government Gateway password", pass));

  const btn = h("button", { class: "primary" },
    testInLive ? "Run Test in Live" : "Submit the return") as HTMLButtonElement;
  btn.disabled = !confirmed || submitting;
  if (!confirmed) {
    div.append(h("p", { class: "muted" }, "Tick the declaration above to enable submission."));
  }
  btn.addEventListener("click", async () => {
    if (!prepared) return;
    submitting = true;
    outcome = null;
    render();
    try {
      outcome = await invoke("submit_return", {
        submissionXml: prepared.submissionXml,
        senderId,
        password: pass.value,
        messageClass: testInLive ? "HMRC-CT-CT600-TIL" : "HMRC-CT-CT600",
      });
    } catch (e) {
      outcome = { state: "gateway-error", errors: [{ number: "", kind: "fatal", text: String(e) }] };
    } finally {
      pass.value = "";
      submitting = false;
      render();
    }
  });
  div.append(btn);

  if (submitting) div.append(h("div", { class: "status" }, `Status: ${submissionState || "submitting"}…`));
  if (outcome) div.append(renderOutcome());
  return div;
}

function renderOutcome(): HTMLElement {
  const div = h("div", {});
  if (outcome.state === "accepted") {
    div.append(h("div", { class: "status accepted" },
      testInLive
        ? "Test in Live passed — HMRC validated the return in full. Untick Test in Live to file it."
        : `Return accepted by HMRC. Correlation ID ${outcome.correlation_id}. Save the response as your evidence of filing.`));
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
      if (ex.step !== undefined && ex.stepLabel) {
        const target = ex.step;
        const go = h("button", { class: "secondary" }, `Go to ${ex.stepLabel}`);
        go.addEventListener("click", () => { step = target; prepared = null; outcome = null; render(); });
        item.append(go);
      }
      if (err.location) item.append(h("div", { class: "loc" }, err.location));
      div.append(item);
    }
    div.append(h("p", { class: "muted" }, "Fix the inputs and submit again — a rejected return was never received, so resubmitting is safe."));
  } else {
    div.append(h("div", { class: "status gateway-error" },
      "Could not submit — this is a connection or sign-in problem, not an error in your return."));
    for (const err of outcome.errors ?? []) {
      const item = h("div", { class: "error-item" }, `${err.number ? `[${err.number}] ` : ""}${err.text}`);
      const ex = explainError(err);
      if (ex.guidance) item.append(h("div", { class: "muted" }, ex.guidance));
      div.append(item);
    }
    div.append(h("p", { class: "muted" },
      "Check your Government Gateway user ID and password (the ones used for Corporation Tax online), and that HMRC's service is up."));
  }
  if (outcome.response_xml) {
    const saveResp = h("button", { class: "secondary" }, "Save HMRC response…");
    saveResp.addEventListener("click", async () => {
      const path = await save({ defaultPath: "response.xml" });
      if (path) await writeTextFile(path, outcome.response_xml);
    });
    div.append(saveResp);
  }
  return div;
}

async function saveBundle(): Promise<void> {
  if (!prepared) return;
  const dir = await openDialog({ directory: true, title: "Choose a folder for the return files" });
  if (!dir) return;
  const p = (name: string) => `${dir}/${name}`;
  await writeTextFile(p("return.json"), JSON.stringify({ input: state, computation: prepared.computation }, null, 2));
  await writeTextFile(p("submission.xml"), prepared.submissionXml);
  await writeTextFile(p("accounts.html"), prepared.accountsHtml);
  await writeTextFile(p("computations.html"), prepared.computationsHtml);
}

// ---------- save / load ----------

async function saveReturn(): Promise<void> {
  const path = await save({ defaultPath: "return.json", filters: [{ name: "Return", extensions: ["json"] }] });
  if (path) await writeTextFile(path, JSON.stringify({ input: state }, null, 2));
}

async function loadReturn(): Promise<void> {
  const path = await openDialog({ filters: [{ name: "Return", extensions: ["json"] }] });
  if (typeof path !== "string") return;
  const parsed = JSON.parse(await readTextFile(path));
  const input = parsed.input ?? parsed;
  if (input?.schemaVersion !== SCHEMA_VERSION) {
    alert("This file was saved by an incompatible version.");
    return;
  }
  state = input;
  prepared = null;
  render();
}

// ---------- shell ----------

const RENDERERS = [renderCompany, renderIncome, renderAllowances, renderBalanceSheet, renderReview];

let endpointBanner = "";
let endpointIsTest = false;

function render(): void {
  errorSlots.clear();
  app.replaceChildren();
  app.append(
    h("div", { class: "masthead" },
      h("img", { src: logoUrl, alt: "" }),
      h("h1", {}, "Cato the Younger")),
    h("p", { class: "tagline" },
      step === 0
        ? "Prepare and file your micro-company's Corporation Tax return. Everything runs on this computer; your figures and credentials never touch anyone else's server. This software is not tax advice — you are responsible for the accuracy of what you file."
        : "Everything runs on this computer — nothing is sent anywhere until you file."),
  );
  if (endpointBanner) {
    app.append(h("div", { class: `endpoint-banner${endpointIsTest ? " test" : ""}` },
      `${endpointIsTest ? "DEVELOPER TEST BUILD — submissions go to HMRC's test service: " : "Filing endpoint: "}${endpointBanner}`));
  }
  const nav = h("nav", { class: "steps" });
  STEPS.forEach((name, i) => {
    const attrs: Record<string, string> = { class: i === step ? "active" : "", "data-step": String(i) };
    if (i === step) attrs["aria-current"] = "step";
    const b = h("button", attrs, `${i + 1}. ${name}`) as HTMLButtonElement;
    b.disabled = submitting;
    b.addEventListener("click", () => { step = i; render(); });
    nav.append(b);
  });
  const saveBtn = h("button", { class: "utility spacer" }, "Save…") as HTMLButtonElement;
  saveBtn.addEventListener("click", saveReturn);
  const loadBtn = h("button", { class: "utility" }, "Open…") as HTMLButtonElement;
  loadBtn.addEventListener("click", loadReturn);
  saveBtn.disabled = loadBtn.disabled = submitting;
  nav.append(saveBtn, loadBtn);
  app.append(nav, RENDERERS[step]!());
  const actions = h("div", { class: "step-actions" });
  if (step > 0) {
    const back = h("button", { class: "secondary" }, "Back");
    back.addEventListener("click", () => { step--; render(); });
    actions.append(back);
  }
  actions.append(h("span", { class: "spacer" }));
  if (step < STEPS.length - 1) {
    const next = h("button", { class: "primary" }, `Next: ${STEPS[step + 1]}`);
    next.addEventListener("click", () => { step++; render(); });
    actions.append(next);
  }
  app.append(actions);
  refreshFindings();
}

// Outside the Tauri webview (plain browser, tests) these APIs are absent;
// the app still renders, with submission disabled by the missing IPC.
try {
  listen<[string, string]>("submission-progress", (ev) => {
    submissionState = ev.payload[0];
    const el = app.querySelector(".status:not(.accepted):not(.rejected)");
    if (el) el.textContent = `Status: ${submissionState}…`;
  }).catch(() => {});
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

render();
