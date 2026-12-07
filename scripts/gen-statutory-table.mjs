// Writes architecture.md §3.1's statutory-figures table and its source links
// from src/engine/statutoryFigures.json, the one place the figures live.
// `--check` fails, writing nothing, if the committed table differs.
import { readFileSync, writeFileSync } from "node:fs";

const BEGIN = "<!-- statutory-figures:begin (generated from src/engine/statutoryFigures.json by `npm run statutory:table`; do not edit) -->";
const END = "<!-- statutory-figures:end -->";
const DOC = "architecture.md";

const data = JSON.parse(readFileSync("src/engine/statutoryFigures.json", "utf8"));
const rows = data.table.map((r) => `| ${r.constant} | ${r.value} | ${r.source} | ${r.checked} |`);
const links = Object.entries(data.sources).map(([name, url]) => `[${name}]: ${url}`);
const block = [BEGIN, "", "| Constant | Value | Source (legislation) | Checked |", "|---|---|---|---|", ...rows, "", ...links, "", END].join("\n");

const doc = readFileSync(DOC, "utf8");
const start = doc.indexOf(BEGIN);
const end = doc.indexOf(END);
if (start < 0 || end < start) {
  console.error(`${DOC}: the statutory-figures markers are missing`);
  process.exit(1);
}
const next = doc.slice(0, start) + block + doc.slice(end + END.length);
if (process.argv.includes("--check")) {
  if (next !== doc) {
    console.error(`${DOC}: the statutory-figures table differs from src/engine/statutoryFigures.json. Run npm run statutory:table.`);
    process.exit(1);
  }
  console.log("statutory-figures table matches statutoryFigures.json");
} else {
  writeFileSync(DOC, next);
  console.log(`wrote ${data.table.length} rows and ${links.length} sources to ${DOC}`);
}
