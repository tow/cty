import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { supportedReturnInput } from "../testing/return.ts";
import { validate } from "../engine/refusals.ts";
import { readReturnInput } from "./migrate.ts";
import { SCHEMA_VERSION } from "./types.ts";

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
});
