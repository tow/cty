import type { ReturnInput } from "../model/types.ts";
import {
  writePath,
  type AnswerContract,
  type Effect,
  type Predicate,
  type QuestionContract,
  type QuestionCopy,
} from "./questionChecks.ts";
import { clearTaxOnlyFigures, CASC_TAX_ONLY_PATHS, emptyCasc } from "../engine/casc.ts";
import {
  CASC_EXCLUSIONS,
  CASC_SIGNPOST,
  EQUIPMENT_CONFIRMATION,
  LOAN_EXCLUSIONS,
  LOAN_SIGNPOST,
  PRIOR_YEAR_LABEL,
  OTHER_SOFTWARE,
  PROPERTY_EXCLUSIONS,
  RETURN_CONFIRMATION,
  situationExclusionsFor,
  type Exclusion,
} from "../engine/exclusions.ts";
import { supportedReturnInput } from "./return.ts";

/**
 * The reviewed product oracle for every question on the return-input steps
 * (testing.md). One contract per question: where it applies, whether it is
 * required, and what each answer must do. Changing a question, an answer, an
 * applicability rule or a refusal code means changing its contract in the
 * same commit — the question-contract tests fail otherwise. Where each
 * question sits is the cost model's output (questionPlacement.ts, D14); a
 * test holds the two together.
 */

const always: Predicate = { always: true };
const privateCompany: Predicate = { eq: ["eligibility.legalEntity", "uk-private-company"] };
/**
 * The identity facts are asked only once the register has been asked and
 * could not answer, or the user has already answered them (D14). Before a
 * number is entered nothing is asked: the register will answer.
 */
const notRegister: Predicate = {
  or: [{ eq: ["eligibility.identity.source", "unavailable"] }, { eq: ["eligibility.identity.source", "answered"] }],
};
const notLong: Predicate = { not: { longPeriod: true } };
/** An exempt CASC (D24): its tax-only questions are off screen and inert. */
const cascReturn: Predicate = { and: [privateCompany, { eq: ["company.casc", true] }] };
const notCasc: Predicate = { not: cascReturn };
/**
 * A refused legal form (a PLC, a partnership) is not asked where a repayment
 * goes for a return CTY will not prepare (D14): off screen and inert.
 */
const entityNotRefused: Predicate = { or: [privateCompany, { not: { present: "eligibility.legalEntity" } }] };
/**
 * While any refusal stands, Review asks nothing about filing the return
 * (D14): not that it is the first for the period, not where a repayment goes.
 */
const notRefused: Predicate = { not: { refused: true } };
const repaymentAsked: Predicate = { and: [notCasc, entityNotRefused, notRefused] };
const loansInThisReturn: Predicate = { and: [{ present: "participatorLoans" }, notLong, notCasc] };

function stored(key: string, ui: string | boolean, value: unknown, effects: Effect[], extra: Partial<AnswerContract> = {}): AnswerContract {
  return { ui, stored: { value }, write: (input) => writePath(input, key, value), effects, ...extra };
}

/**
 * A confirmation (D14): CTY names the situations it cannot prepare a return
 * for; the one stored answer is that none applies. Ticked stores `true`;
 * unticked leaves it unanswered, which the validator refuses.
 */
function confirmation(key: string, step: number, copy: QuestionCopy, shownWhen: Predicate, policy: string[], reveals: string[] = []): QuestionContract {
  return {
    key,
    step,
    control: "checkbox",
    copy,
    shownWhen,
    required: true,
    answers: [
      stored(key, false, undefined, ["unanswered"]),
      stored(key, true, true, ["accepted", ...(reveals.length > 0 ? [{ reveals } as Effect] : [])]),
    ],
    policy,
  };
}

/** A section toggle: ticking it stores the section and opens it on screen. */
function sectionToggle(
  key: string,
  step: number,
  copy: QuestionCopy,
  shownWhen: Predicate,
  open: (input: ReturnInput) => void,
  close: (input: ReturnInput) => void,
  effects: Effect[],
  policy: string[],
  sectionShownWhen?: Predicate,
): QuestionContract {
  return {
    key,
    step,
    control: "checkbox",
    copy,
    shownWhen,
    ...(sectionShownWhen === undefined ? {} : { sectionShownWhen }),
    required: false,
    answers: [
      { ui: false, stored: { present: false }, write: close, effects: ["accepted"] },
      { ui: true, stored: { present: true }, write: open, effects: ["opens", ...effects] },
    ],
    policy,
  };
}

/** Answering an identity question makes the facts user-sourced. */
/** A signpost: its lead line, then each excluded situation. */
function signpost(lead: string, exclusions: readonly Exclusion[]): string[] {
  return [lead, ...exclusions.map((e) => e.text)];
}

function answeredIdentity(input: ReturnInput): void {
  (input.eligibility ??= {}).identity = { source: "answered" };
}

/** An unanswered identity fact means the register could not supply it either. */
function clearIdentity(input: ReturnInput): void {
  (input.eligibility ??= {}).identity = { source: "unavailable" };
}

const ENTITY_REFUSALS = [
  "public-limited-company", "unlimited-company", "overseas-company", "registered-society",
  "partnership", "llp", "sole-trader", "unincorporated-organisation", "other",
] as const;

function previousDay(iso: string): string {
  const time = Date.parse(`${iso}T00:00:00Z`);
  return Number.isFinite(time) ? new Date(time - 86_400_000).toISOString().slice(0, 10) : "";
}

export const QUESTION_CONTRACTS: readonly QuestionContract[] = [
  // ---- Step 0: identity, asked only when the register could not answer (D14) ----
  {
    key: "eligibility.legalEntity",
    step: 0,
    control: "checkbox",
    copy: {
      label: "This is a private limited company",
      help: [`CTY prepares returns for private limited companies (Ltd) only, not a PLC, LLP, partnership, sole trader, registered society or unincorporated body. ${OTHER_SOFTWARE}`],
    },
    shownWhen: notRegister,
    required: true,
    clear: (input) => {
      delete input.eligibility?.legalEntity;
      clearIdentity(input);
    },
    answers: [
      { ui: false, stored: { value: undefined }, write: (input) => { delete input.eligibility?.legalEntity; }, uiAlso: answeredIdentity, effects: ["unanswered"] },
      stored("eligibility.legalEntity", true, "uk-private-company", [
        "accepted",
        { reveals: ["company.legalForm", "company.status", "eligibility.confirmedNoSituations"] },
      ], { uiAlso: answeredIdentity }),
    ],
    // Every other entity is refused from the register's type string; the
    // fallback asks only for the one CTY serves.
    notOffered: { values: ENTITY_REFUSALS, reason: "register-derived refusals (identityFromProfile)" },
    // Register-sourced facts that disagree with the stored type string are
    // refused against this field (input.identity-contradicts-register), but
    // only where the question is off screen; the grid's
    // "register-contradicted" context carries it through the rules.
    policy: ["D11", "D14"],
  },
  {
    key: "company.legalForm",
    step: 0,
    control: "select",
    copy: {
      label: "Is it limited by shares or by guarantee?",
      options: {
        shares: "Limited by shares — the usual kind",
        guarantee: "Limited by guarantee — no shareholders, usually a club or community body",
      },
    },
    shownWhen: { and: [notRegister, privateCompany] },
    required: true,
    clear: (input) => {
      delete input.company.legalForm;
      delete input.company.guaranteeAmountPerMember;
      clearIdentity(input);
    },
    answers: [
      {
        ui: "shares",
        stored: { value: "shares" },
        write: (input) => {
          input.company.legalForm = "shares";
          delete input.company.guaranteeAmountPerMember;
        },
        uiAlso: answeredIdentity,
        effects: ["accepted", "output"],
      },
      {
        ui: "guarantee",
        stored: { value: "guarantee" },
        write: (input) => { input.company.legalForm = "guarantee"; },
        uiAlso: (input) => {
          answeredIdentity(input);
          input.company.guaranteeAmountPerMember ??= 0;
          for (const column of [input.balanceSheet.current, input.balanceSheet.prior]) {
            if (!column) continue;
            column.calledUpShareCapital = 0;
            column.calledUpShareCapitalNotPaid = 0;
          }
        },
        effects: ["accepted", "output"],
      },
    ],
    policy: ["D9", "D14"],
  },
  {
    key: "company.status",
    step: 0,
    control: "select",
    copy: { label: "Is it a community interest company (CIC)?", options: { no: "No", yes: "Yes" } },
    shownWhen: { and: [notRegister, privateCompany] },
    required: true,
    clear: (input) => {
      delete input.company.status;
      delete input.company.cic;
      clearIdentity(input);
    },
    answers: [
      {
        ui: "no",
        stored: { value: "ordinary" },
        write: (input) => {
          input.company.status = "ordinary";
          delete input.company.cic;
        },
        uiAlso: answeredIdentity,
        effects: ["accepted", "output"],
      },
      {
        ui: "yes",
        stored: { value: "cic" },
        write: (input) => {
          input.company.status = "cic";
          input.company.cic ??= {};
        },
        uiAlso: answeredIdentity,
        effects: ["accepted", "output"],
      },
    ],
    policy: ["D10", "D14"],
  },

  // ---- Step 0: the one scope screen (D14) ----
  confirmation("eligibility.confirmedNoSituations", 0, {
    label: "The company is none of these",
    help: [
      // The micro-entity line names the limits for the period's start
      // (D35 as amended 2026-12-12): the contracted words are those for
      // the return the copy is read on; with no start known, both sets.
      ...signpost("CTY can't prepare the return for a company that:", situationExclusionsFor(supportedReturnInput().company.periodStart)),
      OTHER_SOFTWARE,
    ],
  }, privateCompany, ["D14"]),

  // ---- Step 0: the exempt CASC (D24) ----
  // Ticked, the club's CT600E replaces the tax figures: the UI takes out
  // what only a taxed company has, and a saved return still holding such a
  // figure is refused beside the tick.
  {
    key: "company.casc",
    step: 0,
    control: "checkbox",
    copy: { label: "It's a Community Amateur Sports Club (CASC) registered with HMRC" },
    shownWhen: privateCompany,
    required: false,
    clear: (input) => {
      delete input.company.casc;
      delete input.casc;
    },
    answers: [
      {
        ui: false,
        stored: { value: undefined },
        write: (input) => {
          delete input.company.casc;
          delete input.casc;
        },
        effects: ["accepted"],
      },
      {
        ui: true,
        stored: { value: true },
        write: (input) => {
          input.company.casc = true;
          input.casc ??= emptyCasc();
        },
        uiAlso: clearTaxOnlyFigures,
        effects: [
          { reveals: ["casc.confirmedAllExempt"] },
          { when: { eq: ["company.status", "cic"] }, then: [{ refuses: "scope.status.casc-cic" }] },
          { when: { longPeriod: true }, then: [{ refuses: "scope.period.casc-long" }] },
          { when: { or: CASC_TAX_ONLY_PATHS.map((path) => ({ nonzero: path })) }, then: [{ refuses: "input.casc-with-tax-figures" }] },
        ],
      },
    ],
    policy: ["D24"],
  },

  // ---- Step 2: the CASC exclusions, inside the CT600E figures (D14, D24) ----
  confirmation("casc.confirmedAllExempt", 2, {
    label: "None of these apply",
    help: signpost(CASC_SIGNPOST, CASC_EXCLUSIONS),
  }, { and: [cascReturn, { present: "casc" }] }, ["D14", "D24"]),

  // ---- Step 2: the property exclusions, beside the property figures (D5, D14) ----
  confirmation("property.confirmedIncidental", 2, {
    label: "None of these apply",
    help: signpost("CTY can't prepare the return if any of these apply to the property income:", PROPERTY_EXCLUSIONS),
  }, { and: [notCasc, { or: [{ nonzero: "property.grossReceipts" }, { nonzero: "property.expenses" }] }] }, ["D5", "D14"]),

  // ---- Step 3: the car exclusion, beside the figures that reveal it (D6, D14) ----
  // Things built into a building left this list on 2026-12-07: they are a
  // figure within the equipment (D6), so equipment alone reveals nothing.
  // Nor does a car bought (D6 amended 2026-12-09): only money received for
  // something sold or scrapped.
  confirmation("taxPath.confirmedNoExclusions", 3, {
    label: EQUIPMENT_CONFIRMATION,
  }, {
    and: [notCasc, {
      or: [
        { nonzero: "capitalAllowances.disposalProceeds" },
        { nonzero: "capitalAllowances.specialPoolDisposalProceeds" },
      ],
    }],
  }, ["D6", "D14"]),

  // ---- Step 3: losses (D3) ----
  {
    key: "losses.claimAgainstSamePeriod",
    step: 3,
    control: "checkbox",
    copy: {
      label: "Set it against this period's other income, such as bank interest",
      help: ["Unclaimed, it carries forward automatically against future profits. You can instead use it now:"],
    },
    // Offered when there is non-trading profit for the loss to use; an
    // existing claim (or a carry-back, which makes it) stays on screen.
    shownWhen: {
      and: [notCasc, {
        or: [
          { and: [{ tradingLoss: true }, { nonTradingProfits: true }] },
          { eq: ["losses.claimAgainstSamePeriod", true] },
          { present: "losses.carryBack" },
        ],
      }],
    },
    required: false,
    answers: [
      {
        ui: false,
        stored: { value: false },
        // The Act requires the same-period claim before any carry-back.
        write: (input) => {
          input.losses.claimAgainstSamePeriod = false;
          delete input.losses.carryBack;
        },
        effects: ["accepted"],
      },
      // The claim moves box 275 only where there are other profits to set the loss against.
      stored("losses.claimAgainstSamePeriod", true, true, [{ when: { nonTradingProfits: true }, then: ["output"] }]),
    ],
    policy: ["D3"],
  },
  sectionToggle(
    "losses.carryBack",
    3,
    { label: "Carry what's left back against last year's profits (a repayment)" },
    // An existing claim stays on screen, including in a long period where it is refused.
    {
      and: [
        notCasc,
        { or: [{ tradingLoss: true }, { eq: ["losses.claimAgainstSamePeriod", true] }, { present: "losses.carryBack" }] },
        { or: [notLong, { present: "losses.carryBack" }] },
      ],
    },
    (input) => {
      input.losses.claimAgainstSamePeriod = true;
      input.losses.carryBack ??= {
        priorPeriodStart: "",
        priorPeriodEnd: previousDay(input.company.periodStart),
        priorTaxableProfits: 0,
      };
    },
    (input) => { delete input.losses.carryBack; },
    [{ when: { longPeriod: true }, then: [{ refuses: "scope.long-period.carry-back" }] }],
    ["D3"],
    notCasc,
  ),
  // ---- Step 5: where HMRC pays a repayment, beside the tax (D14 amended 2026-12-08) ----
  // Open under a carry-back or once details are given; otherwise folded for
  // the owner who paid HMRC more than the return shows.
  sectionToggle(
    "repayment",
    5,
    { label: "Pay any repayment into the company's bank account" },
    repaymentAsked,
    (input) => { input.repayment ??= { bankName: "", sortCode: "", accountNumber: "", accountName: "" }; },
    (input) => { delete input.repayment; },
    [],
    ["D3", "D14"],
    repaymentAsked,
  ),

  // ---- Step 3: loans to participators, CT600A (D3) ----
  sectionToggle(
    "participatorLoans",
    3,
    {
      label: "A shareholder, or a relative or business partner of one, owed the company money at the end of the period",
      // What decides the tick is read before it (D31); trustees, lenders and
      // the small loan to a working shareholder are Help's gotchas (D34).
      help: [
        "Including an overdrawn director's loan account, if the director owns shares.",
      ],
    },
    notCasc,
    (input) => { input.participatorLoans ??= { loans: [], repayments: [] }; },
    (input) => { delete input.participatorLoans; },
    [
      { when: notLong, then: [{ reveals: ["participatorLoans.confirmedNoPart3Claim", "participatorLoans.repaidBeforePeriodEnd"] }] },
      { when: { longPeriod: true }, then: [{ refuses: "scope.long-period.ct600a" }] },
    ],
    ["D3", "D31", "D34"],
    notCasc,
  ),
  confirmation("participatorLoans.confirmedNoPart3Claim", 3, {
    label: "None of these apply",
    help: [...signpost(LOAN_SIGNPOST, LOAN_EXCLUSIONS)],
  }, loansInThisReturn, ["D3", "D14", "D23", "D31", "D34"]),
  {
    key: "participatorLoans.repaidBeforePeriodEnd",
    step: 3,
    control: "checkbox",
    copy: { label: "Some loans made during the period were repaid, released or written off before the period ended" },
    shownWhen: loansInThisReturn,
    required: false,
    answers: [
      stored("participatorLoans.repaidBeforePeriodEnd", false, false, ["accepted"]),
      stored("participatorLoans.repaidBeforePeriodEnd", true, true, ["output"]),
    ],
    policy: ["D3"],
  },
  {
    key: "participatorLoans.repayments[].releasedOrWrittenOff",
    step: 3,
    control: "select",
    copy: {
      label: "What happened",
      // The next sentence names the period's own last day (D14 amended 2026-12-08), so it is not a fixed string.
      help: ["Repayments, releases or write-offs made after the period end."],
      options: { repaid: "Repaid", "written-off": "Released or written off" },
    },
    shownWhen: { and: [loansInThisReturn, { present: "participatorLoans.repayments" }] },
    required: false,
    answers: [
      stored("participatorLoans.repayments[].releasedOrWrittenOff", "repaid", false, ["accepted"]),
      // A write-off dated outside the nine-month window files the same as a repayment there; the owner is told either way.
      stored("participatorLoans.repayments[].releasedOrWrittenOff", "written-off", true, [{ when: { repaymentInWindow: true }, then: ["output"] }, { warns: true }]),
    ],
    policy: ["D3"],
  },

  // ---- Step 3: tax avoidance schemes, CT600J (D8) ----
  sectionToggle(
    "avoidanceSchemes",
    3,
    {
      label: "The company has an SRN or PRN to report",
      help: [
        "Have you been given a scheme reference number to put on the return?",
        "An eight-digit Scheme Reference Number (SRN) or Promoter Reference Number (PRN), sent by HMRC or a scheme's promoter for a tax avoidance arrangement.",
      ],
    },
    notCasc,
    (input) => { input.avoidanceSchemes ??= [{ referenceNumber: "", accountingPeriodEnd: "" }]; },
    (input) => { delete input.avoidanceSchemes; },
    [{ when: { longPeriod: true }, then: [{ refuses: "scope.long-period.ct600j" }] }],
    ["D8", "D14"],
    notCasc,
  ),

  // ---- Step 4: residential property and ATED (D7) ----
  {
    key: "balanceSheet.ownsResidentialProperty",
    step: 4,
    control: "checkbox",
    copy: { label: "The company owns residential property (a house or flat), whether or not it is let" },
    shownWhen: always,
    required: false,
    answers: [
      stored("balanceSheet.ownsResidentialProperty", false, false, ["accepted"]),
      stored("balanceSheet.ownsResidentialProperty", true, true, [{ warns: true }]),
    ],
    policy: ["D7"],
  },

  // ---- Step 4: prior-year column — a fact the register settles; asked only when it could not (D14) ----
  // Shown again, refused, while the stored column disagrees with the
  // register, so it can be changed; the form drops an untyped column itself.
  {
    key: "balanceSheet.prior",
    step: 4,
    control: "checkbox",
    copy: { label: PRIOR_YEAR_LABEL },
    shownWhen: {
      or: [
        { not: { or: [{ registerPriorYear: "required" }, { registerPriorYear: "none" }] } },
        { and: [{ registerPriorYear: "required" }, { not: { present: "balanceSheet.prior" } }] },
        { and: [{ registerPriorYear: "none" }, { present: "balanceSheet.prior" }] },
      ],
    },
    required: false,
    // Unknown whether there is a prior year is unknown provenance too.
    clear: (input) => {
      delete input.balanceSheet.prior;
      clearIdentity(input);
    },
    answers: [
      {
        ui: false,
        stored: { present: false },
        write: (input) => { delete input.balanceSheet.prior; },
        effects: [
          { when: { registerPriorYear: "required" }, then: [{ refuses: "input.prior-year-contradicts-register" }] },
          { when: { not: { registerPriorYear: "required" } }, then: ["accepted"] },
        ],
      },
      {
        ui: true,
        stored: { present: true },
        write: (input) => {
          input.balanceSheet.prior ??= {
            calledUpShareCapitalNotPaid: 0,
            fixedAssets: 0, stocks: 0, debtors: 0, cashAtBankAndInHand: 0,
            creditorsDueWithinOneYear: 0, creditorsDueAfterOneYear: 0,
            calledUpShareCapital: 0, profitAndLossReserve: 0,
          };
        },
        // A dormant return attaches no accounts (D15), so the column opens
        // on screen but changes nothing filed.
        effects: [
          "opens",
          { when: { registerPriorYear: "none" }, then: [{ refuses: "input.prior-year-contradicts-register" }] },
          { when: { and: [{ not: { registerPriorYear: "none" } }, { not: { eq: ["company.dormant", true] } }] }, then: ["output"] },
        ],
      },
    ],
    policy: ["D14"],
  },

  // ---- Step 5: dormant, once nothing is entered (D15) ----
  // Two live answers: unticked files the zero return with accounts attached;
  // ticked files the return alone with HMRC's "Company dormant" reason. A
  // tick stays on screen once made; with a figure entered afterwards it is a
  // contradiction, refused beside the box, never quietly reread.
  {
    key: "company.dormant",
    step: 5,
    control: "checkbox",
    copy: { label: "The company was dormant — it did not trade and had no income of any kind in this period" },
    shownWhen: { and: [privateCompany, notCasc, { or: [{ noFigures: true }, { eq: ["company.dormant", true] }] }] },
    required: false,
    answers: [
      { ui: false, stored: { value: undefined }, write: (input) => { delete input.company.dormant; }, effects: ["accepted"] },
      stored("company.dormant", true, true, [
        { when: { noFigures: true }, then: ["accepted", "output"] },
        { when: { not: { noFigures: true } }, then: [{ refuses: "input.dormant-with-figures" }] },
      ], {
        // A new return's one employee is a default; ticking takes a dormant company's to none (D15, amended 2026-12-08).
        uiAlso: (input) => { if (input.company.averageEmployees === 1) input.company.averageEmployees = 0; },
      }),
    ],
    policy: ["D15"],
  },

  // ---- Step 5: the first return for the period, confirmed at filing (D11, D14) ----
  {
    key: "eligibility.returnType",
    step: 5,
    control: "checkbox",
    copy: { label: RETURN_CONFIRMATION },
    shownWhen: { and: [privateCompany, notRefused] },
    required: true,
    answers: [
      stored("eligibility.returnType", false, undefined, ["unanswered"]),
      stored("eligibility.returnType", true, "original", ["accepted"]),
    ],
    policy: ["D11", "D14"],
  },
];
