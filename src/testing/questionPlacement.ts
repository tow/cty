import { predicatePaths, type QuestionContract } from "./questionChecks.ts";
import { DORMANT_FIGURE_PATHS } from "../engine/dormant.ts";

/**
 * The question cost model (decisions.md D14). Every scope fact CTY must
 * settle before filing is placed by minimising the roadbumps it puts in front
 * of an in-scope owner, subject to one constraint: the fact is settled for
 * every user before filing. The judgments the model needs — where a fact can
 * be derived from, what reveals it, how often it applies, how much looking-up
 * its plainest wording needs — are recorded here as data, so a placement is
 * reviewable and changes when a judgment changes, not when someone feels
 * like it. `npm run questions:ledger` prints the result, and a contract test
 * holds every question to the placement the model derives for its fact.
 */

/** Where a fact can be settled without asking. */
export type Derivation =
  | { source: "register"; field: string }
  /** Already refused from the entered figures by the named refusal. */
  | { source: "figures"; refusal: string }
  /** Asked by the step that needs it anyway (submission). */
  | { source: "context"; step: number };

export interface ScopeFact {
  id: string;
  /** Refusal classes this fact protects (scopeRefusalClasses.ts). */
  refuses: string[];
  derivable?: Derivation;
  /**
   * Figures whose non-zero value makes the subject exist, and the share of
   * owners who enter one. `absent`: the subject exists when every listed
   * figure is zero instead (a dormant company is the absence of figures).
   */
  revealedBy?: { figures: readonly string[]; share: number; absent?: true };
  /** Share of in-scope owners for whom the plain wording needs looking up: 0 none, 1 some, 2 most. */
  jargon: 0 | 1 | 2;
  /** Share of *users* who would truthfully answer yes. */
  prevalence: number;
  /** Owner-facing situation; facts sharing one share a list line. */
  situation: string;
}

export type Placement =
  | { kind: "derive"; from: Derivation }
  | { kind: "conditional"; on: readonly string[] }
  | { kind: "list"; line: string }
  /**
   * A box an owner it does not apply to passes over unticked, for a path
   * (not a refusal) too rare to ask everyone: it costs a list line's scan.
   */
  | { kind: "optional" }
  | { kind: "upfront" };

/** Model parameters — each a judgment, each reviewable. */
export const PARAMETERS = {
  /** Probability the register cannot be reached, so a derived fact falls back to asking. */
  registerUnavailable: 0.05,
  /** Cost of one mandatory prompt an owner must answer. */
  prompt: 1,
  /** Added per jargon level: time to look up, plus the chance of a wrong answer that refuses an in-scope owner. */
  jargonPenalty: 0.5,
  /** Cost of scanning one line in a "does any of this apply?" list and leaving it unticked. */
  listLine: 0.15,
  /** Cost of the single confirmation at the foot of that list. */
  listConfirm: 0.3,
  /** Cost of an answer asked by a step that needs it anyway. */
  contextual: 0.1,
  /**
   * Simplicity of understanding. A fact that belongs with a figure is asked
   * where that figure is: the figure supplies the context, so the jargon
   * penalty is halved there; asked anywhere else it is a non-sequitur and
   * pays this penalty, which also prices the false refusal of an owner who
   * answers before reaching the section the question is about.
   */
  displacement: 0.5,
  contextDiscount: 0.5,
};

/** A fact belongs with a figure when one reveals it; that figure's section is its topic. */
export function hasTopic(fact: ScopeFact): boolean {
  return fact.revealedBy !== undefined;
}

export function askCost(fact: ScopeFact, inTopic: boolean, p = PARAMETERS): number {
  const jargon = fact.jargon * p.jargonPenalty * (inTopic ? p.contextDiscount : 1);
  return p.prompt + jargon + (hasTopic(fact) && !inTopic ? p.displacement : 0);
}

export function placementCost(fact: ScopeFact, placement: Placement, p = PARAMETERS): number {
  switch (placement.kind) {
    case "derive":
      if (placement.from.source === "figures") return 0;
      if (placement.from.source === "context") return p.contextual;
      return p.registerUnavailable * askCost(fact, false, p);
    case "conditional":
      return (fact.revealedBy?.share ?? 1) * askCost(fact, true, p);
    case "list":
    case "optional":
      return p.listLine + fact.jargon * p.jargonPenalty * 0.5 + (hasTopic(fact) ? p.displacement : 0);
    case "upfront":
      return askCost(fact, false, p);
  }
}

export function candidates(fact: ScopeFact): Placement[] {
  const options: Placement[] = [];
  if (fact.derivable) options.push({ kind: "derive", from: fact.derivable });
  if (fact.revealedBy) options.push({ kind: "conditional", on: fact.revealedBy.figures });
  // A list line only ever says "no": a fact whose "yes" continues (a path,
  // not a refusal) cannot be a line on a "CTY can't prepare…" list.
  if (fact.refuses.length > 0) options.push({ kind: "list", line: fact.situation });
  else options.push({ kind: "optional" });
  options.push({ kind: "upfront" });
  return options;
}

export interface Placed {
  fact: ScopeFact;
  chosen: Placement;
  costs: { placement: Placement; cost: number }[];
}

/** Minimise total cost; list lines shared by a situation are paid once. */
export function place(facts: readonly ScopeFact[], p = PARAMETERS): Placed[] {
  const linesPaid = new Set<string>();
  return facts.map((fact) => {
    const costs = candidates(fact).map((placement) => ({
      placement,
      cost: placement.kind === "list" && linesPaid.has(fact.situation) ? 0 : placementCost(fact, placement, p),
    }));
    const chosen = costs.reduce((best, item) => (item.cost < best.cost ? item : best)).placement;
    if (chosen.kind === "list") linesPaid.add(fact.situation);
    return { fact, chosen, costs };
  });
}

export interface Ledger {
  placed: Placed[];
  /** Mandatory prompts the baseline in-scope owner answers before the first figure. */
  promptsBeforeFirstFigure: number;
  listLines: string[];
  totalCost: number;
}

export function ledger(facts: readonly ScopeFact[], p = PARAMETERS): Ledger {
  const placed = place(facts, p);
  const listLines = [...new Set(placed.filter((x) => x.chosen.kind === "list").map((x) => x.fact.situation))];
  const upfront = placed.filter((x) => x.chosen.kind === "upfront").length;
  const total = placed.reduce((sum, x) => sum + x.costs.find((c) => c.placement === x.chosen)!.cost, 0)
    + (listLines.length > 0 ? p.listConfirm : 0);
  return {
    placed,
    promptsBeforeFirstFigure: upfront + (listLines.length > 0 ? 1 : 0),
    listLines,
    totalCost: total,
  };
}

// ---------------------------------------------------------------------------
// The facts, as of schema 11. Judgments are the author's; argue with the data.
// ---------------------------------------------------------------------------

const register = (field: string): Derivation => ({ source: "register", field });
const ADDITIONS = "capitalAllowances.additionsQualifyingForAIA";
const CARS = ["capitalAllowances.zeroEmissionCarAdditions", "capitalAllowances.carAdditionsToMainPool", "capitalAllowances.carAdditionsToSpecialPool"];
const PROPERTY = ["property.grossReceipts", "property.expenses"];

export const SCOPE_FACTS: readonly ScopeFact[] = [
  { id: "entity", refuses: ["scope.entity.*"], derivable: register("type"), jargon: 1, prevalence: 0.01, situation: "It is not an ordinary private limited company" },
  { id: "legalForm", refuses: [], derivable: register("type"), jargon: 1, prevalence: 0.1, situation: "It is limited by guarantee" },
  { id: "cic", refuses: [], derivable: register("subtype"), jargon: 0, prevalence: 0.02, situation: "It is a community interest company" },
  { id: "charity", refuses: ["scope.status.charity"], jargon: 0, prevalence: 0.01, situation: "It is a registered charity" },
  // A path, not a refusal (D24): an exempt CASC files its CT600E.
  { id: "casc", refuses: [], jargon: 1, prevalence: 0.002, situation: "It is a Community Amateur Sports Club" },
  // CTY prepares a UK-resident company's return (D16). Owners cannot decide
  // treaty residence, so the line names the case they would know of.
  { id: "nonUkResident", refuses: ["scope.residence.non-uk"], jargon: 1, prevalence: 0.001, situation: "It has been told it is tax-resident outside the UK" },
  // Bodies with their own Corporation Tax rules (housing associations, trade
  // unions, friendly societies, political parties…) are almost all refused by
  // entity type first; the rest file CT600E and have been told so. They share
  // the extra-pages line rather than naming a set no owner can place.
  { id: "otherSpecialTax", refuses: ["scope.status.other-special-tax"], jargon: 2, prevalence: 0.001, situation: "HMRC or an accountant has said the return needs supplementary pages" },
  { id: "mutualIncome", refuses: ["scope.tax.mutual-trading"], jargon: 1, prevalence: 0.005, situation: "It is a members' club living on its members' subscriptions, bar or catering" },
  { id: "audited", refuses: ["scope.accounts.audited"], jargon: 0, prevalence: 0.005, situation: "Its accounts are audited" },
  { id: "group", refuses: ["scope.group"], jargon: 0, prevalence: 0.02, situation: "It is a parent or subsidiary of another company" },
  // A path, not a refusal (D15): the dormant company files a nil return. Its
  // subject is the absence of every figure, so it is asked only then.
  { id: "dormant", refuses: [], revealedBy: { figures: DORMANT_FIGURE_PATHS, share: 0.03, absent: true }, jargon: 0, prevalence: 0.03, situation: "It was dormant — it did not trade" },
  { id: "frs102", refuses: ["scope.accounts.frs-102"], jargon: 1, prevalence: 0.03, situation: "An accountant prepares fuller (FRS 102) accounts for it" },
  { id: "propertyOnly", refuses: ["scope.property.sole-activity"], derivable: { source: "figures", refusal: "scope.property.sole-activity" }, jargon: 0, prevalence: 0.05, situation: "Its only business is letting property" },
  { id: "financialCompany", refuses: ["scope.activity.financial-or-specialist"], jargon: 1, prevalence: 0.005, situation: "It is an investment, insurance or financial company, or manages a building for its owners" },
  { id: "multipleTrades", refuses: ["scope.activity.multiple-uk-trades"], jargon: 0, prevalence: 0.01, situation: "It runs two separate businesses, each with its own books" },
  { id: "amended", refuses: ["scope.return.amended"], derivable: { source: "context", step: 5 }, jargon: 0, prevalence: 0.02, situation: "This replaces a return already filed for the period" },
  { id: "gains", refuses: ["scope.tax.chargeable-gains"], jargon: 1, prevalence: 0.01, situation: "It sold property, shares or an investment for more than it paid" },
  { id: "rAndD", refuses: ["scope.tax.r-and-d"], jargon: 0, prevalence: 0.01, situation: "It is claiming Research & Development tax relief" },
  { id: "extraPages", refuses: ["scope.tax.other-supplementary-pages"], jargon: 1, prevalence: 0.002, situation: "HMRC or an accountant has said the return needs supplementary pages" },
  // A car over 50g/km is a figure, not a fact (D6, amended 2026-12-07): it
  // goes to the special rate pool, with that pool's brought-forward value
  // and disposal proceeds asked beside it.
  { id: "carDisposal", refuses: ["scope.tax.car-disposal-balancing-treatment"], revealedBy: { figures: [...CARS, "capitalAllowances.disposalProceeds", "capitalAllowances.specialPoolDisposalProceeds"], share: 0.15 }, jargon: 2, prevalence: 0.002, situation: "It sold a car" },
  { id: "specialRatePool", refuses: ["scope.tax.special-rate-pool"], revealedBy: { figures: [ADDITIONS, "capitalAllowances.mainPoolBroughtForward", "capitalAllowances.specialPoolBroughtForward", "balanceSheet.current.fixedAssets"], share: 0.5 }, jargon: 2, prevalence: 0.01, situation: "Its equipment includes things built into a building" },
  { id: "propertyOverseas", refuses: ["scope.property.overseas"], revealedBy: { figures: PROPERTY, share: 0.1 }, jargon: 0, prevalence: 0.002, situation: "Any of the property is outside the UK" },
  { id: "propertyFhl", refuses: ["scope.property.furnished-holiday-letting"], revealedBy: { figures: PROPERTY, share: 0.1 }, jargon: 2, prevalence: 0.002, situation: "A furnished holiday letting" },
  { id: "propertyBorrowing", refuses: ["scope.property.borrowing-interest"], revealedBy: { figures: PROPERTY, share: 0.1 }, jargon: 1, prevalence: 0.01, situation: "Interest on borrowing for the property" },
  { id: "part3", refuses: ["scope.tax.ct600a-part-3"], revealedBy: { figures: ["participatorLoans"], share: 0.1 }, jargon: 2, prevalence: 0.005, situation: "A Part 3 claim for a loan repaid since an earlier return" },
  // D23: s455 at 35.75% on a loan made from 6 April 2026; CTY charges 33.75%.
  // The cases that make some of a CASC's income taxable (design/casc.md milestone 2), asked inside its CT600E figures.
  { id: "cascNonMemberTrading", refuses: ["scope.tax.casc-trading-limit"], revealedBy: { figures: ["casc"], share: 0.002 }, jargon: 1, prevalence: 0.0002, situation: "Its sales to non-members passed £50,000" },
  { id: "cascNonQualifyingSpending", refuses: ["scope.tax.casc-non-qualifying-expenditure"], revealedBy: { figures: ["casc"], share: 0.002 }, jargon: 1, prevalence: 0.0001, situation: "Some of its money was spent on something other than the club" },
  { id: "cascGainsNotApplied", refuses: ["scope.tax.casc-gains"], revealedBy: { figures: ["casc"], share: 0.002 }, jargon: 1, prevalence: 0.0001, situation: "It sold land, buildings or investments and the money wasn't kept for the club" },
  { id: "cascPropertyLimit", refuses: ["scope.tax.casc-property-limit"], derivable: { source: "figures", refusal: "scope.tax.casc-property-limit" }, jargon: 0, prevalence: 0.0001, situation: "Its property income passed £30,000" },
  { id: "loanFromApril2026", refuses: ["scope.tax.s455-rate-2026"], revealedBy: { figures: ["participatorLoans"], share: 0.3 }, jargon: 0, prevalence: 0.01, situation: "A loan still owed was made on or after 6 April 2026" },
];

// ---------------------------------------------------------------------------
// Holding the contracts to the model.
// ---------------------------------------------------------------------------

/**
 * The control that settles each fact; a fact derived from figures has none.
 * Several facts share one control: CTY signposts the situations and stores a
 * single confirmation that none applies (D14).
 */
export const FACT_QUESTIONS: Readonly<Record<string, readonly string[]>> = {
  entity: ["eligibility.legalEntity"],
  legalForm: ["company.legalForm"],
  cic: ["company.status"],
  charity: ["eligibility.confirmedNoSituations"],
  casc: ["company.casc"],
  cascNonMemberTrading: ["casc.confirmedAllExempt"],
  cascNonQualifyingSpending: ["casc.confirmedAllExempt"],
  cascGainsNotApplied: ["casc.confirmedAllExempt"],
  cascPropertyLimit: [],
  nonUkResident: ["eligibility.confirmedNoSituations"],
  otherSpecialTax: ["eligibility.confirmedNoSituations"],
  mutualIncome: ["eligibility.confirmedNoSituations"],
  audited: ["eligibility.confirmedNoSituations"],
  group: ["eligibility.confirmedNoSituations"],
  dormant: ["company.dormant"],
  frs102: ["eligibility.confirmedNoSituations"],
  propertyOnly: [],
  financialCompany: ["eligibility.confirmedNoSituations"],
  multipleTrades: ["eligibility.confirmedNoSituations"],
  amended: ["eligibility.returnType"],
  gains: ["eligibility.confirmedNoSituations"],
  rAndD: ["eligibility.confirmedNoSituations"],
  extraPages: ["eligibility.confirmedNoSituations"],
  carDisposal: ["taxPath.confirmedNoExclusions"],
  specialRatePool: ["taxPath.confirmedNoExclusions"],
  propertyOverseas: ["property.confirmedIncidental"],
  propertyFhl: ["property.confirmedIncidental"],
  propertyBorrowing: ["property.confirmedIncidental"],
  part3: ["participatorLoans.confirmedNoPart3Claim"],
  loanFromApril2026: ["participatorLoans.confirmedNoPart3Claim"],
};

const IDENTITY_SOURCE = "eligibility.identity.source";
const LIST_CONFIRMATION = "eligibility.confirmedNoSituations";

/**
 * Each question sits where the model places its fact: a register-derived fact
 * is asked only while the register has not answered; a figure-revealed fact
 * only while one of exactly those figures is non-zero; a list fact as a line
 * that opens with the list's own answer; a context fact on the step named.
 */
export function placementViolations(contracts: readonly QuestionContract[], result: Ledger): string[] {
  const violations: string[] = [];
  const byKey = new Map(contracts.map((c) => [c.key, c]));
  const claimed = new Set<string>();
  for (const { fact, chosen } of result.placed) {
    const keys = FACT_QUESTIONS[fact.id];
    if (keys === undefined) {
      violations.push(`${fact.id}: no question is mapped to this fact`);
      continue;
    }
    if (chosen.kind === "derive" && chosen.from.source === "figures" && keys.length > 0) {
      violations.push(`${fact.id}: derived from the figures, yet a question asks it`);
    }
    if (!(chosen.kind === "derive" && chosen.from.source === "figures") && keys.length === 0) {
      violations.push(`${fact.id}: placed as ${chosen.kind}, but no question settles it`);
    }
    for (const key of keys) {
      claimed.add(key);
      const contract = byKey.get(key);
      if (!contract) {
        violations.push(`${fact.id}: question ${key} has no contract`);
        continue;
      }
      const paths = new Set(predicatePaths(contract.shownWhen));
      switch (chosen.kind) {
        case "derive":
          if (chosen.from.source === "register" && !paths.has(IDENTITY_SOURCE)) {
            violations.push(`${key}: register-derived, so it must be shown only while ${IDENTITY_SOURCE} is not "register"`);
          }
          if (chosen.from.source === "context" && contract.step !== chosen.from.step) {
            violations.push(`${key}: belongs on step ${chosen.from.step}, contract says ${contract.step}`);
          }
          break;
        case "conditional": {
          // The confirmation covering this fact must be revealed by every figure that reveals the fact.
          const missing = chosen.on.filter((figure) => !paths.has(figure));
          if (missing.length > 0) violations.push(`${key}: model says beside [${chosen.on.join("|")}], but it is not shown on [${missing.join("|")}]`);
          break;
        }
        case "list":
          // The list is one confirmation on step 0, gated only by the entity it belongs to.
          if (key !== LIST_CONFIRMATION) violations.push(`${key}: a list fact is settled by ${LIST_CONFIRMATION}`);
          if (![...paths].every((p) => p === "eligibility.legalEntity")) violations.push(`${key}: the list confirmation is gated only by the entity`);
          if (contract.control !== "checkbox" || contract.step !== 0) violations.push(`${key}: the list confirmation is a step-0 checkbox`);
          break;
        case "optional":
          // Passed over unticked by everyone it does not apply to: an optional step-0 box, gated only by the entity.
          if (contract.control !== "checkbox" || contract.step !== 0 || contract.required !== false) {
            violations.push(`${key}: an optional question is an unrequired step-0 checkbox`);
          }
          if (![...paths].every((p) => p === "eligibility.legalEntity")) violations.push(`${key}: an optional question is gated only by the entity`);
          break;
        case "upfront":
          if (contract.step !== 0 || contract.required !== true) violations.push(`${key}: an up-front question is a required step-0 question`);
          break;
      }
    }
  }
  for (const contract of contracts) {
    if (/confirmed|returnType/.test(contract.key) && !claimed.has(contract.key)) {
      violations.push(`${contract.key}: a confirmation with no fact in the model`);
    }
  }
  return violations;
}
