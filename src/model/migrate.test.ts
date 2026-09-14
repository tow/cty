import { describe, expect, it } from "vitest";
import { supportedReturnInput } from "../testing/return.ts";
import { readReturnInput } from "./migrate.ts";
import { SCHEMA_VERSION } from "./types.ts";

describe("reading a saved return", () => {
  it("accepts exactly the current schema version, unchanged", () => {
    const current = supportedReturnInput();
    expect(readReturnInput(current)).toEqual(current);
  });

  it("rejects every other version and anything malformed — there is nothing to migrate from", () => {
    expect(readReturnInput(null)).toBeNull();
    expect(readReturnInput("x")).toBeNull();
    expect(readReturnInput({})).toBeNull();
    expect(readReturnInput({ ...supportedReturnInput(), schemaVersion: SCHEMA_VERSION + 1 })).toBeNull();
    expect(readReturnInput({ ...supportedReturnInput(), schemaVersion: 0 })).toBeNull();
  });
});
