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

function initializerMap(root) {
  const map = new Map();
  function bind(name, initializer) {
    if (ts.isIdentifier(name)) {
      map.set(name.text, initializer);
      return;
    }
    // Destructuring: each bound name depends (upward) on the whole initializer.
    for (const element of name.elements) {
      if (ts.isBindingElement(element)) bind(element.name, initializer);
    }
  }
  function visit(node) {
    if (ts.isVariableDeclaration(node) && node.initializer) bind(node.name, node.initializer);
    ts.forEachChild(node, visit);
  }
  visit(root);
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
  // A loop substitution shadows any same-named local elsewhere in the function.
  if (ts.isIdentifier(node) && env.substitutions.has(node.text)) return paths;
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

  // Module-level constants are visible for question tables only; they cannot
  // read input, so they never contribute dependencies of their own.
  const moduleTables = new Map();
  source.forEachChild((node) => {
    if (ts.isVariableStatement(node)) {
      for (const declaration of node.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name) && declaration.initializer) {
          moduleTables.set(declaration.name.text, declaration.initializer);
        }
      }
    }
  });
  const variables = initializerMap(fn.body);
  const aliases = buildAliases(fn, variables);
  const findings = new Map();
  const FINDING_HELPERS = new Set(["error", "warning", "unanswered"]);
  const PURE_CALLEES = new Set(["String", "Number", "Boolean", "findings.push"]);
  const unsupported = (node, what) => {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart());
    throw new Error(`Static locality audit does not support ${what} (${sourceName}:${line + 1}): ${node.getText().slice(0, 80)}`);
  };

  // Every construct that could change which findings are reached, or read
  // input invisibly, must be modelled below or rejected here. Nothing is
  // silently approximated downward.
  const lastStatement = fn.body.statements[fn.body.statements.length - 1];
  function rejectUnsupported(node) {
    if (
      ts.isSwitchStatement(node) || ts.isTryStatement(node) || ts.isWhileStatement(node)
      || ts.isDoStatement(node) || ts.isForStatement(node) || ts.isForInStatement(node)
      || ts.isLabeledStatement(node)
    ) unsupported(node, "this control-flow statement");
    if (ts.isBreakStatement(node) || ts.isContinueStatement(node) || ts.isThrowStatement(node)) {
      unsupported(node, "an early exit");
    }
    if (ts.isReturnStatement(node) && node !== lastStatement) unsupported(node, "an early return");
    if (ts.isForOfStatement(node)) {
      const declaration = ts.isVariableDeclarationList(node.initializer) ? node.initializer.declarations[0] : undefined;
      if (!declaration || !ts.isArrayBindingPattern(declaration.name) || !tupleRows(node.expression, new Map([...moduleTables, ...variables]))) {
        unsupported(node, "a loop that is not a literal question table");
      }
    }
    if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
      const parent = node.parent;
      const isHelper = ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name) && FINDING_HELPERS.has(parent.name.text);
      if (!isHelper) unsupported(node, "a nested function or callback");
      return;
    }
    if (
      (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment
        && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
        && propertyPath(node.left, aliases, new Map()) !== undefined)
      || (ts.isDeleteExpression(node) && propertyPath(node.expression, aliases, new Map()) !== undefined)
    ) unsupported(node, "a write to the input");
    ts.forEachChild(node, rejectUnsupported);
  }
  rejectUnsupported(fn.body);

  // A helper which receives an entire model object can read fields invisible
  // to this file's AST. Refuse to publish a falsely small bound in that case;
  // pass primitives/narrow projections instead or teach this audit the helper.
  function rejectOpaqueInputCalls(node) {
    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText();
      if (!FINDING_HELPERS.has(callee) && !PURE_CALLEES.has(callee)) {
        for (const argument of node.arguments) {
          if (propertyPath(argument, aliases, new Map()) !== undefined) {
            throw new Error(
              `Static locality audit cannot see through ${callee}(${argument.getText()}) in ${sourceName}`,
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
    if (ts.isConditionalExpression(node)) {
      visit(node.condition, controls, substitutions);
      visit(node.whenTrue, [...controls, node.condition], substitutions);
      visit(node.whenFalse, [...controls, node.condition], substitutions);
      return;
    }
    if (
      ts.isBinaryExpression(node)
      && [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken]
        .includes(node.operatorToken.kind)
    ) {
      visit(node.left, controls, substitutions);
      visit(node.right, [...controls, node.left], substitutions);
      return;
    }
    if (ts.isForOfStatement(node) && ts.isVariableDeclarationList(node.initializer)) {
      const declaration = node.initializer.declarations[0];
      if (declaration && ts.isArrayBindingPattern(declaration.name)) {
        const rows = tupleRows(node.expression, new Map([...moduleTables, ...variables]));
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

/**
 * Every reported dependency must name a real ReturnInput path, so a typo or a
 * stale field cannot produce a plausible but meaningless bound. The only
 * exemption is the declared table of removed schema-9 fields, which the
 * validator reads precisely because they are no longer in the type.
 */
function assertReturnInputPaths(report, exempt, typesPath = "src/model/types.ts") {
  const program = ts.createProgram([path.join(ROOT, typesPath)], { strict: true, noEmit: true });
  const checker = program.getTypeChecker();
  const file = program.getSourceFile(path.join(ROOT, typesPath));
  let root;
  file.forEachChild((node) => {
    if (ts.isInterfaceDeclaration(node) && node.name.text === "ReturnInput") root = checker.getTypeAtLocation(node);
  });
  if (!root) throw new Error(`ReturnInput not found in ${typesPath}`);
  const missing = [];
  for (const dependency of new Set(report.behaviours.flatMap((item) => item.dependencies))) {
    if (exempt.has(dependency)) continue;
    let type = root;
    for (const segment of dependency.split(".")) {
      const property = checker.getNonNullableType(type).getProperty(segment);
      if (!property) {
        missing.push(dependency);
        break;
      }
      type = checker.getTypeOfSymbol(property);
    }
  }
  if (missing.length > 0) {
    throw new Error(`Static locality audit reports paths that are not in ReturnInput: ${missing.join(", ")}`);
  }
}

function removedFieldPaths(sourceText) {
  const source = ts.createSourceFile(SOURCE_PATH, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const exempt = new Set();
  source.forEachChild((node) => {
    if (!ts.isVariableStatement(node)) return;
    for (const declaration of node.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name) && declaration.name.text === "REMOVED_SCHEMA_9_FIELDS") {
        for (const row of tupleRows(declaration.initializer, new Map()) ?? []) exempt.add(row.join("."));
      }
    }
  });
  return exempt;
}

function analyze() {
  const sourceText = fs.readFileSync(path.join(ROOT, SOURCE_PATH), "utf8");
  const report = analyzeSource(sourceText, SOURCE_PATH);
  assertReturnInputPaths(report, removedFieldPaths(sourceText));
  return report;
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

  // Ternaries and short circuits are modelled as controls, not skipped.
  const branches = analyzeSource(`
    export function validateEligibility(input: any) {
      const e = input.eligibility;
      e.a ? error("eligibility.t", "code", "m") : undefined;
      e.b && error("eligibility.s", "code", "m");
    }
  `, "branches.ts");
  assert.deepEqual(branches.behaviours.map((item) => [item.field, item.dependencies]), [
    ["eligibility.s", ["eligibility.b"]],
    ["eligibility.t", ["eligibility.a"]],
  ]);

  // Destructured locals depend (upward) on their whole initializer.
  const destructured = analyzeSource(`
    export function validateEligibility(input: any) {
      const [code] = table[input.eligibility.kind];
      error("eligibility.kind", code, "m");
    }
  `, "destructured.ts");
  assert.deepEqual(destructured.behaviours[0].dependencies, ["eligibility.kind"]);

  const rejected = [
    ["switch", "switch (input.a) { case 1: error('f', 'c', 'm'); }", /control-flow statement/],
    ["early return", "if (input.a) return []; error('f', 'c', 'm'); return [];", /early return/],
    ["throw", "if (input.a) throw new Error('x'); error('f', 'c', 'm');", /early exit/],
    ["plain loop", "for (const row of input.rows) error('f', 'c', 'm');", /literal question table/],
    ["while", "while (input.a) error('f', 'c', 'm');", /control-flow statement/],
    ["callback", "[1].forEach(() => error('f', 'c', 'm'));", /nested function/],
    ["input write", "input.eligibility.a = true; error('f', 'c', 'm');", /write to the input/],
    ["opaque projection", "if (hidden(input.company)) error('f', 'c', 'm');", /cannot see through hidden/],
  ];
  for (const [label, body, pattern] of rejected) {
    assert.throws(
      () => analyzeSource(`export function validateEligibility(input: any) { ${body} }`, `${label}.ts`),
      pattern,
      label,
    );
  }

  assert.throws(
    () => assertReturnInputPaths({ behaviours: [{ dependencies: ["eligibility.noSuchQuestion"] }] }, new Set()),
    /not in ReturnInput: eligibility.noSuchQuestion/,
  );
  assertReturnInputPaths({ behaviours: [{ dependencies: ["eligibility.gone"] }] }, new Set(["eligibility.gone"]));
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
