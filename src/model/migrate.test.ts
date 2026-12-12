import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { supportedReturnInput } from "../testing/return.ts";
import { validate } from "../engine/refusals.ts";
import { compute } from "../engine/compute.ts";
import { buildAccounts } from "../docs/accounts.ts";
import { observeFacts } from "../testing/ixbrlQualification.ts";
import { readReturnInput } from "./migrate.ts";
import { SCHEMA_VERSION, type ReturnInput } from "./types.ts";

describe("reading a saved return", () => {
  it("accepts the current schema version, unchanged", () => {
    const current = supportedReturnInput();
    expect(readReturnInput(current)).toEqual(current);
  });

  // From 0.9.0 an update never strands a kept return: every released save opens and still prepares,
  // once it has answered any question asked since it was made — each one named by its decision.
  const ASKED_SINCE: Readonly<Record<string, string>> = {
    "company.accountsApprovedOn": "D32: the accounts' approval date is asked, never assumed",
  };
  const saves = readdirSync(new URL("./saves/", import.meta.url)).filter((f) => f.endsWith(".json"));
  it.each(saves)("opens a save made by CTY %s", (file) => {
    const saved = JSON.parse(readFileSync(new URL(`./saves/${file}`, import.meta.url), "utf8")) as { input: unknown };
    const input = readReturnInput(saved.input);
    expect(input).not.toBeNull();
    expect(input!.schemaVersion).toBe(SCHEMA_VERSION);
    const errors = validate(input!).filter((f) => f.severity === "error");
    expect(errors.filter((f) => !(f.field in ASKED_SINCE))).toEqual([]);
    // Answering what was asked since is all it takes.
    const answered = structuredClone(input!);
    answered.company.accountsApprovedOn ??= "2025-12-01";
    expect(validate(answered).filter((f) => f.severity === "error")).toEqual([]);
  });

  it("rejects a save from a newer CTY and anything malformed", () => {
    expect(readReturnInput(null)).toBeNull();
    expect(readReturnInput("x")).toBeNull();
    expect(readReturnInput({})).toBeNull();
    expect(readReturnInput({ ...supportedReturnInput(), schemaVersion: SCHEMA_VERSION + 1 })).toBeNull();
    expect(readReturnInput({ ...supportedReturnInput(), schemaVersion: 0 })).toBeNull();
  });

  /** A schema-1 save: the current return without the stocks line, prior column optional. */
  function schema1(withPrior: boolean): Record<string, unknown> {
    const input = structuredClone(supportedReturnInput()) as unknown as Record<string, unknown> & ReturnInput;
    if (withPrior) input.balanceSheet.prior = { ...input.balanceSheet.current, fixedAssets: 1_000_00, cashAtBankAndInHand: 89_000_00 };
    const strip = (col: object) => { delete (col as { stocks?: number }).stocks; };
    strip(input.balanceSheet.current);
    if (input.balanceSheet.prior) strip(input.balanceSheet.prior);
    return { ...input, schemaVersion: 1 };
  }

  it("brings a schema-1 save forward with no stock in either column it has, and nothing else changed", () => {
    for (const withPrior of [true, false]) {
      const v1 = schema1(withPrior);
      const migrated = readReturnInput(v1)!;
      expect(migrated.schemaVersion).toBe(2);
      expect(migrated.balanceSheet.current.stocks).toBe(0);
      if (withPrior) expect(migrated.balanceSheet.prior!.stocks).toBe(0);
      else expect(migrated.balanceSheet.prior).toBeUndefined();
      expect("prior" in migrated.balanceSheet).toBe(withPrior);
      // Every other leaf is the save's own.
      const back = structuredClone(migrated) as unknown as Record<string, unknown> & ReturnInput;
      delete (back.balanceSheet.current as { stocks?: number }).stocks;
      if (back.balanceSheet.prior) delete (back.balanceSheet.prior as { stocks?: number }).stocks;
      expect({ ...back, schemaVersion: 1 }).toEqual(v1);
    }
  });

  it("files a 0.9.0 save's accounts with no stocks and the current assets it had", () => {
    const saved = JSON.parse(readFileSync(new URL("./saves/0.9.0.json", import.meta.url), "utf8")) as { input: Record<string, unknown> };
    expect(saved.input["schemaVersion"]).toBe(1);
    const input = readReturnInput(saved.input)!;
    input.company.accountsApprovedOn ??= "2025-12-01";
    const facts = observeFacts(buildAccounts(input, compute(input)));
    expect(facts.filter((f) => f.concept === "uk-core:TotalInventories")).toEqual([]);
    const value = (concept: string, context: string) => facts.find((f) => f.concept === concept && f.contextId === context)!.value as number;
    for (const [context, col] of [["end", input.balanceSheet.current], ["prior-end", input.balanceSheet.prior!]] as const) {
      expect(value("uk-core:CurrentAssets", context)).toBe(value("uk-core:Debtors", context) + value("uk-core:CashBankOnHand", context));
      expect(value("uk-core:CurrentAssets", context) * 100).toBe(col.debtors + col.cashAtBankAndInHand);
    }
  });
});
