// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { ReturnInput } from "../model/types.ts";
import { TIP_COPY } from "./tip.ts";

/**
 * Inline-validation behaviour (the "errors not appearing" regression):
 * findings must surface on input/blur at the field, not only at review.
 */

function labelInput(text: string): HTMLInputElement {
  const label = [...document.querySelectorAll("label")].find((l) =>
    l.textContent!.includes(text),
  );
  if (!label) throw new Error(`no label containing "${text}"`);
  // A column's label names its box with for= (D33); elsewhere it wraps it.
  return (label.querySelector("input") ?? document.getElementById(label.htmlFor)) as HTMLInputElement;
}

function labelSelect(text: string): HTMLSelectElement {
  const label = [...document.querySelectorAll("label")].find((candidate) =>
    candidate.textContent!.includes(text),
  );
  const select = label?.querySelector("select");
  if (!select) throw new Error(`no select in label containing "${text}"`);
  return select;
}

function type(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function choose(label: string, value: string): void {
  const select = labelSelect(label);
  select.value = value;
  select.dispatchEvent(new Event("change", { bubbles: true }));
}

function findings(): string[] {
  return [...document.querySelectorAll(".field-findings")]
    .map((s) => s.textContent!.trim())
    .filter(Boolean);
}

beforeAll(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  localStorage.setItem("cty-notice-accepted", "1");
  await import("./main.ts");
});

/** Tick a checkbox by its label text (the box is the label's `for` target). */
function tick(text: string, checked: boolean): void {
  const label = [...document.querySelectorAll("label")].find((l) => l.textContent!.includes(text));
  if (!label) throw new Error(`no label containing "${text}"`);
  const box = document.getElementById(label.htmlFor) as HTMLInputElement;
  box.checked = checked;
  box.dispatchEvent(new Event("change", { bubbles: true }));
}

describe("inline validation", () => {
  it("starts on the company step, asks nothing until the register has been asked, and keeps untouched questions quiet", async () => {
    expect(bodyText()).toContain("Your company");
    expect(bodyText()).not.toContain("What kind of organisation is it?");
    expect(document.querySelectorAll(".field-findings").length).toBeGreaterThan(0);
    expect(bodyText()).not.toContain("community interest company (CIC)?");
    expect(bodyText()).not.toContain("Does any of this apply");
    expect(findings()).toEqual([]); // untouched form stays quiet

    // With no Tauri backend the lookup fails, so the register is unavailable
    // and the identity is asked.
    type(labelInput("Company registration number"), "12345678");
    await new Promise((resolve) => setTimeout(resolve, 900));
    expect(bodyText()).toContain("This is a private limited company");
  });

  it("signposts the unsupported entities and confirms the supported one, then states the scope as a signpost with one confirmation", () => {
    expect(bodyText()).toContain("not a PLC, LLP, partnership");
    expect(bodyText()).not.toContain("limited by shares or by guarantee");
    tick("This is a private limited company", true);
    expect(bodyText()).toContain("limited by shares or by guarantee");
    choose("limited by shares or by guarantee", "shares");
    choose("community interest company (CIC)?", "no");
    expect(bodyText()).toContain("Can CTY prepare this return?");
    expect(bodyText()).toContain("has audited accounts");
    expect(document.querySelectorAll("select").length).toBe(2); // only the two identity facts are asked
    tick("The company is none of these", true);
    expect(findings().some((finding) => finding.includes("outside CTY's current scope"))).toBe(false);
    expect(findings().some((finding) => finding.includes("Tick to confirm"))).toBe(false);
  });

  it("refuses to proceed while the scope confirmation is unticked, and never asks which situation applies", () => {
    tick("The company is none of these", false);
    expect(findings().some((finding) => finding.includes("Tick to confirm the company is none of these"))).toBe(true);
    expect(document.querySelectorAll('input[id^="situation-"]').length).toBe(0);
    tick("The company is none of these", true);
    expect(findings().some((finding) => finding.includes("Tick to confirm"))).toBe(false);
  });

  it("shows a step's errors when Next is pressed, staying for that press and moving on at the next", () => {
    tick("The company is none of these", false);
    (globalThis as { __ctyTest?: { untouch: () => void } }).__ctyTest!.untouch();
    const unticked = () => findings().some((finding) => finding.includes("Tick to confirm the company is none of these"));
    const title = () => document.querySelector("header.pane-head h1")!.textContent;
    expect(unticked()).toBe(false);
    clickButton("Next: Company details");
    expect(unticked()).toBe(true);
    expect(title()).toBe("Your company");
    clickButton("Next: Company details");
    expect(title()).toBe("Company details");
    goToStep("Your company");
    expect(unticked()).toBe(true); // still shown on coming back
    tick("The company is none of these", true);
  });

  it("confirms the first return at the review step and builds no documents until then", () => {
    goToStep("Review & file");
    expect(bodyText()).toContain("No Corporation Tax return has been filed for this period yet");
    expect(bodyText()).not.toContain("Building the accounts");
    tick("No Corporation Tax return has been filed for this period yet", true);
    goToStep("Your company");
  });

  it("gates guarantee details and removes share-capital inputs", () => {
    const legalForm = labelSelect("limited by shares or by guarantee");
    expect(legalForm.value).toBe("shares");
    legalForm.value = "guarantee";
    legalForm.dispatchEvent(new Event("change", { bubbles: true }));
    goToStep("Company details");
    expect(bodyText()).toContain("Maximum amount guaranteed by each member");

    goToStep("Balance sheet");
    expect(bodyText()).not.toContain("Called-up share capital");
    expect(bodyText()).toContain("Members’ funds / profit and loss reserve");
    expect(bodyText()).toContain("Distributions paid to members");

    goToStep("Your company");
    const reset = labelSelect("limited by shares or by guarantee");
    reset.value = "shares";
    reset.dispatchEvent(new Event("change", { bubbles: true }));
  });

  it("gates CIC eligibility and dividend-cap inputs independently of legal form", () => {
    choose("limited by shares or by guarantee", "shares");
    expect(labelSelect("community interest company (CIC)?").value).toBe("no");
    choose("community interest company (CIC)?", "yes");
    expect(bodyText()).toContain("CIC filing responsibilities");
    expect(bodyText()).toContain("file form CIC34");
    expect(bodyText()).toContain("does not prepare it");
    expect(bodyText()).not.toContain("Does the CIC have excluded");
    expect(bodyText()).not.toContain("performance-related interest");

    goToStep("Balance sheet");
    expect(bodyText()).not.toContain("amount subject to the CIC 35% cap");
    const dividends = labelInput("Dividends paid to shareholders");
    type(dividends, "100");
    dividends.dispatchEvent(new Event("change", { bubbles: true }));
    expect(bodyText()).toContain("amount subject to the CIC 35% cap");
    const resetDividends = labelInput("Dividends paid to shareholders");
    type(resetDividends, "0");
    resetDividends.dispatchEvent(new Event("change", { bubbles: true }));

    goToStep("Your company");
    choose("community interest company (CIC)?", "no");
    expect(bodyText()).not.toContain("CIC filing responsibilities");
    goToStep("Company details");
  });

  it("keeps the thing being clicked in place when leaving a figure re-draws the page", async () => {
    goToStep("Allowances & losses");
    // Money for something sold reveals the car confirmation (D6).
    const sold = fieldInput("capitalAllowances.disposalProceeds");
    type(sold, "2400");
    sold.dispatchEvent(new Event("change", { bubbles: true }));
    const pool = fieldInput("capitalAllowances.mainPoolBroughtForward");
    type(pool, "1800");
    const box = () => document.querySelector('[data-field-control="taxPath.confirmedNoExclusions"]');
    const before = box();
    expect(before).not.toBeNull();
    // Pressing on the box takes the focus from the figure: its change fires mid-click.
    document.dispatchEvent(new Event("pointerdown"));
    pool.dispatchEvent(new Event("change", { bubbles: true }));
    expect(box()).toBe(before);
    document.dispatchEvent(new Event("pointerup"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(box()).not.toBe(before);
    for (const input of [fieldInput("capitalAllowances.disposalProceeds"), fieldInput("capitalAllowances.mainPoolBroughtForward")]) {
      type(input, "0");
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
    goToStep("Company details");
  });

  it("checks the balance sheet balances once the owner leaves it, not while typing", async () => {
    goToStep("Balance sheet");
    const cash = fieldInput("balanceSheet.current.cashAtBankAndInHand");
    cash.focus();
    type(cash, "123456");
    expect(bodyText()).not.toContain("does not balance");
    cash.blur();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(bodyText()).toContain("does not balance");
    type(cash, "0");
    cash.dispatchEvent(new Event("change", { bubbles: true }));
    goToStep("Company details");
  });

  it("signposts the equipment and car exclusions only once a figure reveals them", () => {
    goToStep("Balance sheet");
    const fixed = fieldInput("balanceSheet.current.fixedAssets");
    type(fixed, "0");
    fixed.dispatchEvent(new Event("change", { bubbles: true }));
    goToStep("Allowances & losses");
    expect(bodyText()).not.toContain("an electric car it bought new");
    const other = labelInput("Any other car emitting 50g/km");
    type(other, "5000");
    other.dispatchEvent(new Event("change", { bubbles: true }));
    expect(bodyText()).toContain("an electric car it bought new");
    expect(bodyText()).toContain("built into a building");
    const reset = labelInput("Any other car");
    type(reset, "0");
    reset.dispatchEvent(new Event("change", { bubbles: true }));
    expect(bodyText()).not.toContain("an electric car it bought new");
    goToStep("Company details");
  });

  it("shows a finding while typing, without waiting for blur or review", () => {
    goToStep("Company details");
    const utr = labelInput("Unique Taxpayer");
    type(utr, "12345"); // too short
    expect(findings().some((f) => f.includes("10 digits"))).toBe(true);
  });

  it("clears the finding when the value becomes valid", () => {
    goToStep("Company details");
    const utr = labelInput("Unique Taxpayer");
    // A UTR with a correct check digit (constructed by the same algorithm).
    const weights = [6, 7, 8, 9, 10, 5, 4, 3, 2];
    const body = "234567890";
    const sum = body.split("").reduce((a, d, i) => a + weights[i]! * Number(d), 0);
    type(utr, "21987654321"[sum % 11]! + body);
    expect(findings().some((f) => f.includes("UTR"))).toBe(false);
  });

  it("warns on a wrong check digit while typing", () => {
    goToStep("Company details");
    const utr = labelInput("Unique Taxpayer");
    type(utr, "1234567890");
    expect(findings().some((f) => f.includes("check digit"))).toBe(true);
  });

  it("surfaces a required-field error on blur even with no change event", () => {
    goToStep("Your company");
    const name = labelInput("Company name");
    name.dispatchEvent(new Event("blur"));
    expect(findings().some((f) => f.includes("company name is required"))).toBe(true);
  });
});

/** Move to a numbered step by clicking its button in the step nav. */
function goToStep(label: string): void {
  const button = [...document.querySelectorAll("nav.steps button")].find((b) =>
    b.textContent!.includes(label),
  ) as HTMLButtonElement;
  button.click();
}

function clickButton(text: string): void {
  const button = [...document.querySelectorAll("button")].find((b) =>
    b.textContent!.includes(text),
  ) as HTMLButtonElement;
  if (!button) throw new Error(`no button containing "${text}"`);
  button.click();
}

/** Tick a checkbox by its label text (labels reference it by id, not nesting). */
function tickCheckbox(text: string): void {
  const label = [...document.querySelectorAll("label[for]")].find((l) =>
    l.textContent!.includes(text),
  );
  if (!label) throw new Error(`no checkbox labelled "${text}"`);
  const box = document.getElementById(label.getAttribute("for")!) as HTMLInputElement;
  box.checked = !box.checked;
  box.dispatchEvent(new Event("change", { bubbles: true }));
}

/** The expense grid's inputs sit outside labels; find them by field key. */
function fieldInput(key: string): HTMLInputElement {
  const input = document.querySelector(`[data-field-control="${key}"]`);
  if (!input) throw new Error(`no control for field "${key}"`);
  return input as HTMLInputElement;
}

function bodyText(): string {
  return document.getElementById("app")!.textContent!;
}

/**
 * The CATO-parity form sections (decisions.md D3). The loss claims are
 * conditional on the figures actually showing a loss, which is the part
 * most likely to break silently.
 */
describe("the parity form sections", () => {
  // The loss options depend on a real computation, which needs valid dates.
  beforeAll(() => {
    goToStep("Company details");
    type(labelInput("Accounting period start"), "2024-04-01");
    type(labelInput("Accounting period end"), "2025-03-31");
  });

  it("asks the donations once, in the list of costs that can't be claimed", () => {
    goToStep("Income & expenses");
    expect(bodyText()).not.toContain("Charitable and sport donations");
    labelInput("Donations to charities and CASCs");
    labelInput("Direct grassroots sport payments");
  });

  it("shows the CATO property limit on the form and validates it inline", () => {
    goToStep("Income & expenses");
    expect(bodyText()).toContain("Income from UK property");
    expect(bodyText()).toContain("£5,200 or less");
    const gross = labelInput("Gross property income");
    labelInput("Property expenses");
    type(gross, "5200.01");
    expect(findings().some((f) => f.includes("over £5,200"))).toBe(true);
    gross.dispatchEvent(new Event("change", { bubbles: true }));
    expect(bodyText()).toContain("outside the UK");
    expect(bodyText()).toContain("Any of the property is outside the UK");
    expect(bodyText()).toContain("furnished holiday let from before April 2025");
    const rerenderedGross = labelInput("Gross property income");
    type(rerenderedGross, "0");
    expect(findings().some((f) => f.includes("over £5,200"))).toBe(false);
  });

  it("hides the loss claims while the company is profitable", () => {
    goToStep("Income & expenses");
    type(labelInput("Turnover"), "80000");
    goToStep("Allowances & losses");
    expect(bodyText()).not.toContain("Using this period's loss");
    expect(bodyText()).not.toContain("Set it against this period's other income");
  });

  it("offers the loss claims once the figures show a loss", () => {
    goToStep("Income & expenses");
    type(labelInput("Turnover"), "1000");
    type(fieldInput("expenses.costOfSales"), "30000");
    goToStep("Allowances & losses");
    // With no other income the same-period claim could change nothing.
    expect(bodyText()).not.toContain("Set it against this period's other income");
    expect(bodyText()).toContain("Carry what's left back");

    goToStep("Income & expenses");
    type(fieldInput("income.otherIncome"), "500");
    goToStep("Allowances & losses");
    expect(bodyText()).toContain("Set it against this period's other income");
  });

  it("asks for the previous period only once a carry-back is claimed", () => {
    goToStep("Allowances & losses");
    expect(bodyText()).not.toContain("Previous period start");
    tickCheckbox("Carry what's left back");
    expect(bodyText()).toContain("Previous period start");
    labelInput("Its profits chargeable to corporation tax");
    // The repayment needs somewhere to go: Review & file asks, open under a carry-back (D14).
    expect(bodyText()).toContain("Review & file asks where HMRC should pay it");
    expect(bodyText()).not.toContain("Pay any repayment into the company's bank account");
  });

  it("shows the fields a tick opens with their errors only once each is left, or Next is pressed", () => {
    goToStep("Allowances & losses");
    const shown = (text: string) => findings().some((f) => f.includes(text));
    // The carry-back is ticked (above) and its dates are empty: nothing yet.
    expect(shown("Enter the previous period's start and end dates")).toBe(false);
    clickButton("Next: Balance sheet");
    expect(document.querySelector("header.pane-head h1")!.textContent).toBe("Allowances & losses");
    expect(shown("Enter the previous period's start and end dates")).toBe(true);
    // The repayment card, on Review under the carry-back, follows the same rule.
    goToStep("Review & file");
    tickCheckbox("Pay any repayment into the company's bank account");
    expect(shown("Enter the bank or building society name")).toBe(false);
    expect(shown("The sort code must be 6 digits")).toBe(false);
    labelInput("Sort code").dispatchEvent(new Event("blur"));
    expect(shown("The sort code must be 6 digits")).toBe(true);
    expect(shown("Enter the bank or building society name")).toBe(false);
    // Clear the details without unticking, which would leave the folded card open.
    delete (globalThis as { __ctyTest?: { state: () => ReturnInput } }).__ctyTest!.state().repayment;
    goToStep("Allowances & losses");
    tickCheckbox("Carry what's left back");
  });

  it("keeps the CT600A section closed until the user says there were loans", () => {
    goToStep("Allowances & losses");
    expect(bodyText()).toContain("Loans to directors and shareholders");
    expect(bodyText()).not.toContain("Loans outstanding at the end of the period");
    tickCheckbox("A shareholder, or a relative or business partner of one, owed");
    expect(bodyText()).toContain("Loans outstanding at the end of the period");
    clickButton("Add a loan");
    expect(bodyText()).toContain("Amount owed");
  });

  it("keeps CT600J gated, explains the limit, and adds repeatable rows", () => {
    goToStep("Allowances & losses");
    expect(bodyText()).toContain("Have you been given a scheme reference number to put on the return?");
    expect(bodyText()).not.toContain("Eight-digit SRN or PRN");
    tickCheckbox("The company has an SRN or PRN to report");
    expect(bodyText()).toContain("Eight-digit SRN or PRN");
    expect(bodyText()).toContain("up to 10 rows");
    expect(document.querySelectorAll('input[maxlength="8"]').length).toBe(1);
    clickButton("Add another reference");
    expect(document.querySelectorAll('input[maxlength="8"]').length).toBe(2);
    for (let index = 2; index < 10; index++) clickButton("Add another reference");
    expect(document.querySelectorAll('input[maxlength="8"]').length).toBe(10);
    const maximum = [...document.querySelectorAll("button")].find((button) =>
      button.textContent!.includes("Maximum 10 references")
    ) as HTMLButtonElement;
    expect(maximum.disabled).toBe(true);
  });

  it("gates the car figures on one confirmation, a single sentence", () => {
    goToStep("Allowances & losses");
    const other = labelInput("Any other car");
    type(other, "5000");
    other.dispatchEvent(new Event("change", { bubbles: true }));
    tick("The company has not sold or scrapped an electric car it bought new", false);
    expect(findings().some((f) => f.includes("Tick to confirm that the company has not sold or scrapped"))).toBe(true);
    tick("The company has not sold or scrapped an electric car it bought new", true);
    expect(findings().some((f) => f.includes("Tick to confirm that the company has not sold"))).toBe(false);
  });

  it("asks for things built into a building only once equipment is entered, and their sale once the pool exists", () => {
    goToStep("Allowances & losses");
    expect(bodyText()).not.toContain("Of that, things built into a building");
    expect(bodyText()).toContain("Leave out buildings and land, and work on them");
    expect(bodyText()).not.toContain("Bought a double-cab pick-up?");
    expect(bodyText()).not.toContain("or things built into a building, sold or scrapped");
    const additions = fieldInput("capitalAllowances.additionsQualifyingForAIA");
    type(additions, "3000");
    additions.dispatchEvent(new Event("change", { bubbles: true }));
    expect(bodyText()).toContain("Of that, things built into a building");
    expect(bodyText()).not.toContain("Cabling for computers");
    const fixtures = fieldInput("capitalAllowances.fixturesInAdditions");
    type(fixtures, "4000");
    fixtures.dispatchEvent(new Event("change", { bubbles: true }));
    expect(bodyText()).toContain("or things built into a building, sold or scrapped");
    expect(findings().some((f) => f.includes("cannot come to more than it"))).toBe(true);
    for (const key of ["capitalAllowances.fixturesInAdditions", "capitalAllowances.additionsQualifyingForAIA"]) {
      const input = fieldInput(key);
      type(input, "0");
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });
});

/**
 * Every finding has a home. A finding is shown inline only in the slot whose
 * key equals its field, so a finding filed against a key no control carries
 * would vanish from the form (it would surface only in the review list).
 * Across the question grid, each contract's answers, and adverse variants
 * that trip every per-field check, every finding's key must have a rendered
 * slot on the step its field belongs to.
 */
describe("every finding has a home", () => {
  it("renders a slot for every field the validator can file against", async () => {
    const { validate } = await import("../engine/refusals.ts");
    const { QUESTION_CONTRACTS } = await import("../testing/questionContracts.ts");
    const { questionContexts } = await import("../testing/questionContexts.ts");
    const api = (globalThis as { __ctyTest?: { load: (t: string) => boolean; showStep: (i: number) => void } }).__ctyTest!;

    // Numbers below zero trip every "cannot be negative" check; a nonsense
    // string trips every name, code and date check; a huge unpaid share
    // capital trips the cross-field ones.
    const negate = (v: unknown): unknown =>
      typeof v === "number" ? -1
      : Array.isArray(v) ? v.map(negate)
      : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "schemaVersion" ? x : negate(x)]))
      : v;
    const garble = (input: Record<string, unknown>): Record<string, unknown> => {
      const out = structuredClone(input) as Record<string, any>;
      if (out["repayment"]) for (const k of ["bankName", "sortCode", "accountNumber", "accountName"]) out["repayment"][k] = "x";
      const pl = out["participatorLoans"];
      if (pl?.loans) for (const loan of pl.loans) { loan.name = "x"; loan.amount = 50; }
      if (pl?.repayments) for (const r of pl.repayments) { r.name = "zz"; r.amount = 50; r.date = "nope"; r.releasedOrWrittenOff = true; }
      const cb = out["losses"]?.carryBack;
      if (cb) { cb.end = "2000-01-01"; cb.start = "2001-01-01"; }
      if (out["balanceSheet"]?.current) out["balanceSheet"].current.calledUpShareCapitalNotPaid = 1e9;
      if (out["balanceSheet"]?.prior) out["balanceSheet"].prior.calledUpShareCapitalNotPaid = 1e9;
      return out;
    };

    const inputs: unknown[] = [];
    for (const context of questionContexts()) {
      inputs.push(context.input, negate(context.input), garble(context.input as never));
      for (const contract of QUESTION_CONTRACTS) {
        for (const answer of contract.answers) {
          const input = structuredClone(context.input);
          answer.write(input);
          inputs.push(input);
        }
      }
    }
    // One producing input per field key; that input renders the rows and columns the key names.
    const byField = new Map<string, unknown>();
    for (const input of inputs) for (const f of validate(input as never)) if (!byField.has(f.field)) byField.set(f.field, input);

    const homeless: string[] = [];
    for (const [field, input] of byField) {
      expect(api.load(JSON.stringify({ input }))).toBe(true);
      const id = `ff-${field.replace(/[^a-zA-Z0-9]/g, "-")}`;
      let found = false;
      for (let step = 0; step <= 6 && !found; step++) {
        api.showStep(step);
        found = document.getElementById(id) !== null;
      }
      if (!found) homeless.push(field);
    }
    expect(homeless.sort()).toEqual([]);
  }, 300_000);
});

/** Dormant (D15): asked at review once nothing is entered; a tick stays on screen, and with figures is refused there. */
describe("the dormant confirmation", () => {
  it("appears at review once every figure is zero and stores true", async () => {
    const { supportedReturnInput } = await import("../testing/return.ts");
    const api = (globalThis as { __ctyTest?: { load: (t: string) => boolean; showStep: (i: number) => void; state: () => ReturnInput } }).__ctyTest!;
    const trading = supportedReturnInput();
    expect(api.load(JSON.stringify({ input: trading }))).toBe(true);
    api.showStep(5);
    expect(document.querySelector('[data-field-control="company.dormant"]')).toBeNull();

    const empty = supportedReturnInput();
    empty.income.turnover = 0;
    empty.expenses.generalAdmin.total = 0;
    expect(api.load(JSON.stringify({ input: empty }))).toBe(true);
    api.showStep(5);
    const box = document.querySelector<HTMLInputElement>('[data-field-control="company.dormant"]')!;
    expect(box).not.toBeNull();
    box.checked = true;
    box.dispatchEvent(new Event("change", { bubbles: true }));
    expect(api.state().company.dormant).toBe(true);
    // A new return's one employee is a default; a dormant company has none.
    expect(api.state().company.averageEmployees).toBe(0);
    api.showStep(2);
    expect(bodyText()).toContain("Dormant all year? Leave everything at zero and go to Review.");

    // A figure entered afterwards: the tick stays on screen, refused beside the box (once), and can be cleared.
    api.state().income.otherIncome = 1_00;
    api.showStep(5);
    const ticked = document.querySelector<HTMLInputElement>('[data-field-control="company.dormant"]')!;
    expect(ticked).not.toBeNull();
    expect(ticked.checked).toBe(true);
    expect(bodyText().split("marked dormant, but figures have been entered").length - 1).toBe(1);
    ticked.checked = false;
    ticked.dispatchEvent(new Event("change", { bubbles: true }));
    expect(api.state().company.dormant).toBeUndefined();
    api.showStep(5);
    expect(document.querySelector('[data-field-control="company.dormant"]')).toBeNull();
  });
});

/** The journey review of 2026-12-07: the income step, a club's return, interest. */
describe("the income step and a club's return", () => {
  type Api = { load: (t: string) => boolean; showStep: (i: number) => void; state: () => ReturnInput };
  const api = () => (globalThis as { __ctyTest?: Api }).__ctyTest!;

  it("says what the costs that can't be claimed are for, and asks the donations among them", async () => {
    const { supportedReturnInput } = await import("../testing/return.ts");
    const input = supportedReturnInput();
    input.expenses.otherExpenses.total = 500_00;
    input.donations = { charitable: 500_00, grassrootsBody: 0, grassrootsDirect: 0 };
    expect(api().load(JSON.stringify({ input }))).toBe(true);
    api().showStep(2);
    expect(bodyText()).toContain("Costs that can't be claimed against tax");
    expect(bodyText()).toContain("Enter the whole year's payments.");
    expect(bodyText()).toContain("Only where the company got nothing back in return.");
    expect(bodyText()).not.toContain("sponsorship");
    expect(bodyText()).not.toContain("Of those expenses");
    expect(bodyText()).not.toContain("donations section");
    // The interest line's hint replaces a check that followed every owner to the end.
    expect(bodyText()).toContain("Interest only. Rent goes in the property section below.");
    api().showStep(5);
    expect(bodyText()).not.toContain("donations section");
    expect(bodyText()).not.toContain("taxed as interest");
  });

  it("shows a club no trading computation, and no dividends or unpaid shares", async () => {
    const { supportedReturnInput } = await import("../testing/return.ts");
    const { emptyCasc, clearTaxOnlyFigures } = await import("../engine/casc.ts");
    const input = supportedReturnInput();
    input.company.casc = true;
    input.casc = emptyCasc();
    clearTaxOnlyFigures(input);
    input.casc.confirmedAllExempt = true;
    // Nothing is taxed, so the reserve keeps the whole profit.
    input.balanceSheet.current.cashAtBankAndInHand += 20_100_00;
    expect(api().load(JSON.stringify({ input }))).toBe(true);
    api().showStep(2);
    expect(bodyText()).toContain("The club's exemption");
    expect(bodyText()).not.toContain("(CT600E)");
    api().showStep(4);
    expect(bodyText()).not.toContain("Dividends paid to shareholders");
    expect(bodyText()).not.toContain("Called-up share capital not paid");
    api().showStep(5);
    expect(bodyText()).toContain("All of the club's income is exempt. No Corporation Tax to pay.");
    expect(bodyText()).not.toContain("Non-trading income (interest)");
  });
});

/** Register facts against the register they were read from (D14, plan 2.12). */
describe("the register's word on the prior-year column and the company", () => {
  type Api = { load: (t: string) => boolean; showStep: (i: number) => void; state: () => ReturnInput };
  const api = () => (globalThis as { __ctyTest?: Api }).__ctyTest!;
  const toggle = () => document.querySelector<HTMLInputElement>('[data-field-control="balanceSheet.prior"]');
  const PRIOR = {
    calledUpShareCapitalNotPaid: 0, fixedAssets: 0, debtors: 0, cashAtBankAndInHand: 0,
    creditorsDueWithinOneYear: 0, creditorsDueAfterOneYear: 0, calledUpShareCapital: 0, profitAndLossReserve: 0,
  };

  it("asks for the column only when the register cannot say, and shows it again, refused, while it disagrees", async () => {
    const { supportedReturnInput } = await import("../testing/return.ts");
    // No register dates: asked.
    expect(api().load(JSON.stringify({ input: supportedReturnInput() }))).toBe(true);
    api().showStep(4);
    expect(toggle()).not.toBeNull();

    // Accounts filed before this period, no column: on screen, and ticking it settles it.
    const required = supportedReturnInput();
    required.eligibility!.identity!.registerLastAccountsMadeUpTo = "2024-03-31";
    delete required.balanceSheet.prior;
    expect(api().load(JSON.stringify({ input: required }))).toBe(true);
    api().showStep(4);
    const box = toggle()!;
    expect(box).not.toBeNull();
    box.checked = true;
    box.dispatchEvent(new Event("change", { bubbles: true }));
    expect(api().state().balanceSheet.prior).toBeDefined();
    api().showStep(4);
    expect(toggle()).toBeNull();

    // A first period with last year's figures typed: on screen, ticked, and unticking removes them.
    const first = supportedReturnInput();
    first.eligibility!.identity!.registerIncorporated = first.company.periodStart;
    first.balanceSheet.prior = { ...PRIOR, cashAtBankAndInHand: 5_00 };
    expect(api().load(JSON.stringify({ input: first }))).toBe(true);
    api().showStep(4);
    const ticked = toggle()!;
    expect(ticked.checked).toBe(true);
    ticked.checked = false;
    ticked.dispatchEvent(new Event("change", { bubbles: true }));
    expect(api().state().balanceSheet.prior).toBeUndefined();
    api().showStep(4);
    expect(toggle()).toBeNull();
  });

  it("opens or drops an untyped column as the period start moves across what the register settles", async () => {
    const { supportedReturnInput } = await import("../testing/return.ts");
    const input = supportedReturnInput();
    input.eligibility!.identity!.registerIncorporated = "2020-01-01";
    input.eligibility!.identity!.registerLastAccountsMadeUpTo = "2024-03-31";
    input.company.periodStart = "2023-04-01";
    delete input.balanceSheet.prior;
    expect(api().load(JSON.stringify({ input }))).toBe(true);
    api().showStep(1);
    type(labelInput("Accounting period start"), "2024-04-01");
    expect(api().state().balanceSheet.prior).toBeDefined();
  });

  it("drops register facts read for another number when the register cannot be reached, and asks", async () => {
    const { supportedReturnInput } = await import("../testing/return.ts");
    expect(api().load(JSON.stringify({ input: supportedReturnInput() }))).toBe(true);
    api().showStep(0);
    // With no Tauri backend the lookup for the new number fails.
    type(labelInput("Company registration number"), "SC123456");
    await new Promise((resolve) => setTimeout(resolve, 900));
    expect(api().state().eligibility?.identity).toEqual({ source: "unavailable", registerNumber: "SC123456" });
    expect(api().state().eligibility?.legalEntity).toBeUndefined();
    expect(bodyText()).toContain("This is a private limited company");
  });
});

/** The Allowances & losses step asks each thing of the owners it concerns (D14, D28, D31; journey review of 2026-12-07). */
describe("allowances and losses, priced by who reads them", () => {
  type Api = { load: (t: string) => boolean; showStep: (i: number) => void; state: () => ReturnInput };
  const api = () => (globalThis as { __ctyTest?: Api }).__ctyTest!;
  const control = (key: string) => document.querySelector<HTMLInputElement>(`[data-field-control="${key}"]`);
  const load = (input: ReturnInput, step: number) => {
    expect(api().load(JSON.stringify({ input }))).toBe(true);
    api().showStep(step);
  };

  it("asks nothing carried forward in a first period the register knows, unless a figure is already there", async () => {
    const { supportedReturnInput } = await import("../testing/return.ts");
    const later = supportedReturnInput();
    load(later, 3);
    for (const key of ["capitalAllowances.mainPoolBroughtForward", "capitalAllowances.specialPoolBroughtForward", "losses.broughtForward"]) {
      expect(control(key), key).not.toBeNull();
    }
    expect(bodyText()).toContain("this is “Main pool written down value carried forward”");
    expect(bodyText()).toContain("this is “Special rate pool written down value carried forward”");
    expect(bodyText()).toContain("this is “Trading losses carried forward”");
    expect(bodyText()).toContain("Leave out equipment from earlier years");

    const first = supportedReturnInput();
    first.eligibility!.identity!.registerIncorporated = first.company.periodStart;
    load(first, 3);
    for (const key of ["capitalAllowances.mainPoolBroughtForward", "capitalAllowances.specialPoolBroughtForward", "losses.broughtForward"]) {
      expect(control(key), key).toBeNull();
    }
    expect(bodyText()).not.toContain("Leave out equipment from earlier years");
    expect([...document.querySelectorAll("h2")].map((h) => h.textContent)).not.toContain("Losses");

    first.losses.broughtForward = 1_000_00;
    load(first, 3);
    expect(control("losses.broughtForward")).not.toBeNull();
  });

  it("names each card's own lines on CTY's computation", async () => {
    const { readFileSync } = await import("node:fs");
    const computations = readFileSync("src/docs/computations.ts", "utf8");
    for (const name of ["Main pool written down value carried forward", "Special rate pool written down value carried forward", "Trading losses carried forward"]) {
      expect(computations, name).toContain(`"${name}"`);
    }
  });

  it("opens Help at a card's less common cases, and goes back to the same step (D34)", async () => {
    const { supportedReturnInput } = await import("../testing/return.ts");
    load(supportedReturnInput(), 3);
    const links = [...document.querySelectorAll<HTMLButtonElement>("button.less-common")];
    expect(links.map((b) => b.textContent)).toEqual(["Less common cases", "Less common cases", "Less common cases"]);
    links[1]!.click();
    expect(bodyText()).toContain("Did the company buy a double-cab pick-up before April 2025?");
    expect(bodyText()).toContain("it is still a van: enter it in “Equipment bought this period”, not under “Cars”.");
    [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "Back to the form")!.click();
    expect(bodyText()).toContain("Any car emitting more than 50g/km of CO2");
  });

  it("sends the owner back to Your company, with nothing to tick, until the legal form is known", async () => {
    const { supportedReturnInput } = await import("../testing/return.ts");
    const input = supportedReturnInput();
    delete input.company.legalForm;
    load(input, 6);
    expect(bodyText()).toContain("Complete Your company first.");
    expect(document.querySelectorAll(".walk-row input[type=checkbox]")).toHaveLength(0);
    expect(bodyText()).not.toContain("Mark as filed at Companies House");
    [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "Go to Your company")!.click();
    expect(bodyText()).toContain("Company registration number");
  });

  it("names only boxes and cards the form shows, by their labels (D34)", async () => {
    const { supportedReturnInput } = await import("../testing/return.ts");
    const { GOTCHAS } = await import("./gotchas.ts");
    const input = supportedReturnInput();
    input.capitalAllowances.additionsQualifyingForAIA = 5_000_00;
    let form = "";
    for (const step of [2, 3]) { load(input, step); form += bodyText(); }
    const { quotedNames, unknownBoxNames } = await import("../testing/copyRules.ts");
    const texts = Object.values(GOTCHAS).flat().map((g) => g.text);
    expect(texts.flatMap(quotedNames).length).toBeGreaterThan(8);
    expect(texts.flatMap((t) => unknownBoxNames(t, form))).toEqual([]);
  });

  it("shows the long-life line only to the owners it concerns, and leaves the sole-trader election to Help (D34)", async () => {
    const { supportedReturnInput } = await import("../testing/return.ts");
    const input = supportedReturnInput();
    input.capitalAllowances.additionsQualifyingForAIA = 5_000_00;
    load(input, 3);
    expect(bodyText()).toContain("Things a director or the company owned before the business started using them");
    expect(bodyText()).not.toContain("taken over from a sole trader");
    expect(bodyText()).not.toContain("expected to last 25 years");

    input.capitalAllowances.equipmentBroughtIn = 2_000_00;
    input.capitalAllowances.additionsQualifyingForAIA = 100_000_01;
    load(input, 3);
    expect(bodyText()).not.toContain("sole trader");
    expect(bodyText()).toContain("If the company spent more than £100,000 this period on equipment expected to last 25 years or more");

    // A six-month return reduces the limit by days (CAA 2001 s99(3), D27).
    input.company.periodEnd = "2024-09-30";
    input.capitalAllowances.additionsQualifyingForAIA = 60_000_00;
    load(input, 3);
    expect(bodyText()).toContain("If the company spent more than £50,136 this period");
  });

  it("names a long period's second return by its first day, and splits only a figure that was entered", async () => {
    const { supportedReturnInput } = await import("../testing/return.ts");
    const input = supportedReturnInput();
    input.company.periodStart = "2025-06-10";
    input.company.periodEnd = "2026-06-30";
    load(input, 3);
    expect(bodyText()).not.toContain("the amount bought from");
    expect(bodyText()).not.toContain("the amount received from");

    input.capitalAllowances.additionsQualifyingForAIA = 3_000_00;
    input.capitalAllowances.carAdditionsToSpecialPool = 20_000_00;
    load(input, 3);
    expect(bodyText()).toContain("Of the equipment bought, the amount bought from 10 June 2026 (£)");
    expect(bodyText()).toContain("Of the cars over 50g/km, the amount bought from 10 June 2026 (£)");
    expect(bodyText()).not.toContain("Of the electric cars");
    expect(bodyText()).not.toContain("Of the money for equipment sold");

    // A split holding a figure keeps its box after its total is cleared.
    input.capitalAllowances.disposalsInSecondPeriod = 1_00;
    load(input, 3);
    expect(control("capitalAllowances.disposalsInSecondPeriod")).not.toBeNull();
  });

  it("puts a sold car of 50g/km or less with the equipment sold", async () => {
    const { supportedReturnInput } = await import("../testing/return.ts");
    load(supportedReturnInput(), 3);
    expect(bodyText()).toContain("Money received for equipment sold or scrapped this period, including a car of 50g/km or less (£)");
  });

  it("asks where HMRC pays a repayment on Review, open under a carry-back and folded otherwise", async () => {
    const { supportedReturnInput } = await import("../testing/return.ts");
    const input = supportedReturnInput();
    load(input, 3);
    expect(bodyText()).not.toContain("Pay any repayment into the company's bank account");
    api().showStep(5);
    const folded = control("repayment")!;
    expect(folded).not.toBeNull();
    expect(folded.closest("details")).not.toBeNull();
    expect(folded.closest("details")!.hasAttribute("open")).toBe(false);

    input.losses.claimAgainstSamePeriod = true;
    input.losses.carryBack = { priorPeriodStart: "2023-04-01", priorPeriodEnd: "2024-03-31", priorTaxableProfits: 20_000_00 };
    load(input, 5);
    const open = control("repayment")!;
    expect(open.closest("details")).toBeNull();
    expect(bodyText()).toContain("Where HMRC should pay the repayment");
    open.checked = true;
    open.dispatchEvent(new Event("change", { bubbles: true }));
    expect(api().state().repayment).toBeDefined();
    expect(labelInput("Sort code")).not.toBeNull();
  });

  it("dates the loan repayment window, writes no capitals for emphasis, and says where an earlier loan goes", async () => {
    const { supportedReturnInput } = await import("../testing/return.ts");
    const input = supportedReturnInput();
    input.participatorLoans = { loans: [{ name: "A Director", amount: 1_000_00 }], repayments: [] };
    load(input, 3);
    expect(bodyText()).toContain("Those made by 31 December 2025 cancel the tax");
    expect(bodyText()).not.toContain("31 March year end");
    expect(bodyText()).not.toMatch(/\bAFTER\b|\bEARLIER\b/);
    expect(bodyText()).toContain("Money lent in an earlier period goes in the box after the rows, not in them.");
    expect(bodyText()).toContain("Loans from earlier periods still outstanding");
    expect(bodyText()).not.toContain("Leave out of the rows below a loan repaid");
    tick("Some loans made during the period were repaid", true);
    expect(bodyText()).toContain("Leave out of the rows below a loan repaid, released or written off in full before the period ended.");
  });
});

describe("a reply HMRC owes", () => {
  const api = () => (globalThis as { __ctyTest?: { showStep: (i: number) => void } }).__ctyTest!;
  it("is offered on every screen only while a sent return's answer is outstanding", () => {
    localStorage.removeItem("cty-awaiting-hmrc");
    api().showStep(2);
    expect(bodyText()).not.toContain("Get HMRC's reply");

    localStorage.setItem("cty-awaiting-hmrc", JSON.stringify({ sentAt: "2026-12-04T14:00:00Z", testInLive: false }));
    for (const step of [0, 2, 5]) {
      api().showStep(step);
      expect(bodyText()).toContain("HMRC hasn't replied yet");
      expect(bodyText()).toContain("Don't send it again");
      expect(bodyText()).toContain("Get HMRC's reply");
    }

    localStorage.removeItem("cty-awaiting-hmrc");
    api().showStep(2);
    expect(bodyText()).not.toContain("Get HMRC's reply");
  });
});

describe("the return in progress (D19)", () => {
  const api = () => (globalThis as { __ctyTest?: { showStep: (i: number) => void } }).__ctyTest!;
  it("is kept as it is typed, with the step, and never the Gateway password", async () => {
    api().showStep(1);
    type(labelInput("Unique Taxpayer Reference"), "1111111111");
    await Promise.resolve();
    const kept = JSON.parse(localStorage.getItem("cty-return")!);
    expect(kept.input.company.utr).toBe("1111111111");
    expect(kept.step).toBe(1);
    expect(localStorage.getItem("cty-return")).not.toMatch(/password/i);
  });
});

describe("a filed return (D21)", () => {
  type Api = {
    load: (t: string) => boolean; showStep: (i: number) => void; setOutcomes: (l: unknown[]) => void;
    state: () => ReturnInput; setSaveFolder: (d: string | null) => void; written: () => Record<string, string>;
  };
  const api = () => (globalThis as { __ctyTest?: Api }).__ctyTest!;
  const buttons = () => [...document.querySelectorAll("button")].map((b) => b.textContent!.trim());
  const press = (text: string) => [...document.querySelectorAll("button")].find((b) => b.textContent!.trim() === text)!.click();
  const freshReturn = async () => {
    const { supportedReturnInput } = await import("../testing/return.ts");
    const input = supportedReturnInput();
    api().load(JSON.stringify({ input }));
    api().showStep(5);
    await vi.waitFor(() => expect(buttons()).toContain("File the return"), { timeout: 20000 });
    return input;
  };
  const longDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const folder = (input: ReturnInput, draft = false) =>
    `/Users/owner/Documents/${input.company.name} — CT600, period to ${longDate(input.company.periodEnd)}${draft ? " (draft)" : ""}`;

  it("is kept the moment HMRC accepts, survives a restart, offers no way to file it again, and exports to a named folder", async () => {
    const input = await freshReturn();
    api().setOutcomes([{ label: "", outcome: { state: "accepted", correlation_id: "C1", response_xml: "<r/>" } }]);
    const filing = api().state().hmrcFiling!;
    expect(filing.source).toBe("hmrc");
    expect(filing.references).toEqual(["C1"]);
    expect(filing.files!["response.xml"]).toBe("<r/>");
    expect(filing.files!["submission.xml"]).toContain("IRenvelope");
    expect(filing.files!["ct600.html"]).toContain("Filed with HMRC on");
    expect(filing.files!["ct600.html"]).toContain("HMRC's reference: C1");
    expect(JSON.parse(localStorage.getItem("cty-return")!).input.hmrcFiling.source).toBe("hmrc");

    // A restart: HMRC's answers are gone from memory, the record is not.
    api().setOutcomes([]);
    expect(buttons()).not.toContain("File the return");
    expect(buttons()).toContain("Export…");
    expect(document.body.textContent).not.toContain("Government Gateway password");
    expect(document.body.textContent).not.toContain("Have you already filed this return with HMRC?");

    // The figures are kept as filed.
    api().showStep(2);
    expect(document.querySelector<HTMLFieldSetElement>("fieldset.locked")?.disabled).toBe(true);
    expect(document.body.textContent).toContain("Its figures are kept as filed");

    api().showStep(5);
    api().setSaveFolder("/Users/owner/Documents");
    press("Export…");
    await vi.waitFor(() => expect(Object.keys(api().written())).toContain(`${folder(input)}/response.xml`));
    expect(Object.keys(api().written()).sort()).toEqual(
      ["accounts.html", "computations.html", "ct600.html", "response.xml", "return.cty", "submission.xml"].map((f) => `${folder(input)}/${f}`));
    expect(api().state().hmrcFiling!.exportedTo).toBe(folder(input));
    await vi.waitFor(() => expect(document.body.textContent).toContain(`Exported to ${folder(input)}`));
    expect(buttons()).toContain("Show the folder");

    // The exported return opens as filed, its record inside it.
    const reopened = JSON.parse(api().written()[`${folder(input)}/return.cty`]!);
    expect(reopened.input.hmrcFiling.source).toBe("hmrc");
    expect(reopened.input.hmrcFiling.files["response.xml"]).toBe("<r/>");
  }, 40000);

  it("makes filing the primary action, then says how to pay and what is next before asking for a tip", async () => {
    await freshReturn();
    const button = (text: string) => [...document.querySelectorAll("button")].find((b) => b.textContent!.trim() === text)!;
    expect(button("File the return").className).toBe("primary");
    expect(button("Next: Companies House").className).toBe("secondary");

    (api() as unknown as { setTipUrl: (u: string | null) => void }).setTipUrl("https://example.com/tip");
    api().setOutcomes([{ label: "", outcome: { state: "accepted", correlation_id: "C2", response_xml: "<r/>" } }]);
    const text = document.body.textContent!;
    const pay = text.indexOf("Pay HMRC from the company's bank account");
    const search = text.indexOf("Search GOV.UK for “Pay your Corporation Tax bill”.");
    const next = text.indexOf("Next: file the accounts at Companies House by 31 December 2025.");
    const tip = text.indexOf(TIP_COPY.heading);
    expect(text.indexOf("Corporation Tax to pay:")).toBeGreaterThan(-1);
    expect(pay).toBeGreaterThan(text.indexOf("Corporation Tax to pay:"));
    expect(search).toBeGreaterThan(pay);
    expect(next).toBeGreaterThan(search);
    expect(tip).toBeGreaterThan(next);
    expect(button("Next: Companies House").className).toBe("primary");
    (api() as unknown as { setTipUrl: (u: string | null) => void }).setTipUrl(null);
  }, 40000);

  it("is not recorded when HMRC rejects the return", async () => {
    await freshReturn();
    api().setOutcomes([{ label: "", outcome: { state: "rejected", errors: [] } }]);
    expect(api().state().hmrcFiling).toBeUndefined();
    expect(buttons()).toContain("File the return");
  }, 30000);

  it("can be recorded by the owner for a return filed before CTY kept a record, and undone", async () => {
    const input = await freshReturn();
    const date = document.querySelector<HTMLInputElement>('.record-filed input[type="date"]')!;
    date.value = "2026-11-20";
    press("Record as filed");
    expect(api().state().hmrcFiling).toEqual({ filedOn: "2026-11-20", source: "owner" });
    expect(buttons()).not.toContain("File the return");
    expect(document.body.textContent).toContain("Filed with HMRC on 20 November 2026, as recorded by the company");

    api().setSaveFolder("/Users/owner/Documents");
    press("Export…");
    await vi.waitFor(() => expect(Object.keys(api().written())).toContain(`${folder(input)}/ct600.html`));
    expect(Object.keys(api().written()).sort()).toEqual(
      ["accounts.html", "computations.html", "ct600.html", "return.cty"].map((f) => `${folder(input)}/${f}`));
    expect(api().written()[`${folder(input)}/ct600.html`]).toContain("as recorded by the company");

    press("This return was not filed");
    expect(api().state().hmrcFiling).toBeUndefined();
    await vi.waitFor(() => expect(buttons()).toContain("File the return"), { timeout: 20000 });
  }, 40000);

  it("exports a draft before filing, its copies marked as drafts", async () => {
    const input = await freshReturn();
    api().setSaveFolder("/Users/owner/Documents");
    press("Export…");
    await vi.waitFor(() => expect(Object.keys(api().written())).toContain(`${folder(input, true)}/ct600.html`));
    const written = api().written();
    expect(written[`${folder(input, true)}/ct600.html`]).toContain("Draft — not filed.");
    expect(Object.keys(written).map((f) => f.slice(folder(input, true).length + 1)).sort())
      .toEqual(["accounts.html", "computations.html", "ct600.html", "return.cty"]);
    await vi.waitFor(() => expect(document.body.textContent).toContain(`Exported to ${folder(input, true)}`));
    press("Done");
    expect(document.body.textContent).not.toContain("Exported to");
  }, 30000);

  it("exports an unfinished return as the return file alone, from any step", async () => {
    const { supportedReturnInput } = await import("../testing/return.ts");
    const input = supportedReturnInput();
    input.company.utr = "";
    api().load(JSON.stringify({ input }));
    api().showStep(1);
    api().setSaveFolder("/Users/owner/Documents");
    press("Export…");
    await vi.waitFor(() => expect(Object.keys(api().written())).toEqual([`${folder(input, true)}/return.cty`]));
    await vi.waitFor(() => expect(document.body.textContent).toContain("added once the return is complete"));
  }, 30000);
});

/** The reserve can't be typed: the screen says how it is reached and what to change. */
describe("the reserve explanation", () => {
  it("names each part, and points at last year's reserve when it is empty", async () => {
    const { supportedReturnInput } = await import("../testing/return.ts");
    const api = (globalThis as { __ctyTest?: { load: (t: string) => boolean; showStep: (i: number) => void; state: () => ReturnInput } }).__ctyTest!;
    const input = supportedReturnInput();
    input.balanceSheet.prior = { ...input.balanceSheet.current, profitAndLossReserve: 0 };
    expect(api.load(JSON.stringify({ input }))).toBe(true);
    api.showStep(4);
    const why = () => document.getElementById("derived-reserve-why")?.textContent ?? "";
    expect(why()).toMatch(/last year's reserve £0\.00 \(in the Prior year column\), plus this year's profit after tax -?£[\d,.]+ \(from Income & expenses\)/);
    expect(why()).toContain("Last year's reserve is empty");
    const prior = document.querySelector<HTMLInputElement>('[data-field-control="balanceSheet.prior.profitAndLossReserve"]')!;
    prior.value = "7900.14";
    prior.dispatchEvent(new Event("input", { bubbles: true }));
    expect(why()).toContain("last year's reserve £7,900.14");
    expect(why()).not.toContain("is empty");
  });
});

describe("the expenses total", () => {
  it("adds the categories and depreciation as figures are typed", () => {
    goToStep("Income & expenses");
    // The expenses grid only: the list under it is a grid of its own.
    const inputs = [...document.querySelector(".grid")!.querySelectorAll<HTMLInputElement>("input")];
    for (const input of inputs) type(input, "0"); // earlier tests leave figures behind
    // One total per row; the last input is depreciation.
    const [firstTotal, secondTotal] = inputs as [HTMLInputElement, HTMLInputElement];
    const depreciation = inputs.at(-1)!;
    type(firstTotal, "1000");
    type(secondTotal, "250.50");
    type(depreciation, "49.50");
    expect(document.querySelector('[data-total="expenses"]')!.textContent).toBe("£1,300.00");
    expect(document.querySelector('[data-total="disallowable"]')).toBeNull();
    for (const input of [firstTotal, secondTotal, depreciation]) type(input, "0");
    expect(document.querySelector('[data-total="expenses"]')!.textContent).toBe("£0.00");
  });
});

describe("error reports (D22)", () => {
  type Api = {
    setErrorReports: (on: boolean) => void;
    clearReportsChoice: () => void;
    reportError: (e: unknown) => void;
    sentReports: () => Record<string, unknown>[];
    showStep: (i: number) => void;
    view: (name: "about") => HTMLElement;
  };
  const api = () => (globalThis as { __ctyTest?: Api }).__ctyTest!;
  const press = (text: string) => [...document.querySelectorAll("button")].find((b) => b.textContent!.trim() === text)!.click();
  const sent = () => api().sentReports().length;

  it("are never offered or sent in a build without a report destination", () => {
    api().setErrorReports(false);
    api().clearReportsChoice();
    expect(bodyText()).not.toContain("Error reports");
    const before = sent();
    api().reportError(new Error("off"));
    expect(sent()).toBe(before);
  });

  it("are asked about once, and nothing is sent before the owner says yes", () => {
    api().setErrorReports(true);
    api().clearReportsChoice();
    api().showStep(2);
    expect(bodyText()).toContain("Error reports");
    // A pop-up over the form, not a card squeezed into the page.
    expect(document.querySelector(".modal-backdrop .modal .error-report")).not.toBeNull();
    expect(document.querySelector(".content .error-report")).toBeNull();
    const before = sent();
    api().reportError(new Error("before the answer"));
    expect(sent()).toBe(before);

    press("Don't send");
    expect(bodyText()).not.toContain("Error reports");
    expect(localStorage.getItem("cty-error-reports")).toBe("off");
    api().reportError(new Error("after no"));
    expect(sent()).toBe(before);
    api().showStep(3);
    expect(bodyText()).not.toContain("Error reports");
  });

  it("once chosen, send scrubbed reports without asking, one per fault, and can be stopped in About", () => {
    api().setErrorReports(true);
    api().clearReportsChoice();
    api().showStep(2);
    press("Send error reports");
    expect(bodyText()).not.toContain("Error reports");
    const before = sent();
    api().reportError(new Error("Turnover 98765 for 'Acme Ltd' failed"));
    api().reportError(new Error("Turnover 98765 for 'Acme Ltd' failed"));
    expect(sent()).toBe(before + 1);
    const shown = JSON.stringify(api().sentReports().at(-1));
    expect(shown).toContain("Turnover # for '…' failed");
    expect(shown).not.toMatch(/98765|Acme/);
    expect(shown).toContain('"screen":"Income & expenses"');

    const about = api().view("about");
    expect(about.textContent).toContain("CTY sends an error report when something goes wrong.");
    document.body.append(about);
    [...about.querySelectorAll("button")].find((b) => b.textContent === "Stop sending error reports")!.click();
    about.remove();
    expect(localStorage.getItem("cty-error-reports")).toBe("off");
    api().reportError(new Error("after stopping"));
    expect(sent()).toBe(before + 1);
    api().setErrorReports(false);
  });
});

describe("an accepted update", () => {
  type Api = { showStep: (i: number) => void; setUpdating: (u: { version: string; percent: number | null } | null) => void };
  const api = () => (globalThis as { __ctyTest?: Api }).__ctyTest!;
  it("shows its download in the window until CTY restarts", () => {
    api().showStep(2);
    api().setUpdating({ version: "9.9.9", percent: null });
    expect(bodyText()).toContain("Updating to CTY 9.9.9");
    expect(bodyText()).toContain("Downloading…");
    api().setUpdating({ version: "9.9.9", percent: 42 });
    expect(bodyText()).toContain("Downloading… 42%");
    expect(bodyText()).toContain("Your return in progress is kept.");
    api().setUpdating(null);
    expect(bodyText()).not.toContain("Updating to CTY");
  });
});

describe("anonymous statistics (D25)", () => {
  type Api = {
    setErrorReports: (on: boolean) => void;
    setStatistics: (available: boolean) => void;
    statisticsSent: () => { event: string; properties: Record<string, unknown> }[];
    showStep: (i: number) => void;
    view: (name: "about") => HTMLElement;
  };
  const api = () => (globalThis as { __ctyTest?: Api }).__ctyTest!;
  const press = (text: string) => [...document.querySelectorAll("button")].find((b) => b.textContent!.trim() === text)!.click();
  const events = () => api().statisticsSent().map((e) => e.event);

  it("asks once how the owner filed last year, and sends only the answer's code", () => {
    localStorage.setItem("cty-error-reports", "off");
    localStorage.removeItem("cty-came-from");
    api().setErrorReports(true);
    api().setStatistics(true);
    expect(bodyText()).toContain("How did you file last year?");
    const cato = document.querySelector<HTMLInputElement>('input[name="came-from"][value="cato"]')!;
    cato.checked = true;
    cato.dispatchEvent(new Event("change"));
    press("Continue");
    expect(bodyText()).not.toContain("How did you file last year?");
    expect(api().statisticsSent().find((e) => e.event === "came_from")?.properties).toEqual({ answer: "cato" });
    expect(localStorage.getItem("cty-came-from")).toBe("cato");
  });

  it("says how long a step took when the owner leaves it, and stops when switched off in About", () => {
    api().setStatistics(true);
    api().showStep(1);
    api().showStep(2);
    const left = api().statisticsSent().filter((e) => e.event === "step_left").at(-1)!;
    expect(left.properties.step).toBe("company-details");
    expect(typeof left.properties.seconds).toBe("number");

    const about = api().view("about");
    expect(about.textContent).toContain("Statistics");
    document.body.append(about);
    [...about.querySelectorAll("button")].find((b) => b.textContent === "Stop sending statistics")!.click();
    about.remove();
    const before = events().length;
    api().showStep(3);
    api().showStep(4);
    expect(events().length).toBe(before);
    localStorage.removeItem("cty-statistics");
    api().setStatistics(false);
    api().setErrorReports(false);
  });
});

describe("the Companies House register on screen", () => {
  type Api = { load: (t: string) => boolean; showStep: (i: number) => void; state: () => ReturnInput };
  const api = () => (globalThis as { __ctyTest?: Api }).__ctyTest!;
  const settle = () => new Promise((resolve) => setTimeout(resolve, 900));

  function companyPage(name: string, type: string, nextMadeUpTo = "31 March 2026", dueBy = "31 December 2026"): string {
    return `<h1 class="heading-xlarge">${name}</h1>
      <span id="company-status">Active</span>
      <span id="company-type-value">${type}</span>
      <span id="company-creation-date">2 May 2019</span>
      <p>Next accounts made up to <strong>${nextMadeUpTo}</strong> due by <strong>${dueBy}</strong></p>
      <p>Last accounts made up to <strong>31 March 2025</strong></p>`;
  }

  /** The register as the Rust core would read it, for the length of one test. */
  async function withRegister(pages: Record<string, string>, run: () => Promise<void>): Promise<void> {
    const g = globalThis as { __TAURI_INTERNALS__?: unknown };
    g.__TAURI_INTERNALS__ = {
      invoke: async (cmd: string, args: { crn?: string }) => {
        if (cmd === "companies_house_page") {
          const body = pages[args.crn ?? ""];
          return body ? { status: 200, body } : { status: 404, body: "" };
        }
        if (cmd === "companies_house_officers") return { status: 404, body: "" };
        return null;
      },
      transformCallback: () => 0,
    };
    try {
      await run();
    } finally {
      delete g.__TAURI_INTERNALS__;
    }
  }

  function nextButton(): HTMLButtonElement {
    return [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent!.startsWith("Next:"))!;
  }

  it("refuses a PLC on Your company the moment the lookup lands, in place of the register's lines", async () => {
    await withRegister({ "07654321": companyPage("BIGCO PLC", "Public limited Company") }, async () => {
      const { supportedReturnInput } = await import("../testing/return.ts");
      const input = supportedReturnInput();
      input.company.registrationNumber = "";
      input.company.name = "";
      delete input.eligibility;
      expect(api().load(JSON.stringify({ input }))).toBe(true);
      api().showStep(0);
      type(labelInput("Company registration number"), "07654321");
      await settle();
      expect(api().state().eligibility?.legalEntity).toBe("public-limited-company");
      expect(bodyText()).toContain("This is a public limited company (PLC)");
      expect(bodyText()).not.toContain("Found at Companies House");
      expect(bodyText()).not.toContain("matches");
      // Filling in every step first is not offered.
      expect(nextButton().disabled).toBe(true);
    });
  });

  it("says in one line what it found, and nothing more when everything agrees", async () => {
    await withRegister({ "07654322": companyPage("LARKSPINDLE DESIGN LTD", "Private limited Company") }, async () => {
      const { supportedReturnInput } = await import("../testing/return.ts");
      const input = supportedReturnInput();
      input.company.registrationNumber = "07654322";
      input.company.name = "Larkspindle Design Ltd";
      input.company.periodStart = "2025-04-01";
      input.company.periodEnd = "2026-03-31";
      input.eligibility!.identity!.registerNumber = "07654322";
      expect(api().load(JSON.stringify({ input }))).toBe(true);
      api().showStep(0);
      await settle();
      const panel = document.querySelector(".ch-check")!.textContent!;
      expect(panel).toBe("Found at Companies House: LARKSPINDLE DESIGN LTD, an active private company limited by shares.");
      expect(nextButton().disabled).toBe(false);
    });
  });

  it("reads the register again on the Companies House step after a restart, and gives its date in words", async () => {
    await withRegister({ "07654323": companyPage("LARKSPINDLE DESIGN LTD", "Private limited Company", "31 March 2026", "31 December 2026") }, async () => {
      const { supportedReturnInput } = await import("../testing/return.ts");
      const input = supportedReturnInput();
      input.company.registrationNumber = "07654323";
      input.company.name = "Larkspindle Design Ltd";
      input.company.periodStart = "2025-04-01";
      input.company.periodEnd = "2026-03-31";
      input.eligibility!.identity!.registerNumber = "07654323";
      expect(api().load(JSON.stringify({ input }))).toBe(true);
      api().showStep(6);
      expect(bodyText()).not.toContain("Enter the company number");
      await settle();
      expect(bodyText()).toContain("Companies House expects these accounts by 31 December 2026.");
      expect(bodyText()).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    });
  });
});

describe("Company details", () => {
  type Api = { load: (t: string) => boolean; showStep: (i: number) => void; state: () => ReturnInput };
  const api = () => (globalThis as { __ctyTest?: Api }).__ctyTest!;

  it("says at once, in long dates, when the period needs two returns", async () => {
    const { supportedReturnInput } = await import("../testing/return.ts");
    const input = supportedReturnInput();
    input.company.periodStart = "2025-06-10";
    input.company.periodEnd = "2026-06-30";
    expect(api().load(JSON.stringify({ input }))).toBe(true);
    api().showStep(1);
    expect(findings().join(" ")).toContain(
      "This period is longer than 12 months, so HMRC needs two returns: 10 June 2025 to 9 June 2026, and 10 to 30 June 2026. CTY prepares both.",
    );
    expect(findings().join(" ")).toContain("If a director or shareholder owed the company money at the end of the period, CTY can't prepare this return.");
  });

  it("asks the date the directors approved the accounts, and keeps it (D32)", async () => {
    const { supportedReturnInput } = await import("../testing/return.ts");
    const input = supportedReturnInput();
    delete input.company.accountsApprovedOn;
    expect(api().load(JSON.stringify({ input }))).toBe(true);
    api().showStep(1);
    const date = labelInput("Date the directors approved the accounts");
    expect(date.type).toBe("date");
    date.dispatchEvent(new Event("blur"));
    expect(findings().join(" ")).toContain("Enter the date the directors approved the accounts.");
    type(date, "2025-06-20");
    expect(api().state().company.accountsApprovedOn).toBe("2025-06-20");
    expect(findings().join(" ")).not.toContain("approved the accounts");
  });
});
