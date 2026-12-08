import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import type { NonQuestions, TypeDomain } from "../testing/questionChecks.ts";

/**
 * Discovers the question inventory from the code itself — the model types,
 * the UI source and the locality report — so a question cannot be added
 * anywhere without the contract tests noticing (lock 1 and lock 2 of
 * testing.md).
 */

const ROOT = process.cwd();

/** Finite-answer model fields that are deliberately not questions, with the reason. */
export const NON_QUESTIONS: NonQuestions = {
  modelLeaves: {
    "eligibility.identity.source": "Provenance of the identity facts: register, answered, or unavailable — set by the lookup or by answering a fallback question (D14).",
    "hmrcFiling.source": "Provenance of the filing record: HMRC's acceptance, or the owner's record of a return filed before CTY kept one. Set on acceptance or by Record as filed, after the return is complete (D21).",
  },
  findingFields: {
    eligibility: "The whole declaration is missing (a raw document); not a question.",
    "expenses.bankChargesAndInterest": "A CIC34 performance-interest warning on an entered figure (D10).",
  },
};

/**
 * UI controls that never write to the return. Each is proved static: its
 * change handler does not mention `state`.
 */
export const NON_RETURN_CONTROLS: Readonly<Record<string, string>> = {
  "renderReview/box": "Submission declarations: acknowledgements that gate filing, not return answers.",
  "renderCompaniesHouse/tick": "Companies House walk-along progress ticks.",
  "renderSubmission/modeToggle": "Test-in-Live submission mode.",
};

// ---------- model types ----------

function returnInputType(): { checker: ts.TypeChecker; root: ts.Type } {
  const file = join(ROOT, "src/model/types.ts");
  const program = ts.createProgram([file], { strict: true, noEmit: true, exactOptionalPropertyTypes: true });
  const checker = program.getTypeChecker();
  let root: ts.Type | undefined;
  program.getSourceFile(file)!.forEachChild((node) => {
    if (ts.isInterfaceDeclaration(node) && node.name.text === "ReturnInput") root = checker.getTypeAtLocation(node);
  });
  if (!root) throw new Error("ReturnInput not found");
  return { checker, root };
}

function literalMembers(checker: ts.TypeChecker, type: ts.Type): (string | boolean)[] | undefined {
  const members = type.isUnion() ? type.types : [type];
  const values: (string | boolean)[] = [];
  for (const member of members) {
    if (member.flags & ts.TypeFlags.Undefined) continue;
    if (member.flags & ts.TypeFlags.BooleanLiteral) values.push(checker.typeToString(member) === "true");
    else if (member.isStringLiteral()) values.push(member.value);
    else return undefined;
  }
  return values.length > 0 ? [...new Set(values)] : undefined;
}

/** Every finite-answer leaf of ReturnInput: Booleans and string-literal unions. */
export function modelLeafDomains(): Map<string, TypeDomain> {
  const { checker, root } = returnInputType();
  const leaves = new Map<string, TypeDomain>();
  const visit = (type: ts.Type, path: string, depth: number) => {
    if (depth > 8) return;
    const nonNull = checker.getNonNullableType(type);
    const literals = literalMembers(checker, nonNull);
    if (literals && path) {
      leaves.set(path, { literals });
      return;
    }
    if (checker.isArrayType(nonNull)) {
      visit(checker.getTypeArguments(nonNull as ts.TypeReference)[0]!, `${path}[]`, depth + 1);
      return;
    }
    if (!(nonNull.flags & ts.TypeFlags.Object)) return;
    for (const property of nonNull.getProperties()) {
      visit(checker.getTypeOfSymbol(property), path ? `${path}.${property.name}` : property.name, depth + 1);
    }
  };
  visit(root, "", 0);
  return leaves;
}

/**
 * Every leaf of ReturnInput the type declares — numbers, strings, booleans,
 * literal unions — as dotted paths, array items as `path[]` and array
 * lengths as `path.length` (plan 2.7b). Optional leaves are included: their
 * absence is a value the universe can vary.
 */
export function modelLeafPaths(): string[] {
  const { checker, root } = returnInputType();
  const leaves = new Set<string>();
  const visit = (type: ts.Type, path: string, depth: number) => {
    if (depth > 8) return;
    const nonNull = checker.getNonNullableType(type);
    if (checker.isArrayType(nonNull)) {
      leaves.add(`${path}.length`);
      visit(checker.getTypeArguments(nonNull as ts.TypeReference)[0]!, `${path}[]`, depth + 1);
      return;
    }
    const properties = nonNull.flags & ts.TypeFlags.Object ? nonNull.getProperties() : [];
    if (properties.length === 0 || literalMembers(checker, nonNull)) {
      if (path) leaves.add(path);
      return;
    }
    for (const property of properties) {
      visit(checker.getTypeOfSymbol(property), path ? `${path}.${property.name}` : property.name, depth + 1);
    }
  };
  visit(root, "", 0);
  return [...leaves].sort();
}

/** Answer domains for contract keys: literal leaves, or presence for section objects. */
export function contractDomains(keys: readonly string[]): Map<string, TypeDomain> {
  const { checker, root } = returnInputType();
  const leaves = modelLeafDomains();
  const domains = new Map<string, TypeDomain>();
  for (const key of keys) {
    const leaf = leaves.get(key);
    if (leaf) {
      domains.set(key, leaf);
      continue;
    }
    let type: ts.Type | undefined = root;
    for (const segment of key.split(".")) {
      const property: ts.Symbol | undefined = checker.getNonNullableType(type).getProperty(segment);
      type = property ? checker.getTypeOfSymbol(property) : undefined;
      if (!type) break;
    }
    if (type && checker.getNonNullableType(type).flags & ts.TypeFlags.Object) domains.set(key, { presence: true });
  }
  return domains;
}

// ---------- UI source ----------

export interface CreationScan {
  keys: Set<string>;
  violations: string[];
}

function literal(node: ts.Node | undefined): string | undefined {
  return node && ts.isStringLiteralLike(node) ? node.text : undefined;
}

function enclosingFunctionName(node: ts.Node): string {
  let current: ts.Node | undefined = node.parent;
  while (current) {
    if (ts.isFunctionDeclaration(current) && current.name) return current.name.text;
    current = current.parent;
  }
  return "<module>";
}

function declaredName(node: ts.Node): string | undefined {
  let current: ts.Node | undefined = node.parent;
  while (current && (ts.isAsExpression(current) || ts.isParenthesizedExpression(current))) current = current.parent;
  return current && ts.isVariableDeclaration(current) && ts.isIdentifier(current.name) ? current.name.text : undefined;
}

function mentions(node: ts.Node, name: string): boolean {
  let found = false;
  const visit = (child: ts.Node) => {
    if (found) return;
    if (ts.isIdentifier(child) && child.text === name) found = true;
    else ts.forEachChild(child, visit);
  };
  visit(node);
  return found;
}

/**
 * Every select and checkbox creation site in main.ts. A question control must
 * be created with a literal field key; anything else must be a declared
 * non-return control whose change handler cannot touch the return.
 */
export function scanControlCreation(sourceText = readFileSync(join(ROOT, "src/ui/main.ts"), "utf8")): CreationScan {
  const source = ts.createSourceFile("main.ts", sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const keys = new Set<string>();
  const violations: string[] = [];
  const where = (node: ts.Node) => `main.ts:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
  const nonReturnSeen = new Set<string>();

  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const callee = node.expression.text;
      const inside = enclosingFunctionName(node);
      if (callee === "checkbox" && inside !== "checkbox") {
        const key = literal(node.arguments[4]);
        const templated = key ? undefined : templateKeys(node.arguments[4]);
        if (key) keys.add(key);
        else if (templated) for (const each of templated) keys.add(each);
        else violations.push(`${where(node)}: checkbox("${literal(node.arguments[0]) ?? "?"}") has no literal field key`);
      }
      if ((callee === "choiceSelect" || callee === "yesNoSelect") && inside !== "yesNoSelect") {
        const key = selectKey(node);
        if (key) keys.add(key);
        else violations.push(`${where(node)}: ${callee}() is not passed to labelled() with a literal field key`);
      }
      if (callee === "h" && literal(node.arguments[0]) !== undefined && !["choiceSelect", "checkbox"].includes(inside)) {
        const tag = literal(node.arguments[0]);
        const attrs = node.arguments[1];
        const isCheckbox = tag === "input" && attrs && ts.isObjectLiteralExpression(attrs) && attrs.properties.some((p) =>
          ts.isPropertyAssignment(p) && p.name.getText() === "type" && literal(p.initializer) === "checkbox");
        if (tag === "select" || isCheckbox) rawControl(node, inside);
      }
    }
    ts.forEachChild(node, visit);
  };

  /**
   * A key built as `prefix${name}` inside `TABLE.map(([name, ...]) => ...)`,
   * where TABLE is a module-level array of tuples whose first element is a
   * string literal: one key per row, all of them literal in the source.
   */
  function templateKeys(node: ts.Node | undefined): string[] | undefined {
    if (!node || !ts.isTemplateExpression(node) || node.templateSpans.length !== 1) return undefined;
    const span = node.templateSpans[0]!;
    if (!ts.isIdentifier(span.expression) || span.literal.text !== "") return undefined;
    const name = span.expression.text;
    let arrow: ts.Node | undefined = node.parent;
    while (arrow && !ts.isArrowFunction(arrow)) arrow = arrow.parent;
    if (!arrow || !ts.isArrowFunction(arrow)) return undefined;
    const pattern = arrow.parameters[0]?.name;
    if (!pattern || !ts.isArrayBindingPattern(pattern)) return undefined;
    const first = pattern.elements[0];
    if (!first || !ts.isBindingElement(first) || !ts.isIdentifier(first.name) || first.name.text !== name) return undefined;
    const call = arrow.parent;
    if (!ts.isCallExpression(call) || !ts.isPropertyAccessExpression(call.expression) || call.expression.name.text !== "map") return undefined;
    const table = call.expression.expression;
    if (!ts.isIdentifier(table)) return undefined;
    let rows: ts.ArrayLiteralExpression | undefined;
    source.forEachChild((statement) => {
      if (!ts.isVariableStatement(statement)) return;
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name) && declaration.name.text === table.text && declaration.initializer) {
          const initializer = unwrapAs(declaration.initializer);
          if (ts.isArrayLiteralExpression(initializer)) rows = initializer;
        }
      }
    });
    if (!rows) return undefined;
    const keys: string[] = [];
    for (const row of rows.elements) {
      const value = ts.isArrayLiteralExpression(row) ? literal(row.elements[0]) : undefined;
      if (value === undefined) return undefined;
      keys.push(`${node.head.text}${value}`);
    }
    return keys;
  }

  function unwrapAs(node: ts.Expression): ts.Expression {
    while (ts.isAsExpression(node) || ts.isParenthesizedExpression(node) || ts.isSatisfiesExpression(node)) node = node.expression;
    return node;
  }

  function selectKey(call: ts.CallExpression): string | undefined {
    const labelledKey = (use: ts.Node): string | undefined => {
      const parent = use.parent;
      if (parent && ts.isCallExpression(parent) && parent.expression.getText() === "labelled" && parent.arguments[1] === use) {
        return literal(parent.arguments[2]);
      }
      return undefined;
    };
    const direct = labelledKey(call);
    if (direct) return direct;
    const name = declaredName(call);
    if (!name) return undefined;
    let found: string | undefined;
    const body = enclosingBody(call);
    const search = (child: ts.Node) => {
      if (found) return;
      if (ts.isIdentifier(child) && child.text === name) found = labelledKey(child);
      ts.forEachChild(child, search);
    };
    search(body);
    return found;
  }

  function enclosingBody(node: ts.Node): ts.Node {
    let current: ts.Node | undefined = node.parent;
    while (current && !ts.isFunctionDeclaration(current)) current = current.parent;
    return current ?? source;
  }

  function rawControl(node: ts.CallExpression, inside: string) {
    const name = declaredName(node);
    const body = enclosingBody(node);
    let key: string | undefined;
    let handler: ts.Node | undefined;
    const search = (child: ts.Node) => {
      if (ts.isCallExpression(child) && ts.isPropertyAccessExpression(child.expression)
        && ts.isIdentifier(child.expression.expression) && child.expression.expression.text === name) {
        if (child.expression.name.text === "setAttribute" && literal(child.arguments[0]) === "data-field-control") {
          key = literal(child.arguments[1]);
        }
        if (child.expression.name.text === "addEventListener") handler = child.arguments[1];
      }
      ts.forEachChild(child, search);
    };
    search(body);
    const id = `${inside}/${name ?? "?"}`;
    if (key) {
      keys.add(key);
    } else if (id in NON_RETURN_CONTROLS) {
      nonReturnSeen.add(id);
      if (!handler) violations.push(`${where(node)}: non-return control ${id} has no change handler to inspect`);
      else if (mentions(handler, "state")) violations.push(`${where(node)}: non-return control ${id} has a change handler that touches state`);
    } else {
      violations.push(`${where(node)}: ${id} creates a select or checkbox with no field key and is not a declared non-return control`);
    }
  }

  visit(source);
  for (const id of Object.keys(NON_RETURN_CONTROLS)) {
    if (!nonReturnSeen.has(id)) violations.push(`declared non-return control ${id} no longer exists in main.ts`);
  }
  return { keys, violations };
}

// ---------- validator ----------

export function localityFindingFields(): Set<string> {
  const report = JSON.parse(readFileSync(join(ROOT, "src/guards/eligibility-locality.json"), "utf8")) as {
    behaviours: { field: string }[];
  };
  return new Set(report.behaviours.map((behaviour) => behaviour.field));
}
