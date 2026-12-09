import { describe, expect, it } from "vitest";
import { accuracyDeclaration, exportLine } from "./documentsNamed.ts";

describe("Review & file names only the documents the return has", () => {
  it("names all three for a trading company, as before", () => {
    const d = { accounts: true, computation: true, note: false, returns: 1 };
    expect(exportLine(d)).toBe("Export puts the CT600, the accounts and the tax computation in a folder, marked as a draft. Each opens in any web browser.");
    expect(accuracyDeclaration(d)).toBe("I have checked this return, the accounts and the tax computation, and confirm they are correct and complete. I am submitting my own company's return and am responsible for its accuracy.");
    expect(accuracyDeclaration({ ...d, returns: 2 })).toContain("I have checked both returns, the accounts and the tax computation, and confirm they are");
  });

  it("names the CT600 alone for a dormant return", () => {
    const d = { accounts: false, computation: false, note: false, returns: 1 };
    expect(exportLine(d)).toBe("Export puts the CT600 in a folder, marked as a draft. It opens in any web browser.");
    expect(accuracyDeclaration(d)).toBe("I have checked this return and confirm it is correct and complete. I am submitting my own company's return and am responsible for its accuracy.");
    expect(accuracyDeclaration({ ...d, returns: 2 })).toContain("I have checked both returns and confirm they are correct");
  });

  it("names the note, not a tax computation, for an exempt club", () => {
    const d = { accounts: true, computation: false, note: true, returns: 1 };
    expect(exportLine(d)).toContain("the CT600, the accounts and the note in a folder");
    expect(accuracyDeclaration(d)).toContain("this return, the accounts and the note, and confirm they are");
  });
});
