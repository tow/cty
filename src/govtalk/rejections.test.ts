import { describe, expect, it } from "vitest";
import { boxesInText, explainError, pathForBox } from "./rejections.ts";
import ruleMap from "./rejection-map.json";

const RULES: Record<string, { text: string; boxes: string[]; contexts: string[] }> = ruleMap;

describe("mined rejection map", () => {
  it("covers HMRC's full rule set", () => {
    expect(Object.keys(RULES).length).toBeGreaterThan(1000);
  });

  it("carries clean contexts and sorted boxes", () => {
    for (const e of Object.values(RULES)) {
      for (const c of e.contexts) {
        expect(c).not.toMatch(/ct:|hd:|GovTalkMessage/);
      }
      // Box order: the number in the label, then the label — so A25B sits with 25, and I80 with 80.
      const number = (box: string) => Number([...box].filter((c) => c >= "0" && c <= "9").join("") || "0");
      const sorted = [...e.boxes].sort((a, b) => number(a) - number(b) || a.localeCompare(b));
      expect(e.boxes).toEqual(sorted);
    }
  });

  it("holds the known 9319 rule verbatim", () => {
    expect(RULES["9319"]).toEqual({
      text: "Box 475 must be completed if Box 440 is greater than 0 (zero)",
      boxes: ["440", "475"],
      contexts: ["CompanyTaxReturn"],
    });
  });
});

describe("explainError", () => {
  it("maps a business-rule code to rule text, boxes, and the review step", () => {
    const ex = explainError({ number: "9319", text: "Box 475 must be completed if Box 440 is greater than 0 (zero)", kind: "business" });
    expect(ex.kind).toBe("rule");
    expect(ex.boxes).toEqual(["440", "475"]);
    expect(ex.step).toBe(4);
    expect(ex.stepLabel).toBe("Review & file");
  });

  it("routes input-driven boxes to their form step", () => {
    // 9265-style messages about turnover go to the Income step;
    // synthesise via a text-only error naming box 145.
    const ex = explainError({ number: "0", text: "Box 145 must be present" });
    expect(ex.boxes).toEqual(["145"]);
    expect(ex.step).toBe(1);
    // A mix of steps points at the earliest input step involved.
    const mixed = explainError({ number: "0", text: "Boxes 3 and 440 disagree" });
    expect(mixed.step).toBe(0);
  });

  it("routes the transitional zero-emission-car allowance box to allowances", () => {
    const ex = explainError({ number: "0", text: "Box 725 must be corrected" });
    expect(ex.step).toBe(2);
    expect(ex.stepLabel).toBe("Allowances & losses");
  });

  it("treats authentication failure as auth guidance with no form step", () => {
    const ex = explainError({ number: "1046", text: "Authentication Failure", kind: "fatal" });
    expect(ex.kind).toBe("auth");
    expect(ex.step).toBeUndefined();
    expect(ex.guidance).toMatch(/Government Gateway/);
  });

  it("flags IRmark and schema failures as app bugs, not figure problems", () => {
    for (const code of ["2001", "3001"]) {
      const ex = explainError({ number: code, text: "failed" });
      expect(ex.kind).toBe("integrity");
      expect(ex.guidance).toMatch(/bug in this app/);
    }
  });

  it("falls back to location prefixes when no boxes are named", () => {
    const ex = explainError({
      number: "424242",
      text: "Invalid content",
      location: "/hd:GovTalkMessage/hd:Body/ct:IRenvelope/ct:CompanyTaxReturn/ct:CompanyInformation/ct:Reference",
    });
    expect(ex.kind).toBe("unknown");
    expect(ex.step).toBe(0);
    expect(ex.stepLabel).toBe("Company");
  });

  it("never throws on empty or garbage errors", () => {
    expect(explainError({})).toMatchObject({ kind: "unknown", boxes: [] });
    expect(explainError({ number: "", text: "", location: null })).toMatchObject({ kind: "unknown" });
  });
});

describe("box text parsing", () => {
  it("reads single, listed, and suffixed box references", () => {
    expect(boxesInText("Box 475 must be completed")).toEqual(["475"]);
    expect(boxesInText("Boxes 330, 380 and 430 must agree")).toEqual(["330", "380", "430"]);
    expect(boxesInText("box 80A is required")).toEqual(["80A"]);
    expect(boxesInText("no references here")).toEqual([]);
  });
});

describe("pathForBox", () => {
  it("resolves review-table paths for computed boxes", () => {
    expect(pathForBox("440")).toBe("CompanyTaxCalculation/NetCorporationTaxChargeable");
    expect(pathForBox("999")).toBeUndefined();
  });
});
