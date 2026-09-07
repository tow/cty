import { describe, expect, it } from "vitest";
import { validate } from "../engine/refusals.ts";
import { prepare, RefusalError } from "../prepare.ts";
import { supportedReturnInput } from "../testing/return.ts";
import { migrateReturnInput } from "./migrate.ts";
import { SCHEMA_VERSION } from "./types.ts";

describe("return schema migration", () => {
  it("loads schema 1-8 without inventing supported eligibility answers", async () => {
    for (let version = 1; version <= 8; version++) {
      const legacy = supportedReturnInput() as any;
      legacy.schemaVersion = version;
      delete legacy.eligibility;
      delete legacy.taxPath;
      if (version < 8) delete legacy.company.status;
      if (version < 7) delete legacy.company.legalForm;

      const migrated = migrateReturnInput(legacy)!;
      expect(migrated.schemaVersion).toBe(SCHEMA_VERSION);
      expect(migrated.eligibility).toBeUndefined();
      expect(migrated.taxPath).toBeUndefined();
      expect(validate(migrated).filter(({ severity }) => severity === "error").map(({ code }) => code))
        .toEqual(expect.arrayContaining([
          "scope.unanswered.eligibility",
          "scope.unanswered.taxPath",
        ]));
      await expect(prepare(migrated, {
        mode: "test-in-live", vendorId: "0000", productName: "CTY", productVersion: "0.0.1",
      })).rejects.toBeInstanceOf(RefusalError);
    }
  });

  it("preserves completed schema-9 declarations exactly", () => {
    const current = supportedReturnInput();
    expect(migrateReturnInput(current)).toEqual(current);
  });

  it("loads but refuses a persisted unsupported selection", () => {
    const saved = supportedReturnInput();
    saved.eligibility!.accountsStandard = "frs-102";
    const loaded = migrateReturnInput(saved)!;
    expect(loaded.eligibility!.accountsStandard).toBe("frs-102");
    expect(validate(loaded).some(({ code }) => code === "scope.accounts.standard.frs-102"))
      .toBe(true);
  });

  it("rejects unknown, future and malformed storage versions", () => {
    expect(migrateReturnInput(null)).toBeNull();
    expect(migrateReturnInput({ schemaVersion: 0 })).toBeNull();
    expect(migrateReturnInput({ schemaVersion: SCHEMA_VERSION + 1 })).toBeNull();
  });
});
