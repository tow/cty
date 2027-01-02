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

/** What each figure is for a thing bought from a director. "What it first cost" can be read as its price when new, so it names that. */
interface Van { worth: number; directorPaid: number; whenNew: number; companyPaid: number }
const named = (rule: string, van: Van) => ([
  [/would have sold for/, van.worth],
  [/director( or company)? first paid/, van.directorPaid],
  [/first cost/, van.whenNew],
  [/(what it|what the company) paid/, van.companyPaid],
] as [RegExp, number][]).flatMap(([words, figure]) => (words.test(rule) ? [figure] : []));
const VANS: [Van, number][] = [
  [{ worth: 4_000, directorPaid: 5_000, whenNew: 5_000, companyPaid: 1_000 }, 1_000],
  // Second-hand when the director bought it.
  [{ worth: 4_000, directorPaid: 2_000, whenNew: 20_000, companyPaid: 5_000 }, 2_000],
];

it("the label leads to the same figure as Help: the lowest of all three", () => {
  const api = (globalThis as unknown as { __ctyTest: { load: (t: string) => boolean; state: () => ReturnInput; showStep: (i: number) => void } }).__ctyTest;
  api.load(JSON.stringify({ input: supportedReturnInput() }));
  api.showStep(3);
  const label = document.querySelector('[data-field-control="capitalAllowances.equipmentBroughtIn"]')!.closest("label")!.textContent!;
  const quoting = Object.values(GOTCHAS).flat().filter((entry) => [...entry.text.matchAll(/“([^”]+)”/g)].some(([, quoted]) => label.startsWith(quoted!)));
  expect(quoting.length).toBeGreaterThan(0);
  const help = quoting.find((entry) => named(entry.text, VANS[0]![0]).length === 3)!;
  for (const rule of [label, help.text]) {
    expect(rule).toMatch(/\blowest\b/);
    for (const [van, answer] of VANS) {
      expect(named(rule, van)).toHaveLength(3);
      expect(Math.min(...named(rule, van))).toBe(answer);
    }
  }
});
