import { describe, expect, it } from "vitest";
import { ACCOUNTS_IXBRL_SCHEMA_REFS } from "../docs/accounts.ts";
import { COMPUTATIONS_IXBRL_SCHEMA_REFS } from "../docs/computations.ts";
import { TAXONOMY_WINDOWS, taxonomyOutsideWindow } from "./taxonomyWindows.ts";

describe("taxonomy windows", () => {
  it("name the taxonomy versions the documents actually reference", () => {
    expect(ACCOUNTS_IXBRL_SCHEMA_REFS.every((r) => r.includes(TAXONOMY_WINDOWS.accounts.version))).toBe(true);
    expect(COMPUTATIONS_IXBRL_SCHEMA_REFS.some((r) => r.includes(TAXONOMY_WINDOWS.computations.version))).toBe(true);
    // The FRC parts of the computation share the accounts' vintage.
    for (const r of COMPUTATIONS_IXBRL_SCHEMA_REFS.filter((r) => r.includes("frc.org.uk"))) {
      expect(r).toContain(TAXONOMY_WINDOWS.accounts.version);
    }
  });

  it("refuse a period HMRC would reject, as with the 2023/2024 taxonomies after March 2026", () => {
    const old = {
      accounts: { name: "FRC 2023", version: "2023-01-01", firstPeriodStart: "2015-04-01", lastPeriodEnd: "2026-03-31" },
      computations: { name: "Corporation Tax computational 2024", version: "comp/2024-01-01", firstPeriodStart: "2015-04-01", lastPeriodEnd: "2026-03-31" },
    };
    expect(taxonomyOutsideWindow("2025-01-01", "2025-12-31", old)).toBeUndefined();
    expect(taxonomyOutsideWindow("2025-07-01", "2026-06-30", old)?.name).toBe("FRC 2023");
    expect(taxonomyOutsideWindow("2025-07-01", "2026-06-30")).toBeUndefined();
  });
});
