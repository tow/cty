import { describe, expect, it } from "vitest";
import { boxShown, ct600Html } from "./ct600Readable.ts";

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

  it("shows amounts with commas and dates in words, and leaves other values alone", () => {
    expect(boxShown({ box: "145", value: "1234567.00" })).toBe("1,234,567.00");
    expect(boxShown({ box: "340", value: "25.00" })).toBe("25.00");
    expect(boxShown({ box: "330", value: "2024" })).toBe("2024");
    expect(boxShown({ box: "30", value: "2024-04-01" })).toBe("1 April 2024");
    expect(boxShown({ box: "4", value: "0" })).toBe("0 (none of HMRC's special company types)");
  });
});
