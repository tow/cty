import { describe, expect, it } from "vitest";
import { supportedReturnInput } from "../testing/return.ts";
import { readReturnInput } from "./migrate.ts";
import type { ReturnInput } from "./types.ts";

/**
 * The step from schema 1, worked back from today's format, so it changes
 * whenever the format does. What must never change, that every released save
 * still opens, is in migrate.test.ts.
 */
describe("bringing a schema-1 save forward", () => {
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
});
