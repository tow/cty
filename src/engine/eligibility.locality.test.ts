import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

describe("eligibility static locality upper bound", () => {
  it("matches the reviewed static dependency report", () => {
    expect(() => execFileSync(
      process.execPath,
      ["scripts/analyze-eligibility-locality.mjs", "--check"],
      { cwd: process.cwd(), stdio: "pipe" },
    )).not.toThrow();
  });
});
