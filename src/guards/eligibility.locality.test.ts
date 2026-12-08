import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

describe("eligibility static locality upper bound", () => {
  // Spawns a fresh Node and re-parses the validator: seconds when idle,
  // longer under load.
  it("matches the reviewed static dependency report", { timeout: 120_000 }, () => {
    expect(() => execFileSync(
      process.execPath,
      ["src/guards/scripts/analyze-eligibility-locality.mjs", "--check"],
      { cwd: process.cwd(), stdio: "pipe" },
    )).not.toThrow();
  });
});
