/**
 * Rejection explanation (plan §3.8): turn a GovTalk Error into something the
 * filer can act on — HMRC's own rule text, the CT600 boxes it concerns, and
 * the form step to go to. The rule table is mined from HMRC's published
 * Schematron by scripts/gen-rejection-map.py; unmapped errors pass through
 * verbatim, never swallowed.
 */

import ruleMap from "./rejection-map.json";
import { BOX_MAP } from "../docs/boxes.ts";

export interface GovTalkErrorLike {
  number?: string;
  kind?: string;
  text?: string;
  location?: string | null;
}

export interface Explanation {
  /**
   * auth: credentials/enrolment — nothing wrong with the return.
   * integrity: our generated document failed HMRC's structural checks — an
   *   app bug to report, not a figures problem.
   * rule: a business rule about the return's figures.
   * unknown: not in any table; shown verbatim.
   */
  kind: "auth" | "integrity" | "rule" | "unknown";
  /** HMRC's canonical rule text, when the code is in the mined table */
  ruleText?: string;
  /** CT600 box numbers the error concerns */
  boxes: string[];
  /** Form step to send the user to, with its label; absent for auth errors */
  step?: number;
  stepLabel?: string;
  /** Extra plain-language guidance beyond HMRC's text */
  guidance?: string;
}

interface RuleEntry {
  text: string;
  boxes: string[];
  contexts: string[];
}
const RULES: Record<string, RuleEntry> = ruleMap;

const STEP_LABELS = ["Company", "Income & expenses", "Allowances & losses", "Balance sheet", "Review & file"];
const REVIEW_STEP = 4;

/** Transport-level codes: nothing about the return's figures is wrong. */
const TRANSPORT: Record<string, { kind: "auth" | "integrity"; guidance: string }> = {
  "1046": {
    kind: "auth",
    guidance:
      "HMRC did not accept the sign-in. Check the Government Gateway user ID and password (the ones this company uses for Corporation Tax online), and that the account is enrolled for Corporation Tax with this UTR.",
  },
  "2001": {
    kind: "integrity",
    guidance:
      "The document integrity check (IRmark) failed. This is a bug in this app, not a problem with your figures — please report it.",
  },
  "3001": {
    kind: "integrity",
    guidance:
      "The generated submission failed HMRC's schema validation. This is a bug in this app, not a problem with your figures — please report it.",
  },
};

/**
 * Which form step a CT600 box is edited on. Boxes that are computed rather
 * than entered point at the review screen, where the box table shows them.
 */
function stepForBox(box: string): number {
  const COMPANY = new Set(["1", "2", "3", "4", "30", "35", "326", "975", "985"]);
  const INCOME = new Set(["145", "155", "165", "170", "235", "300", "305", "315"]);
  const ALLOWANCES = new Set(["45", "160", "275", "285", "295", "480", "690", "695", "700", "705", "710", "725", "726", "727", "760", "770", "775", "780", "920", "925", "930", "935"]);
  if (box.startsWith("A")) return 2;
  if (COMPANY.has(box)) return 0;
  if (INCOME.has(box)) return 1;
  if (ALLOWANCES.has(box)) return 2;
  return REVIEW_STEP;
}

/** Prefix rules for locations/contexts with no box reference. */
const PATH_STEPS: [string, number][] = [
  ["IRheader", 0],
  ["CompanyTaxReturn/CompanyInformation", 0],
  ["CompanyTaxReturn/Declaration", 0],
  ["CompanyTaxReturn/Turnover", 1],
  ["CompanyTaxReturn/CompanyTaxCalculation/Income", 1],
  ["CompanyTaxReturn/AllowancesAndCharges", 2],
  ["CompanyTaxReturn/QualifyingExpenditure", 2],
  ["CompanyTaxReturn/LossesDeficitsAndExcess", 2],
  ["CompanyTaxReturn/OverpaymentsAndRepayments", 2],
  ["CompanyTaxReturn/LoansByCloseCompanies", 2],
  ["CompanyTaxReturn/CompanyTaxCalculation", REVIEW_STEP],
  ["CompanyTaxReturn/CalculationOfTaxOutstandingOrOverpaid", REVIEW_STEP],
  ["CompanyTaxReturn", REVIEW_STEP],
];

const BOX_RE = /[Bb]ox(?:es)?\s+((?:\d+[A-Z]?)(?:\s*(?:,|and|or|to|&)\s*\d+[A-Z]?)*)/g;

export function boxesInText(text: string): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(BOX_RE)) {
    for (const n of m[1]?.match(/\d+[A-Z]?/g) ?? []) found.add(n);
  }
  return [...found].sort((a, b) => parseInt(a, 10) - parseInt(b, 10) || a.localeCompare(b));
}

function cleanPath(location: string): string {
  return location
    .replace(/\/?(hd:)?GovTalkMessage\/(hd:)?Body\//, "")
    .replace(/^\/?(ct:)?IRenvelope\//, "")
    .replace(/(ct:|hd:)/g, "")
    .replace(/^\//, "");
}

function stepForPath(path: string): number | undefined {
  for (const [prefix, step] of PATH_STEPS) {
    if (path.startsWith(prefix)) return step;
  }
  return undefined;
}

/** Box number → path in the generated CT600, for review-table highlighting. */
export function pathForBox(box: string): string | undefined {
  for (const [path, [b]] of Object.entries(BOX_MAP)) {
    if (b === box) return path;
  }
  return undefined;
}

export function explainError(err: GovTalkErrorLike): Explanation {
  const code = (err.number ?? "").trim();

  const transport = TRANSPORT[code];
  if (transport) {
    const out: Explanation = { kind: transport.kind, boxes: [], guidance: transport.guidance };
    if (transport.kind === "integrity") {
      out.step = REVIEW_STEP;
      out.stepLabel = STEP_LABELS[REVIEW_STEP] ?? "";
    }
    return out;
  }

  const rule = RULES[code];
  const boxes = new Set<string>(rule?.boxes ?? []);
  for (const b of boxesInText(err.text ?? "")) boxes.add(b);
  const boxList = [...boxes].sort((a, b) => parseInt(a, 10) - parseInt(b, 10) || a.localeCompare(b));

  let step: number | undefined;
  if (boxList.length > 0) {
    step = Math.min(...boxList.map(stepForBox));
  } else {
    const path = err.location ? cleanPath(err.location) : (rule?.contexts[0] ?? "");
    if (path) step = stepForPath(path);
  }

  const out: Explanation = { kind: rule ? "rule" : "unknown", boxes: boxList };
  if (rule) out.ruleText = rule.text;
  if (step !== undefined) {
    out.step = step;
    out.stepLabel = STEP_LABELS[step] ?? "";
  }
  return out;
}
