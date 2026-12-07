// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import type { ReturnInput } from "../model/types.ts";
import { BRIGHT_LINES, type BrightLine } from "../testing/brightLines.ts";
import { answeredSupportedScope } from "../testing/eligibility.ts";
import { writePath } from "../testing/questionChecks.ts";
import { emptyCasc } from "../engine/casc.ts";

/**
 * Each owner-applied bright line (`src/testing/brightLines.ts`) stated in
 * the owner's words beside the figure that reveals it (D14). The form is
 * rendered with that figure entered, and the card holding the line's anchor
 * control must contain every phrase the registry names. A recorded gap runs
 * as a check that the omission is still there, so fixing the wording fails
 * it until the gap is retired here and in plan.md.
 */

interface TestApi {
  load: (text: string) => boolean;
  showStep: (index: number) => void;
}
let api: TestApi;

beforeAll(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  localStorage.setItem("cty-notice-accepted", "1");
  await import("./main.ts");
  api = (globalThis as { __ctyTest?: TestApi }).__ctyTest!;
});

function emptyReturn(): ReturnInput {
  const zero = { total: 0, disallowable: 0 };
  return {
    schemaVersion: 1,
    ...answeredSupportedScope(),
    company: {
      status: "ordinary",
      legalForm: "shares",
      name: "Example Trading Ltd",
      registrationNumber: "12345678",
      utr: "1234567890",
      periodStart: "2025-04-01",
      periodEnd: "2026-03-31",
      associatedCompanies: 0,
      directorName: "Jane Doe",
      principalActivity: "Software development",
      averageEmployees: 1,
    },
    income: { turnover: 0, otherIncome: 0 },
    expenses: {
      costOfSales: { ...zero },
      staffCosts: { ...zero },
      premisesCosts: { ...zero },
      repairsAndMaintenance: { ...zero },
      generalAdmin: { ...zero },
      motorAndTravel: { ...zero },
      advertising: { ...zero },
      legalAndProfessional: { ...zero },
      bankChargesAndInterest: { ...zero },
      depreciationAndDisposalLosses: 0,
      otherExpenses: { ...zero },
    },
    capitalAllowances: { mainPoolBroughtForward: 0, additionsQualifyingForAIA: 0, disposalProceeds: 0 },
    losses: { broughtForward: 0 },
    donations: { charitable: 0, grassrootsBody: 0, grassrootsDirect: 0 },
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

/** The text of the card holding the line's anchor, on whichever step shows it. */
function cardText(line: BrightLine): string {
  const wording = line.wording!;
  const input = emptyReturn();
  for (const [path, value] of Object.entries(wording.reveal)) writePath(input, path, structuredClone(value));
  if (input.company.casc) input.casc ??= emptyCasc();
  expect(api.load(JSON.stringify({ input })), `${line.id}: the input loads`).toBe(true);
  const selector = wording.anchor.endsWith("*")
    ? `[data-field-control^="${wording.anchor.slice(0, -1)}"]`
    : `[data-field-control="${wording.anchor}"]`;
  for (let step = 0; step <= 5; step++) {
    api.showStep(step);
    const control = document.querySelector(selector);
    if (control) return (control.closest(".card") ?? control.parentElement!).textContent ?? "";
  }
  throw new Error(`${line.id}: no step shows ${wording.anchor}`);
}

const owned = BRIGHT_LINES.filter((l) => l.wording);

describe("bright lines stated where the figure is entered", () => {
  for (const line of owned) {
    it(`${line.id}: the card beside ${line.wording!.anchor} states the line`, () => {
      const text = cardText(line);
      for (const phrase of line.wording!.states) expect(text, `${line.id}`).toMatch(phrase);
    });
    const gap = line.wording!.gap;
    if (gap) {
      // Not it.fails: a card that cannot be found must fail, not pass as a gap.
      it(`[gap, plan ${gap.plan}] ${line.id}: the card still omits ${gap.omits}`, () => {
        const text = cardText(line);
        expect(
          gap.missing.every((phrase) => phrase.test(text)),
          `${line.id}: the wording now names what plan ${gap.plan} said it omits; retire the gap here and the plan item`,
        ).toBe(false);
      });
    }
  }

  it("records every wording gap as a plan.md item", async () => {
    const { readFileSync } = await import("node:fs");
    const plan = readFileSync("plan.md", "utf8");
    const unrecorded = owned.flatMap((l) => (l.wording!.gap ? [l.wording!.gap.plan] : [])).filter((id) => !plan.includes(`| ${id} |`));
    expect(unrecorded).toEqual([]);
  });
});
