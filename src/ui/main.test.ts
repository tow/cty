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

function type(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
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
  it("renders the company step with error slots", () => {
    expect(document.querySelectorAll(".field-findings").length).toBeGreaterThan(3);
    expect(findings()).toEqual([]); // untouched form stays quiet
  });

  it("shows a finding while typing, without waiting for blur or review", () => {
    const utr = labelInput("Unique Taxpayer");
    type(utr, "12345"); // too short
    expect(findings().some((f) => f.includes("10 digits"))).toBe(true);
  });

  it("clears the finding when the value becomes valid", () => {
    const utr = labelInput("Unique Taxpayer");
    // A UTR with a correct check digit (constructed by the same algorithm).
    const weights = [6, 7, 8, 9, 10, 5, 4, 3, 2];
    const body = "234567890";
    const sum = body.split("").reduce((a, d, i) => a + weights[i]! * Number(d), 0);
    type(utr, "21987654321"[sum % 11]! + body);
    expect(findings().some((f) => f.includes("UTR"))).toBe(false);
  });

  it("warns on a wrong check digit while typing", () => {
    const utr = labelInput("Unique Taxpayer");
    type(utr, "1234567890");
    expect(findings().some((f) => f.includes("check digit"))).toBe(true);
  });

  it("surfaces a required-field error on blur even with no change event", () => {
    const name = labelInput("Company name");
    name.dispatchEvent(new Event("blur"));
    expect(findings().some((f) => f.includes("company name is required"))).toBe(true);
  });
});
