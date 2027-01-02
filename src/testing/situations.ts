/**
 * The situation catalogue (testing.md, kind 6): the real purchases, events
 * and circumstances a micro-company owner meets, in the owner's own words,
 * each with where an owner would naturally enter it, where it belongs and
 * what CTY must do. `src/ui/situations.test.ts` walks each one through the
 * real form — the figure goes where the labels lead — and holds the outcome
 * to `expect`.
 *
 * The situations are derived, not chosen: each `covers` the inventory items
 * it was written for (`situationInventory.ts`): a boundary the product
 * relies on, from just inside and just outside; an input on the form; or an
 * entry on HMRC's or CATO's lists of what micro-companies have. The test
 * fails while an inventory item has no situation and no note.
 *
 * Where it would naturally go is a reading of the labels as a newcomer would
 * read them, recorded in `natural.why`. A situation the form misroutes is a
 * `finding` (fix the form, then make it `holds`); one whose intended route is
 * being built on another branch is `pending` and holds once that branch lands.
 */

import { EQUIPMENT_EXCLUSIONS } from "../engine/exclusions.ts";
import { emptyCasc, clearTaxOnlyFigures } from "../engine/casc.ts";
import type { ReturnInput } from "../model/types.ts";
import { registerIdentity } from "./eligibility.ts";

export const STEP_NAMES = ["Your company", "Company details", "Income & expenses", "Allowances & losses", "Balance sheet", "Review & file"] as const;
export type StepName = (typeof STEP_NAMES)[number];

/** One thing the owner does on the form. */
export type Entry =
  /**
   * A figure typed into the first control whose label contains one of
   * `label`, in order: the owner takes the label that names their thing
   * most closely, so later entries are fallbacks for a form without the
   * earlier one.
   */
  | {
    step: StepName; label: readonly string[]; pounds: number;
    /** Added to what the box already holds, as an owner adds a cost to the year's total for its row. */ add?: true;
    /** Typed into the row's last-year column on the Balance sheet step, beside this year's box. */ prior?: true;
  }
  /** A date or other text typed into a labelled field. */
  | { step: StepName; label: readonly string[]; text: string }
  /** A tick box ticked, or with `untick` cleared. */
  | { step: StepName; tick: string; untick?: true }
  /** A choice made in a labelled select. */
  | { step: StepName; select: string; value: string }
  /** A button pressed (e.g. "Add a loan"), or a folded question opened by its summary. */
  | { step: StepName; press: string }
  /** A row field inside a repeatable row: the `index`th control labelled `row`. */
  | { step: StepName; row: string; index: number; value: string };

/** What CTY must do with the situation, as the test can observe it. */
export type Outcome =
  /** A CT600 box carries this figure (path under CompanyTaxReturn). */
  | { box: string; path: string; pounds: number }
  /** A CT600 box carries this text. */
  | { box: string; path: string; text: string }
  /** A CT600 box is not on the return, or is zero. */
  | { box: string; path: string; absent: true }
  /** The return is prepared as this many CT600s. */
  | { returns: number }
  /** The form shows this text on the given step: a question asked, a warning, a note. */
  | { step: StepName; shows: RegExp }
  /** A signposted line names the situation, so the owner stops there (a named refusal, D14). */
  | { signposted: RegExp }
  /** The validator refuses with this code (a refusal class or an unanswered question). */
  | { refusedCode: string }
  /** The validator refuses with a message matching this. */
  | { refused: RegExp }
  /**
   * The accounts carry this figure, in whole pounds, for this concept at the
   * period end, last year's end, or the period end within one year (creditors).
   */
  | { accountsFact: string; context: "end" | "prior-end" | "end-within"; pounds: number }
  /** The validator warns with a message matching this. */
  | { warns: RegExp }
  /** No warning matches this. */
  | { noWarning: RegExp }
  /** No warning sits on this field (a path such as `balanceSheet.current.debtors`). */
  | { noWarningOn: string };

export type Status =
  | { holds: true }
  /** The form misroutes it today: what the owner sees, found on the date, and its plan item. */
  | { finding: string; found: string; plan: string }
  /** The intended route is being built on `branch`; `landed` tells from the form or engine whether it has. */
  | { pending: string; onMain: string; landed: (form: { labels: string[] }) => boolean };

export interface Situation {
  id: string;
  /** The owner's own words. */
  owner: string;
  /** The inventory items this situation was written for (`situationInventory.ts`). */
  covers: readonly string[];
  /** Changes to the base return before the walk: the rest of the owner's year. */
  base?: (input: ReturnInput) => void;
  natural: { why: string; entries: readonly Entry[] };
  /**
   * The words by which the owner recognises their own case in a signposted
   * list: a line matching them is one the owner would not confirm away.
   */
  recognises?: RegExp;
  belongs: string;
  must: string;
  expect: readonly Outcome[];
  status: Status;
}

// ---------- shorthand ----------

const COMPANY = "Your company";
const DETAILS = "Company details";
const INCOME = "Income & expenses";
const ALLOWANCES = "Allowances & losses";
const BALANCE = "Balance sheet";
const REVIEW = "Review & file";

const refusal = (cls: string, side: "inside" | "outside") => `refusal:scope.${cls}/${side}`;
const excl = (listAndId: string, side: "inside" | "outside") => `exclusion:${listAndId}/${side}`;
const fact = (id: string, side?: "inside" | "outside") => `placement:${id}${side ? `/${side}` : ""}`;
const figure = (name: string, side: "inside" | "outside") => `figure:${name}/${side}`;
/** One side of a line HMRC defines (`brightLines.ts`). */
const line = (id: string, side: "inside" | "outside") => `line:${id}/${side}`;
const q = (key: string, answer: string | boolean) => `question:${key}=${String(answer)}`;

const HOLDS: Status = { holds: true };
/** Not the company's first year: last year's balance sheet, which balances, beside this year's. */
function hadPreviousYear(input: ReturnInput): void {
  const capital = input.balanceSheet.current.calledUpShareCapital;
  input.balanceSheet.prior = {
    calledUpShareCapitalNotPaid: 0, fixedAssets: 0, stocks: 0, debtors: 0, cashAtBankAndInHand: capital,
    creditorsDueWithinOneYear: 0, creditorsDueAfterOneYear: 0, calledUpShareCapital: capital, profitAndLossReserve: 0,
  };
}
/** The register's last accounts, made up to the day before this period, described as `type` in its filing history (D35). */
function filedLastYear(input: ReturnInput, type: string): void {
  const identity = input.eligibility!.identity!;
  identity.registerIncorporated = "2015-01-01";
  identity.registerLastAccountsMadeUpTo = new Date(Date.parse(`${input.company.periodStart}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  identity.registerLastAccountsType = type;
}
/** The built-in figure under "Equipment bought this period" (D6 as amended): its allowances go to box 695. */
const BUILT_IN = "Of that, things built into a building";

const box = {
  aia: { box: "690", path: "AllowancesAndCharges/AIACapitalAllowancesInc" },
  specialRatePool: { box: "695", path: "AllowancesAndCharges/MachineryAndPlantSpecialRatePool/CapitalAllowances" },
  mainPoolCharge: { box: "710", path: "AllowancesAndCharges/MachineryAndPlantMainPool/BalancingCharges" },
  mainPool: { box: "705", path: "AllowancesAndCharges/MachineryAndPlantMainPool/CapitalAllowances" },
  zeroEmissionCars: { box: "726", path: "AllowancesAndCharges/ZeroEmissionsCars/CapitalAllowances" },
  turnover: { box: "145", path: "Turnover/Total" },
  tradingProfits: { box: "155", path: "CompanyTaxCalculation/Income/Trading/Profits" },
  lossesBroughtForward: { box: "160", path: "CompanyTaxCalculation/Income/Trading/LossesBroughtForward" },
  interest: { box: "170", path: "CompanyTaxCalculation/Income/NonTradingLoanProfitsAndGains" },
  property: { box: "190", path: "CompanyTaxCalculation/Income/PropertyBusinessIncome" },
  lossesThisPeriod: { box: "275", path: "CompanyTaxCalculation/DeductionsAndReliefs/TradingLosses" },
  donations: { box: "305", path: "CompanyTaxCalculation/ChargesAndReliefs/QualifyingDonations" },
  chargeable: { box: "315", path: "CompanyTaxCalculation/ChargeableProfits" },
  associated: { box: "326", path: "CompanyTaxCalculation/CorporationTaxChargeable/AssociatedCompanies/ThisPeriod" },
  netTax: { box: "440", path: "CompanyTaxCalculation/NetCorporationTaxChargeable" },
  loansToParticipators: { box: "480", path: "CalculationOfTaxOutstandingOrOverpaid/LoansToParticipators" },
  earlierPeriod: { box: "45", path: "ReturnInfoSummary/EarlierPeriod" },
  avoidance: { box: "65", path: "ReturnInfoSummary/RegisteredAvoidanceScheme" },
  ct600a: { box: "95", path: "ReturnInfoSummary/SupplementaryPages/CT600A" },
  ct600e: { box: "115", path: "ReturnInfoSummary/SupplementaryPages/CT600E" },
  ct600j: { box: "140", path: "ReturnInfoSummary/SupplementaryPages/CT600J" },
  lossArising: { box: "780", path: "LossesDeficitsAndExcess/AmountArising/LossesOfTradesUK/Arising" },
  noAccountsReason: { box: "90A", path: "ReturnInfoSummary/Accounts/NoAccountsReason" },
  bankName: { box: "920", path: "OverpaymentsAndRepayments/BankAccountDetails/BankName" },
} as const;

/** Box 155 after an expense of `pounds` on the base year's £90,000. */
const profitAfter = (pounds: number) => ({ ...box.tradingProfits, pounds: 90_000 - pounds });

const longPeriod = (input: ReturnInput) => { input.company.periodEnd = "2025-09-30"; };
const asCasc = (input: ReturnInput) => {
  input.company.casc = true;
  input.casc = emptyCasc();
  clearTaxOnlyFigures(input);
  input.casc.income.otherSources = 4_000_00;
  input.casc.expenditure.generalAdmin = 2_000_00;
};
const asCic = (legalForm: "shares" | "guarantee") => (input: ReturnInput) => {
  input.company.status = "cic";
  input.company.cic = {};
  input.company.legalForm = legalForm;
  if (legalForm === "guarantee") {
    input.company.guaranteeAmountPerMember = 1_00;
    input.balanceSheet.current.calledUpShareCapital = 0;
  }
  input.eligibility!.identity = registerIdentity(legalForm, "cic");
};
/** The register could not be reached: the owner answers the identity questions. */
const registerUnavailable = (input: ReturnInput) => {
  input.eligibility!.identity = { source: "unavailable" };
  delete input.eligibility!.legalEntity;
  delete input.company.legalForm;
  delete input.company.status;
};
const withProfit = (pounds: number) => (input: ReturnInput) => { input.income.turnover = (pounds + 10_000) * 100; };
const loan = (amount: string): Entry[] => [
  { step: ALLOWANCES, tick: "owed the company money at the end of the period" },
  { step: ALLOWANCES, press: "Add a loan" },
  { step: ALLOWANCES, row: "Name", index: 0, value: "Jane Doe" },
  { step: ALLOWANCES, row: "Amount they still owed", index: 0, value: amount },
];
const repayment = (amount: string, date: string, what = "repaid"): Entry[] => [
  { step: ALLOWANCES, press: "Add a repayment" },
  { step: ALLOWANCES, row: "Amount (£)", index: 0, value: amount },
  { step: ALLOWANCES, row: "Date", index: 0, value: date },
  { step: ALLOWANCES, row: "What happened", index: 0, value: what },
];
const lossYear = (input: ReturnInput) => {
  input.income.turnover = 10_000_00;
  input.expenses.staffCosts.total = 15_000_00;
};

/** The equipment card's own box. */
const EQUIPMENT = ["Equipment bought this period"];

// ---------- generated families ----------

/** An everyday expense: the owner types it in the row the grid names, and it is deducted. */
function expense(id: string, owner: string, covers: string[], row: string, pounds: number, belongs: string): Situation {
  return {
    id, owner, covers,
    natural: { why: `The expense grid's "${row}" row names it.`, entries: [{ step: INCOME, label: [row], pounds, add: true }] },
    belongs, must: `Deducted: box 155 £${(90_000 - pounds).toLocaleString("en-GB")}.`,
    expect: [profitAfter(pounds)], status: HOLDS,
  };
}

/**
 * A cost that is not allowable. The owner types it in the row the accounts
 * put it in, and in the figure on the "Costs HMRC doesn't allow against tax" card that names it.
 */
function disallowed(id: string, owner: string, covers: string[], row: string, pounds: number, figure: string, belongs: string): Situation {
  return {
    id, owner, covers,
    natural: {
      why: `The "${row}" row, then the "Costs HMRC doesn't allow against tax" figure that names it.`,
      entries: [{ step: INCOME, label: [row], pounds, add: true }, { step: INCOME, label: [figure], pounds }],
    },
    belongs, must: "Added back: box 155 stays £90,000.",
    expect: [profitAfter(0)], status: HOLDS,
  };
}

/** A generated situation with more entries an owner would also make. */
function also(situation: Situation, why: string, entries: Entry[]): Situation {
  return { ...situation, natural: { why: `${situation.natural.why} ${why}`, entries: [...situation.natural.entries, ...entries] } };
}

/**
 * A fixture: typed as equipment, and, where the owner reads it as one of
 * the things the built-in figure names, typed there too. HMRC's answer:
 * the AIA (box 690) for all of it; special rate expenditure in the special
 * rate pool's box 695, the rest not.
 */
function fixture(id: string, owner: string, covers: string[], pounds: number, belongs: string, specialRate: boolean): Situation {
  const entries: Entry[] = [{ step: ALLOWANCES, label: EQUIPMENT, pounds }];
  if (specialRate) entries.push({ step: ALLOWANCES, label: [BUILT_IN], pounds });
  return {
    id, owner, covers,
    natural: {
      why: specialRate
        ? "The Equipment card asks what the company bought to keep and use; the figure under it asks how much of that is built into the building."
        : "The Equipment card asks what the company bought to keep and use; the built-in figure's list doesn't name it.",
      entries,
    },
    belongs,
    must: specialRate ? `Box 690 £${pounds.toLocaleString("en-GB")}; box 695 £${pounds.toLocaleString("en-GB")}.` : `Box 690 £${pounds.toLocaleString("en-GB")}; nothing in box 695.`,
    expect: [{ ...box.aia, pounds }, specialRate ? { ...box.specialRatePool, pounds } : { ...box.specialRatePool, absent: true }],
    status: HOLDS,
  };
}

/** Plant the company bought: the Equipment card takes it, and the AIA relieves it. */
function plant(id: string, owner: string, covers: string[], pounds: number, belongs: string, recognises?: RegExp, status: Status = HOLDS, labels: string[] = EQUIPMENT): Situation {
  return {
    id, owner, covers,
    natural: { why: "The Equipment card asks for anything the company bought to keep and use.", entries: [{ step: ALLOWANCES, label: labels, pounds }] },
    ...(recognises ? { recognises } : {}),
    belongs, must: `Box 690 £${pounds.toLocaleString("en-GB")}, served as equipment.`,
    expect: [{ ...box.aia, pounds }], status,
  };
}

/** Something that is not plant, typed where the Equipment card's words lead. */
function notPlant(id: string, owner: string, covers: string[], pounds: number, belongs: string): Situation {
  return {
    id, owner, covers,
    natural: { why: "The Equipment card says to leave out buildings and land and work on them, and gives things owned before their own box; its less common cases say to leave out anything used only for entertaining clients.", entries: [] },
    belongs, must: "No AIA: box 690 absent.",
    expect: [{ ...box.aia, absent: true }], status: HOLDS,
  };
}

/** One entity the register reports, refused on the first step by its class. */
function entity(kind: string, owner: string, registerType: string): Situation {
  return {
    id: `entity-${kind}`, owner,
    covers: [refusal(`entity.${kind}`, "outside"), fact("entity", "outside")],
    base: (input) => {
      input.eligibility!.identity = { source: "register", registerNumber: "12345678", registerType };
      input.eligibility!.legalEntity = kind as never;
    },
    natural: { why: "Companies House says what the company is; the owner types its number.", entries: [] },
    belongs: "Corporation Tax for a company other than a private limited company: outside CTY (architecture.md §1).",
    must: `Refused by name on the first step: ${kind}.`,
    expect: [{ refusedCode: `scope.entity.${kind}` }],
    status: HOLDS,
  };
}

/** No company on the register: the owner answers the identity question and cannot say it is a private limited company. */
function notACompany(kind: string, owner: string): Situation {
  return {
    id: `entity-${kind}`, owner,
    covers: [refusal(`entity.${kind}`, "outside"), q("eligibility.legalEntity", false)],
    base: registerUnavailable,
    natural: { why: "With no company on the register, CTY asks whether it is a private limited company; the owner leaves it unticked.", entries: [] },
    belongs: "Not a company: no CT600 to file through CTY.",
    must: "The first step names it among those needing other software, and nothing is prepared.",
    expect: [{ step: COMPANY, shows: /partnership,\s+sole trader, registered society or unincorporated body/ }, { refusedCode: "scope.unanswered.eligibility.legalEntity" }],
    status: HOLDS,
  };
}

/** A line on the scope screen the owner recognises as theirs. */
function scopeLine(id: string, owner: string, covers: string[], line: RegExp, belongs: string): Situation {
  return {
    id, owner, covers,
    natural: { why: "The first step lists the companies CTY can't prepare a return for.", entries: [] },
    recognises: line,
    belongs, must: "A named refusal on the first step.",
    expect: [{ signposted: line }],
    status: HOLDS,
  };
}

/**
 * The base year every situation starts from (`supportedReturnInput`):
 * turnover £100,000, general admin £10,000, so trading profits £90,000,
 * a period of 1 April 2024 to 31 March 2025, and fixed assets of £10,000
 * already in last year's figures. The confirmations are cleared: the owner
 * gives them during the walk, unless a line names their case.
 */
export const SITUATIONS: readonly Situation[] = [
  // ======== What the company is ========
  entity("public-limited-company", "We're a PLC", "public-limited-company"),
  entity("unlimited-company", "We're an unlimited company", "private-unlimited"),
  entity("overseas-company", "We're the UK branch of a French company", "oversea-company"),
  entity("registered-society", "We're a co-operative society", "registered-society-non-jurisdictional"),
  entity("llp", "We're an LLP", "limited-liability-partnership"),
  entity("other", "We're a royal charter body", "royal-charter"),
  notACompany("partnership", "Two of us run the business as a partnership"),
  notACompany("sole-trader", "I'm a sole trader"),
  notACompany("unincorporated-organisation", "We're an unincorporated village hall committee"),
  {
    id: "private-company", owner: "We're an ordinary limited company",
    covers: [line("period.twelveMonths", "inside"), 
      ...["public-limited-company", "unlimited-company", "overseas-company", "registered-society", "partnership", "llp", "sole-trader", "unincorporated-organisation", "other"].map((k) => refusal(`entity.${k}`, "inside")),
      fact("entity", "inside"), q("eligibility.confirmedNoSituations", true), "cato:uk-registered",
      excl("SITUATION_EXCLUSIONS.frs102", "inside"), fact("frs102", "inside"), excl("SITUATION_EXCLUSIONS.audited", "inside"), fact("audited", "inside"), "cato:no-audit",
      q("eligibility.returnType", true), excl("RETURN_EXCLUSIONS.amended", "inside"), fact("amended", "inside"),
      q("repayment", false), q("avoidanceSchemes", false), q("participatorLoans", false), q("balanceSheet.ownsResidentialProperty", false),
      figure("long periods (longPeriod.ts)", "inside"),
      excl("SITUATION_EXCLUSIONS.charity", "inside"), fact("charity", "inside"),
      q("company.casc", false), q("company.dormant", false), q("balanceSheet.prior", false),
    ],
    natural: { why: "Companies House says so; the owner ticks that none of the scope lines apply and that no return has been filed.", entries: [] },
    belongs: "A UK private company limited by shares, filing micro-entity accounts it prepares itself (FRS 105), unaudited, its first return for a 12-month period.",
    must: "One CT600; box 155 £90,000.",
    expect: [{ returns: 1 }, profitAfter(0)], status: HOLDS,
  },
  {
    id: "register-unreachable", owner: "Companies House couldn't be reached, so I said what the company is",
    covers: [q("eligibility.legalEntity", true), q("company.legalForm", "shares"), q("company.status", "no"), fact("legalForm")],
    base: registerUnavailable,
    natural: {
      why: "CTY asks the identity facts it could not read.",
      entries: [
        { step: COMPANY, tick: "This is a private limited company" },
        { step: COMPANY, select: "limited by shares or by guarantee", value: "shares" },
        { step: COMPANY, select: "community interest company (CIC)?", value: "no" },
      ],
    },
    belongs: "The same company: the register's facts, answered by the owner (D14).",
    must: "Box 155 £90,000.",
    expect: [profitAfter(0)], status: HOLDS,
  },
  {
    id: "guarantee-company", owner: "We're a company limited by guarantee, a community group",
    covers: [q("company.legalForm", "guarantee"), refusal("cic.guarantee-owner-distribution", "inside")],
    base: (input) => {
      registerUnavailable(input);
      input.balanceSheet.current.calledUpShareCapital = 0;
    },
    natural: {
      why: "CTY asks, and then asks the guarantee.",
      entries: [
        { step: COMPANY, tick: "This is a private limited company" },
        { step: COMPANY, select: "limited by shares or by guarantee", value: "guarantee" },
        { step: COMPANY, select: "community interest company (CIC)?", value: "no" },
        { step: DETAILS, label: ["Maximum amount guaranteed"], pounds: 1 },
      ],
    },
    belongs: "A guarantee company files the same CT600; its accounts have members' funds, not share capital.",
    must: "Box 155 £90,000.",
    expect: [profitAfter(0)], status: HOLDS,
  },
  {
    id: "cic-shares", owner: "We're a community interest company with shares, paying a modest dividend",
    covers: [q("company.status", "yes"), fact("cic"), figure("CIC dividend cap (refusals.ts)", "inside")],
    base: asCic("shares"),
    natural: {
      why: "Companies House says it is a CIC; the balance sheet asks the dividend and then the part under the cap.",
      entries: [
        { step: BALANCE, label: ["Dividends paid to shareholders"], pounds: 10_000 },
        { step: BALANCE, label: ["subject to the CIC 35% cap"], pounds: 10_000 },
      ],
    },
    belongs: "A CIC files an ordinary CT600 and also CIC34 (not CTY's); capped dividends at most 35% of distributable profits (CIC Regulations 2005 reg 22).",
    must: "The CIC34 note; no cap warning.",
    expect: [{ step: COMPANY, shows: /CIC34/ }, { noWarning: /35% of distributable profits/ }, profitAfter(0)], status: HOLDS,
  },
  {
    id: "cic-over-cap", owner: "Our CIC paid out most of the year's profit as dividends",
    covers: [figure("CIC dividend cap (refusals.ts)", "outside")],
    base: asCic("shares"),
    natural: {
      why: "The balance sheet asks the dividend and the capped part.",
      entries: [
        { step: BALANCE, label: ["Dividends paid to shareholders"], pounds: 40_000 },
        { step: BALANCE, label: ["subject to the CIC 35% cap"], pounds: 40_000 },
      ],
    },
    belongs: "Above 35% of distributable profits breaches the CIC aggregate dividend cap (reg 22).",
    must: "A warning at the figure.",
    expect: [{ warns: /exceed 35% of distributable profits/ }], status: HOLDS,
  },
  {
    id: "cic-guarantee-distribution", owner: "Our CIC is limited by guarantee and paid its members £100",
    covers: [refusal("cic.guarantee-owner-distribution", "outside")],
    base: (input) => { asCic("guarantee")(input); input.dividendsPaid = 100_00; },
    natural: { why: "The distribution, kept from the owner's records.", entries: [] },
    belongs: "A CIC limited by guarantee cannot pay owner distributions (CIC Regulations 2005).",
    must: "Refused by name.",
    expect: [{ refusedCode: "scope.cic.guarantee-owner-distribution" }], status: HOLDS,
  },
  scopeLine("owns-subsidiary", "The company owns 60% of another company", [excl("SITUATION_EXCLUSIONS.group", "outside"), fact("group", "outside"), "cato:no-group", q("eligibility.confirmedNoSituations", false)], /parent or subsidiary/, "A group company: outside CTY."),
  scopeLine("registered-charity", "We're a registered charity", [excl("SITUATION_EXCLUSIONS.charity", "outside"), fact("charity", "outside")], /registered charity/, "A charity's return claims exemptions on CT600E: outside CTY."),
  scopeLine("flat-management", "The company manages our block of flats for the leaseholders", [excl("SITUATION_EXCLUSIONS.financialCompany", "outside"), fact("financialCompany", "outside"), "cato:excluded-types"], /manages a building for its owners/, "A management company: CATO excluded it, and CTY refuses it by name."),
  scopeLine("members-club", "We're a members' social club living on subscriptions and the bar", [excl("SITUATION_EXCLUSIONS.mutualIncome", "outside"), fact("mutualIncome", "outside")], /members' club, other than a Community Amateur Sports Club \(CASC\)/, "Mutual trading: outside CTY."),
  scopeLine("non-resident", "HMRC told us the company is tax-resident in Ireland", [excl("SITUATION_EXCLUSIONS.nonUkResident", "outside"), fact("nonUkResident", "outside")], /tax-resident outside the UK/, "A non-UK-resident company: outside CTY."),
  scopeLine("frs102-accounts", "Our accountant prepares full FRS 102 accounts", [excl("SITUATION_EXCLUSIONS.frs102", "outside"), fact("frs102", "outside")], /fuller accounts/, "CTY prepares FRS 105 micro-entity accounts only."),
  scopeLine("audited", "Our accounts are audited", [excl("SITUATION_EXCLUSIONS.audited", "outside"), fact("audited", "outside")], /audited accounts/, "Audited accounts: outside CTY."),
  scopeLine("two-businesses", "We run a café and, separately, a consultancy, each with its own books", [excl("SITUATION_EXCLUSIONS.multipleTrades", "outside"), fact("multipleTrades", "outside")], /two separate businesses/, "Two trades: CATO's single-trade condition, kept (D3)."),
  scopeLine("sold-shares", "Sold some shares the company held, at a profit", [excl("SITUATION_EXCLUSIONS.gains", "outside"), fact("gains", "outside")], /sold property, shares or another investment/, "A chargeable gain (TCGA 1992): outside CTY."),
  scopeLine("research-and-development", "We developed new software and want to claim R&D relief", [excl("SITUATION_EXCLUSIONS.rAndD", "outside"), fact("rAndD", "outside")], /Research and Development tax relief/, "R&D relief (CTA 2009 Part 13): outside CTY."),
  scopeLine("tax-paid-early", "We paid some of this year's Corporation Tax in the last month of the year, before it ended", [excl("SITUATION_EXCLUSIONS.taxPaidEarly", "outside"), fact("taxPaidEarly", "outside")], /Corporation Tax before the period ended/, "CTY counts the whole of the period's tax as owed at the period end, so its accounts would overstate what the company owes: outside CTY."),
  scopeLine("extra-pages", "Our accountant said we need the CT600C group relief pages", [excl("SITUATION_EXCLUSIONS.extraPages", "outside"), fact("extraPages", "outside"), fact("otherSpecialTax", "outside")], /supplementary pages/, "Supplementary pages other than CT600A, E and J: outside CTY."),
  {
    id: "associated-company", owner: "I also own another company",
    covers: [line("associated.control", "inside"), excl("SITUATION_EXCLUSIONS.group", "inside"), fact("group", "inside")],
    natural: { why: "The Company details step asks for other companies controlled by the same people.", entries: [{ step: DETAILS, label: ["Other companies controlled by the same people"], text: "1" }] },
    belongs: "An associated company (s25 CTA 2010) halves the limits to £25,000 and £125,000; on £90,000 marginal relief is 3/200 × £35,000.",
    must: "Box 326 1; box 440 £21,975.",
    expect: [{ ...box.associated, pounds: 1 }, { ...box.netTax, pounds: 21_975 }], status: HOLDS,
  },
  {
    id: "sells-abroad", owner: "Most of our customers are abroad",
    covers: [excl("SITUATION_EXCLUSIONS.nonUkResident", "inside"), fact("nonUkResident", "inside")],
    natural: { why: "Sales are turnover, wherever the customer is.", entries: [] },
    belongs: "A UK-resident company's trade, wherever it sells; residence is where it is managed.",
    must: "Box 145 £100,000; nothing refused.",
    expect: [{ ...box.turnover, pounds: 100_000 }], status: HOLDS,
  },
  {
    id: "consultancy-with-training", owner: "Our consultancy also runs a few paid training days",
    covers: [excl("SITUATION_EXCLUSIONS.multipleTrades", "inside"), fact("multipleTrades", "inside"), "cato:single-trade"],
    natural: { why: "It is all sales, in one set of books; the Company details step asks the principal activity.", entries: [{ step: INCOME, label: ["Turnover"], pounds: 110_000 }, { step: DETAILS, label: ["Principal activity"], text: "IT consultancy and training" }] },
    belongs: "One trade; its income is turnover.",
    must: "Box 145 £110,000.",
    expect: [{ ...box.turnover, pounds: 110_000 }], status: HOLDS,
  },
  {
    id: "software-no-rd", owner: "We developed our own software but aren't claiming R&D relief",
    covers: [excl("SITUATION_EXCLUSIONS.rAndD", "inside"), fact("rAndD", "inside"), "expense:salaries"],
    natural: { why: "The developers' pay is staff costs; the Company details step asks the average employees.", entries: [{ step: INCOME, label: ["Staff costs"], pounds: 40_000 }, { step: DETAILS, label: ["Average employees"], text: "2" }] },
    belongs: "Revenue spending on the trade, deductible (s54 CTA 2009); R&D relief is a claim, not a duty.",
    must: "Box 155 £50,000.",
    expect: [profitAfter(40_000)], status: HOLDS,
  },
  {
    id: "last-years-tax-paid", owner: "We paid last year's Corporation Tax of £8,000 this year, nine months after that year ended",
    covers: [excl("SITUATION_EXCLUSIONS.taxPaidEarly", "inside"), fact("taxPaidEarly", "inside")],
    base: (input) => { hadPreviousYear(input); input.balanceSheet.prior!.creditorsDueWithinOneYear = 8_000_00; input.balanceSheet.prior!.cashAtBankAndInHand += 8_000_00; },
    natural: {
      why: "The first step's line is about this period's tax, and none of that has been paid; the £9,900 of other debts is what is owed besides the tax.",
      entries: [{ step: BALANCE, label: ["Money the company owes, due within one year (creditors)"], pounds: 9_900 }],
    },
    belongs: "Last year's tax was last year's creditor, settled in this one; this period's is all still owed at its end.",
    must: "Box 440 £20,100; creditors within one year £30,000 in the accounts.",
    expect: [{ ...box.netTax, pounds: 20_100 }, { accountsFact: "uk-core:Creditors", context: "end-within", pounds: 30_000 }], status: HOLDS,
  },
  {
    id: "micro-limits-one-exceeded", owner: "Turnover topped £700,000, but most of it went straight out on stock; there are two of us and few assets",
    covers: [line("micro.sizeLimits", "inside"), refusal("accounts.micro-size-limits", "inside"), figure("micro-entity limits (refusals.ts)", "inside"), "cato:limit-turnover"],
    base: (input) => { input.company.periodStart = "2024-10-01"; input.company.periodEnd = "2025-09-30"; },
    natural: { why: "Turnover is turnover; what was bought to sell is cost of sales.", entries: [{ step: INCOME, label: ["Turnover"], pounds: 700_000 }, { step: INCOME, label: ["Cost of sales"], pounds: 600_000 }] },
    belongs: "Micro unless two of the three limits are exceeded (Companies Act 2006 s384A); for a period beginning before 6 April 2025: £632,000 turnover, £316,000 balance sheet, 10 employees.",
    must: "Served: one CT600.",
    expect: [{ returns: 1 }], status: HOLDS,
  },
  {
    id: "micro-limits-two-exceeded", owner: "Turnover topped £700,000 and we have eleven staff; last year an accountant filed fuller accounts for us",
    covers: [line("micro.sizeLimits", "outside"), refusal("accounts.micro-size-limits", "outside"), figure("micro-entity limits (refusals.ts)", "outside")],
    base: (input) => { input.company.periodStart = "2024-10-01"; input.company.periodEnd = "2025-09-30"; hadPreviousYear(input); filedLastYear(input, "Total exemption full accounts"); },
    natural: { why: "Turnover and cost of sales, and the average employees on the Company details step.", entries: [{ step: INCOME, label: ["Turnover"], pounds: 700_000 }, { step: INCOME, label: ["Cost of sales"], pounds: 600_000 }, { step: DETAILS, label: ["Average employees"], text: "11" }] },
    belongs: "Over two of the three limits, a company is micro only if it was a micro-entity last year (s384A(3), (4)); the register does not show that it was, so CTY refuses (D35).",
    must: "Refused by name, without asking about a previous year.",
    expect: [{ refusedCode: "scope.accounts.micro-size-limits" }], status: HOLDS,
  },
  {
    id: "micro-limits-two-exceeded-one-year", owner: "We went over £700,000 and took on our eleventh person this year; last year we were well under and filed micro-entity accounts",
    covers: [line("micro.sizeLimits", "inside")],
    base: (input) => { input.company.periodStart = "2024-10-01"; input.company.periodEnd = "2025-09-30"; hadPreviousYear(input); filedLastYear(input, "Micro company accounts"); },
    natural: { why: "Turnover and cost of sales, and the average employees on the Company details step; Companies House shows last year's micro-entity accounts.", entries: [{ step: INCOME, label: ["Turnover"], pounds: 700_000 }, { step: INCOME, label: ["Cost of sales"], pounds: 600_000 }, { step: DETAILS, label: ["Average employees"], text: "11" }] },
    belongs: "Still micro: a company stops qualifying only when it is over the limits in two consecutive years (Companies Act 2006 s384A(3)).",
    must: "Served: one CT600.",
    expect: [{ returns: 1 }], status: HOLDS,
  },
  scopeLine("micro-over-limits-last-year", "We've shrunk: under the limits this year, after a year with £1.2 million of sales and eleven staff",
    [excl("SITUATION_EXCLUSIONS.overMicroLimitsLastYear", "outside"), fact("overMicroLimitsLastYear", "outside")], /was over two of the micro-entity limits last year/,
    "Within the limits this year but over them last year: micro only if it kept the status through last year, which no look back of fixed length settles (Companies Act 2006 s384A(3)); outside CTY (D35)."),
  {
    id: "micro-within-limits-previous-years-too", owner: "Our third year, and we've always been tiny; last year an accountant filed fuller accounts for us",
    covers: [excl("SITUATION_EXCLUSIONS.overMicroLimitsLastYear", "inside"), fact("overMicroLimitsLastYear", "inside")],
    base: (input) => { hadPreviousYear(input); filedLastYear(input, "Total exemption full accounts"); },
    natural: { why: "Nothing is asked about earlier years; the first step's list has the company within the limits last year.", entries: [] },
    belongs: "Micro: within the limits this year and last year is two years running, whatever came before (Companies Act 2006 s384A(3)).",
    must: "Served: one CT600.",
    expect: [{ returns: 1 }], status: HOLDS,
  },
  {
    id: "micro-limits-two-exceeded-first-year", owner: "Our first year: £700,000 of sales and eleven of us already",
    covers: [line("micro.sizeLimits", "outside"), refusal("accounts.micro-size-limits", "outside")],
    base: (input) => { input.company.periodStart = "2024-10-01"; input.company.periodEnd = "2025-09-30"; },
    natural: { why: "Turnover and cost of sales, and the average employees on the Company details step.", entries: [{ step: INCOME, label: ["Turnover"], pounds: 700_000 }, { step: INCOME, label: ["Cost of sales"], pounds: 600_000 }, { step: DETAILS, label: ["Average employees"], text: "11" }] },
    belongs: "Not micro: a first financial year has no previous year, so the limits are tested on this year alone (s384A(1)).",
    must: "Refused by name.",
    expect: [{ refusedCode: "scope.accounts.micro-size-limits" }], status: HOLDS,
  },
  {
    id: "micro-long-period-turnover", owner: "Our first accounts ran 18 months, from May 2025, with £1.2 million of sales, and there are eleven of us",
    covers: [line("micro.sizeLimits", "inside"), figure("micro-entity limits (refusals.ts)", "inside")],
    base: (input) => { input.company.periodStart = "2025-05-01"; input.company.periodEnd = "2026-10-31"; },
    natural: { why: "Turnover is turnover; the Company details step asks the average employees.", entries: [{ step: INCOME, label: ["Turnover"], pounds: 1_200_000 }, { step: INCOME, label: ["Cost of sales"], pounds: 1_000_000 }, { step: DETAILS, label: ["Average employees"], text: "11" }] },
    belongs: "The £1m turnover limit is adjusted for a financial year that is not a year (s384A(5)): about £1.5m for 18 months, so only the staff are over, and it is micro.",
    must: "Served: two CT600s.",
    expect: [{ returns: 2 }], status: HOLDS,
  },
  {
    id: "profits-under-instalment-line", owner: "We made about £1.4 million profit on £1.5 million of sales; it's just the two of us",
    covers: [refusal("tax.quarterly-instalments", "inside"), figure("quarterly instalments (refusals.ts)", "inside"), fact("quarterlyInstalments", "inside")],
    // The profit was paid out, so the balance sheet stays small (micro: only turnover is over).
    base: (input) => { input.company.periodStart = "2025-07-01"; input.company.periodEnd = "2026-06-30"; input.dividendsPaid = 1_050_000_00; },
    natural: { why: "Turnover is turnover.", entries: [{ step: INCOME, label: ["Turnover"], pounds: 1_500_000 }] },
    belongs: "Under £1.5m of profits a company never pays by quarterly instalments (SI 1998/3175 reg 3(1)); micro, as only turnover is over a limit.",
    must: "Served: one CT600.",
    expect: [{ returns: 1 }], status: HOLDS,
  },
  {
    id: "profits-over-instalment-line", owner: "A huge year: £2 million of sales and nearly all of it profit",
    covers: [refusal("tax.quarterly-instalments", "outside"), figure("quarterly instalments (refusals.ts)", "outside"), fact("quarterlyInstalments", "outside")],
    base: (input) => { input.company.periodStart = "2025-07-01"; input.company.periodEnd = "2026-06-30"; input.dividendsPaid = 1_400_000_00; },
    natural: { why: "Turnover is turnover.", entries: [{ step: INCOME, label: ["Turnover"], pounds: 2_000_000 }] },
    belongs: "Over £1.5m of profits, tax can be due by quarterly instalments if the previous 12 months were over it too (reg 3(1), (5)); CTY refuses either way (D35).",
    must: "Refused by name.",
    expect: [{ refusedCode: "scope.tax.quarterly-instalments" }], status: HOLDS,
  },

  // ======== Period ========
  {
    id: "long-first-period", owner: "Our first accounts ran 15 months, from January 2024 to March 2025",
    covers: [line("period.twelveMonths", "outside"), figure("long periods (longPeriod.ts)", "outside")],
    natural: { why: "The Company details step asks for the accounting period's start and end.", entries: [{ step: DETAILS, label: ["Accounting period start"], text: "2024-01-01" }] },
    belongs: "An accounting period ends at 12 months (s10 CTA 2009): two returns for one set of accounts.",
    must: "Two CT600s.",
    expect: [{ returns: 2 }], status: HOLDS,
  },
  {
    id: "period-before-2023", owner: "Our accounts ran from 1 July 2022 to 30 June 2023",
    covers: [refusal("period.before-2023", "outside")],
    natural: { why: "The Company details step asks for the accounting period's start and end.", entries: [
      { step: DETAILS, label: ["Accounting period start"], text: "2022-07-01" },
      { step: DETAILS, label: ["Accounting period end"], text: "2023-06-30" },
    ] },
    belongs: "A period starting before 1 April 2023 is taxed at the rates of financial years CTY does not hold: refused by name (D37).",
    must: "Refused at the dates.",
    expect: [{ refusedCode: "scope.period.before-2023" }, { step: DETAILS, shows: /CTY prepares returns for periods starting on or after 1 April 2023/ }], status: HOLDS,
  },
  {
    id: "period-from-april-2023", owner: "Our accounts ran from 1 April 2023 to 31 March 2024",
    covers: [refusal("period.before-2023", "inside")],
    base: (input) => { input.company.accountsApprovedOn = "2024-06-30"; },
    natural: { why: "The Company details step asks for the accounting period's start and end.", entries: [
      { step: DETAILS, label: ["Accounting period start"], text: "2023-04-01" },
      { step: DETAILS, label: ["Accounting period end"], text: "2024-03-31" },
    ] },
    belongs: "Financial year 2023 is the first whose rates CTY holds (D37).",
    must: "One CT600.",
    expect: [{ returns: 1 }], status: HOLDS,
  },
  {
    id: "period-a-day-over", owner: "Our accounts ran from 1 April 2024 to 1 April 2025",
    covers: [figure("long periods (longPeriod.ts)", "outside")],
    natural: { why: "The period end date.", entries: [{ step: DETAILS, label: ["Accounting period end"], text: "2025-04-01" }] },
    belongs: "Twelve months and a day is two accounting periods (s10 CTA 2009).",
    must: "Two CT600s.",
    expect: [{ returns: 2 }], status: HOLDS,
  },
  {
    id: "long-period-loan", owner: "15-month first period, and I owed the company £3,000 at the end",
    covers: [refusal("long-period.ct600a", "outside")],
    base: longPeriod,
    natural: { why: "The loans card.", entries: [{ step: ALLOWANCES, tick: "owed the company money at the end of the period" }] },
    belongs: "Loans allocated between the two returns of a long period: refused by name (D8/D9).",
    must: "Refused at the card.",
    expect: [{ step: ALLOWANCES, shows: /loans to directors or shareholders would need allocating between them/ }], status: HOLDS,
  },
  {
    id: "long-period-carry-back", owner: "15-month first period with a loss, and I'd like money back",
    covers: [refusal("long-period.carry-back", "outside")],
    base: (input) => { longPeriod(input); lossYear(input); },
    natural: { why: "The Losses card offers what to do with the loss.", entries: [] },
    belongs: "A first period has no earlier period to carry back to; allocation is refused by name.",
    must: "The card says there is no earlier period.",
    expect: [{ step: ALLOWANCES, shows: /has no earlier period to carry a loss back to/ }], status: HOLDS,
  },
  {
    id: "long-period-srn", owner: "15-month period, and we were given a scheme reference number",
    covers: [refusal("long-period.ct600j", "outside")],
    base: longPeriod,
    natural: { why: "The scheme-reference card.", entries: [{ step: ALLOWANCES, tick: "The company has an SRN or PRN to report" }] },
    belongs: "Which of two returns a reference belongs on is not something CTY can tell (D8).",
    must: "Refused at the card.",
    expect: [{ step: ALLOWANCES, shows: /CTY will not duplicate or allocate them/ }], status: HOLDS,
  },
  {
    id: "dormant", owner: "The company didn't do anything this year",
    covers: [line("dormant", "inside"), q("company.dormant", true), fact("dormant")],
    base: (input) => {
      input.income.turnover = 0;
      input.expenses.generalAdmin.total = 0;
      input.balanceSheet.current = { fixedAssets: 0, stocks: 0, debtors: 0, cashAtBankAndInHand: 100_00, creditorsDueWithinOneYear: 0, creditorsDueAfterOneYear: 0, calledUpShareCapital: 100_00, profitAndLossReserve: 0 };
    },
    natural: { why: "With every figure zero, the review step asks.", entries: [{ step: REVIEW, tick: "The company was dormant" }] },
    belongs: "A dormant company files the CT600 alone, 'Company dormant' standing for accounts and computations (D15).",
    must: "Box 90A 'Company dormant'.",
    expect: [{ ...box.noAccountsReason, text: "Company dormant" }], status: HOLDS,
  },
  {
    id: "amended-return", owner: "I need to correct the return I already filed",
    covers: [excl("RETURN_EXCLUSIONS.amended", "outside"), fact("amended", "outside"), q("eligibility.returnType", false)],
    natural: { why: "The review step asks the owner to confirm no return has been filed; they can't.", entries: [{ step: REVIEW, tick: "No Corporation Tax return has been filed for this period yet", untick: true }] },
    belongs: "An amended return: CTY files originals only (D14).",
    must: "Nothing prepared until confirmed.",
    expect: [{ refusedCode: "scope.unanswered.eligibility.returnType" }], status: HOLDS,
  },
  {
    id: "second-year-no-register", owner: "Our second year; Companies House couldn't be reached",
    covers: [q("balanceSheet.prior", true)],
    base: (input) => { input.eligibility!.identity = { source: "unavailable" }; },
    natural: { why: "The balance sheet asks whether this is the first year of accounts.", entries: [{ step: BALANCE, tick: "This isn't the company's first period of accounts" }] },
    belongs: "Accounts after the first carry the prior year's balance sheet (FRS 105).",
    must: "The prior column is asked for.",
    expect: [{ step: BALANCE, shows: /At [^(]+\(£\)[\s\S]*At [^(]+\(£\)/ }], status: HOLDS,
  },

  // ======== CASC ========
  {
    id: "casc", owner: "We're a sports club registered with HMRC as a CASC",
    covers: [q("company.casc", true), q("casc.confirmedAllExempt", true), fact("casc"), "cato:ct600e", excl("SITUATION_EXCLUSIONS.mutualIncome", "inside"), fact("mutualIncome", "inside"),
      refusal("status.casc-cic", "inside"), refusal("period.casc-long", "inside")],
    natural: {
      why: "The scope screen asks; then the club's income goes on the CT600E card.",
      entries: [
        { step: COMPANY, tick: "Community Amateur Sports Club (CASC)" },
        { step: INCOME, label: ["Membership subscriptions"], pounds: 4_000 },
        { step: INCOME, label: ["Bar, catering"], pounds: 3_000 },
        { step: INCOME, label: ["General running and administration"], pounds: 2_000 },
      ],
    },
    belongs: "An exempt CASC files a nil CT600 with the CT600E (D24).",
    must: "Box 115 (CT600E attached).",
    expect: [{ ...box.ct600e, text: "yes" }], status: HOLDS,
  },
  {
    id: "casc-cic", owner: "We're a CIC and also registered as a CASC",
    covers: [refusal("status.casc-cic", "outside")],
    base: (input) => { asCic("guarantee")(input); asCasc(input); },
    natural: { why: "Both are true and both are said.", entries: [] },
    belongs: "A CIC cannot be a CASC (CTA 2010 s658).",
    must: "Refused by name.",
    expect: [{ refusedCode: "scope.status.casc-cic" }], status: HOLDS,
  },
  {
    id: "casc-long", owner: "Our club's first accounts ran 15 months",
    covers: [refusal("period.casc-long", "outside")],
    base: (input) => { asCasc(input); longPeriod(input); },
    natural: { why: "The period dates.", entries: [] },
    belongs: "A long CASC period needs two CT600Es: refused by name (D24).",
    must: "Refused by name.",
    expect: [{ refusedCode: "scope.period.casc-long" }], status: HOLDS,
  },
  {
    id: "casc-rent-at-limit", owner: "Our club lets its pitch out for £30,000 a year",
    covers: [line("casc.propertyLimit", "inside"), refusal("tax.casc-property-limit", "inside"), figure("CASC_PROPERTY_LIMIT", "inside"), fact("cascPropertyLimit", "inside")],
    base: asCasc,
    natural: { why: "The CT600E card asks rent and its costs.", entries: [{ step: INCOME, label: ["Rent and other income from land"], pounds: 30_000 }, { step: INCOME, label: ["Costs of the land or buildings"], pounds: 1_000 }] },
    belongs: "Exempt up to £30,000 a year (CTA 2010 s663(5)).",
    must: "Box 115.",
    expect: [{ ...box.ct600e, text: "yes" }], status: HOLDS,
  },
  {
    id: "casc-rent-over-limit", owner: "Our club's lettings brought in £30,001",
    covers: [line("casc.propertyLimit", "outside"), refusal("tax.casc-property-limit", "outside"), figure("CASC_PROPERTY_LIMIT", "outside"), fact("cascPropertyLimit", "outside")],
    base: asCasc,
    natural: { why: "The CT600E card asks rent.", entries: [{ step: INCOME, label: ["Rent and other income from land"], pounds: 30_001 }] },
    belongs: "Above £30,000 the property income is taxable (s663).",
    must: "Refused by name.",
    expect: [{ refusedCode: "scope.tax.casc-property-limit" }], status: HOLDS,
  },
  {
    id: "casc-bar-at-limit", owner: "Our bar took £50,000 from visitors",
    covers: [line("casc.tradingLimit", "inside"), excl("CASC_EXCLUSIONS.nonMemberTrading", "inside"), figure("CASC_TRADING_LIMIT", "inside"), fact("cascNonMemberTrading", "inside")],
    base: asCasc,
    natural: { why: "The CT600E card's trading line.", entries: [{ step: INCOME, label: ["Bar, catering"], pounds: 50_000 }] },
    belongs: "Non-member trading up to £50,000 is exempt (CTA 2010 s662(5)).",
    must: "Box 115.",
    expect: [{ ...box.ct600e, text: "yes" }], status: HOLDS,
  },
  {
    id: "casc-bar-over-limit", owner: "Our bar took £50,001 from visitors",
    covers: [line("casc.tradingLimit", "outside"), excl("CASC_EXCLUSIONS.nonMemberTrading", "outside"), figure("CASC_TRADING_LIMIT", "outside"), fact("cascNonMemberTrading", "outside"), q("casc.confirmedAllExempt", false)],
    base: asCasc,
    natural: { why: "The CT600E card's trading line, and the line under it.", entries: [{ step: INCOME, label: ["Bar, catering"], pounds: 50_001 }] },
    recognises: /more than £50,000/,
    belongs: "Above £50,000 the trading is taxable (s662).",
    must: "A named refusal at the card.",
    expect: [{ signposted: /more than £50,000/ }], status: HOLDS,
  },
  {
    id: "casc-members-trip", owner: "Our club paid for the members' holiday",
    covers: [excl("CASC_EXCLUSIONS.nonQualifyingSpending", "outside"), fact("cascNonQualifyingSpending", "outside")],
    base: asCasc,
    natural: { why: "The CT600E card's 'everything else' spending line, and the line under it.", entries: [{ step: INCOME, label: ["Everything else, including the costs of the sport"], pounds: 3_000 }] },
    recognises: /something other than the club and its sport/,
    belongs: "Non-qualifying expenditure makes income taxable (CTA 2010 s666).",
    must: "A named refusal at the card.",
    expect: [{ signposted: /something other than the club/ }], status: HOLDS,
  },
  {
    id: "casc-kit", owner: "Our club bought new kit, ran the bar and claimed Gift Aid",
    covers: [excl("CASC_EXCLUSIONS.nonQualifyingSpending", "inside"), fact("cascNonQualifyingSpending", "inside")],
    base: asCasc,
    natural: {
      why: "The spending lines; bank interest and Gift Aid have their own lines.",
      entries: [
        { step: INCOME, label: ["Everything else, including the costs of the sport"], pounds: 2_500 },
        { step: INCOME, label: ["Costs of the bar, catering"], pounds: 500 },
        { step: INCOME, label: ["Bank interest and other investment income"], pounds: 50 },
        { step: INCOME, label: ["Gift Aid claimed"], pounds: 200 },
      ],
    },
    belongs: "Spent on the sport: qualifying (s666).",
    must: "Box 115.",
    expect: [{ ...box.ct600e, text: "yes" }], status: HOLDS,
  },
  {
    id: "casc-sold-clubhouse", owner: "Our club sold its old clubhouse and shared the money out",
    covers: [excl("CASC_EXCLUSIONS.gainsNotApplied", "outside"), fact("cascGainsNotApplied", "outside")],
    base: asCasc,
    natural: { why: "The CT600E card's sale line, and the line under it.", entries: [{ step: INCOME, label: ["Received for any sold this period"], pounds: 80_000 }] },
    recognises: /money wasn't kept for the club/,
    belongs: "Gains not applied for qualifying purposes are taxable (s665).",
    must: "A named refusal at the card.",
    expect: [{ signposted: /wasn't kept for the club/ }], status: HOLDS,
  },
  {
    id: "casc-sold-mower", owner: "Our club sold the old mower and put the money back into the club",
    covers: [excl("CASC_EXCLUSIONS.gainsNotApplied", "inside"), fact("cascGainsNotApplied", "inside")],
    base: asCasc,
    natural: { why: "The CT600E card's asset lines.", entries: [{ step: INCOME, label: ["Received for any sold this period"], pounds: 300 }, { step: INCOME, label: ["Held at the end of the period", "Bought or added this period"], pounds: 4_000 }] },
    belongs: "Kept for the club: exempt (s665).",
    must: "Box 115.",
    expect: [{ ...box.ct600e, text: "yes" }], status: HOLDS,
  },

  // ======== Long periods: what happened in the second part ========
  {
    id: "long-period-equipment", owner: "18-month period; bought a £5,000 machine in the last six months",
    covers: [],
    base: longPeriod,
    natural: { why: "The Equipment card asks the total, then how much of it fell in the second period.", entries: [{ step: ALLOWANCES, label: EQUIPMENT, pounds: 5_000 }, { step: ALLOWANCES, label: ["Of the equipment bought"], pounds: 5_000 }] },
    belongs: "Expenditure is incurred in the accounting period in which the obligation to pay falls (CAA 2001 s5): the second return's AIA.",
    must: "Two returns; no AIA on the first.",
    expect: [{ returns: 2 }, { ...box.aia, absent: true }], status: HOLDS,
  },
  {
    id: "long-period-sale", owner: "18-month period; sold old equipment for £2,000 near the end; £10,000 carried forward in the pool",
    covers: [],
    base: longPeriod,
    natural: { why: "The Equipment card's sale box, then how much of it fell in the second period.", entries: [{ step: ALLOWANCES, label: ["Equipment value carried forward"], pounds: 10_000 }, { step: ALLOWANCES, label: ["Money received for equipment sold"], pounds: 2_000 }, { step: ALLOWANCES, label: ["Of the money for equipment sold"], pounds: 2_000 }] },
    belongs: "Disposal value comes off the pool in the period of the sale (CAA 2001 s61): the first return writes down the whole £10,000.",
    must: "Two returns; box 705 £1,800 on the first.",
    expect: [{ returns: 2 }, { ...box.mainPool, pounds: 1_800 }], status: HOLDS,
  },
  {
    id: "long-period-electric-car", owner: "18-month period; bought a new electric car for £30,000 in the last six months",
    covers: [],
    base: longPeriod,
    natural: { why: "The Cars card's electric box, then how much fell in the second period.", entries: [{ step: ALLOWANCES, label: ["New electric cars"], pounds: 30_000 }, { step: ALLOWANCES, label: ["Of the electric cars"], pounds: 30_000 }] },
    belongs: "The first-year allowance falls in the period the car was bought (s45D, s5).",
    must: "Two returns; nothing in box 726 on the first.",
    expect: [{ returns: 2 }, { ...box.zeroEmissionCars, absent: true }], status: HOLDS,
  },
  {
    id: "long-period-hybrid", owner: "18-month period; bought a 40g/km hybrid for £20,000 in the last six months",
    covers: [],
    base: longPeriod,
    natural: { why: "The Cars card's other-car box, then how much fell in the second period.", entries: [{ step: ALLOWANCES, label: ["50g/km of CO2 or less", "Any other car"], pounds: 20_000 }, { step: ALLOWANCES, label: ["Of the other cars"], pounds: 20_000 }] },
    belongs: "Main-pool expenditure in the second period (s5, s104AA(4)).",
    must: "Two returns; no main-pool allowance on the first.",
    expect: [{ returns: 2 }, { ...box.mainPool, absent: true }], status: HOLDS,
  },
  {
    id: "long-period-donations", owner: "18-month period; gave £500 to a charity and £1,000 through the county FA, both in the last month",
    covers: [],
    base: longPeriod,
    natural: {
      why: "The donations are in the accounts' expenses; the costs HMRC doesn't allow list each kind, then how much of each was paid in the second period.",
      entries: [
        { step: INCOME, label: ["Other expenses"], pounds: 1_500, add: true },
        { step: INCOME, label: ["Donations to charities and Community Amateur Sports Clubs (CASCs)"], pounds: 500 },
        { step: INCOME, press: "Did the company pay towards grassroots sport?" }, { step: INCOME, label: ["through a qualifying sport governing body"], pounds: 1_000 },
        { step: INCOME, label: ["Of the charity donations"], pounds: 500 },
        { step: INCOME, label: ["Of the governing-body payments"], pounds: 1_000 },
      ],
    },
    belongs: "A donation is relieved in the period it is paid (CTA 2010 s189, s217A).",
    must: "Two returns; nothing in box 305 on the first.",
    expect: [{ returns: 2 }, { ...box.donations, absent: true }], status: HOLDS,
  },
  {
    id: "long-period-grassroots-direct", owner: "18-month period; paid the junior rugby club £1,500 for kit, directly, in the first year",
    covers: [],
    base: longPeriod,
    natural: { why: "The payment is in the accounts' expenses; the list's direct grassroots line, none of it in the second period.", entries: [{ step: INCOME, label: ["Other expenses"], pounds: 1_500, add: true }, { step: INCOME, press: "Did the company pay towards grassroots sport?" }, { step: INCOME, label: ["Direct grassroots sport payments"], pounds: 1_500 }, { step: INCOME, label: ["Of the direct grassroots payments"], pounds: 0 }] },
    belongs: "Relieved in the period paid (s217A): the first return.",
    must: "Two returns; box 305 £1,500 on the first.",
    expect: [{ returns: 2 }, { ...box.donations, pounds: 1_500 }], status: HOLDS,
  },

  // ======== The other side of lines HMRC defines (kind 4) ========
  {
    id: "double-cab-pickup", owner: "Bought a double cab pick-up for £30,000 in June 2025",
    covers: [line("car.orVan", "outside"), "car:is-car", figure("double cab pick-ups are cars (D6)", "inside")],
    base: (input) => { input.company.periodStart = "2025-04-01"; input.company.periodEnd = "2026-03-31"; },
    natural: { why: "The Equipment card sends pick-ups with a back seat to the Cars card; the V5C gives more than 50g/km.", entries: [{ step: ALLOWANCES, label: ["more than 50g/km of CO2"], pounds: 30_000 }] },
    belongs: "From 1 April 2025 most double cab pick-ups are cars, whatever their payload (CA23510–CA23511): no AIA (CAA 2001 s38B), and over 50g/km the special rate pool.",
    must: "No AIA: box 690 absent; box 695 £1,800 (6% of £30,000).",
    expect: [{ ...box.aia, absent: true }, { ...box.specialRatePool, pounds: 1_800 }], status: HOLDS,
  },
  {
    id: "double-cab-pickup-before-april-2025", owner: "Bought a double cab pick-up for £30,000 in February 2025",
    covers: [figure("double cab pick-ups are cars (D6)", "outside")],
    base: (input) => { input.company.periodStart = "2024-04-01"; input.company.periodEnd = "2025-03-31"; },
    natural: { why: "The Cars card's less common cases say a pick-up ordered before 1 April 2025 and paid for by 30 September 2025 is still a van and goes under equipment.", entries: [{ step: ALLOWANCES, label: EQUIPMENT, pounds: 30_000 }] },
    belongs: "Before 1 April 2025 a double cab pick-up with a payload of a tonne or more is a van (CA23510): plant, with the AIA.",
    must: "Box 690 £30,000.",
    expect: [{ ...box.aia, pounds: 30_000 }], status: HOLDS,
  },
  {
    id: "loan-to-employee", owner: "Lent our office manager £5,000; she has no shares and isn't related to anyone who does",
    covers: [line("loan.participatorOrAssociate", "outside")],
    natural: { why: "The loans card asks about a shareholder or a relative or business partner of one; she is none, so the owner leaves it.", entries: [] },
    belongs: "s455 charges only a loan to a participator or an associate of one (CTA 2010 s455; CTM60107).",
    must: "No s455: box 480 absent.",
    expect: [{ ...box.loansToParticipators, absent: true }], status: HOLDS,
  },
  {
    id: "loan-to-business-partner", owner: "My business partner in another venture borrowed £5,000 from the company; still owed at the year end",
    covers: [line("loan.participatorOrAssociate", "inside")],
    natural: { why: "The loans card names a shareholder's business partner.", entries: loan("5000") },
    belongs: "An associate of a participator includes a business partner (CTA 2010 s448; CT600A guide), so s455 charges the loan at 33.75%.",
    must: "Box 480 £1,687.50.",
    expect: [{ ...box.loansToParticipators, pounds: 1_687.5 }], status: HOLDS,
  },
  {
    id: "loan-to-family-trust", owner: "The trustees of the family trust I set up borrowed £5,000 from the company; still owed at the year end",
    covers: [],
    natural: { why: "The loans card's less common cases count as shareholders the trustees of a trust a shareholder set up.", entries: loan("5000") },
    belongs: "The trustees of a settlement a participator made are an associate (CTA 2010 s448(1)(b)), so s455 charges the loan at 33.75%.",
    must: "Box 480 £1,687.50.",
    expect: [{ ...box.loansToParticipators, pounds: 1_687.5 }], status: HOLDS,
  },
  {
    id: "loan-to-lender", owner: "A friend with no shares lent the company £20,000 two years ago; this year the company lent her £5,000, still owed at the year end",
    covers: [],
    natural: { why: "The loans card's less common cases count as a shareholder anyone other than a bank who lent the company money.", entries: loan("5000") },
    belongs: "A loan creditor is a participator (CTA 2010 ss453, 454(2)(b)), so s455 charges the loan at 33.75%.",
    must: "Box 480 £1,687.50.",
    expect: [{ ...box.loansToParticipators, pounds: 1_687.5 }], status: HOLDS,
  },
  {
    id: "loan-to-working-shareholder", owner: "Lent our full-time manager £10,000; she owns 3% of the shares",
    covers: [],
    natural: { why: "The loans card's less common cases say to leave out a loan of £15,000 or less to someone working full-time who owns 5% or less.", entries: [] },
    belongs: "No s455 charge on a loan of £15,000 or less to a full-time worker with no material interest (CTA 2010 s456(4), (5)).",
    must: "No s455: box 480 absent.",
    expect: [{ ...box.loansToParticipators, absent: true }], status: HOLDS,
  },
  {
    id: "dormant-sister-company", owner: "I also own a company that did nothing all year",
    covers: [line("associated.control", "outside")],
    natural: { why: "The line under the count says to leave out a company that did no business at all in the period.", entries: [{ step: DETAILS, label: ["Other companies controlled by the same people"], text: "0" }] },
    belongs: "A company that carried on no trade or business in the period is not an associated company (CTA 2010 s18E(4); CTM03940): the limits are not divided.",
    must: "Box 326 absent; box 440 £20,100 (25% of £90,000 less 3/200 × £160,000).",
    expect: [{ ...box.associated, absent: true }, { ...box.netTax, pounds: 20_100 }], status: HOLDS,
  },
  {
    id: "interest-only", owner: "We stopped trading; the only thing that happened was £20 of bank interest",
    covers: [line("dormant", "outside")],
    base: (input) => {
      input.income.turnover = 0;
      input.expenses.generalAdmin.total = 0;
      input.balanceSheet.current = { fixedAssets: 0, stocks: 0, debtors: 0, cashAtBankAndInHand: 100_00, creditorsDueWithinOneYear: 0, creditorsDueAfterOneYear: 0, calledUpShareCapital: 100_00, profitAndLossReserve: 0 };
    },
    natural: { why: "Interest has its own line; the dormant tick says no income of any kind, so the owner leaves it.", entries: [{ step: INCOME, label: ["interest received", "Other income"], pounds: 20 }] },
    belongs: "Not dormant for Corporation Tax while it receives income (GOV.UK 'Dormant for Corporation Tax'): a return with the interest as a non-trading loan relationship credit.",
    must: "Box 170 £20; no dormant reason.",
    expect: [{ ...box.interest, pounds: 20 }, { ...box.noAccountsReason, absent: true }], status: HOLDS,
  },

  // ======== Stock ========
  {
    id: "stock-at-year-end", owner: "We run a shop, and at the year end £8,400 of goods were still on the shelves unsold",
    covers: ["field:balanceSheet.current.stocks"],
    natural: { why: "The balance sheet has a Stock row.", entries: [{ step: BALANCE, label: ["Stock"], pounds: 8_400 }] },
    belongs: "Stock held at the period end is a current asset on the balance sheet, at cost or less (FRS 105); the accounts tag it inside current assets. Its cost of goods not yet sold is already out of the year's cost of sales, so the profit is unchanged.",
    must: "The accounts carry £8,400 of stocks at the period end; box 155 £90,000.",
    expect: [{ accountsFact: "uk-core:TotalInventories", context: "end", pounds: 8_400 }, profitAfter(0)], status: HOLDS,
  },
  {
    id: "stock-last-year", owner: "Our second year: last year's accounts showed £3,150 of stock",
    covers: ["field:balanceSheet.prior.stocks"],
    base: hadPreviousYear,
    natural: { why: "Last year's column of the balance sheet's Stock row.", entries: [{ step: BALANCE, label: ["Stock"], pounds: 3_150, prior: true }] },
    belongs: "Last year's figures are the comparatives the accounts print beside this year's (SI 2008/409 Sch 1 para 7).",
    must: "The accounts carry £3,150 of stocks at last year's end.",
    expect: [{ accountsFact: "uk-core:TotalInventories", context: "prior-end", pounds: 3_150 }], status: HOLDS,
  },
  {
    id: "stock-over-micro-balance-sheet", owner: "Our first year: £1.2 million of sales through the warehouse, and £450,000 of goods in it at the year end",
    covers: [line("micro.sizeLimits", "outside")],
    base: (input) => {
      input.company.periodStart = "2025-05-01";
      input.company.periodEnd = "2026-04-30";
      // Goods bought and sold: a thin margin, so the reserve is small and stock is what fills the balance sheet.
      input.expenses.costOfSales.total = 1_180_000_00;
      input.balanceSheet.current.debtors = 60_000_00;
    },
    natural: { why: "Turnover on the income step; the balance sheet's Stock row.", entries: [{ step: INCOME, label: ["Turnover"], pounds: 1_200_000 }, { step: BALANCE, label: ["Stock"], pounds: 450_000 }] },
    belongs: "Not micro: a first year is tested on this year alone (s384A(1)), and it is over two limits: turnover over £1,000,000, and a balance sheet total over £500,000 only because stock is an asset that counts in it (s382(5)).",
    must: "Refused by name as too big for micro-entity accounts.",
    expect: [{ refusedCode: "scope.accounts.micro-size-limits" }], status: HOLDS,
  },

  // ======== Shares and directors ========
  {
    id: "share-issue", owner: "A new shareholder paid £900 for 900 £1 shares",
    covers: [],
    natural: { why: "The balance sheet's share capital row.", entries: [{ step: BALANCE, label: ["Called-up share capital"], pounds: 1_000 }] },
    belongs: "Share capital is not income (CTA 2009 s2: profits are income and gains); the accounts show it on the balance sheet.",
    must: "One CT600; box 155 £90,000.",
    expect: [{ returns: 1 }, profitAfter(0)], status: HOLDS,
  },
  {
    id: "thirteen-directors", owner: "There are thirteen of us on the board; I'm the one approving the accounts",
    covers: ["cato:twelve-directors"],
    natural: { why: "The Company details step asks only for the approving director.", entries: [{ step: DETAILS, label: ["Director approving the accounts"], text: "Sam Patel" }] },
    belongs: "No director limit applies to a company's return (CATO's 12 was its own); one director approves the accounts (Companies Act 2006 s414).",
    must: "One CT600.",
    expect: [{ returns: 1 }], status: HOLDS,
  },
  {
    id: "approved-in-may", owner: "We signed off the accounts at a board meeting on 20 May",
    covers: ["field:company.accountsApprovedOn"],
    natural: { why: "Company details asks the date the directors approved the accounts.", entries: [{ step: DETAILS, label: ["Date the directors approved the accounts"], text: "2026-05-20" }] },
    belongs: "The directors approve the accounts after the period ends, and the accounts state that date (Companies Act 2006 s414; D32).",
    must: "One CT600, with the accounts dated 20 May.",
    expect: [{ returns: 1 }], status: HOLDS,
  },

  // ======== Cars ========
  {
    id: "petrol-car", owner: "Bought a petrol car for £20,000 (130g/km of CO2)",
    covers: [line("car.co2", "outside"), line("car.orVan", "outside"), "car:over-50", "car:is-car",
      figure("cars over 50g/km to the special rate pool (D6)", "inside"), figure("fyParams().specialPoolWdaRate", "inside")],
    natural: { why: "The Cars card is the only place a car goes; the owner takes the box that names a car like theirs (the V5C gives the CO2).", entries: [{ step: ALLOWANCES, label: ["more than 50g/km of CO2"], pounds: 20_000 }] },
    belongs: "The special rate pool at 6%: a car bought from April 2021 emitting more than 50g/km (CAA 2001 s104AA; GOV.UK 'Business cars'). Cars never take the AIA (s38B).",
    must: "Box 695 £1,200 (6% of £20,000); no AIA, no main-pool allowance.",
    expect: [{ ...box.specialRatePool, pounds: 1_200 }, { ...box.aia, absent: true }, { ...box.mainPool, absent: true }],
    status: HOLDS,
  },
  {
    id: "sold-petrol-car", owner: "Sold the company's petrol car (130g/km) for £5,000; last year's computation carried £15,000 forward for it",
    covers: [],
    natural: {
      why: "The Equipment card asks the value carried forward for cars over 50g/km, then the money for one sold.",
      entries: [
        { step: ALLOWANCES, label: ["Cars over 50g/km and things built into a building: value carried forward"], pounds: 15_000 },
        { step: ALLOWANCES, label: ["Money received for cars over 50g/km or things built into a building"], pounds: 5_000 },
      ],
    },
    belongs: "Disposal value comes off the pool the car is in (CAA 2001 s61): the special rate pool, written down at 6% (s104D).",
    must: "Box 695 £600 (6% of £10,000).",
    expect: [{ ...box.specialRatePool, pounds: 600 }],
    status: HOLDS,
  },
  {
    id: "long-period-petrol-car", owner: "18-month period; bought a petrol car (130g/km) for £20,000 in the last six months",
    covers: [],
    base: longPeriod,
    natural: { why: "The Cars card's over-50g/km box, then how much fell in the second period.", entries: [{ step: ALLOWANCES, label: ["more than 50g/km of CO2"], pounds: 20_000 }, { step: ALLOWANCES, label: ["Of the cars over 50g/km"], pounds: 20_000 }] },
    belongs: "Special rate expenditure in the second period (s5, s104AA).",
    must: "Two returns; nothing in box 695 on the first.",
    expect: [{ returns: 2 }, { ...box.specialRatePool, absent: true }],
    status: HOLDS,
  },
  {
    id: "car-at-50g", owner: "Bought a plug-in hybrid for £25,000 (exactly 50g/km)",
    covers: [line("car.co2", "inside"), "car:up-to-50", figure("cars over 50g/km to the special rate pool (D6)", "outside")],
    natural: { why: "A car, not new-electric: the box for 50g/km or less where the form asks, else other cars.", entries: [{ step: ALLOWANCES, label: ["50g/km of CO2 or less", "Any other car"], pounds: 25_000 }] },
    belongs: "The main pool at 18% for a 2024–25 period: 50g/km or less (s104AA(4)).",
    must: "Box 705 £4,500; no AIA.",
    expect: [{ ...box.mainPool, pounds: 4_500 }, { ...box.aia, absent: true }], status: HOLDS,
  },
  {
    id: "second-hand-electric-car", owner: "Bought a second-hand electric car for £15,000",
    covers: [line("car.newAndUnused", "outside"), "car:second-hand-electric"],
    natural: { why: "The new-electric box says new; the other-car box names a second-hand electric one.", entries: [{ step: ALLOWANCES, label: ["50g/km of CO2 or less", "Any other car"], pounds: 15_000 }] },
    belongs: "The main pool: the first-year allowance needs a car unused and not second-hand (s45D CAA 2001).",
    must: "Box 705 £2,700; no first-year allowance.",
    expect: [{ ...box.mainPool, pounds: 2_700 }, { ...box.zeroEmissionCars, absent: true }], status: HOLDS,
  },
  {
    id: "new-electric-car", owner: "Bought a new electric car for £30,000",
    covers: [line("car.newAndUnused", "inside"), line("car.fyaLastDay", "inside"), "car:new-zero-emission", figure("ZERO_EMISSION_CAR_FYA_LAST_DAY", "inside")],
    natural: { why: "The box names new electric cars.", entries: [{ step: ALLOWANCES, label: ["New electric cars"], pounds: 30_000 }] },
    belongs: "100% first-year allowance for a new zero-emission car bought by 31 March 2027 (s45D); box 726 for a period beginning before 1 April 2026 (D6).",
    must: "Box 726 £30,000; nothing in the main pool.",
    expect: [{ ...box.zeroEmissionCars, pounds: 30_000 }, { ...box.mainPool, absent: true }], status: HOLDS,
  },
  {
    id: "car-no-emissions-figure", owner: "Bought a 1999 Land Rover; the logbook has no CO2 figure",
    covers: ["car:no-emissions-figure"],
    natural: { why: "A car: the other-car box, or 50g/km or less where the form asks (the owner doesn't know).", entries: [{ step: ALLOWANCES, label: ["50g/km of CO2 or less", "Any other car"], pounds: 8_000 }] },
    belongs: "No emissions figure and registered before 1 March 2001: main rate (GOV.UK 'Business cars').",
    must: "Box 705 £1,440.",
    expect: [{ ...box.mainPool, pounds: 1_440 }], status: HOLDS,
  },
  {
    id: "sold-car", owner: "Sold the company's hybrid car for £8,000; last year's computation carried £20,000 forward in the pool",
    covers: [excl("EQUIPMENT_EXCLUSIONS.carDisposal", "inside"), fact("carDisposal", "inside")],
    natural: {
      why: "The equipment sale box names a car of 50g/km or less sold (D28 amended 2026-12-08).",
      entries: [
        { step: ALLOWANCES, label: ["Equipment value carried forward"], pounds: 20_000 },
        { step: ALLOWANCES, label: ["including a car of 50g/km or less", "car sold"], pounds: 8_000 },
      ],
    },
    belongs: "Disposal value comes off the pool the car is in (s61 CAA 2001): the main pool for 50g/km or less.",
    must: "Box 705 £2,160 (18% of £12,000).",
    expect: [{ ...box.mainPool, pounds: 2_160 }], status: HOLDS,
  },
  {
    id: "sold-new-electric-car", owner: "Sold the electric car the company bought new two years ago",
    covers: [excl("EQUIPMENT_EXCLUSIONS.carDisposal", "outside"), fact("carDisposal", "outside")],
    natural: { why: "The equipment sale box, then the line under the cars.", entries: [{ step: ALLOWANCES, label: ["including a car of 50g/km or less", "car sold"], pounds: 12_000 }] },
    recognises: /electric car it bought new/,
    belongs: "A car relieved in full by the FYA: its disposal value is a balancing charge CTY does not model (D6).",
    must: "A named refusal.",
    expect: [{ signposted: /electric car it bought new/ }], status: HOLDS,
  },
  {
    id: "leased-petrol-car", owner: "Leased a petrol car (130g/km); the lease payments came to £4,000",
    covers: ["expense:vehicle-hire", "plant:not-leased", line("carHire.co2", "inside"), figure("CAR_HIRE_DISALLOWED_FRACTION", "inside")],
    natural: {
      why: "A lease is a running cost: the Motor and travel row, then the car figure on the costs-that-can't-be-claimed card (D30).",
      entries: [{ step: INCOME, label: ["Motor and travel"], pounds: 4_000, add: true }, { step: INCOME, label: ["Lease or hire payments"], pounds: 4_000 }],
    },
    belongs: "15% of the hire of a car over 50g/km is disallowed (s56 CTA 2009; HMRC BIM47714).",
    must: "CTY adds back £600, with no arithmetic from the owner: box 155 £86,600.",
    expect: [{ ...box.tradingProfits, pounds: 86_600 }], status: HOLDS,
  },
  {
    id: "leased-electric-car", owner: "Leased an electric car; the lease payments came to £4,000",
    covers: [line("carHire.co2", "outside"), figure("CAR_HIRE_DISALLOWED_FRACTION", "outside")],
    natural: {
      why: "The Motor and travel row; the car figure asks only about a car over 50g/km, so the owner leaves it at zero.",
      entries: [{ step: INCOME, label: ["Motor and travel"], pounds: 4_000, add: true }],
    },
    belongs: "A car of 50g/km or less is outside the restriction (s56 CTA 2009; HMRC BIM47745): the whole lease is allowable.",
    must: "Nothing added back: box 155 £86,000.",
    expect: [{ ...box.tradingProfits, pounds: 86_000 }], status: HOLDS,
  },
  {
    id: "motorcycle", owner: "Bought a motorbike for deliveries, £6,000",
    covers: ["car:motorcycle"],
    natural: { why: "The Equipment card names motorcycles.", entries: [{ step: ALLOWANCES, label: EQUIPMENT, pounds: 6_000 }] },
    belongs: "Not a car (s268A CAA 2001): plant, the AIA.",
    must: "Box 690 £6,000.",
    expect: [{ ...box.aia, pounds: 6_000 }], status: HOLDS,
  },
  plant("van", "Bought a van for £18,000", [line("car.orVan", "inside"), "car:van", q("taxPath.confirmedNoExclusions", true)], 18_000,
    "Plant; a van is not a car, being built to carry goods (s268A CAA 2001), so it takes the AIA (s38A)."),

  // ======== Equipment, fixtures and buildings ========
  also(plant("laptop", "Bought a laptop for £1,200", [line("plant.integralFeature", "inside"), "plant:kept-for-use", "listC:8"], 1_200, "Plant (CAA 2001 s23 List C item 8); the AIA (s38A)."),
    "The accounts carry it as a fixed asset, so the balance sheet's fixed assets rise too.", [{ step: BALANCE, label: ["Things the company keeps and uses (fixed assets)"], pounds: 1_200, add: true }]),
  plant("machine", "Bought a lathe for the workshop, £9,000", ["listC:1", "plant:demolition"], 9_000, "Machinery (s23 List C item 1); the AIA. Demolishing old plant adds to the cost of the new (s26), the same box."),
  plant("shop-counter", "Fitted the shop with a counter and display shelving, £4,000", ["listC:4"], 4_000, "Display equipment and counters (s23 List C item 4)."),
  plant("office-furniture", "Bought desks, chairs and a fridge for the office, £3,000", ["listC:5", "listC:9"], 3_000, "Furniture, fridges (s23 List C items 5 and 9)."),
  plant("safe-and-alarm", "Bought a safe and a burglar alarm, £1,500", ["listC:11", "listC:12"], 1_500, "Burglar alarms and safes (s23 List C items 11, 12)."),
  plant("partitions", "Bought moveable partition screens for the office, £2,000", ["listC:13"], 2_000, "Moveable partitions intended to be moved (s23 List C item 13)."),
  plant("shop-sign", "Put up a new shop sign, £1,800", ["listC:15"], 1_800, "Signs and displays (s23 List C item 15)."),
  fixture("solar-panels", "Put solar panels on the workshop roof, £7,000", ["pool:solar-panels"], 7_000,
    "Special rate expenditure (GOV.UK 'Rates and pools'), which the AIA covers (CAA 2001 s38A with s38B).", true),
  fixture("air-conditioning", "Had an air-conditioning unit fitted in the office, £8,000", [line("plant.integralFeature", "outside"), figure("fixtures to the special rate pool (D6)", "inside"), "integral:air-conditioning", "plant:integral-features", q("taxPath.confirmedNoExclusions", false)], 8_000,
    "An integral feature (CAA 2001 s33A(5)), special rate expenditure (s104A(1)(b)), which the AIA covers (s38A with s38B).", true),
  fixture("new-boiler", "Replaced the office's heating with a new boiler and radiators, £6,000", ["integral:heating", "integral:water"], 6_000,
    "Space and water heating: an integral feature (s33A), special rate, AIA (s38A). Replacing more than half of an integral feature is capital (s33B).", true),
  fixture("rewiring", "Had the office rewired with new lighting, £5,000", ["integral:electrical", "listA:mains-services"], 5_000,
    "Electrical systems including lighting: an integral feature (s33A), taken out of List A's mains services, special rate, AIA.", true),
  fixture("lift", "Had a passenger lift put in the shop, £40,000", ["integral:lifts"], 40_000,
    "Lifts are an integral feature (CAA 2001 s33A(5)), special rate expenditure, which the AIA covers (s38A with s38B). The shaft is part of the building (s21 List A item 5).", true),
  fixture("solar-shading", "Fitted external sun blinds over the shop front, £3,000", ["integral:solar-shading"], 3_000,
    "External solar shading is an integral feature (s33A(5)), special rate, which the AIA covers.", true),
  fixture("salon-cold-water", "Had new cold-water pipes run to the salon's basins, £1,800", ["integral:water"], 1_800,
    "A cold water system: an integral feature (s33A(1)(b)), special rate, AIA (s38A). The basins themselves are plant (s23 List C item 5).", true),
  fixture("fitted-kitchen", "Fitted a staff kitchen with sink and units, £5,000", ["plant:fitted-kitchen", "plant:bathroom-suite"], 5_000,
    "A fixture that is plant (GOV.UK 'What you can claim on'; s23 List C item 5: sinks, sanitary ware): main pool, AIA.", false),
  fixture("network-cabling", "Had network cabling and CCTV put in for the office, £2,500", [figure("fixtures to the special rate pool (D6)", "outside"), "listC:8", "plant:fire-alarm-cctv", "listC:10"], 2_500,
    "Computer, telecommunication and surveillance systems including their wiring (s23 List C item 8): main pool plant, not an integral feature; AIA.", false),

  {
    id: "roof-insulation", owner: "Insulated the workshop roof, £4,000",
    covers: ["pool:thermal-insulation"],
    natural: { why: "The Equipment card's figure for things built into a building names insulation.", entries: [{ step: ALLOWANCES, label: EQUIPMENT, pounds: 4_000 }] },
    belongs: "Thermal insulation added to a building used in the trade is special rate expenditure on plant (CAA 2001 s28, s104A(1)(a)), which the AIA covers (s38A); an improvement, not a repair (BIM35445).",
    must: "Box 690 £4,000; box 155 £86,000, the trading profit after the allowance.",
    expect: [{ ...box.aia, pounds: 4_000 }, profitAfter(4_000)], status: HOLDS,
  },
  {
    id: "building-alteration", owner: "Had builders knock two rooms into one and put up a partition, £6,000",
    covers: ["listA:walls-doors-windows", "expense:repairs"],
    natural: {
      why: "The accounts put the builder's bill in repairs; the costs-that-can't-be-claimed card's last line names improvements to a building.",
      entries: [{ step: INCOME, label: ["Repairs and maintenance"], pounds: 6_000, add: true }, { step: INCOME, label: ["Anything else in the expenses"], pounds: 6_000 }],
    },
    belongs: "An alteration that improves the building is capital (BIM35445; s53 CTA 2009), and walls are not plant (CAA 2001 s21 List A item 1). The structures and buildings allowance (Part 2A) is a claim CTY does not make.",
    must: "Not deducted: box 155 stays £90,000.",
    expect: [profitAfter(0), { ...box.aia, absent: true }], status: HOLDS,
  },
  {
    id: "doorway-for-machine", owner: "Widened the workshop doorway to get the new lathe in, £2,000",
    covers: ["plant:alteration-for-plant", "listC:22"],
    natural: {
      why: "The accounts put the builder's bill in repairs. Nothing on the form now says work to fit equipment goes under Equipment, and the costs-that-can't-be-claimed card's last line names improvements to a building.",
      entries: [{ step: INCOME, label: ["Repairs and maintenance"], pounds: 2_000, add: true }, { step: INCOME, label: ["Anything else in the expenses"], pounds: 2_000 }],
    },
    belongs: "An alteration to a building to install plant is plant expenditure (CAA 2001 s25), so it takes the AIA (box 690), not a deduction.",
    must: "Box 690 £2,000; box 155 £88,000, the trading profit after the allowance.",
    expect: [{ ...box.aia, pounds: 2_000 }, profitAfter(2_000)],
    status: { finding: "Added back with no allowance: the repairs row's pointer to Equipment left with the per-row hints.", found: "2026-12-07", plan: "1.13" },
  },
  notPlant("bought-workshop", "Bought a small workshop for the business, £150,000", ["plant:not-buildings"], 150_000, "A building is not plant (CAA 2001 s21); the structures and buildings allowance (Part 2A) is a claim CTY does not make."),
  notPlant("bought-land", "Bought the plot next door for parking, £40,000", ["plant:not-land"], 40_000, "Land is not plant (CAA 2001 s21–s22)."),
  notPlant("car-park", "Had a car park laid behind the unit, £12,000", ["plant:not-structures"], 12_000, "A park for vehicles is a structure (CAA 2001 s22 List B item 2), not plant."),
  notPlant("karaoke", "Bought a karaoke machine for client parties, £2,000", ["plant:not-entertainment", "cato:adjust-entertaining"], 2_000, "Plant used for business entertainment takes no allowance (CAA 2001 s269; s1298 CTA 2009)."),
  {
    id: "director-laptop", owner: "I gave the company the laptop I already owned; it would sell for £1,000",
    covers: ["aia:owned-before", "aia:gift"],
    natural: { why: "The Equipment card's box for equipment a director brought in, at its value when the business started using it.", entries: [{ step: ALLOWANCES, label: ["owned before the business started using them"], pounds: 1_000 }] },
    belongs: "No AIA on an item given or owned before (CAA 2001 s38B; GOV.UK 'Annual investment allowance'); it joins the main pool at market value (s14).",
    must: "No AIA: box 690 absent; box 705 £180 (18% of £1,000).",
    expect: [{ ...box.aia, absent: true }, { ...box.mainPool, pounds: 180 }], status: HOLDS,
  },
  {
    id: "sole-trade-van", owner: "I incorporated my sole trade; the van it used, bought for £20,000, would sell for £12,000 when the company took it over",
    covers: [],
    natural: { why: "The same box: the van came in from the sole trade, at what it would sell for, which is less than it cost.", entries: [{ step: ALLOWANCES, label: ["owned before the business started using them"], pounds: 12_000 }] },
    belongs: "A succession: the van passes at market value (CAA 2001 s265), with no AIA (s38B), unless the two elect for its tax value (s266).",
    must: "No AIA: box 690 absent; box 705 £2,160 (18% of £12,000).",
    expect: [{ ...box.aia, absent: true }, { ...box.mainPool, pounds: 2_160 }], status: HOLDS,
  },
  {
    id: "sold-van", owner: "Sold the old van for £5,000; everything in the pool was claimed in earlier years",
    covers: [excl("SITUATION_EXCLUSIONS.gains", "inside"), fact("gains", "inside")],
    natural: { why: "The Equipment card names vans and asks for money received for equipment sold.", entries: [{ step: ALLOWANCES, label: ["Money received for equipment sold"], pounds: 5_000 }] },
    belongs: "Disposal value comes off the main pool (s61 CAA 2001); with a nil pool the excess is a balancing charge (s55). Plant sold below cost is no chargeable gain.",
    must: "Box 710 £5,000 balancing charge.",
    expect: [{ ...box.mainPoolCharge, pounds: 5_000 }], status: HOLDS,
  },
  {
    id: "aia-at-cap", owner: "Fitted out a new production line for £1,000,000",
    covers: [figure("fyParams().aiaCap", "inside")],
    natural: { why: "Machinery: the Equipment card.", entries: [{ step: ALLOWANCES, label: EQUIPMENT, pounds: 1_000_000 }] },
    belongs: "The AIA up to £1,000,000 a year (CAA 2001 s51A(5)).",
    must: "Box 690 £1,000,000.",
    expect: [{ ...box.aia, pounds: 1_000_000 }], status: HOLDS,
  },
  {
    id: "aia-over-cap", owner: "Fitted out a new production line for £1,000,100",
    covers: [figure("fyParams().aiaCap", "outside")],
    natural: { why: "Machinery: the Equipment card.", entries: [{ step: ALLOWANCES, label: EQUIPMENT, pounds: 1_000_100 }] },
    belongs: "The excess over £1,000,000 joins the main pool at 18% (s51A, s56).",
    must: "Box 690 £1,000,000; box 705 £1,000,018: the main pool's allowances include the AIA claimed on it (CT600 guide, box 705).",
    expect: [{ ...box.aia, pounds: 1_000_000 }, { ...box.mainPool, pounds: 1_000_018 }], status: HOLDS,
  },
  {
    id: "pool-wda-2025", owner: "Last year's computation carried £10,000 forward in the pool; no purchases in the year to March 2026",
    covers: [figure("fyParams().mainPoolWdaRate", "inside"), figure("short-period WDA (compute.ts)", "outside")],
    base: (input) => { input.company.periodStart = "2025-04-01"; input.company.periodEnd = "2026-03-31"; },
    natural: { why: "The Equipment card's carried-forward box.", entries: [{ step: ALLOWANCES, label: ["Equipment value carried forward"], pounds: 10_000 }] },
    belongs: "18% for a period ending by 31 March 2026 (CAA 2001 s56(1)).",
    must: "Box 705 £1,800.",
    expect: [{ ...box.mainPool, pounds: 1_800 }], status: HOLDS,
  },
  {
    id: "pool-wda-straddle", owner: "£10,000 in the pool; our year runs October 2025 to September 2026",
    covers: [figure("fyParams().mainPoolWdaRate", "outside")],
    base: (input) => { input.company.periodStart = "2025-10-01"; input.company.periodEnd = "2026-09-30"; },
    natural: { why: "The Equipment card's carried-forward box.", entries: [{ step: ALLOWANCES, label: ["Equipment value carried forward"], pounds: 10_000 }] },
    belongs: "A hybrid rate for a period spanning 1 April 2026: 182/365 × 18 + 183/365 × 14 = 15.9945, rounded up to 2 decimal places, 16.00% (GOV.UK 'Calculate your hybrid rate of writing down allowance', step 8).",
    must: "Box 705 £1,600.",
    expect: [{ ...box.mainPool, pounds: 1_600 }],
    status: HOLDS,
  },
  {
    id: "pool-wda-short-period", owner: "£10,000 in the pool; our first accounts ran six months, April to September 2025",
    covers: [figure("short-period WDA (compute.ts)", "inside")],
    base: (input) => { input.company.periodStart = "2025-04-01"; input.company.periodEnd = "2025-09-30"; },
    natural: { why: "The Equipment card's carried-forward box.", entries: [{ step: ALLOWANCES, label: ["Equipment value carried forward"], pounds: 10_000 }] },
    belongs: "18% scaled by the period's 183 days over 365 (CAA 2001 s56(3); CTM03955): £902.47, the most that may be claimed.",
    must: "Box 705 £902.",
    expect: [{ ...box.mainPool, pounds: 902 }], status: HOLDS,
  },

  // ======== Income ========
  {
    id: "bank-interest", owner: "Earned £150 interest on the business bank account",
    covers: [excl("SITUATION_EXCLUSIONS.financialCompany", "inside"), fact("financialCompany", "inside")],
    natural: { why: "The interest line names bank interest.", entries: [{ step: INCOME, label: ["interest received", "Other income"], pounds: 150 }] },
    belongs: "A non-trading loan relationship credit (CTA 2009 Part 5), box 170.",
    must: "Box 170 £150.",
    expect: [{ ...box.interest, pounds: 150 }], status: HOLDS,
  },
  {
    id: "grant", owner: "Got a £3,000 grant from the council to support the business",
    covers: [],
    natural: { why: "The note under the interest line says a grant towards running the business goes in turnover.", entries: [{ step: INCOME, label: ["Turnover"], pounds: 3_000, add: true }] },
    belongs: "A revenue grant to a trade is a trading receipt (HMRC BIM40451; s102 CTA 2009), so it belongs in trading profits, box 155.",
    must: "Box 155 £93,000; nothing in box 170, which is interest.",
    expect: [{ ...box.tradingProfits, pounds: 93_000 }, { ...box.interest, absent: true }], status: HOLDS,
  },  {
    id: "equipment-grant", owner: "Got £2,000 from the council towards a £5,000 machine",
    covers: [],
    natural: { why: "The note under the interest line says a grant towards equipment comes off what it cost.", entries: [{ step: ALLOWANCES, label: EQUIPMENT, pounds: 3_000 }] },
    belongs: "Expenditure met by a public grant is not qualifying expenditure (CAA 2001 s532): the AIA is on the £3,000 the company paid.",
    must: "Box 690 £3,000; the grant is not income.",
    expect: [{ ...box.aia, pounds: 3_000 }, profitAfter(3_000), { ...box.interest, absent: true }], status: HOLDS,
  },

  {
    id: "rent-parking", owner: "Let a parking space behind the office for £1,200 a year; £200 of costs",
    covers: [refusal("property.beyond-incidental", "inside"), refusal("property.loss", "inside"), refusal("property.sole-activity", "inside"),
      excl("PROPERTY_EXCLUSIONS.overseas", "inside"), excl("PROPERTY_EXCLUSIONS.furnishedHolidayLetting", "inside"), excl("PROPERTY_EXCLUSIONS.borrowingInterest", "inside"),
      fact("propertyOverseas", "inside"), fact("propertyFhl", "inside"), fact("propertyBorrowing", "inside"), fact("propertyOnly", "inside"),
      q("property.confirmedIncidental", true), "cato:property-pages"],
    natural: { why: "The Income from UK property card names rent.", entries: [{ step: INCOME, label: ["Gross property income"], pounds: 1_200 }, { step: INCOME, label: ["Property expenses"], pounds: 200 }] },
    belongs: "A UK property business (CTA 2009 Part 4), box 190, within CATO's incidental line (D5).",
    must: "Box 190 £1,000.",
    expect: [{ ...box.property, pounds: 1_000 }], status: HOLDS,
  },
  {
    id: "rent-at-limit", owner: "Let the flat above the shop for £5,200 a year",
    covers: [refusal("property.beyond-incidental", "inside")],
    natural: { why: "The property card names rent.", entries: [{ step: INCOME, label: ["Gross property income"], pounds: 5_200 }] },
    belongs: "Within CATO's £5,200 line (D5).",
    must: "Box 190 £5,200.",
    expect: [{ ...box.property, pounds: 5_200 }], status: HOLDS,
  },
  {
    id: "rent-over-limit", owner: "Let the flat above the shop for £5,201 a year",
    covers: [refusal("property.beyond-incidental", "outside")],
    natural: { why: "The property card names rent.", entries: [{ step: INCOME, label: ["Gross property income"], pounds: 5_201 }] },
    belongs: "Beyond CATO's incidental line, refused by name (D5).",
    must: "Refused by name.",
    expect: [{ refusedCode: "scope.property.beyond-incidental" }], status: HOLDS,
  },
  {
    id: "rent-loss", owner: "Let the storeroom for £1,000 but spent £1,001 doing it up",
    covers: [refusal("property.loss", "outside")],
    natural: { why: "The property card.", entries: [{ step: INCOME, label: ["Gross property income"], pounds: 1_000 }, { step: INCOME, label: ["Property expenses"], pounds: 1_001 }] },
    belongs: "A property loss: outside CATO's line (D5).",
    must: "Refused by name.",
    expect: [{ refusedCode: "scope.property.loss" }], status: HOLDS,
  },
  {
    id: "rent-only", owner: "The company stopped trading and only lets out its unit now",
    covers: [refusal("property.sole-activity", "outside"), fact("propertyOnly", "outside")],
    base: (input) => { input.income.turnover = 0; input.expenses.generalAdmin.total = 0; },
    natural: { why: "No sales; the property card.", entries: [{ step: INCOME, label: ["Gross property income"], pounds: 1_000 }] },
    belongs: "A property business without a trade: outside CATO's single-trade line (D5).",
    must: "Refused by name.",
    expect: [{ refusedCode: "scope.property.sole-activity" }], status: HOLDS,
  },
  {
    id: "rent-and-loan-interest", owner: "Let a parking space for £1,000, and the company pays interest on a business loan",
    covers: [excl("PROPERTY_EXCLUSIONS.borrowingInterest", "inside"), fact("propertyBorrowing", "inside")],
    natural: { why: "The property card, and interest in the expense grid. The loan is not for the property, so the owner ticks that none of the property card's list applies.", entries: [{ step: INCOME, label: ["Gross property income"], pounds: 1_000 }, { step: INCOME, label: ["Bank charges and interest payable"], pounds: 100 }] },
    belongs: "Interest on a loan for the trade is a trading expense (CTA 2009 s297); the property card's list names interest on borrowing for the property, which is refused there (D5, amended 2026-12-08).",
    must: "Box 190 £1,000; the interest reduces the trading profit, to £89,900.",
    expect: [{ ...box.property, pounds: 1_000 }, profitAfter(100)], status: HOLDS,
  },
  {
    id: "rent-spain", owner: "The company lets out a flat it owns in Spain for £3,000",
    covers: [excl("PROPERTY_EXCLUSIONS.overseas", "outside"), fact("propertyOverseas", "outside"), q("property.confirmedIncidental", false)],
    natural: { why: "The property card's rent line, then its list.", entries: [{ step: INCOME, label: ["Gross property income"], pounds: 3_000 }] },
    recognises: /outside the UK/,
    belongs: "An overseas property business (CTA 2009 s206): outside CTY.",
    must: "A named refusal at the card.",
    expect: [{ signposted: /outside the UK/ }], status: HOLDS,
  },
  {
    id: "holiday-let", owner: "We let a holiday cottage for £4,000 in the year to March 2025",
    covers: [excl("PROPERTY_EXCLUSIONS.furnishedHolidayLetting", "outside"), fact("propertyFhl", "outside")],
    natural: { why: "The property card's rent line, then its list.", entries: [{ step: INCOME, label: ["Gross property income"], pounds: 4_000 }] },
    recognises: /holiday let/,
    belongs: "Furnished holiday lettings had their own rules until April 2025.",
    must: "A named refusal at the card.",
    expect: [{ signposted: /holiday let/ }], status: HOLDS,
  },
  {
    id: "rent-mortgage", owner: "The flat we let has a mortgage on it",
    covers: [excl("PROPERTY_EXCLUSIONS.borrowingInterest", "outside"), fact("propertyBorrowing", "outside")],
    natural: { why: "The property card's rent line, then its list.", entries: [{ step: INCOME, label: ["Gross property income"], pounds: 3_000 }] },
    recognises: /interest on borrowing/,
    belongs: "Property finance costs are a loan relationship debit (CTA 2009 Part 5), outside CATO's line.",
    must: "A named refusal at the card.",
    expect: [{ signposted: /interest on borrowing/ }], status: HOLDS,
  },
  {
    id: "owns-flat", owner: "The company owns a flat",
    covers: [q("balanceSheet.ownsResidentialProperty", true)],
    natural: { why: "The balance sheet asks about residential property.", entries: [{ step: BALANCE, tick: "owns residential property" }] },
    belongs: "A company owning a dwelling may owe the Annual Tax on Enveloped Dwellings (D7).",
    must: "A warning.",
    expect: [{ warns: /Annual Tax on Enveloped Dwellings|ATED/ }], status: HOLDS,
  },

  // ======== Donations ========
  {
    id: "donation-in-accounts", owner: "Gave £500 to a charity; the bookkeeping put it in sundry expenses",
    covers: ["cato:adjust-donations"],
    natural: {
      why: "The expense grid asks for the total from the accounts, so the £500 is in Other expenses; the costs HMRC doesn't allow list donations to charities.",
      entries: [
        { step: INCOME, label: ["Other expenses"], pounds: 500, add: true },
        { step: INCOME, label: ["Donations to charities and Community Amateur Sports Clubs (CASCs)"], pounds: 500 },
      ],
    },
    belongs: "A qualifying charitable donation, deducted from total profits (CTA 2010 Part 6, s189), box 305; never a trading expense.",
    must: "Box 305 £500, box 155 £90,000, box 315 £89,500: counted once.",
    expect: [{ ...box.donations, pounds: 500 }, profitAfter(0), { ...box.chargeable, pounds: 89_500 }], status: HOLDS,
  },
  {
    id: "donation-sports-club", owner: "Gave £300 to the local amateur football club, a registered CASC, and got nothing back",
    covers: [],
    natural: { why: "The payment is in the accounts' expenses; the costs HMRC doesn't allow list CASCs.", entries: [{ step: INCOME, label: ["Other expenses"], pounds: 300, add: true }, { step: INCOME, label: ["Donations to charities and Community Amateur Sports Clubs (CASCs)"], pounds: 300 }] },
    belongs: "A qualifying donation to a CASC (CTA 2010 Part 6), box 305.",
    must: "Box 305 £300.",
    expect: [{ ...box.donations, pounds: 300 }], status: HOLDS,
  },
  {
    id: "grassroots-body", owner: "Paid £1,000 to the county FA's grassroots fund",
    covers: ["cato:grassroots"],
    natural: { why: "The payment is in the accounts' expenses; the costs HMRC doesn't allow list payments through a sport governing body.", entries: [{ step: INCOME, label: ["Other expenses"], pounds: 1_000, add: true }, { step: INCOME, press: "Did the company pay towards grassroots sport?" }, { step: INCOME, label: ["through a qualifying sport governing body"], pounds: 1_000 }] },
    belongs: "Grassroots sport relief (CTA 2010 Part 6 Chapter 2A), box 305.",
    must: "Box 305 £1,000.",
    expect: [{ ...box.donations, pounds: 1_000 }], status: HOLDS,
  },
  {
    id: "grassroots-direct-at-cap", owner: "Paid the junior rugby club £2,500 for new kit, directly",
    covers: [line("grassroots.directCap", "inside"), figure("GRASSROOTS_DIRECT_CAP", "inside")],
    natural: { why: "The payment is in the accounts' expenses; the costs HMRC doesn't allow list direct grassroots payments.", entries: [{ step: INCOME, label: ["Other expenses"], pounds: 2_500, add: true }, { step: INCOME, press: "Did the company pay towards grassroots sport?" }, { step: INCOME, label: ["Direct grassroots sport payments"], pounds: 2_500 }] },
    belongs: "Direct grassroots payments relieved up to £2,500 a year (CTA 2010 s217A(9)).",
    must: "Box 305 £2,500.",
    expect: [{ ...box.donations, pounds: 2_500 }], status: HOLDS,
  },
  {
    id: "grassroots-direct-over-cap", owner: "Paid the junior rugby club £3,000 directly",
    covers: [line("grassroots.directCap", "outside"), figure("GRASSROOTS_DIRECT_CAP", "outside")],
    natural: { why: "The payment is in the accounts' expenses; the costs HMRC doesn't allow list direct grassroots payments.", entries: [{ step: INCOME, label: ["Other expenses"], pounds: 3_000, add: true }, { step: INCOME, press: "Did the company pay towards grassroots sport?" }, { step: INCOME, label: ["Direct grassroots sport payments"], pounds: 3_000 }] },
    belongs: "Relief capped at £2,500 (s217A(9)).",
    must: "Box 305 £2,500.",
    expect: [{ ...box.donations, pounds: 2_500 }], status: HOLDS,
  },
  {
    id: "sponsorship", owner: "Sponsored the local football club's shirts for £1,000, with the company's logo on them",
    covers: ["expense:website"],
    natural: { why: "The donations line asks only what got nothing back; its less common cases say sponsorship can be claimed and stays in advertising, off the list.", entries: [{ step: INCOME, label: ["Advertising and promotion"], pounds: 1_000 }] },
    belongs: "A trading expense when wholly for the trade (s54 CTA 2009; HMRC BIM42555), not a donation.",
    must: "Box 155 £89,000; nothing in box 305.",
    expect: [profitAfter(1_000), { ...box.donations, absent: true }], status: HOLDS,
  },

  // ======== Expenses ========
  expense("stock", "Bought £20,000 of stock to sell", ["expense:stock"], "Cost of sales", 20_000, "Trading stock is a deductible cost (s54 CTA 2009; GOV.UK expenses: things you buy to sell)."),
  expense("subcontractors", "Paid a freelance developer £8,000", ["expense:subcontractors"], "Staff costs", 8_000, "Subcontractors (GOV.UK expenses: staff)."),
  expense("employer-nic", "Paid £1,500 employer's National Insurance", ["expense:employer-nic"], "Staff costs", 1_500, "Employer's NIC (GOV.UK expenses: staff)."),
  expense("office-rent", "Rented a small office for £6,000 a year", ["expense:premises-rent"], "Premises costs", 6_000, "Rent of business premises (GOV.UK expenses: office and property)."),
  expense("rates-utilities", "Paid £2,000 business rates and electricity", ["expense:rates-utilities"], "Premises costs", 2_000, "Business rates and utilities (GOV.UK expenses)."),
  expense("insurance", "Paid £900 for the business's insurance", ["expense:property-insurance", "expense:insurance-bank"], "Premises costs", 900, "Insurance (GOV.UK expenses)."),
  expense("stationery-phone", "Spent £700 on stationery, phones and broadband", ["expense:stationery", "expense:phone-internet"], "General administrative expenses", 700, "Office costs (GOV.UK expenses)."),
  expense("software-subscription", "Paid £600 for accounting and design software subscriptions", ["expense:software"], "General administrative expenses", 600, "Software on subscription (GOV.UK expenses)."),
  expense("journals", "Paid £150 for a trade journal and a professional body", ["expense:subscriptions"], "General administrative expenses", 150, "Subscriptions (GOV.UK expenses)."),
  expense("training", "Sent the team on a £1,200 refresher course", ["expense:training"], "Other expenses", 1_200, "Training to update skills (GOV.UK expenses)."),
  expense("uniforms", "Bought £400 of branded uniforms", ["expense:uniform"], "Other expenses", 400, "Uniforms and protective clothing (GOV.UK expenses: clothing)."),
  expense("fuel-servicing", "Spent £2,000 on the van's fuel, insurance and servicing", ["expense:vehicle-running"], "Motor and travel", 2_000, "Vehicle running costs (GOV.UK expenses: travel)."),
  expense("business-trip", "Train fares and a hotel for a client visit, £450", ["expense:fares-hotels"], "Motor and travel", 450, "Business travel (GOV.UK expenses: travel)."),
  expense("accountant", "Paid an accountant £800 to check the books", [], "Legal and professional fees", 800, "A revenue professional fee (s54 CTA 2009)."),
  expense("bank-charges", "Paid £120 in bank charges", [], "Bank charges and interest payable", 120, "Financial costs (GOV.UK expenses)."),
  expense("loan-interest", "Paid £600 interest on a bank loan for the business", [], "Bank charges and interest payable", 600, "A trading loan relationship debit (s297 CTA 2009)."),
  expense("home-office", "The company pays me £312 a year for using my home as an office", ["expense:home-office"], "Premises costs", 312, "The business part of home costs (GOV.UK expenses)."),
  expense("van-repair", "Repaired the van's gearbox, £1,100", [], "Repairs and maintenance", 1_100, "Repairs and maintenance of equipment (GOV.UK expenses)."),
  expense("director-salary", "Paid myself a £12,570 salary through payroll", [], "Staff costs", 12_570, "A trading expense (s54 CTA 2009)."),
  {
    id: "dividends", owner: "Paid myself £20,000 in dividends",
    covers: [],
    natural: { why: "The balance sheet asks for dividends paid to shareholders.", entries: [{ step: BALANCE, label: ["Dividends paid to shareholders"], pounds: 20_000 }] },
    belongs: "A distribution, not an expense (s1000 CTA 2010).",
    must: "Box 155 stays £90,000.",
    expect: [profitAfter(0)], status: HOLDS,
  },
  {
    id: "depreciation", owner: "The accounts depreciated the equipment by £2,000",
    covers: ["cato:adjust-depreciation"],
    natural: { why: "The grid has a depreciation row, always disallowable.", entries: [{ step: INCOME, label: ["Depreciation and losses on disposal"], pounds: 2_000 }] },
    belongs: "Depreciation is not deductible; capital allowances take its place.",
    must: "Box 155 stays £90,000.",
    expect: [profitAfter(0)], status: HOLDS,
  },
  {
    id: "loss-on-sale", owner: "Sold the old printer for less than its book value: a £300 loss in the accounts",
    covers: ["cato:adjust-disposal-loss"],
    natural: { why: "The grid's row names losses on disposal.", entries: [{ step: INCOME, label: ["Depreciation and losses on disposal"], pounds: 300 }] },
    belongs: "An accounting loss on a capital asset is not deductible.",
    must: "Box 155 stays £90,000.",
    expect: [profitAfter(0)], status: HOLDS,
  },
  disallowed("client-entertaining", "Took clients out to dinner, £400", [], "Other expenses", 400, "Entertaining clients", "Business entertainment is disallowed (s1298 CTA 2009)."),
  disallowed("parking-fine", "Paid a £100 parking fine on the van", ["expense:not-fines", "cato:adjust-fines"], "Motor and travel", 100, "Fines and penalties", "Fines are not deductible (GOV.UK expenses: travel)."),
  disallowed("home-to-work", "Claimed £600 for my drive from home to the office", ["expense:not-home-to-work"], "Motor and travel", 600, "Anything else in the expenses", "Travel between home and the usual workplace is not business travel (GOV.UK expenses: travel). Paid for a director, it is not allowable unless it is reported to HMRC as the director's benefit, when it is pay the company may deduct (GOV.UK 'Expenses and benefits for employers'); otherwise it is the director's own cost, owed to the company, not the company's expense (CTA 2009 s54)."),
  disallowed("everyday-clothing", "Bought a suit for client meetings, £500", ["expense:not-everyday-clothing"], "Other expenses", 500, "Anything else in the expenses", "Everyday clothing is a personal cost (GOV.UK expenses: clothing). Paid for a director, it is not allowable unless it is reported to HMRC as the director's benefit, when it is pay the company may deduct (GOV.UK 'Expenses and benefits for employers'); otherwise it is the director's own cost, owed to the company, not the company's expense (CTA 2009 s54)."),
  disallowed("nanny", "The company paid my nanny £3,000", ["expense:not-domestic-help"], "Staff costs", 3_000, "Anything else in the expenses", "Childcare is a personal cost (GOV.UK expenses: staff). Paid for a director, it is not allowable unless it is reported to HMRC as the director's benefit, when it is pay the company may deduct (GOV.UK 'Expenses and benefits for employers'); otherwise it is the director's own cost, owed to the company, not the company's expense (CTA 2009 s54)."),
  disallowed("legal-on-purchase", "Paid a solicitor £2,000 for buying the workshop", ["cato:adjust-legal"], "Legal and professional fees", 2_000, "Fees for buying a building or land", "Legal fees on acquiring a capital asset are capital (BIM35000 onwards; CATO's adjustment list)."),
  {
    id: "unpaid-bonus", owner: "Accrued a £5,000 staff bonus at the year end, paid ten months later",
    covers: ["cato:adjust-unpaid-remuneration"],
    natural: {
      why: "It is in the accounts' staff costs; the costs-that-can't-be-claimed card names pay still unpaid nine months after the period end.",
      entries: [{ step: INCOME, label: ["Staff costs"], pounds: 5_000, add: true }, { step: INCOME, label: ["Pay or bonuses still unpaid"], pounds: 5_000 }],
    },
    belongs: "Remuneration unpaid nine months after the period end is deductible only when paid (s1288 CTA 2009).",
    must: "Added back: box 155 stays £90,000.",
    expect: [profitAfter(0)], status: HOLDS,
  },

  // ======== Losses ========
  {
    id: "loss", owner: "A bad year: £10,000 in, £25,000 out",
    covers: [],
    natural: { why: "The figures themselves.", entries: [{ step: INCOME, label: ["Turnover"], pounds: 10_000 }, { step: INCOME, label: ["Staff costs"], pounds: 15_000 }] },
    belongs: "A trading loss (CTA 2010 s45A), box 780, carried forward unless claimed.",
    must: "Box 780 £15,000.",
    expect: [{ ...box.lossArising, pounds: 15_000 }], status: HOLDS,
  },
  {
    id: "loss-with-interest", owner: "A loss of £15,000, and £500 of bank interest; I'd like to use the loss now",
    covers: [q("losses.claimAgainstSamePeriod", true), "cato:relief-same-period"],
    base: lossYear,
    natural: {
      why: "The figures; the form then offers the claim.",
      entries: [{ step: INCOME, label: ["interest received", "Other income"], pounds: 500 }, { step: ALLOWANCES, tick: "Set it against this period's other income" }],
    },
    belongs: "A loss set against the period's other profits (CTA 2010 s37(3)(a)).",
    must: "Box 275 £500.",
    expect: [{ ...box.lossesThisPeriod, pounds: 500 }], status: HOLDS,
  },
  {
    id: "loss-and-interest-kept", owner: "A loss of £15,000 and £500 of bank interest; I'll keep the loss for next year",
    covers: [q("losses.claimAgainstSamePeriod", false)],
    base: lossYear,
    natural: { why: "The claim is offered; the owner leaves it.", entries: [{ step: INCOME, label: ["interest received", "Other income"], pounds: 500 }] },
    belongs: "Unclaimed, the loss carries forward (CTA 2010 s45A); the interest is taxed.",
    must: "Box 780 £15,000; box 170 £500.",
    expect: [{ ...box.lossArising, pounds: 15_000 }, { ...box.interest, pounds: 500 }], status: HOLDS,
  },
  {
    id: "loss-carry-back", owner: "A loss of £15,000 this year; last year we made £20,000 and paid tax on it",
    covers: [q("losses.carryBack", true), "cato:relief-carry-back", refusal("long-period.carry-back", "inside"), q("repayment", true)],
    base: lossYear,
    natural: {
      why: "The Losses card offers the carry-back and asks for last year's dates; Review & file asks where HMRC should pay the repayment.",
      entries: [
        { step: ALLOWANCES, tick: "Carry what's left back" },
        { step: ALLOWANCES, label: ["Start of last year"], text: "2023-04-01" },
        { step: ALLOWANCES, label: ["End of last year"], text: "2024-03-31" },
        { step: ALLOWANCES, label: ["Its profits chargeable"], pounds: 20_000 },
        { step: REVIEW, tick: "Pay any repayment into the company's bank account" },
        { step: REVIEW, label: ["Bank or building society name"], text: "Example Bank" },
        { step: REVIEW, label: ["Sort code"], text: "123456" },
        { step: REVIEW, label: ["Account number"], text: "12345678" },
        { step: REVIEW, label: ["Name on the account"], text: "Scope Test Ltd" },
      ],
    },
    belongs: "Carry-back against the previous 12 months (CTA 2010 s37(3)(b)); box 45 flags a claim affecting an earlier period.",
    must: "Box 45 yes; box 920 the bank.",
    expect: [{ ...box.earlierPeriod, text: "yes" }, { ...box.bankName, text: "Example Bank" }], status: HOLDS,
  },
  {
    id: "loss-no-carry-back", owner: "A loss of £15,000; I'd rather keep it for next year",
    covers: [q("losses.carryBack", false)],
    base: lossYear,
    natural: { why: "The owner leaves the claims unticked.", entries: [] },
    belongs: "Carried forward automatically (CTA 2010 s45A).",
    must: "Box 780 £15,000; box 45 absent.",
    expect: [{ ...box.lossArising, pounds: 15_000 }, { ...box.earlierPeriod, absent: true }], status: HOLDS,
  },
  {
    id: "losses-brought-forward", owner: "Last year's return showed £4,000 of losses still to use",
    covers: ["cato:relief-brought-forward"],
    natural: { why: "The Losses card asks for trading losses carried forward on last year's tax computation.", entries: [{ step: ALLOWANCES, label: ["Trading losses carried forward"], pounds: 4_000 }] },
    belongs: "Carried-forward trading losses (CTA 2010 s45), box 160.",
    must: "Box 160 £4,000.",
    expect: [{ ...box.lossesBroughtForward, pounds: 4_000 }], status: HOLDS,
  },

  // ======== Tax rates ========
  {
    id: "profit-50k", owner: "We made £50,000 profit",
    covers: [figure("fyParams().smallProfitsRate", "inside"), figure("fyParams().lowerLimit, .upperLimit", "inside")],
    base: withProfit(50_000),
    natural: { why: "The figures.", entries: [] },
    belongs: "19% up to the £50,000 lower limit (CTA 2010 Part 3A).",
    must: "Box 440 £9,500.",
    expect: [{ ...box.netTax, pounds: 9_500 }], status: HOLDS,
  },
  {
    id: "profit-50k-and-1", owner: "We made £50,001 profit",
    covers: [figure("fyParams().smallProfitsRate", "outside"), figure("fyParams().lowerLimit, .upperLimit", "outside")],
    base: withProfit(50_001),
    natural: { why: "The figures.", entries: [] },
    belongs: "25% less marginal relief of 3/200 × (£250,000 − £50,001): £9,500.26.",
    must: "Box 440 £9,500.26.",
    expect: [{ ...box.netTax, pounds: 9_500.26 }], status: HOLDS,
  },
  {
    id: "profit-100k", owner: "We made £100,000 profit",
    covers: [figure("fyParams().marginalReliefFraction", "inside")],
    base: withProfit(100_000),
    natural: { why: "The figures.", entries: [] },
    belongs: "25% less marginal relief 3/200 × £150,000 = £2,250 (CTA 2010 s18B).",
    must: "Box 440 £22,750.",
    expect: [{ ...box.netTax, pounds: 22_750 }], status: HOLDS,
  },
  {
    id: "profit-250k", owner: "We made £250,001 profit",
    covers: [figure("fyParams().mainRate", "inside"), figure("fyParams().marginalReliefFraction", "outside")],
    base: withProfit(250_001),
    natural: { why: "The figures.", entries: [] },
    belongs: "25% above the £250,000 upper limit, no marginal relief.",
    must: "Box 440 £62,500.25.",
    expect: [{ ...box.netTax, pounds: 62_500.25 }], status: HOLDS,
  },
  {
    id: "profit-249k", owner: "We made £249,000 profit",
    covers: [figure("fyParams().mainRate", "outside")],
    base: withProfit(249_000),
    natural: { why: "The figures.", entries: [] },
    belongs: "25% less marginal relief 3/200 × £1,000 = £15.",
    must: "Box 440 £62,235.",
    expect: [{ ...box.netTax, pounds: 62_235 }], status: HOLDS,
  },

  // ======== Directors' loans ========
  {
    id: "overdrawn-director-loan", owner: "My director's loan account was £12,000 overdrawn at the year end",
    covers: [line("loan.participatorOrAssociate", "inside"), line("loan.owedAtPeriodEnd", "inside"), q("participatorLoans", true), q("participatorLoans.confirmedNoPart3Claim", true), q("participatorLoans.repaidBeforePeriodEnd", false), "cato:ct600a",
      refusal("long-period.ct600a", "inside"), excl("LOAN_EXCLUSIONS.part3", "inside"), fact("part3", "inside"), excl("SITUATION_EXCLUSIONS.extraPages", "inside"), fact("extraPages", "inside"), fact("otherSpecialTax", "inside")],
    natural: { why: "The card is headed 'Loans to directors and shareholders' and names an overdrawn director's loan account; the accounts carry it in debtors.", entries: [...loan("12000"), { step: BALANCE, label: ["Money owed to the company (debtors)"], pounds: 12_000, add: true }] },
    belongs: "s455 CTA 2010 on a participator's loan outstanding at the period end, 33.75% for a loan made 6 April 2022–5 April 2026; CT600A.",
    must: "Box 480 £4,050 and box 95.",
    expect: [{ ...box.loansToParticipators, pounds: 4_050 }, { ...box.ct600a, text: "yes" }], status: HOLDS,
  },
  {
    id: "loan-made-feb-2026", owner: "I borrowed £10,000 from the company in February 2026; still owed at our September 2026 year end",
    covers: [line("loan.madeFromApril2026", "inside"), excl("LOAN_EXCLUSIONS.loanFromApril2026", "inside"), fact("loanFromApril2026", "inside"), figure("S455_RATE", "inside")],
    base: (input) => { input.company.periodStart = "2025-10-01"; input.company.periodEnd = "2026-09-30"; },
    natural: { why: "The loans card.", entries: loan("10000") },
    belongs: "33.75% for a loan made before 6 April 2026 (s455(2); ITA 2007 s8(2)).",
    must: "Box 480 £3,375.",
    expect: [{ ...box.loansToParticipators, pounds: 3_375 }], status: HOLDS,
  },
  {
    id: "loan-made-may-2026", owner: "I borrowed £10,000 from the company in May 2026; still owed at our September 2026 year end",
    covers: [line("loan.madeFromApril2026", "outside"), excl("LOAN_EXCLUSIONS.loanFromApril2026", "outside"), fact("loanFromApril2026", "outside"), figure("S455_RATE", "outside"), q("participatorLoans.confirmedNoPart3Claim", false)],
    base: (input) => { input.company.periodStart = "2025-10-01"; input.company.periodEnd = "2026-09-30"; },
    natural: { why: "The loans card, then its list.", entries: loan("10000") },
    recognises: /on or after 6 April 2026/,
    belongs: "35.75% from 6 April 2026 (FA 2026 s4), which HMRC's rules accept only from CT600 V1.995 (D23).",
    must: "A named refusal at the card.",
    expect: [{ signposted: /on or after 6 April 2026/ }], status: HOLDS,
  },
  {
    id: "loan-part3", owner: "I owe the company £5,000 now, and repaid an older loan we paid s455 on two years ago",
    covers: [excl("LOAN_EXCLUSIONS.part3", "outside"), fact("part3", "outside")],
    natural: { why: "The loans card, then its list.", entries: loan("5000") },
    recognises: /claiming back tax on an earlier year/,
    belongs: "Relief for an earlier period's loan (s458) is a separate claim (CT600A Part 3 / form L2P).",
    must: "A named refusal at the card.",
    expect: [{ signposted: /claiming back tax on an earlier year/ }], status: HOLDS,
  },
  {
    id: "loan-repaid-in-window", owner: "Owed the company £12,000 at the year end; paid it all back in December 2025",
    covers: [line("loan.reliefWindow", "inside"), figure("s455 relief window, paymentDueDate()", "inside"), q("participatorLoans.repayments[].releasedOrWrittenOff", "repaid"), figure("s455 bed-and-breakfasting warning", "outside")],
    natural: { why: "The loans card asks repayments after the period end.", entries: [...loan("12000"), ...repayment("12000", "2025-12-15")] },
    belongs: "Repaid earlier than nine months and one day after the period end: the s455 tax is relieved in this return (s458; TMA 1970 s59D). A repayment of £5,000 or more is warned about re-borrowing (s464ZA).",
    must: "Box 480 nil; the re-borrowing warning.",
    expect: [{ ...box.loansToParticipators, absent: true }, { warns: /bed and breakfasting/ }], status: HOLDS,
  },
  {
    id: "loan-repaid-late", owner: "Owed the company £12,000 at the year end; paid it back in February 2026",
    covers: [line("loan.reliefWindow", "outside"), figure("s455 relief window, paymentDueDate()", "outside")],
    natural: { why: "The loans card asks repayments after the period end.", entries: [...loan("12000"), ...repayment("12000", "2026-02-01")] },
    belongs: "Repaid after the day nine months on, the tax is due; relief is claimed later (s458(5)).",
    must: "Box 480 £4,050 and a warning saying when to claim.",
    expect: [{ ...box.loansToParticipators, pounds: 4_050 }, { warns: /more than nine months after the period end/ }], status: HOLDS,
  },
  {
    id: "loan-repaid-small", owner: "Owed the company £4,999 at the year end; paid it back in December 2025",
    covers: [figure("s455 bed-and-breakfasting warning", "inside")],
    natural: { why: "The loans card.", entries: [...loan("4999"), ...repayment("4999", "2025-12-15")] },
    belongs: "Below £5,000 the 30-day re-borrowing rule does not apply (s464ZA(1)).",
    must: "No re-borrowing warning.",
    expect: [{ noWarning: /bed and breakfasting/ }], status: HOLDS,
  },
  {
    id: "loan-written-off", owner: "The company wrote off the £12,000 I owed it, in December 2025",
    covers: [q("participatorLoans.repayments[].releasedOrWrittenOff", "written-off")],
    natural: { why: "The repayment row's 'What happened' choice.", entries: [...loan("12000"), ...repayment("12000", "2025-12-15", "written-off")] },
    belongs: "A release within nine months relieves the s455 tax (s458); the release is taxed on the director instead.",
    must: "Box 480 nil.",
    expect: [{ ...box.loansToParticipators, absent: true }], status: HOLDS,
  },
  {
    id: "loan-in-and-out", owner: "Owe the company £3,000 at the year end, and also borrowed £5,000 in June and repaid it in December",
    covers: [q("participatorLoans.repaidBeforePeriodEnd", true)],
    natural: { why: "The loans card asks about loans repaid before the period ended.", entries: [...loan("3000"), { step: ALLOWANCES, tick: "repaid, released or written off before the period ended" }] },
    belongs: "CT600A asks for loans made and repaid in the period; s455 charges only what is owed at the end.",
    must: "Box 480 £1,012.50.",
    expect: [{ ...box.loansToParticipators, pounds: 1_012.5 }], status: HOLDS,
  },
  {
    id: "loan-from-earlier-year", owner: "Still owe £2,000 from a loan two years ago, and £3,000 from this year",
    covers: [],
    natural: { why: "The loans card asks for loans from earlier periods still outstanding.", entries: [...loan("3000"), { step: ALLOWANCES, label: ["Loans from earlier periods"], pounds: 2_000 }] },
    belongs: "s455 on this period's loans; the earlier loan's tax was charged in its own period.",
    must: "Box 480 £1,012.50.",
    expect: [{ ...box.loansToParticipators, pounds: 1_012.5 }], status: HOLDS,
  },
  {
    id: "director-loan-repaid-in-year", owner: "I borrowed £5,000 from the company in June and paid it back in December",
    covers: [line("loan.owedAtPeriodEnd", "outside"), ],
    natural: { why: "The loans card asks only about money owed at the end of the period, so the owner leaves it unticked.", entries: [] },
    belongs: "s455 charges only a loan outstanding at the period end.",
    must: "No CT600A.",
    expect: [{ step: ALLOWANCES, shows: /owed the company money at the end of the period/ }, { ...box.ct600a, absent: true }], status: HOLDS,
  },
  {
    id: "director-lent-to-company", owner: "I lent the company £5,000 to get it started",
    covers: [],
    base: (input) => { input.balanceSheet.current.cashAtBankAndInHand += 5_000_00; },
    natural: {
      why: "The line under the creditors-within-one-year row names money a director has lent the company, so the owner adds it to the £9,900 there.",
      entries: [{ step: BALANCE, label: ["Money the company owes, due within one year (creditors)"], pounds: 14_900 }],
    },
    belongs: "A creditor; s455 concerns loans by the company.",
    must: "Creditors within one year £35,000 in the accounts, £20,100 of it the tax CTY adds; no CT600A.",
    expect: [{ accountsFact: "uk-core:Creditors", context: "end-within", pounds: 35_000 }, { ...box.ct600a, absent: true }], status: HOLDS,
  },
  {
    id: "ct-owed-at-year-end", owner: "At the year end the company still owed this year's Corporation Tax",
    covers: [],
    // The base year's box 440 (£20,100), unpaid at the period end and held as cash.
    natural: {
      why: "The line under the creditors-within-one-year row says to exclude this period's tax, and the row below shows it, so the owner types only the £9,900 of other debts.",
      entries: [{ step: BALANCE, label: ["Money the company owes, due within one year (creditors)"], pounds: 9_900 }],
    },
    belongs: "Corporation Tax owed is a creditor due within one year (FRS 105 balance sheet format).",
    must: "Box 440 £20,100; creditors within one year £30,000 in the accounts, the tax included once; no warning on that row.",
    expect: [
      { ...box.netTax, pounds: 20_100 },
      { accountsFact: "uk-core:Creditors", context: "end-within", pounds: 9_900 + 20_100 },
      { noWarningOn: "balanceSheet.current.creditorsDueWithinOneYear" },
    ],
    status: HOLDS,
  },

  // ======== Balance sheet and other ========
  {
    id: "bank-loan-long", owner: "The company has a five-year bank loan of £20,000",
    covers: [],
    natural: { why: "The balance sheet's creditors due after one year.", entries: [{ step: BALANCE, label: ["Money the company owes, due after one year (creditors)"], pounds: 20_000 }] },
    belongs: "A long-term creditor in the accounts; no tax effect.",
    must: "Box 155 £90,000.",
    expect: [profitAfter(0)], status: HOLDS,
  },
  {
    id: "unpaid-share", owner: "I never paid for my £1 share",
    covers: [],
    base: (input) => { input.balanceSheet.current.calledUpShareCapital = 1_00; },
    natural: { why: "The balance sheet names it.", entries: [{ step: BALANCE, label: ["Money shareholders still owe for their shares"], pounds: 1 }] },
    belongs: "Called-up share capital not paid, an asset in FRS 105 accounts.",
    must: "Box 155 £90,000.",
    expect: [profitAfter(0)], status: HOLDS,
  },
  {
    id: "scheme-reference", owner: "A promoter gave us a scheme reference number to put on the return",
    covers: [q("avoidanceSchemes", true), "cato:ct600j", refusal("long-period.ct600j", "inside")],
    natural: {
      why: "The folded card asks exactly that.",
      entries: [
        { step: ALLOWANCES, tick: "The company has an SRN or PRN to report" },
        { step: ALLOWANCES, label: ["Eight-digit SRN or PRN"], text: "12345678" },
        { step: ALLOWANCES, label: ["Earliest advantage"], text: "2025-03-31" },
      ],
    },
    belongs: "CT600J (FA 2004 Part 7).",
    must: "Box 65 and box 140.",
    expect: [{ ...box.avoidance, text: "yes" }, { ...box.ct600j, text: "yes" }], status: HOLDS,
  },
];
