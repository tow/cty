import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BOX_MAP } from "./boxes.ts";

/**
 * The box map is transcribed from HMRC's spec document by hand. HMRC's
 * business rules name each context's box in their messages ("Box 480 can
 * only be completed if…"), so every mapped path that has rules is held to
 * them: a wrong box number on a path, or a path that drifted from the
 * element HMRC means, fails here.
 */
const index = JSON.parse(readFileSync(new URL("../testing/schematron-rules.json", import.meta.url), "utf8")) as {
  rules: { context: string; asserts: { message: string; boxes: string[] }[] }[];
};
const byContext = new Map(index.rules.map((rule) => [rule.context, rule.asserts]));

describe("the box map against HMRC's rules", () => {
  it("every mapped path with rules is named by its own box in those rules", () => {
    const disagreements: string[] = [];
    let checked = 0;
    for (const [path, [box]] of Object.entries(BOX_MAP)) {
      if (box.includes("–")) continue; // a range label (CT600J rows)
      const asserts = byContext.get(`CompanyTaxReturn/${path}`);
      if (!asserts) continue;
      checked++;
      const named = asserts.some((a) => a.message.includes(`Box ${box} `) || a.message.includes(`Box ${box},`) || a.message.includes(`Box ${box}.`) || a.boxes.includes(box));
      if (!named) disagreements.push(`${path} is box ${box}, but its rules name: ${[...new Set(asserts.flatMap((a) => a.boxes))].join(", ") || "(no box)"} — ${asserts[0]!.message.slice(0, 80)}`);
    }
    expect(checked).toBeGreaterThan(20);
    expect(disagreements).toEqual([]);
  });
});
