import { readFileSync } from "node:fs";
import ts from "typescript";

/**
 * Plan 2.7(a): every element the CT600 emitter can produce must be produced
 * by some case in the filing universe, or be listed here with the reason it
 * is deliberately outside it. An emitter branch the universe never takes is
 * a forgotten factor by definition — that is how property income was missed
 * — and this holds without needing HMRC to have written a rule about the
 * element.
 */

export interface OutsideUniverse {
  element: string;
  reason: string;
}

export const EMITTER_ELEMENTS_OUTSIDE_UNIVERSE: readonly OutsideUniverse[] = [
  { element: "IRenvelope", reason: "The root the observer's element paths are relative to; present in every submission by construction." },
  { element: "IRmark", reason: "Stamped into the header at submission time over the finished body; the observer builds envelopes without it." },
  { element: "Others", reason: "Box 725 carries the zero-emission-car allowance only for periods beginning on or after 1 April 2026 (rule F252.0 closes box 726); the universe's periods end in 2025. Add a period topology from 2026 when that year is filed." },
];

/** Every element name the emitter can create: the string-literal first argument of each ct(...) call in ct600.ts. */
export function emitterElementNames(sourceText = readFileSync(new URL("../docs/ct600.ts", import.meta.url), "utf8")): string[] {
  const source = ts.createSourceFile("ct600.ts", sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const names = new Set<string>();
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "ct") {
      const first = node.arguments[0];
      if (first && ts.isStringLiteralLike(first)) names.add(first.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...names].sort();
}
