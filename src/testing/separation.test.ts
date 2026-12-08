import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * CTY's tests prove a release does what they say. The guards that prove the
 * tests are the right ones, and the planning documents, live in the
 * maintainers' factory, which lays them over a checkout at src/guards/ and
 * the root to run. Nothing of CTY's own may import, read or run them: a
 * dependency in that direction is a test that passes only with the factory
 * present, and silently stops testing in a plain clone.
 */
const ROOT = resolve(import.meta.dirname, "../..");
const GUARD_DOCS = ["plan.md", "decisions.md", "testing.md", "filing-universe-methodology.md", "cato-comparison.md"];

function codeFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.name === "node_modules" || entry.name.startsWith(".")) return [];
    if (entry.isDirectory()) return relative(ROOT, path) === "src/guards" ? [] : codeFiles(path);
    return /\.(ts|mjs|js)$/.test(entry.name) && !entry.name.endsWith(".d.ts") ? [path] : [];
  });
}

/** Each string literal in `text` naming a guard file or a planning document, as "file:line → target". */
export function guardReferences(file: string, text: string): string[] {
  const hits: string[] = [];
  for (const match of text.matchAll(/(["'`])([^"'`\s]{2,200})\1/g)) {
    const literal = match[2]!;
    const candidates = literal.startsWith(".") ? [resolve(dirname(file), literal)] : [resolve(ROOT, literal)];
    for (const target of candidates) {
      const path = relative(ROOT, target);
      if (path.startsWith("src/guards/") || path === "src/guards" || GUARD_DOCS.includes(path) || (path.startsWith("design/") && !path.startsWith("design/icon/"))) {
        const line = text.slice(0, match.index).split("\n").length;
        hits.push(`${relative(ROOT, file)}:${line} → ${path}`);
      }
    }
  }
  return hits;
}

describe("CTY stands without its guards", () => {
  it("nothing of CTY's own imports, reads or runs a guard or a planning document", () => {
    // This file names the guards to look for them, so it is not itself scanned.
    const files = [...codeFiles(join(ROOT, "src")), ...codeFiles(join(ROOT, "scripts"))].filter((f) => f !== import.meta.filename);
    expect(files.length).toBeGreaterThan(50);
    const hits = files.flatMap((file) => guardReferences(file, readFileSync(file, "utf8")));
    expect(hits).toEqual([]);
  });

  it("finds an import, a path read and a planning-document read", () => {
    const file = join(ROOT, "src/ui/planted.test.ts");
    expect(guardReferences(file, `import { x } from "../guards/filingUniverse.ts";`)).toHaveLength(1);
    expect(guardReferences(file, `readFileSync("src/guards/covering-set.json")`)).toHaveLength(1);
    expect(guardReferences(file, `readFileSync("plan.md", "utf8")`)).toHaveLength(1);
    expect(guardReferences(file, `import { y } from "../testing/filingCase.ts";`)).toEqual([]);
    expect(guardReferences(file, `readFileSync("design/icon/i-serif.svg")`)).toEqual([]);
  });
});
