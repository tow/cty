// @vitest-environment happy-dom
import { beforeAll, expect, it, vi } from "vitest";
import type { ReturnInput } from "../model/types.ts";
import { supportedReturnInput } from "../testing/return.ts";
import { GOTCHAS } from "./gotchas.ts";

/**
 * A thing bought from a director goes in at the lowest of what it would have
 * sold for, what it first cost and what the company paid (D28). The label and
 * Help must lead to the same one.
 */
vi.mock("@tauri-apps/api/core", () => ({ invoke: () => Promise.resolve(null) }));
beforeAll(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  localStorage.setItem("cty-notice-accepted", "1");
  await import("./main.ts");
});

/** The figures a rule names, for a van worth £4,000 that first cost £5,000 and was bought for £1,000. */
const named = (rule: string) => [
  [/would have sold for/, 4_000],
  [/first (cost|paid)/, 5_000],
  [/(what it|company) paid/, 1_000],
].flatMap(([words, figure]) => ((words as RegExp).test(rule) ? [figure as number] : []));

it("the label leads to the same figure as Help: the lowest of all three", () => {
  const api = (globalThis as unknown as { __ctyTest: { load: (t: string) => boolean; state: () => ReturnInput; showStep: (i: number) => void } }).__ctyTest;
  api.load(JSON.stringify({ input: supportedReturnInput() }));
  api.showStep(3);
  const label = document.querySelector('[data-field-control="capitalAllowances.equipmentBroughtIn"]')!.closest("label")!.textContent!;
  const quoting = Object.values(GOTCHAS).flat().filter((entry) => [...entry.text.matchAll(/“([^”]+)”/g)].some(([, quoted]) => label.startsWith(quoted!)));
  expect(quoting.length).toBeGreaterThan(0);
  const help = quoting.find((entry) => named(entry.text).length === 3)!;
  for (const rule of [label, help.text]) {
    expect(rule).toMatch(/\blowest\b/);
    expect(Math.min(...named(rule))).toBe(1_000);
  }
});
