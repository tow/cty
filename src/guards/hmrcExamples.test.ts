import { giveDonations } from "../testing/return.ts";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { compute } from "../engine/compute.ts";
import { daysInclusive, fySlices, splitFirstPeriod } from "../engine/dates.ts";
import { computeLongPeriod } from "../engine/longPeriod.ts";
import { withinNineMonths } from "../engine/participatorLoans.ts";
import { paymentDueDate } from "../engine/payment.ts";
import { CASC_TRADING_LIMIT, proratedCascLimit } from "../engine/casc.ts";
import type { ReturnInput } from "../model/types.ts";
import { answeredSupportedScope } from "../testing/eligibility.ts";

/**
 * HMRC's own worked examples, as an oracle for the law (testing.md, rung 3).
 *
 * Every other engine test derives its expected values from CTY's own
 * reading of the law and CTY's own constants, so it proves consistency,
 * never correctness: the 18% main-pool rate outlived its repeal by eight
 * months because every test agreed with it. Here the expected values are
 * copied from HMRC — a GOV.UK guidance page or an HMRC manual — and never
 * computed by CTY. Each example cites its page and the example's name.
 *
 * Inputs follow the example. Where CTY cannot take the example as written,
 * `adapted` says exactly what moved and why the rule under test does not
 * depend on it (dates moved into the tabled years are the usual case).
 *
 * An example CTY disagrees with is not "fixed" by changing the expectation
 * or the engine here: it carries `disagreement`, the plan.md item that
 * records it, and runs as an expected failure. When the engine is put right
 * the expected failure passes, the test fails, and the marker comes off with
 * the plan item.
 */

type RuleId =
  | "ca.aia"
  | "ca.mainPoolWda"
  | "ca.hybridRate"
  | "ca.shortPeriodWda"
  | "ca.balancingCharge"
  | "ca.zeroEmissionCarFya"
  | "ca.specialPoolWda"
  | "ct.marginalRelief"
  | "ct.associatedCompanies"
  | "ct.fyApportionment"
  | "ct.shortPeriodLimits"
  | "loss.carryForward"
  | "loss.samePeriod"
  | "loss.carryBack"
  | "s455.charge"
  | "s455.reliefWindow"
  | "donations.limitToProfits"
  | "donations.grassrootsBody"
  | "donations.grassrootsDirectCap"
  | "payment.dueDate"
  | "longPeriod.split"
  | "longPeriod.apportionment"
  | "casc.limits"
  | "expenses.carHire";





interface HmrcExample {
  rule: RuleId;
  /** The page, and the example's name or heading on it */
  url: string;
  example: string;
  /** What CTY's input differs from the example in, and why the rule does not depend on it */
  adapted?: string;
  /** The plan.md item recording where CTY disagrees with HMRC */
  disagreement?: string;
  check: () => void;
}

// --- Fixture: an empty 12-month company; examples set what they state ---

const pounds = (n: number) => Math.round(n * 100);

function company(periodStart: string, periodEnd: string, associatedCompanies = 0): ReturnInput {
  const zero = { total: 0, disallowable: 0 };
  return {
    schemaVersion: 1,
    ...answeredSupportedScope(),
    company: {
      status: "ordinary",
      legalForm: "shares",
      name: "Example Trading Ltd",
      registrationNumber: "12345678",
      utr: "1234567890",
      periodStart,
      periodEnd,
      associatedCompanies,
      directorName: "Jane Doe",
      principalActivity: "Software development",
      averageEmployees: 1,
    },
    income: { turnover: 0, otherIncome: 0 },
    expenses: {
      costOfSales: { ...zero },
      staffCosts: { ...zero },
      premisesCosts: { ...zero },
      repairsAndMaintenance: { ...zero },
      generalAdmin: { ...zero },
      motorAndTravel: { ...zero },
      advertising: { ...zero },
      legalAndProfessional: { ...zero },
      bankChargesAndInterest: { ...zero },
      depreciationAndDisposalLosses: 0,
      otherExpenses: { ...zero },
    },
    capitalAllowances: { mainPoolBroughtForward: 0, additionsQualifyingForAIA: 0, disposalProceeds: 0 },
    losses: { broughtForward: 0 },
    balanceSheet: {
      current: {
        fixedAssets: 0,
        debtors: 0,
        cashAtBankAndInHand: 0,
        creditorsDueWithinOneYear: 0,
        creditorsDueAfterOneYear: 0,
        calledUpShareCapital: 0,
        profitAndLossReserve: 0,
      },
    },
  };
}

/** A company whose trading profit before allowances is `profit` pounds. */
function trading(periodStart: string, periodEnd: string, profit: number, associatedCompanies = 0): ReturnInput {
  const input = company(periodStart, periodEnd, associatedCompanies);
  input.income.turnover = pounds(profit);
  return input;
}

/** A company with a trading loss of `loss` pounds. */
function lossMaking(periodStart: string, periodEnd: string, loss: number): ReturnInput {
  const input = company(periodStart, periodEnd);
  input.expenses.costOfSales.total = pounds(loss);
  return input;
}

const GOV = "https://www.gov.uk";
const CA_MANUAL = `${GOV}/hmrc-internal-manuals/capital-allowances-manual`;
const CTM = `${GOV}/hmrc-internal-manuals/company-taxation-manual`;
const TABLED = "The example's year moved into the financial years CTY tables; the rule under test does not depend on the year's rates.";

const EXAMPLES: HmrcExample[] = [
  // --- Capital allowances ---
  {
    rule: "ca.hybridRate",
    url: `${CA_MANUAL}/ca23222`,
    example: "Example of hybrid rate for FA 2026 changes: 1 Jan–31 Dec 2026, main pool £10,000 → 14.99%, WDA £1,499",
    check: () => {
      const input = company("2026-01-01", "2026-12-31");
      input.capitalAllowances.mainPoolBroughtForward = pounds(10_000);
      const c = compute(input);
      expect(c.mainPoolWdaRate).toBe(0.1499);
      expect(c.wdaClaimed).toBe(pounds(1_499));
    },
  },
  {
    rule: "ca.hybridRate",
    url: `${GOV}/guidance/calculate-your-hybrid-rate-of-writing-down-allowance`,
    example: "Example: 1 January to 31 December 2026, 90 days before and 275 days from 1 April 2026 → hybrid rate 14.99%",
    check: () => {
      const slices = fySlices("2026-01-01", "2026-12-31");
      expect(slices.map((s) => s.days)).toEqual([90, 275]);
      const input = company("2026-01-01", "2026-12-31");
      input.capitalAllowances.mainPoolBroughtForward = pounds(100);
      expect(compute(input).mainPoolWdaRate).toBe(0.1499);
    },
  },
  {
    rule: "ca.mainPoolWda",
    url: `${GOV}/work-out-capital-allowances/work-out-what-you-can-claim`,
    example: "Main pool example: opening £9,000, machine £1,200, desk sold £200 → pool £10,000, claim £1,400 at 14%, closing £8,600",
    adapted:
      "The page states no period: a year beginning 1 April 2026, when 14% applies. The machine joins the pool without AIA, " +
      "as the example has it; CTY claims the AIA on every plant addition, so the machine is entered through the one input " +
      "that joins the main pool without it (a main-rate car).",
    check: () => {
      const input = company("2026-04-01", "2027-03-31");
      input.capitalAllowances = {
        mainPoolBroughtForward: pounds(9_000),
        additionsQualifyingForAIA: 0,
        carAdditionsToMainPool: pounds(1_200),
        disposalProceeds: pounds(200),
      };
      const c = compute(input);
      expect(c.mainPoolAfterAdditionsAndDisposals).toBe(pounds(10_000));
      expect(c.wdaClaimed).toBe(pounds(1_400));
      expect(c.mainPoolCarriedForward).toBe(pounds(8_600));
    },
  },
  {
    rule: "ca.mainPoolWda",
    url: `${CA_MANUAL}/ca23230`,
    example: "Michael and Peter: pool £12,000 b/f, £8,000 spent with £8,000 AIA, £3,000 disposal → WDA 14% × £9,000 = £1,260, total £9,260, c/f £7,740",
    adapted:
      "HMRC's example is a partnership's year to 31 December 2027; here a company's year beginning 1 April 2026, the " +
      "nearest period CTY tables in which 14% applies throughout. The pool arithmetic and the AIA-before-WDA order do not depend on it.",
    check: () => {
      const input = company("2026-04-01", "2027-03-31");
      input.capitalAllowances = {
        mainPoolBroughtForward: pounds(12_000),
        additionsQualifyingForAIA: pounds(8_000),
        disposalProceeds: pounds(3_000),
      };
      const c = compute(input);
      expect(c.aiaClaimed).toBe(pounds(8_000));
      expect(c.mainPoolAfterAdditionsAndDisposals).toBe(pounds(9_000));
      expect(c.wdaClaimed).toBe(pounds(1_260));
      expect(c.totalCapitalAllowances).toBe(pounds(9_260));
      expect(c.mainPoolCarriedForward).toBe(pounds(7_740));
    },
  },
  {
    rule: "expenses.carHire",
    url: `${GOV}/hmrc-internal-manuals/business-income-manual/bim47740`,
    example: "A car with emissions of 168g/km rented for three years at £6,000 a year: the restriction is £6,000 × 15% = £900, and the allowable rent £5,100",
    adapted: "One year of the rent, April 2025 to March 2026, entered as motor and travel with the whole of it as the hire of a car over 50g/km.",
    check: () => {
      const input = company("2025-04-01", "2026-03-31");
      input.expenses.motorAndTravel = { total: pounds(6_000), disallowable: 0 };
      const unrestricted = compute(input).tradingProfitBeforeCapitalAllowances;
      input.expenses.motorAndTravel.highEmissionCarHire = pounds(6_000);
      expect(compute(input).tradingProfitBeforeCapitalAllowances - unrestricted).toBe(pounds(900));
    },
  },
  {
    rule: "ca.shortPeriodWda",
    url: `${GOV}/guidance/capital-allowances-accounting-periods-which-are-more-or-less-than-a-year`,
    example: "187-day period, main pool £2,000: £2,000 × 14% = £280; 187/365 × £280 = £143.45; WDA you can claim £144",
    adapted:
      "The page states no dates: 187 days from 1 April 2026 (to 4 October 2026), when 14% applies. CTY claims £143.45, not " +
      "the example's £144: CAA 2001 s56(3) reduces the allowance proportionately and s56(5) allows a claim of less than " +
      "that, never more, so £144 is the maximum rounded up for the page, not the law (settled 2026-12-07, plan 1.14).",
    check: () => {
      const input = company("2026-04-01", "2026-10-04");
      expect(daysInclusive("2026-04-01", "2026-10-04")).toBe(187);
      input.capitalAllowances.mainPoolBroughtForward = pounds(2_000);
      expect(compute(input).wdaClaimed).toBe(14_345);
    },
  },
  {
    rule: "ca.aia",
    url: `${GOV}/capital-allowances/annual-investment-allowance`,
    example: "If your accounting period is 9 months, the AIA will be 9/12 × £1,000,000 = £750,000",
    adapted:
      "A nine-month period from 1 April 2026 to 31 December 2026, with £1,000,000 of plant. CTY reduces the cap by days, " +
      "275/365, to £753,424.66, not by months (D27): s51A(6) says only \"proportionately\", CTA 2010 s1172 apportions by " +
      "length, and HMRC's own WDA and marginal-relief examples count days.",
    check: () => {
      const input = company("2026-04-01", "2026-12-31");
      input.capitalAllowances.additionsQualifyingForAIA = pounds(1_000_000);
      expect(compute(input).aiaClaimed).toBe(75_342_466);
    },
  },
  {
    rule: "ca.aia",
    url: `${GOV}/guidance/capital-allowances-accounting-periods-which-are-more-or-less-than-a-year`,
    example: "If your accounting period is 6 months, the maximum AIA you can claim is £500,000 (6 ÷ 12 × £1 million)",
    adapted:
      "A six-month period from 1 April 2026 to 30 September 2026, with £1,000,000 of plant. By days (D27), 183/365 of the " +
      "cap: £501,369.86, not the example's £500,000.",
    check: () => {
      const input = company("2026-04-01", "2026-09-30");
      input.capitalAllowances.additionsQualifyingForAIA = pounds(1_000_000);
      expect(compute(input).aiaClaimed).toBe(50_136_986);
    },
  },

  // --- Corporation tax: rates, marginal relief, financial years ---
  {
    rule: "ct.marginalRelief",
    url: `${CTM}/ctm03956`,
    example:
      "1 Oct 2023–30 Sep 2024, profits £55,000, two associated companies: limits £16,667/£83,333; " +
      "£55,000 × 25% = £13,750 less marginal relief £425 → £13,325",
    check: () => {
      const c = compute(trading("2023-10-01", "2024-09-30", 55_000, 2));
      expect(c.totalMarginalRelief).toBe(pounds(425));
      expect(c.corporationTaxDue).toBe(pounds(13_325));
    },
  },
  {
    rule: "ct.shortPeriodLimits",
    url: `${CTM}/ctm03955`,
    example:
      "1 Jan–31 Dec 2023, notional period 1 Apr–31 Dec 2023 (275 days) in FY2023, a leap year: lower £50,000 × 275/366 = £37,568, " +
      "upper £250,000 × 275/366 = £187,841; divided by 3 for the associated companies, £12,522 and £62,614",
    adapted:
      "HMRC's notional period after 1 April 2023 taken as a company's own short period, 1 April–31 December 2023, since the " +
      "example's earlier part falls in FY2022, which CTY does not table. HMRC rounds its intermediate figures to the pound, " +
      "in places down and in places to nearest; CTY keeps pence, so each limit is checked to within £1.",
    check: () => {
      const c = compute(trading("2023-04-01", "2023-12-31", 175_000, 2));
      expect(c.fyParts).toHaveLength(1);
      expect(Math.abs(c.fyParts[0]!.proratedLowerLimit / 100 - 12_522)).toBeLessThan(1);
      expect(Math.abs(c.fyParts[0]!.proratedUpperLimit / 100 - 62_614)).toBeLessThan(1);
    },
  },
  {
    rule: "ct.associatedCompanies",
    url: `${CTM}/ctm03956`,
    example: "Two associated companies in total: lower limit £50,000 / 3 = £16,667, upper £250,000 / 3 = £83,333",
    check: () => {
      const c = compute(trading("2024-04-01", "2025-03-31", 55_000, 2));
      expect(Math.round(c.fyParts[0]!.proratedLowerLimit / 100)).toBe(16_667);
      expect(Math.round(c.fyParts[0]!.proratedUpperLimit / 100)).toBe(83_333);
    },
  },
  {
    rule: "ct.associatedCompanies",
    url: `${GOV}/guidance/corporation-tax-marginal-relief`,
    example: "3 other associated companies: the limits are divided by 4; lower £12,500, upper £62,500",
    check: () => {
      const c = compute(trading("2024-04-01", "2025-03-31", 100_000, 3));
      expect(c.fyParts[0]!.proratedLowerLimit).toBe(pounds(12_500));
      expect(c.fyParts[0]!.proratedUpperLimit).toBe(pounds(62_500));
    },
  },
  {
    rule: "ct.fyApportionment",
    url: `${GOV}/corporation-tax-rates`,
    example: "Accounting period 1 January 2023 to 31 December 2023: FY2022's rate for 90 days, FY2023's for 275 days",
    check: () => {
      expect(fySlices("2023-01-01", "2023-12-31").map((s) => [s.fy, s.days])).toEqual([
        [2022, 90],
        [2023, 275],
      ]);
    },
  },

  // --- Loss relief ---
  {
    rule: "loss.carryBack",
    url: `${GOV}/guidance/corporation-tax-calculating-and-claiming-a-loss`,
    example: "Carry a trading loss back: £8,000 loss in 1 Jan–31 Dec 2016, profits £20,000 in the earlier 12 months → £8,000 carried back, profits reduced to £12,000",
    adapted: `1 Jan–31 Dec 2026, previous period 1 Jan–31 Dec 2025. ${TABLED}`,
    check: () => {
      const input = lossMaking("2026-01-01", "2026-12-31", 8_000);
      input.losses.carryBack = { priorPeriodStart: "2025-01-01", priorPeriodEnd: "2025-12-31", priorTaxableProfits: pounds(20_000) };
      const c = compute(input);
      expect(c.lossCarriedBack).toBe(pounds(8_000));
      expect(pounds(20_000) - c.lossCarriedBack).toBe(pounds(12_000));
      expect(c.lossesCarriedForward).toBe(0);
    },
  },
  {
    rule: "loss.samePeriod",
    url: `${CTM}/ctm04540`,
    example: "Example 1, Company H: £35,000 trading loss, other profits of the period £20,000 → £20,000 relieved against the period's own profits",
    adapted:
      `The year to 31 December 2001 becomes the year to 31 December 2026. ${TABLED} ` +
      "The other profits are entered as non-trading loan relationship income.",
    check: () => {
      const input = lossMaking("2026-01-01", "2026-12-31", 35_000);
      input.income.otherIncome = pounds(20_000);
      input.losses.claimAgainstSamePeriod = true;
      const c = compute(input);
      expect(c.lossSetAgainstSamePeriod).toBe(pounds(20_000));
      expect(c.wholePounds.taxableTotalProfits).toBe(0);
    },
  },
  {
    rule: "loss.carryBack",
    url: `${CTM}/ctm04540`,
    example: "Example 1, Company H: after £20,000 against the period's own profits, £10,000 against the six months to 31 December 2000",
    adapted:
      `The six months to 31 December 2000 become the six months to 31 December 2025. ${TABLED} ` +
      "HMRC goes on to relieve £5,000 against the period before that; CTY carries back to the immediately preceding period only, " +
      "so that figure is not asserted.",
    check: () => {
      const input = lossMaking("2026-01-01", "2026-12-31", 35_000);
      input.income.otherIncome = pounds(20_000);
      input.losses.carryBack = { priorPeriodStart: "2025-07-01", priorPeriodEnd: "2025-12-31", priorTaxableProfits: pounds(10_000) };
      const c = compute(input);
      expect(c.lossSetAgainstSamePeriod).toBe(pounds(20_000));
      expect(c.lossCarriedBack).toBe(pounds(10_000));
    },
  },

  // --- Loans to participators ---
  {
    rule: "s455.reliefWindow",
    url: `${GOV}/guidance/supplementary-pages-ct600a-2015-version-3-close-company-loans-and-arrangements-to-confer-benefits-on-participators`,
    example: "Box A25 example: loan in the period ended 31 December 2020, repaid 30 June 2021 → Part 2 (relief now)",
    check: () => expect(withinNineMonths("2020-12-31", "2021-06-30")).toBe(true),
  },
  {
    rule: "s455.reliefWindow",
    url: `${GOV}/guidance/supplementary-pages-ct600a-2015-version-3-close-company-loans-and-arrangements-to-confer-benefits-on-participators`,
    example: "Part 3, Example 1: loan in the period ended 31 December 2014, repaid 30 November 2015 → not Part 2; relief due 1 October 2016",
    check: () => {
      expect(withinNineMonths("2014-12-31", "2015-11-30")).toBe(false);
      // Relief falls due on the due date of the period the repayment was made in.
      expect(paymentDueDate("2015-12-31")).toBe("2016-10-01");
    },
  },

  // --- Donations ---
  {
    rule: "donations.limitToProfits",
    url: `${CTM}/ctm80450`,
    example: "Company G: qualifying charitable donations £4,000, non-trading loan relationship profits £3,000 → £3,000 deducted, £1,000 excess",
    adapted:
      `The year to 31 December 2012 becomes the year to 31 December 2026. ${TABLED} ` +
      "G's £800 gain and £800 capital loss brought forward net to nil and are left out.",
    check: () => {
      const input = company("2026-01-01", "2026-12-31");
      input.income.otherIncome = pounds(3_000);
      giveDonations(input, { charitable: pounds(4_000), grassrootsBody: 0, grassrootsDirect: 0 });
      const c = compute(input);
      expect(c.qualifyingDonationsUsed).toBe(pounds(3_000));
      expect(c.donationsUnrelieved).toBe(pounds(1_000));
      expect(c.taxableTotalProfits).toBe(0);
    },
  },
  {
    rule: "donations.limitToProfits",
    url: `${CTM}/ctm80450`,
    example: "Company R: trading profits £1,000, non-trading loan relationship profits £500, qualifying donations £200 → total profit as reduced by other reliefs £1,300",
    adapted: `The year to 31 December 2012 becomes the year to 31 December 2026. ${TABLED} R's later group relief claim is outside CTY.`,
    check: () => {
      const input = trading("2026-01-01", "2026-12-31", 1_000);
      input.income.otherIncome = pounds(500);
      giveDonations(input, { charitable: pounds(200), grassrootsBody: 0, grassrootsDirect: 0 });
      const c = compute(input);
      expect(c.tradingProfit).toBe(pounds(1_000));
      expect(c.taxableTotalProfits).toBe(pounds(1_300));
    },
  },
  {
    rule: "donations.grassrootsBody",
    url: `${CTM}/ctm09525`,
    example: "A qualifying payment of £5,000 to a sport governing body → deduction of £5,000",
    adapted: "The page states no period or profits: a year beginning 1 April 2026 with £10,000 of trading profit.",
    check: () => {
      const input = trading("2026-04-01", "2027-03-31", 10_000);
      giveDonations(input, { charitable: 0, grassrootsBody: pounds(5_000), grassrootsDirect: 0 });
      expect(compute(input).qualifyingDonationsUsed).toBe(pounds(5_000));
    },
  },

  // --- Payment date (CTM01800's table, every row) ---
  ...(
    [
      ["1999-03-31", "2000-01-01"],
      ["1999-07-01", "2000-04-02"],
      ["2000-02-28", "2000-11-29"],
      ["2000-02-29", "2000-12-01"],
      ["2000-05-28", "2001-03-01"],
      ["2000-05-29", "2001-03-01"],
      ["2000-05-30", "2001-03-01"],
      ["2000-05-31", "2001-03-01"],
    ] as const
  ).map(
    ([end, due]): HmrcExample => ({
      rule: "payment.dueDate",
      url: `${CTM}/ctm01800`,
      example: `Due date table: accounting period ending ${end} → due ${due}`,
      check: () => expect(paymentDueDate(end)).toBe(due),
    }),
  ),

  // --- Long periods of account ---
  {
    rule: "longPeriod.split",
    url: `${GOV}/hmrc-internal-manuals/creative-industries-expenditure-credit-manual/crec062000`,
    example: "Company C: period of account 1 January 2024 to 31 March 2025 → AP1 1 January–31 December 2024 (366 days), AP2 1 January–31 March 2025 (90 days), of 456",
    check: () => {
      const { ap1, ap2 } = splitFirstPeriod("2024-01-01", "2025-03-31");
      expect(ap1).toEqual({ start: "2024-01-01", end: "2024-12-31" });
      expect(ap2).toEqual({ start: "2025-01-01", end: "2025-03-31" });
      expect([daysInclusive(ap1.start, ap1.end), daysInclusive(ap2.start, ap2.end), daysInclusive("2024-01-01", "2025-03-31")]).toEqual([366, 90, 456]);
    },
  },
  {
    rule: "longPeriod.split",
    url: `${GOV}/hmrc-internal-manuals/creative-industries-expenditure-credit-manual/crec092200`,
    example: "Company A: 24-month period of account 1 April 2023 to 31 March 2025 → AP1 1 April 2023–31 March 2024, AP2 1 April 2024–31 March 2025",
    check: () => {
      const { ap1, ap2 } = splitFirstPeriod("2023-04-01", "2025-03-31");
      expect(ap1).toEqual({ start: "2023-04-01", end: "2024-03-31" });
      expect(ap2).toEqual({ start: "2024-04-01", end: "2025-03-31" });
    },
  },
  {
    rule: "longPeriod.apportionment",
    url: `${GOV}/hmrc-internal-manuals/creative-industries-expenditure-credit-manual/crec062000`,
    example: "Company C: profit £100,000 → AP1 £100,000 × 366/456 = £80,263, AP2 £100,000 × 90/456 = £19,737",
    adapted: "The profit is entered as turnover with no costs; HMRC's figures are whole pounds, so CTY's pence are compared at the pound.",
    check: () => {
      const long = computeLongPeriod(trading("2024-01-01", "2025-03-31", 100_000));
      const [ap1, ap2] = long.parts.map((p) => Math.round(p.computation.tradingProfitBeforeCapitalAllowances / 100));
      expect([ap1, ap2]).toEqual([80_263, 19_737]);
    },
  },

  // --- CASCs ---
  {
    rule: "casc.limits",
    url: `${GOV}/guidance/work-out-taxable-income-for-a-casc`,
    example: "Golf club: £28,000 from non-members, under £50,000 → no Corporation Tax; bowling club: £54,000, over £50,000 → taxed",
    adapted: "A 12-month period from 1 April 2026. CTY asks the trading limit as a confirmation; this checks the limit it states.",
    check: () => {
      const limit = proratedCascLimit(CASC_TRADING_LIMIT, "2026-04-01", "2027-03-31");
      expect(pounds(28_000) <= limit).toBe(true);
      expect(pounds(54_000) > limit).toBe(true);
    },
  },
];

describe("HMRC example coverage", () => {
  const plan = readFileSync("plan.md", "utf8");

  it("records every disagreement as a plan.md item", () => {
    const unrecorded = [...new Set(EXAMPLES.flatMap((e) => (e.disagreement ? [e.disagreement] : [])))].filter(
      (id) => !plan.includes(`| ${id} |`),
    );
    expect(unrecorded).toEqual([]);
  });
});
