#!/usr/bin/env node
// Prints the question placement the cost model (D14) derives from the
// recorded judgments: npm run questions:ledger
import { ledger, PARAMETERS, SCOPE_FACTS } from "../src/testing/questionPlacement.ts";

const result = ledger(SCOPE_FACTS);
const show = (p) => p.kind === "derive" ? `derive:${p.from.source}${"field" in p.from ? `(${p.from.field})` : ""}`
  : p.kind === "conditional" ? `beside:${p.on.map((f) => f.split(".").pop()).join("|")}` : p.kind;
for (const { fact, chosen, costs } of result.placed) {
  const alternatives = costs.map((c) => `${show(c.placement)}=${c.cost.toFixed(2)}`).join("  ");
  console.log(`${fact.id.padEnd(18)} → ${show(chosen).padEnd(46)} ${alternatives}`);
}
console.log(`\nlist lines (${result.listLines.length}):`);
for (const line of result.listLines) console.log(`  · ${line}`);
console.log(`\nprompts before the first figure: ${result.promptsBeforeFirstFigure}`);
console.log(`total cost: ${result.totalCost.toFixed(2)}  (parameters: ${JSON.stringify(PARAMETERS)})`);
