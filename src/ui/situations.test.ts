// @vitest-environment happy-dom
import { appendFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import type { ReturnInput } from "../model/types.ts";
import { prepare } from "../prepare.ts";
import { validate } from "../engine/refusals.ts";
import { supportedReturnInput } from "../testing/return.ts";
import { SITUATIONS, STEP_NAMES, type Entry, type Outcome, type Situation, type StepName } from "../testing/situations.ts";
import { boundaryInventory, EXTERNAL_INVENTORY, NOT_NEEDED, type InventoryItem } from "../testing/situationInventory.ts";
import { emptyCasc } from "../engine/casc.ts";

/**
 * The situation catalogue walked through the real form (testing.md, kind 6).
 * For each situation the owner starts from an ordinary year, puts the figure
 * where the labels lead, gives every confirmation whose list does not name
 * their case, enters a balance sheet that balances, and the outcome is held
 * to what CTY must do. A `finding` must still fail (fixing the form turns it
 * into a `holds`); a `pending` one holds once its branch has landed.
 */

interface TestApi {
  load: (text: string) => boolean;
  state: () => ReturnInput;
  showStep: (index: number) => void;
}

let api: TestApi;

beforeAll(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  localStorage.setItem("cty-notice-accepted", "1");
  await import("./main.ts");
  api = (globalThis as { __ctyTest?: TestApi }).__ctyTest!;
});

const OPTIONS = { mode: "test-in-live" as const, vendorId: "0000", productName: "CTY", productVersion: "0.0.1" };

const app = () => document.getElementById("app")!;
const show = (step: StepName) => api.showStep(STEP_NAMES.indexOf(step));

/** Every label the owner can read on the current step: label elements and the expense grid's row labels. */
function readableLabels(): HTMLElement[] {
  return [...app().querySelectorAll<HTMLElement>("label, .row-label")];
}

/** The control a label leads to: its own input or select, or the grid cell beside a row label. */
function controlOf(label: HTMLElement): HTMLInputElement | HTMLSelectElement | null {
  if (label.tagName === "LABEL") {
    const forId = label.getAttribute("for");
    if (forId) return document.getElementById(forId) as HTMLInputElement | null;
    return label.querySelector("input, select");
  }
  // Grid row: the label's cell, then the total.
  const cell = (label.closest(".grid > *") as Element | null)?.nextElementSibling;
  return cell instanceof HTMLInputElement ? cell : null;
}

function findLabel(candidates: readonly string[]): HTMLElement | null {
  const labels = readableLabels();
  for (const text of candidates) {
    const found = labels.find((l) => l.textContent!.trim() === text) ?? labels.find((l) => l.textContent!.includes(text));
    if (found) return found;
  }
  return null;
}

/** Every form input a walk has used, by field key with row indices dropped: the form side of the coverage guard. */
const touchedFields = new Set<string>();
function touch(control: Element | null): void {
  const key = control?.getAttribute("data-field-control");
  if (key) touchedFields.add(normaliseKey(key));
}
const normaliseKey = (key: string) => key.replace(/\[\d+\]/g, "[]").replace(/\.\d+\./g, ".0.");

function setValue(control: HTMLInputElement | HTMLSelectElement, value: string): void {
  touch(control);
  control.value = value;
  control.dispatchEvent(new Event("input", { bubbles: true }));
  control.dispatchEvent(new Event("change", { bubbles: true }));
}

/** Do one entry; a label or control the form does not have is a violation, not a harness error. */
function enter(entry: Entry, violations: string[]): void {
  show(entry.step);
  if ("tick" in entry) {
    const label = findLabel([entry.tick]);
    const box = label && controlOf(label);
    if (!(box instanceof HTMLInputElement)) return void violations.push(`no tick box "${entry.tick}" on ${entry.step}`);
    touch(box);
    const want = !entry.untick;
    if (box.checked !== want) { box.checked = want; box.dispatchEvent(new Event("change", { bubbles: true })); }
    return;
  }
  if ("select" in entry) {
    const label = findLabel([entry.select]);
    const select = label?.querySelector("select");
    if (!select) return void violations.push(`no choice "${entry.select}" on ${entry.step}`);
    touch(select);
    select.value = entry.value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    return;
  }
  if ("press" in entry) {
    const button = [...app().querySelectorAll("button")].find((b) => b.textContent!.includes(entry.press));
    if (!button) return void violations.push(`no button "${entry.press}" on ${entry.step}`);
    button.click();
    return;
  }
  if ("row" in entry) {
    const inputs = readableLabels().filter((l) => l.tagName === "LABEL" && l.textContent!.startsWith(entry.row) && l.closest(".walk-row"));
    const control = inputs[entry.index] && controlOf(inputs[entry.index]!);
    if (!control) return void violations.push(`no row field "${entry.row}" #${entry.index} on ${entry.step}`);
    setValue(control, entry.value);
    return;
  }
  const label = findLabel(entry.label);
  const control = label && controlOf(label);
  if (!control) return void violations.push(`no box labelled ${entry.label.map((l) => `"${l}"`).join(" or ")} on ${entry.step}`);
  if ("pounds" in entry && entry.add) {
    const held = Number((control as HTMLInputElement).value.replace(/[£,]/g, "")) || 0;
    return setValue(control, String(held + entry.pounds));
  }
  setValue(control, "pounds" in entry ? String(entry.pounds) : entry.text);
}

/** The confirmation tick boxes that close a signposted list. */
const CONFIRMATIONS = ["situations-none", "equipment-none", "property-none", "loans-no-part3", "casc-none"];

/**
 * The owner reads every signposted list on every step: a list naming their
 * case stops them (they leave its confirmation unticked); otherwise they
 * tick it. Returns the lines that stopped them.
 */
function confirmAsTheOwner(situation: Situation): string[] {
  const stopped: string[] = [];
  for (let step = 0; step < STEP_NAMES.length; step++) {
    api.showStep(step);
    for (const id of CONFIRMATIONS) {
      const box = document.getElementById(id) as HTMLInputElement | null;
      if (!box) continue;
      // The signpost list is the nearest list before the confirmation in the same card.
      const card = box.closest(".card") ?? app();
      const lists = [...card.querySelectorAll("ul")].filter((ul) => ul.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING);
      // A confirmation may name its one case in its own label instead of a list.
      const label = card.querySelector(`label[for="${id}"]`)?.textContent;
      const lines = [...[...(lists.at(-1)?.querySelectorAll("li") ?? [])].map((li) => li.textContent!), ...(label ? [label] : [])];
      const named = situation.recognises ? lines.filter((line) => situation.recognises!.test(line)) : [];
      if (named.length > 0) {
        touch(box);
        stopped.push(...named);
        if (box.checked) { box.checked = false; box.dispatchEvent(new Event("change", { bubbles: true })); }
      } else if (!box.checked) {
        touch(box);
        box.checked = true;
        box.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }
  }
  return stopped;
}

/** The owner's balance sheet balances: cash is whatever makes it so. */
function balanceTheBalanceSheet(): void {
  show("Balance sheet");
  const b = api.state().balanceSheet.current;
  const otherAssets = b.fixedAssets + b.debtors + (b.calledUpShareCapitalNotPaid ?? 0);
  const cash = b.creditorsDueWithinOneYear + b.creditorsDueAfterOneYear + b.calledUpShareCapital + b.profitAndLossReserve - otherAssets;
  const cashInput = document.querySelector<HTMLInputElement>('[data-field-control="balanceSheet.current.cashAtBankAndInHand"]')
    ?? controlOf(findLabel(["Cash at bank and in hand"])!) as HTMLInputElement;
  if (cash >= 0) {
    setValue(cashInput, (cash / 100).toFixed(2));
  } else {
    // More assets than capital and reserves: the rest is owed.
    setValue(cashInput, "0");
    const creditors = controlOf(findLabel(["Creditors due within one year"])!) as HTMLInputElement;
    setValue(creditors, ((b.creditorsDueWithinOneYear - cash - b.cashAtBankAndInHand) / 100).toFixed(2));
  }
}

/** A leaf's text in the CT600, by path under CompanyTaxReturn; undefined when absent. */
function ct600Value(xml: string, path: string): string | undefined {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  let node: Element | undefined = [...doc.getElementsByTagName("*")].find((e) => e.localName === "CompanyTaxReturn");
  for (const step of path.split("/")) {
    node = node && [...node.children].find((c) => c.localName === step);
  }
  return node?.textContent ?? undefined;
}

function startingYear(situation: Situation): ReturnInput {
  const input = supportedReturnInput();
  delete input.taxPath;
  delete input.eligibility!.confirmedNoSituations;
  situation.base?.(input);
  // The directors approve the accounts after the period (D32): a base that moves the period moves the date.
  if ((input.company.accountsApprovedOn ?? "") <= input.company.periodEnd) {
    const after = new Date(`${input.company.periodEnd}T00:00:00Z`);
    after.setUTCDate(after.getUTCDate() + 1);
    input.company.accountsApprovedOn = after.toISOString().slice(0, 10);
  }
  return input;
}

async function walk(situation: Situation): Promise<string[]> {
  expect(api.load(JSON.stringify({ input: startingYear(situation) }))).toBe(true);
  const violations: string[] = [];
  for (const entry of situation.natural.entries) enter(entry, violations);
  const stopped = confirmAsTheOwner(situation);
  balanceTheBalanceSheet();

  const state = api.state();
  const errors = validate(state).filter((f) => f.severity === "error");
  const wantsReturn = situation.expect.some((o) => "box" in o || "returns" in o);
  let prepared: Awaited<ReturnType<typeof prepare>> | undefined;
  if (wantsReturn) {
    if (stopped.length > 0) violations.push(...stopped.map((line) => `refused by the signposted line "${line}"`));
    else if (errors.length > 0) violations.push(...errors.map((f) => `refused at review: ${f.message}`));
    else prepared = await prepare(state, OPTIONS);
  }

  const warnings = validate(state).filter((f) => f.severity === "warning");
  for (const outcome of situation.expect) check(outcome, { stopped, errors, warnings, prepared, violations });
  return violations;
}

function check(
  outcome: Outcome,
  seen: { stopped: string[]; errors: { message: string; code?: string }[]; warnings: { message: string }[]; prepared: Awaited<ReturnType<typeof prepare>> | undefined; violations: string[] },
): void {
  const { violations } = seen;
  if ("signposted" in outcome) {
    if (!seen.stopped.some((line) => outcome.signposted.test(line))) violations.push(`no signposted line matches ${outcome.signposted}`);
    return;
  }
  if ("refusedCode" in outcome) {
    if (!seen.errors.some((f) => f.code === outcome.refusedCode)) violations.push(`not refused with ${outcome.refusedCode}; errors: ${seen.errors.map((f) => f.code ?? f.message).join(" | ") || "none"}`);
    return;
  }
  if ("warns" in outcome) {
    if (!seen.warnings.some((f) => outcome.warns.test(f.message))) violations.push(`no warning matching ${outcome.warns}`);
    return;
  }
  if ("noWarning" in outcome) {
    const hit = seen.warnings.find((f) => outcome.noWarning.test(f.message));
    if (hit) violations.push(`warned: ${hit.message}`);
    return;
  }
  if ("refused" in outcome) {
    if (!seen.errors.some((f) => outcome.refused.test(f.message))) violations.push(`not refused with ${outcome.refused}; errors: ${seen.errors.map((f) => f.message).join(" | ") || "none"}`);
    return;
  }
  if ("shows" in outcome) {
    show(outcome.step);
    if (!outcome.shows.test(app().textContent!)) violations.push(`${outcome.step} does not show ${outcome.shows}`);
    return;
  }
  if (!seen.prepared) return; // already reported as refused
  if ("returns" in outcome) {
    if (seen.prepared.parts.length !== outcome.returns) violations.push(`${seen.prepared.parts.length} returns, expected ${outcome.returns}`);
    return;
  }
  const actual = ct600Value(seen.prepared.ct600Xml, outcome.path);
  const shown = actual === undefined ? "absent" : actual;
  if ("absent" in outcome) {
    if (actual !== undefined && Number(actual) !== 0) violations.push(`box ${outcome.box} is ${shown}, expected absent`);
  } else if ("text" in outcome) {
    if (actual !== outcome.text) violations.push(`box ${outcome.box} is ${shown}, expected ${outcome.text}`);
  } else if (actual === undefined || Number(actual) !== outcome.pounds) {
    violations.push(`box ${outcome.box} is ${shown}, expected ${outcome.pounds}`);
  }
}

/** The labels on every step, for a pending situation's `landed` test. */
function formLabels(): string[] {
  const labels: string[] = [];
  for (let step = 0; step < STEP_NAMES.length; step++) {
    api.showStep(step);
    labels.push(...readableLabels().map((l) => l.textContent!));
  }
  return labels;
}

describe("the situation catalogue, walked through the form", () => {
  it("has one entry per id, and every situation says where it belongs and what CTY must do", () => {
    expect(new Set(SITUATIONS.map((s) => s.id)).size).toBe(SITUATIONS.length);
    for (const s of SITUATIONS) {
      expect(s.belongs.length, s.id).toBeGreaterThan(0);
      expect(s.must.length, s.id).toBeGreaterThan(0);
      expect(s.expect.length, s.id).toBeGreaterThan(0);
    }
  });

  for (const situation of SITUATIONS) {
    const status = situation.status;
    const tag = "holds" in status ? "" : "finding" in status ? " [finding]" : ` [pending ${status.pending}]`;
    it(`${situation.owner}${tag}`, async () => {
      const violations = await walk(situation);
      // SITUATIONS_REPORT=<file> records what each walk saw, for writing up findings.
      if (process.env.SITUATIONS_REPORT) appendFileSync(process.env.SITUATIONS_REPORT, `${situation.id}: ${JSON.stringify(violations)}\n`);
      if ("holds" in status) {
        expect(violations).toEqual([]);
      } else if ("finding" in status) {
        expect(violations, `finding fixed? make "${situation.id}" hold: ${status.finding}`).not.toEqual([]);
      } else if (status.landed({ labels: formLabels() })) {
        expect(violations, `${status.pending} has landed: "${situation.id}" must now hold`).toEqual([]);
      } else {
        expect(violations, `"${situation.id}" holds before ${status.pending} landed: make it hold`).not.toEqual([]);
      }
    });
  }
});

/**
 * Every input the form can show, read from the rendered form over returns
 * that open each section: shares and guarantee, CIC, CASC, a long period,
 * every optional card switched on, and the register unavailable.
 */
function formFieldItems(): InventoryItem[] {
  const variants: ((input: ReturnInput) => void)[] = [
    () => {},
    (input) => { input.eligibility!.identity = { source: "unavailable" }; },
    (input) => {
      input.company.legalForm = "guarantee";
      input.eligibility!.identity = { source: "unavailable" };
      input.balanceSheet.current.calledUpShareCapital = 0;
    },
    (input) => { input.company.status = "cic"; input.company.cic = {}; input.dividendsPaid = 1_00; input.eligibility!.identity = { source: "unavailable" }; },
    (input) => { input.company.casc = true; input.casc = emptyCasc(); },
    (input) => {
      input.company.periodEnd = "2025-09-30";
      input.donations = { charitable: 1_00, grassrootsBody: 0, grassrootsDirect: 0 };
    },
    (input) => {
      input.income.turnover = 1_00;
      input.income.otherIncome = 1_00;
      input.property = { grossReceipts: 1_00, expenses: 0 };
      input.donations = { charitable: 0, grassrootsBody: 0, grassrootsDirect: 0 };
      input.capitalAllowances.additionsQualifyingForAIA = 1_00;
      input.losses.claimAgainstSamePeriod = true;
      input.losses.carryBack = { priorPeriodStart: "", priorPeriodEnd: "2024-03-31", priorTaxableProfits: 0 };
      input.repayment = { bankName: "", sortCode: "", accountNumber: "", accountName: "" };
      input.participatorLoans = { loans: [{ name: "", amount: 0 }], repayments: [{ name: "", amount: 0, date: "" }] };
      input.avoidanceSchemes = [{ referenceNumber: "", accountingPeriodEnd: "" }];
      input.eligibility!.identity = { source: "unavailable" };
    },
  ];
  const keys = new Set<string>();
  for (const variant of variants) {
    const input = supportedReturnInput();
    variant(input);
    expect(api.load(JSON.stringify({ input }))).toBe(true);
    for (let step = 0; step < STEP_NAMES.length; step++) {
      api.showStep(step);
      for (const el of app().querySelectorAll("[data-field-control]")) keys.add(normaliseKey(el.getAttribute("data-field-control")!));
    }
  }
  return [...keys].map((key) => ({ id: `field:${key}`, origin: "src/ui/main.ts, the rendered form", text: key }));
}

describe("the situation catalogue covers its inventories", () => {
  it("has a situation for every boundary, form input and listed item, or a note saying why none is needed", async () => {
    touchedFields.clear();
    for (const situation of SITUATIONS) await walk(situation);
    const items = [...boundaryInventory(), ...EXTERNAL_INVENTORY, ...formFieldItems()];
    const ids = new Set(items.map((i) => i.id));
    expect(ids.size, "inventory ids are unique").toBe(items.length);
    const covered = new Set([...SITUATIONS.flatMap((s) => s.covers), ...[...touchedFields].map((k) => `field:${k}`)]);
    const unknown = SITUATIONS.flatMap((s) => s.covers.filter((c) => !ids.has(c)).map((c) => `${s.id}: ${c}`));
    const missing = items.filter((i) => !covered.has(i.id) && !(i.id in NOT_NEEDED)).map((i) => `${i.id} (${i.origin})`);
    const stale = Object.keys(NOT_NEEDED).filter((id) => !ids.has(id) || covered.has(id));
    expect(unknown, "situations cover ids no inventory has").toEqual([]);
    expect(missing, "inventory items with no situation and no NOT_NEEDED note").toEqual([]);
    expect(stale, "NOT_NEEDED notes for items that are covered or no longer exist").toEqual([]);
  }, 60_000);
});
