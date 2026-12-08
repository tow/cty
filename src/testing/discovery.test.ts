import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * The emitter inventory reads only src/docs/ct600.ts and the question
 * inventory only src/ui/main.ts. An element emitted or a control created in
 * any other file would be invisible to both, and every check built on them
 * would pass without it. So discovery fails closed: these are the only files
 * allowed to emit CT600 elements or create form controls, and a new site
 * elsewhere fails here until a scanner reads it.
 */
const SCANNED = {
  emitter: "src/docs/ct600.ts",
  controls: "src/ui/main.ts",
} as const;

const ROOT = join(import.meta.dirname, "../..");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) && !entry.name.endsWith(".d.ts") ? [path] : [];
  });
}

/** Each emitter or control-creation site in `text`, as "file:line kind". */
export function discoverySites(file: string, text: string): { kind: "emitter" | "controls"; at: string }[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const sites: { kind: "emitter" | "controls"; at: string }[] = [];
  const at = (node: ts.Node) => `${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
  const str = (node: ts.Node | undefined) => (node && ts.isStringLiteralLike(node) ? node.text : undefined);
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const name = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : "";
      const first = str(node.arguments[0]);
      if (name === "ct" && first !== undefined) sites.push({ kind: "emitter", at: at(node) });
      if (["checkbox", "choiceSelect", "yesNoSelect"].includes(name)) sites.push({ kind: "controls", at: at(node) });
      if ((name === "h" || name === "createElement") && (first === "select" || first === "input")) {
        sites.push({ kind: "controls", at: at(node) });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return sites;
}

describe("discovery fails closed", () => {
  it("emits CT600 elements and creates form controls only in the files the inventories scan", () => {
    const strays = sourceFiles(join(ROOT, "src"))
      .map((path) => relative(ROOT, path))
      .flatMap((file) => discoverySites(file, readFileSync(join(ROOT, file), "utf8")).filter((site) => SCANNED[site.kind] !== file))
      .map((site) => `${site.at} ${site.kind}`);
    expect(strays).toEqual([]);
  });

  it("finds an emitter or a control planted in a new file", () => {
    expect(discoverySites("src/docs/planted.ts", `export const x = () => ct("TurnoverTotal", "1");`)).toEqual([{ kind: "emitter", at: "src/docs/planted.ts:1" }]);
    expect(discoverySites("src/ui/planted.ts", `const s = document.createElement("select");\nconst c = h("input", { type: "checkbox" });`).map((s) => s.kind)).toEqual(["controls", "controls"]);
  });
});
