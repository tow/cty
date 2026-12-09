import { describe, expect, it } from "vitest";
import { boxShown, ct600Html } from "./ct600Readable.ts";
import { BOX_MAP } from "./boxes.ts";

describe("the readable CT600 (D21)", () => {
  const boxes = [
    { box: "1", label: "Company name", value: "A & B <Ltd>", path: "" },
    { box: "30", label: "Return period: from", value: "2024-04-01", path: "" },
    { box: "35", label: "Return period: to", value: "2025-03-31", path: "" },
    { box: "145", label: "Total turnover from trade", value: "1234567.00", path: "" },
    { box: "975", label: "Declaration: name", value: "Jane Doe", path: "" },
    { box: "A15", label: "CT600A: total loans", value: "5000.00", path: "" },
  ];

  it("puts each box in the paper form's section, in order, escaped, with the status line", () => {
    const html = ct600Html(boxes, "Draft — not filed.");
    expect(html).toContain("A &amp; B &lt;Ltd&gt;");
    expect(html).toContain("Period 1 April 2024 to 31 March 2025");
    expect(html).toContain('<p class="status">Draft — not filed.</p>');
    const order = ["Company information", "Turnover and profits", "Declaration", "Supplementary page CT600A"].map((t) => html.indexOf(t));
    expect(order.every((i) => i > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html).not.toContain("Tax calculation"); // a section with no boxes is left out
    expect(html).not.toMatch(/<script|src=|href=/);
  });

  it("shows every box the return can carry, the supplementary pages included", () => {
    // extractBoxes returns only boxes in BOX_MAP, so this is every box it can return.
    const all = Object.entries(BOX_MAP).map(([path, [box, label]]) => ({ box, label, value: "1.00", path }));
    const html = ct600Html(all, "Draft — not filed.");
    const missing = all.filter((b) => !html.includes(`<td class="box">${b.box}</td>`)).map((b) => b.box);
    expect(missing).toEqual([]);
    expect(html.match(/<td class="box">/g)).toHaveLength(all.length); // and each once
    for (const title of [
      "Supplementary page CT600A: loans to participators",
      "Supplementary page CT600E: charities and CASCs",
      "Supplementary page CT600J: tax avoidance schemes",
    ]) expect(html).toContain(`<h2>${title}</h2>`);
  });

  it("shows amounts with commas and dates in words, and leaves other values alone", () => {
    expect(boxShown({ box: "145", value: "1234567.00" })).toBe("1,234,567.00");
    expect(boxShown({ box: "340", value: "25.00" })).toBe("25.00");
    expect(boxShown({ box: "330", value: "2024" })).toBe("2024");
    expect(boxShown({ box: "30", value: "2024-04-01" })).toBe("1 April 2024");
    expect(boxShown({ box: "4", value: "0" })).toBe("0 (none of HMRC's special company types)");
  });

  it("gives the reason no accounts are attached in words, and the boxes about attachments in the form's order", () => {
    expect(boxShown({ box: "90A", value: "PoA differs from AP-a/cs with sep rtn" }))
      .toBe("The accounts cover a longer period and are attached to the company's other return for it");
    expect(boxShown({ box: "90A", value: "Company dormant" })).toBe("Company dormant");
    // The return's XML gives the accounts' boxes, then the computations'.
    const about = ["80A", "85A", "90A", "80B", "90B"].map((box) => ({ box, label: box, value: "yes", path: "" }));
    const html = ct600Html(about, "Draft — not filed.");
    expect([...html.matchAll(/<td class="box">([^<]+)<\/td>/g)].map((m) => m[1])).toEqual(["80A", "80B", "85A", "90A", "90B"]);
  });
});
