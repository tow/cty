/**
 * Test-only. A generator of plausible, *valid* returns spanning the whole
 * feature space, so the document layer can be checked against HMRC's real
 * oracles over thousands of cases rather than a handful of hand-written
 * fixtures.
 *
 * The gap this closes: the tax engine has always been property-tested over
 * randomised inputs, but the CT600, the computations and the accounts were
 * only ever generated from about ten fixtures. Every defect found on
 * 2026-08-24 — the whole-pound subtraction breaks, the financial-year
 * apportionment rounding, box 480's presence — was invisible to the engine
 * tests and only appeared when a generated document met a real validator.
 * Randomising the inputs and validating the documents is what makes that
 * class of bug findable.
 *
 * Everything here must produce input that `validate()` accepts, otherwise
 * `prepare()` refuses and there is no document to check. Where a
 * combination is refused by design (loans or a carry-back in a long period
 * of account) the generator respects the refusal rather than fighting it.
 */

import fc from "fast-check";
import { SCHEMA_VERSION, type ISODate, type ReturnInput } from "../model/types.ts";
import { longerThanEighteenMonths, longerThanTwelveMonths } from "../engine/dates.ts";
import { answeredSupportedScope } from "../testing/eligibility.ts";
import { approvedAfter } from "../testing/return.ts";

const DAY = 86_400_000;
const iso = (t: number): ISODate => new Date(t).toISOString().slice(0, 10);
const parse = (d: ISODate): number => Date.parse(`${d}T00:00:00Z`);

/** Amounts in pence. Pence-level values are the point: they break naive rounding. */
const money = (maxPounds: number) =>
  fc.integer({ min: 0, max: maxPounds * 100 }).map((n) => n);

/** A whole number of pounds, for the cases a user would type roundly. */
const roundMoney = (maxPounds: number) =>
  fc.integer({ min: 0, max: maxPounds }).map((n) => n * 100);

const amount = (maxPounds: number) => fc.oneof(money(maxPounds), roundMoney(maxPounds));

/** HMRC's modulus-11 check digit (the first digit) over nine given digits. */
function utrWithCheckDigit(body: string): string {
  const weights = [6, 7, 8, 9, 10, 5, 4, 3, 2];
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += weights[i]! * Number(body[i]);
  return "21987654321"[sum % 11] + body;
}

const entry = (maxPounds: number) =>
  amount(maxPounds).chain((total) =>
    fc.integer({ min: 0, max: 100 }).map((pct) => ({
      total,
      disallowable: Math.round((total * pct) / 100),
    })),
  );

/**
 * Periods start on or after 1 April 2023 and end in the past. Lengths cover
 * short periods, ordinary years, years straddling 1 April (where the
 * financial-year apportionment rules bite), and long periods of account
 * that become two returns.
 */
const arbPeriod = fc
  .record({
    startOffsetDays: fc.integer({ min: 0, max: 700 }),
    length: fc.oneof(
      fc.integer({ min: 30, max: 200 }), // short
      fc.constant(365),
      fc.constant(366),
      fc.integer({ min: 300, max: 366 }),
      fc.integer({ min: 367, max: 548 }), // long period of account
    ),
  })
  .map(({ startOffsetDays, length }) => {
    const start = Date.UTC(2023, 3, 1) + startOffsetDays * DAY;
    const end = start + (length - 1) * DAY;
    return { start, end, periodStart: iso(start), periodEnd: iso(end) };
  })
  // A return can only be filed after the period has ended, and a period of
  // account cannot exceed 18 months.
  .filter(
    ({ end, periodStart, periodEnd }) =>
      end < Date.now() - DAY && !longerThanEighteenMonths(periodStart, periodEnd),
  );

export interface CorpusCase {
  input: ReturnInput;
  /** Short description of what this case exercises, for failure messages. */
  label: string;
}

export const arbReturnInput: fc.Arbitrary<CorpusCase> = fc
  .record({
    period: arbPeriod,
    turnover: amount(900_000),
    otherIncome: fc.oneof(fc.constant(0), amount(30_000)),
    costOfSales: entry(400_000),
    staffCosts: entry(200_000),
    premisesCosts: entry(60_000),
    repairsAndMaintenance: entry(15_000),
    generalAdmin: entry(80_000),
    motorAndTravel: entry(20_000),
    advertising: entry(15_000),
    legalAndProfessional: entry(12_000),
    bankChargesAndInterest: entry(5_000),
    otherExpenses: entry(40_000),
    // Incidental UK property income (D5): rent within CATO's £5,200 line
    // with expenses no greater than the rent; only alongside a trade, and
    // never with interest paid (ambiguous borrowing is refused).
    property: fc.oneof(
      fc.constant(undefined),
      fc.record({ grossReceipts: fc.integer({ min: 1, max: 5_200_00 }), share: fc.integer({ min: 0, max: 100 }) })
        .map(({ grossReceipts, share }) => ({ grossReceipts, expenses: Math.floor((grossReceipts * share) / 100), confirmedIncidental: true as const })),
    ),
    // Identity the CT600 carries as text: varied so the oracle sees more
    // than one name, number and UTR (the UTR's check digit must hold).
    // HMRC's form accepts only plain letters, digits and basic punctuation in
    // a name (the validator says so at the field); the corpus stays inside that.
    companyName: fc.constantFrom("Corpus Testing Ltd", "Brightwater Consulting Limited", "O'Neill & Sons (UK) Ltd", "Two-Rivers Trading Limited"),
    registrationNumber: fc.oneof(
      fc.stringMatching(/^[0-9]{8}$/),
      fc.tuple(fc.constantFrom("SC", "NI", "OC"), fc.stringMatching(/^[0-9]{6}$/)).map(([prefix, digits]) => prefix + digits),
    ),
    utrBody: fc.stringMatching(/^[0-9]{9}$/),
    directorName: fc.constantFrom("Jane Doe", "Priya Patel", "Sean O'Brien"),
    // CT600J rows (D8): one to three eight-digit references with an
    // accounting-period end; refused in a long period, so only used outside one.
    avoidanceSchemes: fc.oneof(
      fc.constant(undefined),
      fc.array(fc.record({
        referenceNumber: fc.stringMatching(/^[0-9]{8}$/),
        accountingPeriodEnd: fc.constantFrom("2025-03-31", "2025-12-31", "2026-03-31"),
      }), { minLength: 1, maxLength: 3 }),
    ),
    depreciation: amount(50_000),
    poolBf: amount(150_000),
    additions: amount(200_000),
    disposals: amount(40_000),
    lossesBf: fc.oneof(fc.constant(0), amount(300_000)),
    associated: fc.integer({ min: 0, max: 4 }),
    employees: fc.integer({ min: 0, max: 10 }),
    // Claims and reliefs
    claimSamePeriod: fc.boolean(),
    wantCarryBack: fc.boolean(),
    priorProfits: amount(300_000),
    charitable: fc.oneof(fc.constant(0), amount(40_000)),
    grassrootsBody: fc.oneof(fc.constant(0), amount(10_000)),
    // Straddles the £2,500 relief cap in both directions.
    grassrootsDirect: fc.oneof(fc.constant(0), amount(1_500), amount(9_000)),
    secondPeriodShare: fc.integer({ min: 0, max: 100 }),
    // Loans to participators
    wantLoans: fc.boolean(),
    loanCount: fc.integer({ min: 1, max: 3 }),
    loanAmounts: fc.array(amount(80_000), { minLength: 3, maxLength: 3 }),
    earlierLoans: fc.oneof(fc.constant(0), amount(50_000)),
    loansOnlyFromEarlierPeriods: fc.boolean(),
    repaidBefore: fc.boolean(),
    repaymentCount: fc.integer({ min: 0, max: 2 }),
    repaymentPct: fc.array(fc.integer({ min: 1, max: 100 }), { minLength: 2, maxLength: 2 }),
    // Days after the period end — straddles the nine-month relief window.
    repaymentOffsets: fc.array(fc.integer({ min: 1, max: 400 }), { minLength: 2, maxLength: 2 }),
    repaymentWriteOff: fc.array(fc.boolean(), { minLength: 2, maxLength: 2 }),
    // Balance sheet shape
    fixedAssets: amount(200_000),
    debtors: amount(100_000),
    cash: amount(150_000),
    creditorsWithin: amount(120_000),
    creditorsAfter: amount(60_000),
    legalForm: fc.constantFrom("shares" as const, "guarantee" as const),
    companyStatus: fc.constantFrom("ordinary" as const, "cic" as const),
    guaranteeAmount: fc.oneof(fc.constant(100), roundMoney(100)),
    shareCapital: fc.oneof(fc.constant(100), roundMoney(5_000)),
    notPaid: fc.boolean(),
    dividends: fc.oneof(fc.constant(0), amount(30_000)),
    hasPrior: fc.boolean(),
    // The lease or hire of a car over 50g/km within motor and travel (D30),
    // as a share of what the owner's disallowable column leaves room for.
    carHireShare: fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 100 })),
    // The list of costs that can't be claimed, as a share of a sixth of
    // what the column and the car hire leave; absent as often as not.
    notAllowableShares: fc.oneof(fc.constant(null), fc.array(fc.integer({ min: 0, max: 100 }), { minLength: 6, maxLength: 6 })),
  })
  .map((r): CorpusCase => {
    const { periodStart, periodEnd, start, end } = r.period;
    const lengthDays = Math.round((end - start) / DAY) + 1;
    // Calendar months, exactly as the engine decides it — a day count gets
    // this wrong around leap years and silently generates refused input.
    const isLong = longerThanTwelveMonths(periodStart, periodEnd);
    const labels: string[] = [`${lengthDays}d`];
    if (r.legalForm === "guarantee") labels.push("limited-by-guarantee");
    if (r.companyStatus === "cic") labels.push(`cic-${r.legalForm}`);

    // A long period of account is two returns; loans and carry-back are
    // refused there (see refusals.ts), so the generator honours that.
    const wantCarryBack = r.wantCarryBack && !isLong;
    const wantLoans = r.wantLoans && !isLong;

    const donations = {
      charitable: r.charitable,
      grassrootsBody: r.grassrootsBody,
      grassrootsDirect: r.grassrootsDirect,
      ...(isLong
        ? {
            charitableInSecondPeriod: Math.round((r.charitable * r.secondPeriodShare) / 100),
            grassrootsBodyInSecondPeriod: Math.round(
              (r.grassrootsBody * r.secondPeriodShare) / 100,
            ),
            grassrootsDirectInSecondPeriod: Math.round(
              (r.grassrootsDirect * r.secondPeriodShare) / 100,
            ),
          }
        : {}),
    };
    if (r.charitable + r.grassrootsBody + r.grassrootsDirect > 0) labels.push("donations");
    if (isLong) labels.push("long-period");
    if (r.property && r.turnover > 0) labels.push("property");
    if (r.avoidanceSchemes && !isLong) labels.push("ct600j");

    // Loans: either loans made this period, or only earlier periods' loans
    // still outstanding (which files a CT600A whose tax is nil).
    const loans =
      wantLoans && !r.loansOnlyFromEarlierPeriods
        ? r.loanAmounts
            .slice(0, r.loanCount)
            .map((a, i) => ({ name: `Participator ${i + 1}`, amount: Math.max(100, a) }))
        : [];
    const earlierOnly = wantLoans && r.loansOnlyFromEarlierPeriods;
    // Several repayments may land on one participator's account, which the
    // schedule has to total and date by the last of them — a path worth
    // exercising. Shares are divided so the total can never exceed the loan.
    const uniqueRepayments = loans.length
      ? r.repaymentPct
          .slice(0, r.repaymentCount)
          .map((pct, i) => {
            const loan = loans[i % loans.length]!;
            const share = Math.round((loan.amount * pct) / 100 / Math.max(1, r.repaymentCount));
            return {
              name: loan.name,
              amount: Math.max(100, share),
              date: iso(end + r.repaymentOffsets[i]! * DAY),
              releasedOrWrittenOff: r.repaymentWriteOff[i]!,
            };
          })
          // Only repayments that have actually happened can be claimed, and
          // they must not exceed the loan they repay.
          .filter((rep) => parse(rep.date) < Date.now() - DAY)
          .filter((rep, _i, all) => {
            const loan = loans.find((l) => l.name === rep.name)!;
            const total = all
              .filter((o) => o.name === rep.name)
              .reduce((a, o) => a + o.amount, 0);
            return total <= loan.amount;
          })
      : [];
    const participatorLoans =
      wantLoans && (loans.length > 0 || earlierOnly)
        ? {
            repaidBeforePeriodEnd: r.repaidBefore,
            confirmedNoPart3Claim: true as const,
            loans,
            repayments: uniqueRepayments,
            outstandingFromEarlierPeriods: earlierOnly ? Math.max(100, r.earlierLoans) : r.earlierLoans,
          }
        : undefined;
    if (participatorLoans) labels.push(earlierOnly ? "loans-earlier-only" : "loans");

    const carryBack = wantCarryBack
      ? {
          priorPeriodStart: iso(start - 365 * DAY),
          priorPeriodEnd: iso(start - DAY),
          priorTaxableProfits: r.priorProfits,
        }
      : undefined;
    if (carryBack) labels.push("carry-back");
    if (r.claimSamePeriod) labels.push("same-period-claim");

    // The balance sheet has to balance or the return is refused, so the
    // reserve is set to whatever makes it balance.
    const shareCapital = r.legalForm === "shares" ? r.shareCapital : 0;
    const dividends = r.companyStatus === "cic" && r.legalForm === "guarantee" ? 0 : r.dividends;
    const notPaid = r.legalForm === "shares" && r.notPaid ? Math.min(100, shareCapital) : 0;
    const assets = notPaid + r.fixedAssets + r.debtors + r.cash;
    const netAssets = assets - r.creditorsWithin - r.creditorsAfter;
    const current = {
      calledUpShareCapitalNotPaid: notPaid,
      fixedAssets: r.fixedAssets,
      debtors: r.debtors,
      cashAtBankAndInHand: r.cash,
      creditorsDueWithinOneYear: r.creditorsWithin,
      creditorsDueAfterOneYear: r.creditorsAfter,
      calledUpShareCapital: shareCapital,
      profitAndLossReserve: netAssets - shareCapital,
    };

    // The donations are in the accounts' expenses, under Other expenses here,
    // and asked in the list (D30 as amended 2026-12-08).
    const otherExpenses = { ...r.otherExpenses, total: r.otherExpenses.total + r.charitable + r.grassrootsBody + r.grassrootsDirect };
    // Room left in the expenses once the per-row column, the car hire and the
    // donations are taken, shared among the list's five figures so the
    // validator accepts them.
    const motor = r.carHireShare === 0 ? 0 : Math.floor((Math.min(r.motorAndTravel.total, Math.floor(((r.motorAndTravel.total - r.motorAndTravel.disallowable) * 100) / 15)) * r.carHireShare) / 100);
    const rows = [r.costOfSales, r.staffCosts, r.premisesCosts, r.repairsAndMaintenance, r.generalAdmin, r.motorAndTravel,
      r.advertising, r.legalAndProfessional, r.property && r.turnover > 0 ? { total: 0, disallowable: 0 } : r.bankChargesAndInterest, otherExpenses];
    const room = Math.max(0, rows.reduce((sum, e) => sum + e.total - e.disallowable, 0) - motor - (otherExpenses.total - r.otherExpenses.total));
    const n = r.notAllowableShares;
    const sixth = (share: number) => Math.floor((room * share) / 600);
    const notAllowable = n === null ? {} : {
      notAllowable: {
        entertaining: sixth(n[0]!), finesAndPenalties: sixth(n[1]!),
        buildingOrLandFees: sixth(n[3]!), unpaidPay: sixth(n[4]!), other: sixth(n[5]!),
      },
    };
    const input: ReturnInput = {
      schemaVersion: SCHEMA_VERSION,
      ...answeredSupportedScope(r.legalForm, r.companyStatus),
      company: {
        status: r.companyStatus,
        ...(r.companyStatus === "cic"
          ? {
              cic: {
                dividendsSubjectToCap: 0,
              },
            }
          : {}),
        legalForm: r.legalForm,
        ...(r.legalForm === "guarantee"
          ? { guaranteeAmountPerMember: Math.max(1, r.guaranteeAmount) }
          : {}),
        name: r.companyName,
        registrationNumber: r.registrationNumber,
        utr: utrWithCheckDigit(r.utrBody),
        periodStart,
        periodEnd,
        associatedCompanies: r.associated,
        directorName: r.directorName,
        accountsApprovedOn: approvedAfter(periodEnd),
        averageEmployees: r.employees,
        principalActivity: "Software development",
      },
      income: { turnover: r.turnover, otherIncome: r.otherIncome },
      ...(r.property && r.turnover > 0 ? { property: r.property } : {}),
      ...(r.avoidanceSchemes && !isLong ? { avoidanceSchemes: r.avoidanceSchemes } : {}),
      expenses: {
        costOfSales: r.costOfSales,
        staffCosts: r.staffCosts,
        premisesCosts: r.premisesCosts,
        repairsAndMaintenance: r.repairsAndMaintenance,
        generalAdmin: r.generalAdmin,
        motorAndTravel: r.carHireShare === 0 ? r.motorAndTravel : {
          ...r.motorAndTravel,
          // At most the row, and at most what keeps the column plus the 15% within it.
          highEmissionCarHire: Math.floor((Math.min(r.motorAndTravel.total, Math.floor(((r.motorAndTravel.total - r.motorAndTravel.disallowable) * 100) / 15)) * r.carHireShare) / 100),
        },
        advertising: r.advertising,
        legalAndProfessional: r.legalAndProfessional,
        bankChargesAndInterest: r.property && r.turnover > 0 ? { total: 0, disallowable: 0 } : r.bankChargesAndInterest,
        depreciationAndDisposalLosses: r.depreciation,
        otherExpenses,
        ...notAllowable,
      },
      capitalAllowances: {
        mainPoolBroughtForward: r.poolBf,
        additionsQualifyingForAIA: r.additions,
        disposalProceeds: r.disposals,
        ...(isLong
          ? {
              additionsInSecondPeriod: Math.round((r.additions * r.secondPeriodShare) / 100),
              disposalsInSecondPeriod: Math.round((r.disposals * r.secondPeriodShare) / 100),
            }
          : {}),
      },
      losses: {
        broughtForward: r.lossesBf,
        claimAgainstSamePeriod: r.claimSamePeriod,
        ...(carryBack ? { carryBack } : {}),
      },
      donations,
      ...(participatorLoans ? { participatorLoans } : {}),
      ...(carryBack
        ? {
            repayment: {
              bankName: "Example Bank",
              sortCode: "123456",
              accountNumber: "12345678",
              accountName: "Corpus Testing Ltd",
            },
          }
        : {}),
      dividendsPaid: dividends,
      balanceSheet: {
        current,
        ...(r.hasPrior
          ? {
              prior: {
                calledUpShareCapitalNotPaid: notPaid,
                fixedAssets: 0,
                debtors: 0,
                // The paid part of the capital, so last year's column balances.
                cashAtBankAndInHand: shareCapital - notPaid,
                creditorsDueWithinOneYear: 0,
                creditorsDueAfterOneYear: 0,
                calledUpShareCapital: shareCapital,
                profitAndLossReserve: 0,
              },
            }
          : {}),
      },
    };
    // The register was read for this company's own number (D14).
    input.eligibility!.identity!.registerNumber = r.registrationNumber;

    return { input, label: labels.join("+") };
  });

/**
 * A deterministic corpus: the same seed always yields the same cases, so a
 * failure reported by CI reproduces exactly.
 */
export function corpusCases(count: number, seed: number): CorpusCase[] {
  return fc.sample(arbReturnInput, { numRuns: count, seed });
}
