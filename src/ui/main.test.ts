// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";

/**
 * Inline-validation behaviour (the "errors not appearing" regression):
 * findings must surface on input/blur at the field, not only at review.
 */

function labelInput(text: string): HTMLInputElement {
  const label = [...document.querySelectorAll("label")].find((l) =>
    l.textContent!.includes(text),
  );
  if (!label) throw new Error(`no label containing "${text}"`);
  return label.querySelector("input")!;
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

describe("inline validation", () => {
  it("starts with the eligibility gate and keeps untouched questions quiet", () => {
    expect(bodyText()).toContain("Eligibility and scope");
    expect(bodyText()).toContain("never treats a missing answer as eligible");
    expect(document.querySelectorAll(".field-findings").length).toBeGreaterThan(0);
    // Nothing beyond the legal entity applies until it is a UK private company.
    expect(bodyText()).not.toContain("community interest company (CIC)?");
    expect(findings()).toEqual([]); // untouched form stays quiet
  });

  it("names an unsupported legal form and accepts the supported positive scope", () => {
    choose("organisation's legal entity", "partnership");
    expect(bodyText()).not.toContain("How is the private company limited");
    expect(findings().some((finding) =>
      finding.includes("partnership") && finding.includes("outside CTY's current scope")
    )).toBe(true);

    choose("organisation's legal entity", "uk-private-company");
    expect(bodyText()).toContain("How is the private company limited");
    choose("private company limited", "shares");
    choose("community interest company (CIC)?", "no");
    choose("taxed under other special rules", "none");
    choose("its own members dealing with it", "no");
    choose("simple micro-entity accounts", "yes");
    choose("activity pattern", "one-uk-trade");
    choose("original or amended", "original");
    expect(findings().some((finding) => finding.includes("outside CTY's current scope"))).toBe(false);
  });

  it("asks for an accounts reason only when the accounts are not micro-entity accounts", () => {
    expect(bodyText()).not.toContain("Which kind of accounts is the company preparing instead");
    choose("simple micro-entity accounts", "no");
    choose("preparing instead", "audited");
    expect(findings().some((finding) => finding.includes("Audited accounts are outside"))).toBe(true);
    choose("simple micro-entity accounts", "yes");
    expect(bodyText()).not.toContain("Which kind of accounts is the company preparing instead");
    expect(findings().some((finding) => finding.includes("Audited accounts are outside"))).toBe(false);
    expect(bodyText()).not.toContain("CT600E?");
  });

  it("cannot offer document generation while detailed scope answers are missing", () => {
    goToStep("Review & file");
    expect(bodyText()).toContain("Say whether the company has any chargeable gains");
    expect(bodyText()).not.toContain("Generate documents");
    goToStep("Eligibility");
  });

  it("gates guarantee details and removes share-capital inputs", () => {
    const legalForm = labelSelect("private company limited");
    expect(legalForm.value).toBe("shares");
    legalForm.value = "guarantee";
    legalForm.dispatchEvent(new Event("change", { bubbles: true }));
    goToStep("Company");
    expect(bodyText()).toContain("Maximum amount guaranteed by each member");

    goToStep("Balance sheet");
    expect(bodyText()).not.toContain("Called-up share capital");
    expect(bodyText()).toContain("Members’ funds / profit and loss reserve");
    expect(bodyText()).toContain("Distributions paid to members");

    goToStep("Eligibility");
    const reset = labelSelect("private company limited");
    reset.value = "shares";
    reset.dispatchEvent(new Event("change", { bubbles: true }));
  });

  it("gates CIC eligibility and dividend-cap inputs independently of legal form", () => {
    choose("private company limited", "shares");
    expect(labelSelect("community interest company (CIC)?").value).toBe("no");
    choose("community interest company (CIC)?", "yes");
    expect(bodyText()).toContain("CIC filing responsibilities");
    expect(bodyText()).toContain("ordinary-company scope");
    expect(bodyText()).toContain("does not prepare CIC34");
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

    goToStep("Eligibility");
    choose("community interest company (CIC)?", "no");
    expect(bodyText()).not.toContain("CIC filing responsibilities");
    goToStep("Company");
  });

  it("shows a finding while typing, without waiting for blur or review", () => {
    goToStep("Company");
    const utr = labelInput("Unique Taxpayer");
    type(utr, "12345"); // too short
    expect(findings().some((f) => f.includes("10 digits"))).toBe(true);
  });

  it("clears the finding when the value becomes valid", () => {
    goToStep("Company");
    const utr = labelInput("Unique Taxpayer");
    // A UTR with a correct check digit (constructed by the same algorithm).
    const weights = [6, 7, 8, 9, 10, 5, 4, 3, 2];
    const body = "234567890";
    const sum = body.split("").reduce((a, d, i) => a + weights[i]! * Number(d), 0);
    type(utr, "21987654321"[sum % 11]! + body);
    expect(findings().some((f) => f.includes("UTR"))).toBe(false);
  });

  it("warns on a wrong check digit while typing", () => {
    goToStep("Company");
    const utr = labelInput("Unique Taxpayer");
    type(utr, "1234567890");
    expect(findings().some((f) => f.includes("check digit"))).toBe(true);
  });

  it("surfaces a required-field error on blur even with no change event", () => {
    goToStep("Company");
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
    goToStep("Company");
    type(labelInput("Accounting period start"), "2024-04-01");
    type(labelInput("Accounting period end"), "2025-03-31");
  });

  it("offers donations on the income step", () => {
    goToStep("Income & expenses");
    expect(bodyText()).toContain("Charitable and sport donations");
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
    expect(bodyText()).toContain("property outside the UK");
    expect(bodyText()).toContain("non-UK-resident landlord");
    expect(bodyText()).toContain("furnished holiday letting");
    const rerenderedGross = labelInput("Gross property income");
    type(rerenderedGross, "0");
    expect(findings().some((f) => f.includes("over £5,200"))).toBe(false);
  });

  it("hides the loss claims while the company is profitable", () => {
    goToStep("Income & expenses");
    type(labelInput("Turnover"), "80000");
    goToStep("Allowances & losses");
    expect(bodyText()).toContain("These figures show a trading profit");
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
    // The repayment needs somewhere to go.
    expect(bodyText()).toContain("add the company's bank details below");
    expect(bodyText()).toContain("Where HMRC should pay any repayment");
  });

  it("keeps the CT600A section closed until the user says there were loans", () => {
    goToStep("Allowances & losses");
    expect(bodyText()).toContain("Loans to directors and shareholders");
    expect(bodyText()).not.toContain("Loans outstanding at the end of the period");
    tickCheckbox("The company lent money to a director");
    expect(bodyText()).toContain("Loans outstanding at the end of the period");
    clickButton("Add a loan");
    expect(bodyText()).toContain("Amount owed");
  });

  it("keeps CT600J gated, explains the limit, and adds repeatable rows", () => {
    goToStep("Allowances & losses");
    expect(bodyText()).toContain("CTY does not determine whether an arrangement is reportable");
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

  it("asks about disposals of zero-emission cars relieved in full and refuses them inline", () => {
    goToStep("Allowances & losses");
    const label = "Did the company dispose of a zero-emission car that previously received";
    expect(bodyText()).toContain(label);
    choose(label, "yes");
    expect(findings().some((f) => f.includes("balancing charge"))).toBe(true);
  });
});
