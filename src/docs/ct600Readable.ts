/**
 * The CT600 as a person reads it (D21): the boxes HMRC receives, in the
 * paper form's sections and order, with its box numbers and labels. The
 * same page is the review screen's CT600 view, the draft copy and the
 * filed copy; only the status line at the top differs.
 */

import type { BoxValue } from "./boxes.ts";

/** The paper form's sections, by the box numbers each one holds. */
const SECTIONS: { title: string; holds: (box: string) => boolean }[] = [
  { title: "Company information", holds: (b) => num(b) !== null && num(b)! <= 65 },
  { title: "About this return", holds: (b) => num(b) !== null && num(b)! >= 80 && num(b)! <= 140 },
  { title: "Turnover and profits", holds: (b) => num(b) !== null && num(b)! >= 145 && num(b)! <= 315 },
  { title: "Tax calculation", holds: (b) => num(b) !== null && num(b)! >= 326 && num(b)! <= 525 },
  { title: "Capital allowances and losses", holds: (b) => num(b) !== null && num(b)! >= 690 && num(b)! <= 780 },
  { title: "Repayment", holds: (b) => num(b) !== null && num(b)! >= 920 && num(b)! <= 935 },
  { title: "Declaration", holds: (b) => num(b) !== null && num(b)! >= 975 },
  { title: "Supplementary page CT600A: loans to participators", holds: (b) => b.startsWith("A") },
  { title: "Supplementary page CT600E: charities and CASCs", holds: (b) => b.startsWith("E") },
  { title: "Supplementary page CT600J: tax avoidance schemes", holds: (b) => b.startsWith("J") },
];

function num(box: string): number | null {
  const m = /^(\d+)/.exec(box);
  return m ? Number(m[1]) : null;
}

function esc(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** HMRC's fixed wording for boxes 90A and 90B, which the return sends as it stands, in words an owner reads. */
const REASON_IN_WORDS: Record<string, string> = {
  "PoA differs from AP-a/cs with sep rtn": "The accounts cover a longer period and are attached to the company's other return for it",
  "Other - PDF attached with explanation": "Another reason, explained in the note attached",
};

/** Box 4's 0 means none of HMRC's special company types; a reason is put into words; amounts get commas, dates words. */
export function boxShown(b: { box: string; value: string }): string {
  if (b.box === "4" && b.value === "0") return "0 (none of HMRC's special company types)";
  if (b.box === "90A" || b.box === "90B") return REASON_IN_WORDS[b.value] ?? b.value;
  if (/^-?\d+\.\d{2}$/.test(b.value)) {
    const [whole, pence] = b.value.split(".");
    return `${whole!.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${pence}`;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(b.value)) return longDate(b.value);
  return b.value;
}

function longDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/**
 * A standalone HTML page: no scripts, no external resources, so it opens
 * the same in any browser years later and prints as it shows.
 */
export function ct600Html(boxes: readonly BoxValue[], status: string, partLabel = "", toPay = ""): string {
  const value = (box: string) => boxes.find((b) => b.box === box)?.value ?? "";
  const company = value("1");
  const title = `Company Tax Return (CT600)${partLabel ? ` — ${partLabel}` : ""}`;
  const sections = SECTIONS.map((section) => {
    // The form's order: 80A, 80B, 85A, 90A, 90B, where the return's XML gives the accounts' boxes first.
    const rows = boxes.filter((b) => section.holds(b.box))
      .map((b, i) => ({ b, i }))
      .sort((x, y) => (num(x.b.box) ?? Infinity) - (num(y.b.box) ?? Infinity) || x.i - y.i)
      .map(({ b }) => b);
    if (rows.length === 0) return "";
    return `<h2>${esc(section.title)}</h2>
<table>
${rows.map((b) => `<tr><td class="box">${esc(b.box)}</td><td>${esc(b.label)}</td><td class="value${boxShown(b).length > 40 ? " words" : ""}">${esc(boxShown(b))}</td></tr>`).join("\n")}
</table>`;
  }).join("\n");
  return `<!DOCTYPE html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<title>${esc(title)}: ${esc(company)}</title>
<style>
body { font: 15px/1.45 -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; color: #1a1a1a; max-width: 46rem; margin: 2rem auto; padding: 0 1rem; }
h1 { font-size: 1.5rem; margin: 0 0 0.25rem; }
.who { margin: 0 0 1rem; }
.status { border: 2px solid #1a1a1a; padding: 0.5rem 0.75rem; font-weight: 600; margin: 0 0 1.5rem; }
.to-pay { font-size: 1.15rem; font-weight: 600; margin: -0.75rem 0 1.5rem; }
h2 { font-size: 1.05rem; margin: 1.75rem 0 0.4rem; border-bottom: 1px solid #1a1a1a; padding-bottom: 0.2rem; }
table { width: 100%; border-collapse: collapse; }
td { padding: 0.3rem 0.4rem; border-bottom: 1px solid #ddd; vertical-align: top; }
td.box { width: 4.5rem; font-weight: 600; font-variant-numeric: tabular-nums; }
td.value { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
td.value.words { white-space: normal; max-width: 18rem; }
.foot { margin-top: 2rem; color: #555; font-size: 0.85rem; }
@media print { body { margin: 0; } h2 { break-after: avoid; } tr { break-inside: avoid; } }
</style>
</head>
<body>
<h1>${esc(title)}</h1>
<p class="who">${esc(company)}, company number ${esc(value("2"))}, tax reference ${esc(value("3"))}<br>Period ${esc(value("30") ? longDate(value("30")) : "")} to ${esc(value("35") ? longDate(value("35")) : "")}</p>
<p class="status">${esc(status)}</p>
${toPay ? `<p class="to-pay">${esc(toPay)}</p>
` : ""}${sections}
<p class="foot">Every box CTY sends to HMRC, numbered as on HMRC's CT600 form. Boxes left empty on the return are not shown. Prepared with CTY.</p>
</body>
</html>
`;
}
