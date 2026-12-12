/**
 * The bright lines CTY relies on (testing.md, "What can be wrong", kind 4):
 * each place where HMRC's definition puts a case on one side of a line or
 * the other — a car over or under 50g/km, a car or a van, equipment or a
 * fixture, a loan owed at the period end or repaid before it — and the
 * product's treatment flips.
 *
 * Each line is held two ways:
 * - the situation catalogue covers it from both sides: each line is two
 *   inventory items, `line:<id>/inside` and `line:<id>/outside`
 *   (`situationInventory.ts`), and the coverage guard in
 *   `src/ui/situations.test.ts` fails until a situation just inside and one
 *   just outside are walked through the form to HMRC's answer, or a note
 *   says why none can be;
 * - `src/ui/brightLines.test.ts` renders the form with the figure that
 *   reveals the line, and checks the card beside it states the line in the
 *   owner's words (D14 wording standard). A line CTY computes itself from
 *   figures it already has needs no wording: its refusal names the limit.
 *
 * A known wording gap carries the plan.md item that records it and the
 * phrases a fix would add; its check holds that the phrases are still
 * missing, so the fix turns it red until the gap is retired here.
 */

export interface BrightLine {
  id: string;
  /** The line, as HMRC (or, where HMRC states none, the legislation) draws it */
  definition: string;
  /** Where the definition was read */
  source: string;
  /**
   * Who applies the line: the owner, reading CTY's words beside the figure,
   * or CTY itself, from figures and dates it already has.
   */
  appliedBy: "owner" | "cty";
  /** For an owner-applied line: what the form must show, and where */
  wording?: {
    /** Input paths to set non-zero so the form shows the line (the figure that reveals it) */
    reveal: Record<string, unknown>;
    /** The control whose card states the line (`data-field-control`, or a prefix ending in "*") */
    anchor: string;
    /** Phrases the card must contain */
    states: RegExp[];
    /** A known gap: what the card omits, and where it is recorded */
    gap?: { plan: string; missing: RegExp[]; omits: string };
  };
}

const GOV = "https://www.gov.uk";
const CA = `${GOV}/hmrc-internal-manuals/capital-allowances-manual`;
const CT600A = `${GOV}/guidance/supplementary-pages-ct600a-2015-version-3-close-company-loans-and-arrangements-to-confer-benefits-on-participators`;

export const BRIGHT_LINES: readonly BrightLine[] = [
  {
    id: "car.co2",
    definition:
      "Cars bought from April 2021: CO2 50g/km or less, new or second hand, main rate; over 50g/km, special rate.",
    source: `${GOV}/capital-allowances/business-cars`,
    appliedBy: "owner",
    wording: {
      reveal: {},
      anchor: "capitalAllowances.carAdditionsToSpecialPool",
      states: [/more than 50g\/km of CO2/],
    },
  },
  {
    id: "carHire.co2",
    definition:
      "15% of the hire of a car is disallowed unless its CO2 is 50g/km or less (110g/km for a hire begun before April 2021); " +
      "a hire of 45 consecutive days or less is excepted.",
    source: `${GOV}/hmrc-internal-manuals/business-income-manual/bim47745; ${GOV}/hmrc-internal-manuals/business-income-manual/bim47750`,
    appliedBy: "owner",
    wording: {
      // Its line on the costs-that-can't-be-claimed card states the CO2 and where to
      // find it; the 110g/km line and the short hire left the form (plan 1.13).
      reveal: {},
      anchor: "expenses.motorAndTravel.highEmissionCarHire",
      states: [/over 50g\/km of CO2/, /V5C logbook/],
    },
  },
  {
    id: "car.newAndUnused",
    definition: "The 100% first-year allowance is for a car that is unused and not second hand, with CO2 of 0g/km; a second-hand electric car is main rate.",
    source: `${CA}/ca23153`,
    appliedBy: "owner",
    wording: {
      reveal: { "capitalAllowances.zeroEmissionCarAdditions": 20_000_00 },
      anchor: "capitalAllowances.zeroEmissionCarAdditions",
      states: [/New electric cars \(zero emissions\)/, /second-hand electric/],
    },
  },
  {
    id: "car.fyaLastDay",
    definition: "Zero-emission car FYA: expenditure incurred on or before 31 March 2027 for Corporation Tax.",
    source: `${CA}/ca23153`,
    appliedBy: "owner",
    wording: {
      // Only a period that runs past the day can hold a car bought after it.
      reveal: { "company.periodStart": "2026-07-01", "company.periodEnd": "2027-06-30", "capitalAllowances.zeroEmissionCarAdditions": 20_000_00 },
      anchor: "capitalAllowances.zeroEmissionCarAdditions",
      states: [/New electric cars \(zero emissions\) bought on or before 31 March 2027/],
    },
  },
  {
    id: "car.orVan",
    definition:
      "A car excludes motor cycles and vehicles of a construction primarily suited for conveying goods (vans, lorries); " +
      "from 1 April 2025 most double cab pick-ups are cars, whatever their payload.",
    source: `${CA}/ca23510`,
    appliedBy: "owner",
    wording: {
      reveal: { "capitalAllowances.additionsQualifyingForAIA": 5_000_00 },
      anchor: "capitalAllowances.additionsQualifyingForAIA",
      states: [/vans, lorries and motorcycles/, /Cars, and pick-ups with a back seat, go in the next section/],
    },
  },
  {
    id: "plant.integralFeature",
    definition:
      "Integral features (CAA 2001 s33A): electrical systems including lighting, cold water, space or water heating, powered ventilation or air cooling, " +
      "lifts and escalators, external solar shading; with solar panels, thermal insulation and long-life assets they go in the special rate pool.",
    source: `${CA}/ca22320`,
    appliedBy: "owner",
    wording: {
      reveal: { "capitalAllowances.additionsQualifyingForAIA": 5_000_00 },
      anchor: "capitalAllowances.fixturesInAdditions",
      states: [/built into a building/, /electrical system or lighting/, /cold-water pipes/, /heating or hot water/, /air conditioning/, /lifts/, /insulation/, /solar panels or shading/],
    },
  },
  {
    id: "loan.participatorOrAssociate",
    definition:
      "s455 charges loans to a participator (anyone with a share or interest in the company's capital or income) or an associate " +
      "(a relative or business partner of one, or the trustees of a settlement one or a relative made); a loan creditor, anyone but a bank lending in its business, is a participator (CTA 2010 ss453, 454(2)(b)); s456 excepts some loans to full-time working directors or employees without a material interest.",
    source: `${GOV}/hmrc-internal-manuals/company-taxation-manual/ctm60107; ${CT600A}`,
    appliedBy: "owner",
    wording: {
      reveal: { participatorLoans: { loans: [], repayments: [] } },
      anchor: "participatorLoans",
      states: [/shareholder/, /relative or business partner/],
    },
  },
  {
    id: "loan.owedAtPeriodEnd",
    definition: "Box A15: loans made in the period that have not been repaid, released or written off before the end of the period.",
    source: CT600A,
    appliedBy: "owner",
    wording: {
      reveal: { participatorLoans: { loans: [], repayments: [] } },
      anchor: "participatorLoans",
      states: [/owed the company money at the end of the period/],
    },
  },
  {
    id: "loan.reliefWindow",
    definition: "Part 2 relief: repaid, released or written off earlier than nine months and one day after the end of the period.",
    source: CT600A,
    // CTY sorts each repayment by its date; the card asks only for those
    // made after the period end, and the computation shows the relief (D34).
    appliedBy: "cty",
  },
  {
    id: "loan.madeFromApril2026",
    definition: "s455 is charged at the dividend upper rate for the tax year the loan is made in: 33.75% to 5 April 2026, 35.75% from 6 April 2026.",
    source: `${GOV}/hmrc-internal-manuals/company-taxation-manual/ctm61505`,
    appliedBy: "owner",
    wording: {
      reveal: { participatorLoans: { loans: [{ name: "A Director", amount: 1_000_00 }], repayments: [] } },
      anchor: "participatorLoans.confirmedNoPart3Claim",
      states: [/on or after 6 April 2026/],
    },
  },
  {
    id: "micro.sizeLimits",
    definition: "Micro-entity: any two of turnover £1 million or less, balance sheet £500,000 or less, 10 employees or less; the turnover limit proportionately adjusted for a financial year that is not a year, and the status changing only when the conditions are met or failed in two consecutive years (Companies Act 2006 s384A(3), (5)).",
    source: `${GOV}/annual-accounts/microentities-small-and-dormant-companies`,
    appliedBy: "cty",
  },
  {
    id: "casc.tradingLimit",
    definition: "A CASC's trading turnover is exempt if under £50,000 a year, proportionately reduced for a shorter period.",
    source: `${GOV}/guidance/work-out-taxable-income-for-a-casc`,
    appliedBy: "owner",
    wording: {
      reveal: { "company.casc": true },
      anchor: "casc.confirmedAllExempt",
      states: [/more than £50,000/, /less for a period under 12 months/],
    },
  },
  {
    id: "casc.propertyLimit",
    definition: "A CASC's property income is exempt up to £30,000 a year before deductions, proportionately reduced for a shorter period.",
    source: `${GOV}/guidance/work-out-taxable-income-for-a-casc`,
    appliedBy: "cty",
  },
  {
    id: "associated.control",
    definition:
      "Associated if one controls the other or both are under the control of the same person or persons; a company that carried on no trade or business in the period is disregarded.",
    source: `${GOV}/hmrc-internal-manuals/company-taxation-manual/ctm03940`,
    appliedBy: "owner",
    wording: {
      reveal: { "company.associatedCompanies": 1 },
      anchor: "company.associatedCompanies",
      states: [/controlled by the same people/, /Leave out a company that did no business at all in the period/],
    },
  },
  {
    id: "dormant",
    definition: "Dormant for Corporation Tax: stopped trading and has no other income; trading includes getting interest.",
    source: `${GOV}/dormant-company/dormant-for-corporation-tax`,
    appliedBy: "owner",
    wording: {
      reveal: {},
      anchor: "company.dormant",
      states: [/did not trade/, /no income of any kind/],
    },
  },
  {
    id: "grassroots.directCap",
    definition: "Direct payments to grassroots sport: deductible up to £2,500 a year; payments through a qualifying sport body are uncapped.",
    source: `${GOV}/hmrc-internal-manuals/company-taxation-manual/ctm09525`,
    appliedBy: "owner",
    wording: {
      // The two rows are folded to a link until one holds a figure (D30 as amended 2026-12-09).
      reveal: { "donations.grassrootsDirect": 1_000_00 },
      anchor: "donations.grassrootsDirect",
      states: [/governing body recognised by a UK sports council, or to a body that governing body wholly owns/],
    },
  },
  {
    id: "period.twelveMonths",
    definition: "An accounting period cannot exceed 12 months; a longer period of account is a first period of 12 months and a second of the rest.",
    source: `${GOV}/hmrc-internal-manuals/company-taxation-manual/ctm01510`,
    appliedBy: "cty",
  },
];
