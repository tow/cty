import { describe, expect, it } from "vitest";
import { validate } from "../engine/refusals.ts";
import { prepare, RefusalError } from "../prepare.ts";
import { supportedReturnInput } from "../testing/return.ts";
import { migrateReturnInput } from "./migrate.ts";
import { SCHEMA_VERSION, type ReturnInput } from "./types.ts";

const errorCodes = (input: ReturnInput) =>
  validate(input).filter(({ severity }) => severity === "error").map(({ code }) => code);

/** A completed schema-9 save, as the schema-9 UI wrote it. */
function schema9Save(overrides: Record<string, unknown> = {}, taxOverrides: Record<string, unknown> = {}): any {
  const save = supportedReturnInput() as any;
  save.schemaVersion = 9;
  save.eligibility = {
    legalEntity: "uk-private-company",
    specialStatus: "ordinary",
    accountsStandard: "frs-105",
    entitledToMicroEntityAccounts: true,
    accountsPath: "micro-entity",
    activityPath: "one-uk-trade",
    returnType: "original",
    ...overrides,
  };
  const { extraReturnPages: _, ...tax } = save.taxPath;
  save.taxPath = { ...tax, requiresCT600E: false, requiresOtherSupplementaryPages: false, ...taxOverrides };
  save.capitalAllowances.boughtCarOverFiftyGrams = false;
  save.capitalAllowances.disposedOfRelievedZeroEmissionCar = false;
  return save;
}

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
      expect(errorCodes(migrated)).toEqual(expect.arrayContaining([
        "scope.unanswered.eligibility",
        "scope.unanswered.taxPath",
      ]));
      await expect(prepare(migrated, {
        mode: "test-in-live", vendorId: "0000", productName: "CTY", productVersion: "0.0.1",
      })).rejects.toBeInstanceOf(RefusalError);
    }
  });

  it("keeps a pre-schema-9 car refusal instead of dropping it with the legacy flag", () => {
    const legacy = supportedReturnInput() as any;
    legacy.schemaVersion = 8;
    delete legacy.eligibility;
    delete legacy.taxPath;
    legacy.capitalAllowances.boughtCarOverFiftyGrams = true;
    legacy.capitalAllowances.disposedOfRelievedZeroEmissionCar = false;
    const migrated = migrateReturnInput(legacy)!;
    expect(migrated.taxPath).toEqual({ carOverEmissionsBoundary: true });
    expect("boughtCarOverFiftyGrams" in migrated.capitalAllowances).toBe(false);
    expect("disposedOfRelievedZeroEmissionCar" in migrated.capitalAllowances).toBe(false);
    expect(errorCodes(migrated)).toContain("scope.tax.car-over-emissions-boundary");
  });

  it("translates a completed supported schema-9 save into exactly the supported schema-10 answers", () => {
    for (const status of ["ordinary", "cic"] as const) {
      const save = schema9Save({ specialStatus: status });
      save.company.status = status;
      if (status === "cic") save.company.cic = {};
      const migrated = migrateReturnInput(save)!;
      expect(migrated).toEqual(supportedReturnInput(status));
      expect(errorCodes(migrated)).toEqual([]);
    }
  });

  it("maps each refused schema-9 answer to the same refusal, never to a supported answer", () => {
    const cases: [Record<string, unknown>, Record<string, unknown>, string][] = [
      [{ specialStatus: "registered-charity" }, {}, "scope.status.charity"],
      [{ specialStatus: "casc", cascIncorporated: true }, {}, "scope.status.casc"],
      [{ specialStatus: "other-special-status" }, {}, "scope.status.other-special-tax"],
      [{ specialStatus: "mutual-concern" }, {}, "scope.tax.mutual-trading"],
      [{ entitledToMicroEntityAccounts: false }, {}, "scope.accounts.not-micro-eligible"],
      [{ accountsStandard: "frs-102" }, {}, "scope.accounts.standard.frs-102"],
      [{ accountsStandard: "charity-sorp" }, {}, "scope.accounts.standard.charity-sorp"],
      [{ accountsStandard: "other" }, {}, "scope.accounts.other"],
      [{ accountsPath: "audited" }, {}, "scope.accounts.path.audited"],
      [{ accountsPath: "group-or-consolidated" }, {}, "scope.accounts.path.group-or-consolidated"],
      [{ accountsPath: "dormant" }, {}, "scope.accounts.path.dormant"],
      [{ accountsPath: "other" }, {}, "scope.accounts.other"],
      [{}, { requiresCT600E: true }, "scope.tax.other-supplementary-pages"],
      [{}, { requiresOtherSupplementaryPages: true }, "scope.tax.other-supplementary-pages"],
    ];
    for (const [eligibility, tax, code] of cases) {
      const migrated = migrateReturnInput(schema9Save(eligibility, tax))!;
      expect(errorCodes(migrated), code).toContain(code);
    }
  });

  it("asks again where a schema-9 answer has no single schema-10 meaning", () => {
    const club = migrateReturnInput(schema9Save({ specialStatus: "members-club-or-voluntary-association" }))!;
    expect(errorCodes(club)).toEqual(expect.arrayContaining([
      "scope.unanswered.eligibility.specialTaxStatus",
      "scope.unanswered.eligibility.mutualTradingIncome",
    ]));

    const mismatch = schema9Save({ specialStatus: "cic" });
    mismatch.company.status = "ordinary";
    expect(errorCodes(migrateReturnInput(mismatch)!)).toContain("scope.unanswered.company.status");

    const partial = schema9Save({ accountsPath: undefined });
    delete partial.eligibility.accountsPath;
    expect(errorCodes(migrateReturnInput(partial)!)).toContain("scope.unanswered.eligibility.microEntityAccounts");

    const partialTax = schema9Save({}, { requiresOtherSupplementaryPages: undefined });
    delete partialTax.taxPath.requiresOtherSupplementaryPages;
    expect(errorCodes(migrateReturnInput(partialTax)!)).toContain("scope.unanswered.taxPath.extraReturnPages");
  });

  it("keeps a true car answer from either schema-9 copy", () => {
    const save = schema9Save();
    save.capitalAllowances.disposedOfRelievedZeroEmissionCar = true;
    const migrated = migrateReturnInput(save)!;
    expect(migrated.taxPath!.disposedCarRequiringBalancingTreatment).toBe(true);
    expect(errorCodes(migrated)).toEqual(["scope.tax.car-disposal-balancing-treatment"]);
  });

  it("preserves completed schema-10 declarations exactly", () => {
    const current = supportedReturnInput();
    expect(migrateReturnInput(current)).toEqual(current);
  });

  it("loads but refuses a persisted unsupported selection", () => {
    const saved = supportedReturnInput();
    saved.eligibility!.microEntityAccounts = false;
    saved.eligibility!.accountsExclusion = "frs-102";
    const loaded = migrateReturnInput(saved)!;
    expect(loaded.eligibility!.accountsExclusion).toBe("frs-102");
    expect(errorCodes(loaded)).toContain("scope.accounts.standard.frs-102");
  });

  it("rejects unknown, future and malformed storage versions", () => {
    expect(migrateReturnInput(null)).toBeNull();
    expect(migrateReturnInput({ schemaVersion: 0 })).toBeNull();
    expect(migrateReturnInput({ schemaVersion: SCHEMA_VERSION + 1 })).toBeNull();
  });
});
