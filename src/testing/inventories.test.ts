import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { corpusCases } from "./corpus.ts";
import { EMITTER_ELEMENTS_OUTSIDE_UNIVERSE, emitterElementNames } from "./emitterInventory.ts";
import { DECLARED_INPUT_LEAVES } from "./inputInventory.ts";
import { modelLeafPaths } from "./questionInventory.ts";

/**
 * Plan 2.7: the two inventories that make "we did not forget a factor" a
 * proof rather than a side-effect of rule reachability.
 */
const report = JSON.parse(readFileSync(new URL("./filing-universe-report.json", import.meta.url), "utf8")) as {
  schematronRuleCoverage: { emittedElementPathList: string[] };
  inputCoverage: { varied: string[]; constant: string[] };
};

describe("inventory (a): every element the emitter can produce, the universe produces", () => {
  const emitted = new Set(report.schematronRuleCoverage.emittedElementPathList.flatMap((path) => path.split("/")));
  const declared = new Map(EMITTER_ELEMENTS_OUTSIDE_UNIVERSE.map((e) => [e.element, e.reason]));

  it("no emitter element is missing from the universe without a reason", () => {
    const missing = emitterElementNames().filter((name) => !emitted.has(name) && !declared.has(name));
    expect(missing, "elements ct600.ts can emit that no universe case emits").toEqual([]);
  });

  it("no reason is stale", () => {
    const names = new Set(emitterElementNames());
    expect([...declared.keys()].filter((e) => !names.has(e)), "declared elements the emitter no longer has").toEqual([]);
    expect([...declared.keys()].filter((e) => emitted.has(e)), "declared elements the universe now emits").toEqual([]);
  });
});

describe("inventory (b): every leaf of ReturnInput is varied by the universe or declared", () => {
  const varied = new Set(report.inputCoverage.varied);
  const leaves = modelLeafPaths();
  const covers = (declaration: { path: string }, leaf: string) =>
    declaration.path.endsWith(".") ? leaf.startsWith(declaration.path) : leaf === declaration.path;
  const declarationFor = (leaf: string) => DECLARED_INPUT_LEAVES.filter((d) => covers(d, leaf));

  // What the randomised corpus varies, for the value-only declarations.
  const corpusVaried = (() => {
    const seen = new Map<string, Set<string>>();
    const walk = (value: unknown, path: string) => {
      if (Array.isArray(value)) {
        note(`${path}.length`, value.length);
        for (const item of value) walk(item, `${path}[]`);
      } else if (value !== null && typeof value === "object") {
        for (const [key, child] of Object.entries(value as Record<string, unknown>)) walk(child, path ? `${path}.${key}` : key);
      } else note(path, value);
    };
    const note = (path: string, value: unknown) => {
      const set = seen.get(path) ?? seen.set(path, new Set()).get(path)!;
      if (set.size < 2) set.add(JSON.stringify(value));
    };
    for (const { input } of corpusCases(300, 20260915)) walk(input, "");
    return new Set([...seen].filter(([, values]) => values.size >= 2).map(([path]) => path));
  })();

  it("the type walker finds the model", () => {
    expect(leaves.length).toBeGreaterThan(60);
    expect(leaves).toContain("income.turnover");
    expect(leaves).toContain("participatorLoans.loans[].amount");
  });

  it("every leaf is varied by the universe or has exactly one declaration", () => {
    const unaccounted = leaves.filter((leaf) => !varied.has(leaf) && declarationFor(leaf).length !== 1);
    expect(unaccounted, "leaves neither varied by the universe nor declared once").toEqual([]);
  });

  it("declarations hold: value-only leaves are varied by the corpus, constants by nothing, and none is stale", () => {
    const problems: string[] = [];
    for (const declaration of DECLARED_INPUT_LEAVES) {
      const covered = leaves.filter((leaf) => covers(declaration, leaf));
      if (covered.length === 0) problems.push(`${declaration.path}: declares no leaf the type has`);
      for (const leaf of covered) {
        if (varied.has(leaf)) problems.push(`${leaf}: declared ${declaration.disposition} but the universe varies it`);
        if (declaration.disposition === "value-only" && !corpusVaried.has(leaf)) problems.push(`${leaf}: declared value-only but the corpus never varies it`);
        if (declaration.disposition === "constant" && corpusVaried.has(leaf)) {
          if (!declaration.tracks) problems.push(`${leaf}: declared constant but the corpus varies it`);
          else if (!corpusVaried.has(declaration.tracks)) problems.push(`${leaf}: tracks ${declaration.tracks}, which the corpus never varies`);
        }
        if (declaration.tracks && !leaves.includes(declaration.tracks)) problems.push(`${leaf}: tracks ${declaration.tracks}, which is not a leaf`);
      }
    }
    expect(problems).toEqual([]);
  });
});
