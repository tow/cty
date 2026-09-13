#!/usr/bin/env node

/**
 * Conservative static dependency audit for the release eligibility gate.
 *
 * This is deliberately source-based rather than an execution trace. For every
 * finding emitted by validateEligibility(), it records every ReturnInput path
 * which can syntactically control that emission: paths in the call itself,
 * enclosing conditions, and referenced local initialisers. Repeated tuple
 * rules (the tax/property question tables) are unrolled statically.
 *
 * The result is an upper bound. A dependency can be reported even when a more
 * precise control-flow proof could remove it; an undeclared runtime dependency
 * cannot be smaller than this bound without changing the source.
 */

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import assert from "node:assert/strict";
import ts from "typescript";

const ROOT = process.cwd();
const SOURCE_PATH = "src/engine/eligibility.ts";
const REPORT_PATH = "src/testing/eligibility-locality.json";

function literalValue(node, substitutions = new Map()) {
  if (!node) return undefined;
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isIdentifier(node)) return substitutions.get(node.text);
  if (ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isTemplateExpression(node)) {
    let value = node.head.text;
    for (const span of node.templateSpans) {
      const part = literalValue(span.expression, substitutions);
      if (part === undefined) return undefined;
      value += String(part) + span.literal.text;
    }
    return value;
  }
  return undefined;
}

function initializerMap(fn) {
  const map = new Map();
  function visit(node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      map.set(node.name.text, node.initializer);
    }
    ts.forEachChild(node, visit);
  }
  visit(fn.body);
  return map;
}

/** Type-only wrappers do not change which value is read. */
function unwrapped(node) {
  while (
    node && (ts.isParenthesizedExpression(node) || ts.isAsExpression(node)
      || ts.isNonNullExpression(node) || ts.isSatisfiesExpression(node))
  ) node = node.expression;
  return node;
}

function propertyPath(node, aliases, substitutions) {
  node = unwrapped(node);
  if (ts.isIdentifier(node)) {
    if (substitutions.has(node.text)) return undefined;
    return aliases.get(node.text);
  }
  if (ts.isPropertyAccessExpression(node)) {
    const base = propertyPath(node.expression, aliases, substitutions);
    return base === undefined ? undefined : base ? `${base}.${node.name.text}` : node.name.text;
  }
  if (ts.isElementAccessExpression(node)) {
    const base = propertyPath(node.expression, aliases, substitutions);
    const key = literalValue(node.argumentExpression, substitutions);
    if (base === undefined || key === undefined) return undefined;
    return base ? `${base}.${key}` : String(key);
  }
  return undefined;
}

function buildAliases(fn, variables) {
  const aliases = new Map([["input", ""]]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const [name, initializer] of variables) {
      if (aliases.has(name)) continue;
      const value = propertyPath(initializer, aliases, new Map());
      if (value !== undefined) {
        aliases.set(name, value);
        changed = true;
      }
    }
  }
  return aliases;
}

function collectPaths(node, env, paths = new Set(), visiting = new Set()) {
  if (!node) return paths;
  const direct = propertyPath(node, env.aliases, env.substitutions);
  if (direct !== undefined) {
    if (direct) paths.add(direct);
    return paths;
  }
  if (ts.isIdentifier(node) && env.variables.has(node.text) && !visiting.has(node.text)) {
    visiting.add(node.text);
    collectPaths(env.variables.get(node.text), env, paths, visiting);
    visiting.delete(node.text);
    return paths;
  }
  ts.forEachChild(node, (child) => {
    collectPaths(child, env, paths, visiting);
  });
  return paths;
}

function normalized(paths) {
  const values = [...paths].sort();
  return values.filter((candidate) =>
    !values.some((other) => other !== candidate && other.startsWith(`${candidate}.`))
  );
}

function tupleRows(expression, variables) {
  const source = unwrapped(ts.isIdentifier(expression) ? variables.get(expression.text) : expression);
  if (!source || !ts.isArrayLiteralExpression(source)) return undefined;
  const rows = [];
  for (const element of source.elements) {
    if (!ts.isArrayLiteralExpression(element)) return undefined;
    rows.push(element.elements.map((item) => {
      const value = literalValue(item);
      if (value === undefined) {
        throw new Error(`Static locality audit cannot unroll a question table with a non-literal cell: ${item.getText()}`);
      }
      return value;
    }));
  }
  return rows;
}

function analyzeSource(sourceText, sourceName = SOURCE_PATH) {
  const source = ts.createSourceFile(
    sourceName,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  let fn;
  source.forEachChild((node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === "validateEligibility") fn = node;
  });
  if (!fn?.body) throw new Error(`validateEligibility() not found in ${SOURCE_PATH}`);

  const variables = initializerMap(fn);
  const aliases = buildAliases(fn, variables);
  const findings = new Map();

  // A helper which receives an entire model object can read fields invisible
  // to this file's AST. Refuse to publish a falsely small bound in that case;
  // pass primitives/narrow projections instead or teach this audit the helper.
  function rejectOpaqueInputCalls(node) {
    if (ts.isCallExpression(node)) {
      const callee = ts.isIdentifier(node.expression) ? node.expression.text : undefined;
      const findingHelpers = new Set(["error", "warning", "unanswered"]);
      if (!findingHelpers.has(callee ?? "")) {
        for (const argument of node.arguments) {
          if (ts.isIdentifier(argument) && aliases.has(argument.text)) {
            throw new Error(
              `Static locality audit cannot see through ${callee ?? "an opaque helper"}(${argument.text}) in ${sourceName}`,
            );
          }
        }
      }
    }
    ts.forEachChild(node, rejectOpaqueInputCalls);
  }
  rejectOpaqueInputCalls(fn.body);

  function record(call, kind, controls, substitutions) {
    const field = literalValue(call.arguments[0], substitutions);
    if (!field) {
      throw new Error(`Static locality audit cannot resolve the finding field of ${call.getText().slice(0, 80)}`);
    }
    const env = { aliases, variables, substitutions };
    const deps = new Set();
    for (const control of controls) collectPaths(control, env, deps);
    for (const argument of call.arguments) collectPaths(argument, env, deps);
    const entry = findings.get(field) ?? { field, kinds: new Set(), dependencies: new Set() };
    entry.kinds.add(kind);
    for (const dependency of normalized(deps)) entry.dependencies.add(dependency);
    findings.set(field, entry);
  }

  function visit(node, controls = [], substitutions = new Map()) {
    if (ts.isIfStatement(node)) {
      visit(node.thenStatement, [...controls, node.expression], substitutions);
      if (node.elseStatement) visit(node.elseStatement, [...controls, node.expression], substitutions);
      return;
    }
    if (ts.isForOfStatement(node) && ts.isVariableDeclarationList(node.initializer)) {
      const declaration = node.initializer.declarations[0];
      if (declaration && ts.isArrayBindingPattern(declaration.name)) {
        const rows = tupleRows(node.expression, variables);
        if (rows) {
          for (const row of rows) {
            const next = new Map(substitutions);
            declaration.name.elements.forEach((binding, index) => {
              if (ts.isBindingElement(binding) && ts.isIdentifier(binding.name) && row[index] !== undefined) {
                next.set(binding.name.text, row[index]);
              }
            });
            visit(node.statement, controls, next);
          }
          return;
        }
      }
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const kind = node.expression.text;
      if (kind === "unanswered" || kind === "error" || kind === "warning") {
        record(node, kind, controls, substitutions);
      }
    }
    ts.forEachChild(node, (child) => visit(child, controls, substitutions));
  }
  visit(fn.body);

  const behaviours = [...findings.values()]
    .map((entry) => ({
      field: entry.field,
      kinds: [...entry.kinds].sort(),
      dependencies: normalized(entry.dependencies),
      staticArityUpperBound: normalized(entry.dependencies).length,
    }))
    .sort((a, b) => a.field.localeCompare(b.field));
  const histogram = {};
  for (const behaviour of behaviours) {
    const key = String(behaviour.staticArityUpperBound);
    histogram[key] = (histogram[key] ?? 0) + 1;
  }
  const arities = behaviours.map((item) => item.staticArityUpperBound).sort((a, b) => a - b);
  const dependencyPaths = [...new Set(behaviours.flatMap((item) => item.dependencies))].sort();
  const adjacency = new Map(dependencyPaths.map((item) => [item, new Set()]));
  for (const behaviour of behaviours) {
    for (const left of behaviour.dependencies) {
      for (const right of behaviour.dependencies) {
        if (left !== right) adjacency.get(left)?.add(right);
      }
    }
  }
  const unseen = new Set(dependencyPaths);
  const components = [];
  while (unseen.size > 0) {
    const first = unseen.values().next().value;
    const stack = [first];
    const component = [];
    unseen.delete(first);
    while (stack.length > 0) {
      const current = stack.pop();
      component.push(current);
      for (const neighbour of adjacency.get(current) ?? []) {
        if (unseen.delete(neighbour)) stack.push(neighbour);
      }
    }
    components.push(component.sort());
  }
  components.sort((a, b) => b.length - a.length || a[0].localeCompare(b[0]));
  return {
    schemaVersion: 1,
    source: SOURCE_PATH,
    method: "TypeScript AST: finding arguments plus transitive local initialisers and enclosing control predicates; tuple question loops statically unrolled; opaque whole-input helper calls rejected",
    summary: {
      behaviourCount: behaviours.length,
      maximumStaticArityUpperBound: Math.max(0, ...behaviours.map((item) => item.staticArityUpperBound)),
      meanStaticArityUpperBound: behaviours.length === 0
        ? 0
        : arities.reduce((sum, value) => sum + value, 0) / behaviours.length,
      medianStaticArityUpperBound: arities.length === 0
        ? 0
        : arities[Math.floor(arities.length / 2)],
      arityHistogram: histogram,
      distinctDependencyPathCount: dependencyPaths.length,
      largestConnectedDependencyComponent: components[0]?.length ?? 0,
    },
    dependencyComponents: components.filter((component) => component.length > 1),
    behaviours,
  };
}

function analyze() {
  const absolute = path.join(ROOT, SOURCE_PATH);
  return analyzeSource(fs.readFileSync(absolute, "utf8"), SOURCE_PATH);
}

function selfTest() {
  const synthetic = `
    export function validateEligibility(input: any) {
      const e = input.eligibility;
      const tax = input.taxPath;
      const combined = e.mode === "strict" && input.company.status === "cic";
      if (combined) error("eligibility.answer", "code", String(e.answer));
      const questions = [
        ["alpha", "question", "code-a", "message"],
        ["beta", "question", "code-b", "message"],
      ];
      if (tax) {
        for (const [key, question, code, message] of questions) {
          if (tax[key] === undefined) unanswered(\`taxPath.\${key}\`, question);
          else if (tax[key]) error(\`taxPath.\${key}\`, code, message);
        }
      }
    }
  `;
  const report = analyzeSource(synthetic, "synthetic-locality.ts");
  const byField = new Map(report.behaviours.map((item) => [item.field, item]));
  assert.deepEqual(byField.get("eligibility.answer")?.dependencies, [
    "company.status",
    "eligibility.answer",
    "eligibility.mode",
  ]);
  assert.deepEqual(byField.get("taxPath.alpha")?.dependencies, ["taxPath.alpha"]);
  assert.deepEqual(byField.get("taxPath.beta")?.dependencies, ["taxPath.beta"]);
  assert.equal(report.summary.maximumStaticArityUpperBound, 3);

  assert.throws(
    () => analyzeSource(`
      function hidden(input: any) { return input.company.status === "cic"; }
      export function validateEligibility(input: any) {
        if (hidden(input)) error("eligibility.answer", "code", "message");
      }
    `, "opaque-helper.ts"),
    /cannot see through hidden\(input\)/,
  );

  // An \`as const\` table and a cast input alias are unrolled, not skipped.
  const typed = analyzeSource(`
    export function validateEligibility(input: any) {
      const saved = input as unknown as Record<string, any>;
      const rows = [["eligibility", "gone"], ["taxPath", "old"]] as const;
      for (const [group, key] of rows) {
        if (saved[group]?.[key] !== undefined) error(\`\${group}.\${key}\`, "removed", "message");
      }
    }
  `, "typed-table.ts");
  assert.deepEqual(typed.behaviours.map((item) => [item.field, item.dependencies]), [
    ["eligibility.gone", ["eligibility.gone"]],
    ["taxPath.old", ["taxPath.old"]],
  ]);
  assert.throws(
    () => analyzeSource(`
      export function validateEligibility(input: any) {
        for (const [key, present] of [["alpha", input.flag]] as const) {
          if (present) error(\`taxPath.\${key}\`, "code", "message");
        }
      }
    `, "non-literal-cell.ts"),
    /non-literal cell/,
  );
  assert.throws(
    () => analyzeSource(`
      export function validateEligibility(input: any) {
        error(input.field, "code", "message");
      }
    `, "dynamic-field.ts"),
    /cannot resolve the finding field/,
  );
}

selfTest();
const report = analyze();
const rendered = `${JSON.stringify(report, null, 2)}\n`;
if (process.argv.includes("--check")) {
  const committed = fs.existsSync(path.join(ROOT, REPORT_PATH))
    ? fs.readFileSync(path.join(ROOT, REPORT_PATH), "utf8")
    : "";
  if (committed !== rendered) {
    console.error(`${REPORT_PATH} is stale. Run: npm run eligibility:locality`);
    process.exitCode = 1;
  }
} else if (process.argv.includes("--write")) {
  fs.writeFileSync(path.join(ROOT, REPORT_PATH), rendered);
  console.log(`Wrote ${REPORT_PATH}`);
} else {
  process.stdout.write(rendered);
}
