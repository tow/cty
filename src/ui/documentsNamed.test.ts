import { describe, expect, it } from "vitest";
import { accuracyDeclaration, exportLine } from "./documentsNamed.ts";

/** Which documents a line names: the return, plus each document the return has. */
function named(line: string): string[] {
  return ["the CT600", "the accounts", "the tax computation", "the note"].filter((doc) => line.includes(doc));
}

describe("Review & file names only the documents the return has", () => {
  it("names all three for a trading company, as before", () => {
    const d = { accounts: true, computation: true, note: false, returns: 1 };
    expect(named(exportLine(d))).toEqual(["the CT600", "the accounts", "the tax computation"]);
    expect(named(accuracyDeclaration(d))).toEqual(["the accounts", "the tax computation"]);
    expect(accuracyDeclaration({ ...d, returns: 2 })).not.toBe(accuracyDeclaration(d));
    expect(accuracyDeclaration({ ...d, returns: 2 })).toContain("both returns");
  });

  it("names the CT600 alone for a dormant return", () => {
    const d = { accounts: false, computation: false, note: false, returns: 1 };
    expect(named(exportLine(d))).toEqual(["the CT600"]);
    expect(named(accuracyDeclaration(d))).toEqual([]);
    expect(accuracyDeclaration({ ...d, returns: 2 })).toContain("both returns");
  });

  it("names the note, not a tax computation, for an exempt club", () => {
    const d = { accounts: true, computation: false, note: true, returns: 1 };
    expect(named(exportLine(d))).toEqual(["the CT600", "the accounts", "the note"]);
    expect(named(accuracyDeclaration(d))).toEqual(["the accounts", "the note"]);
  });
});
