/**
 * CT600 XML generator (plan §3.4): populates the v1 subset of the CT600
 * (2025) v1.994 schema from the engine's computation. Element names and
 * order follow the XSD sequence exactly; CI validates against the vendored
 * schema with xmllint.
 *
 * Box conventions: whole-pound boxes serialize as "N.00" (profits rounded
 * down); tax boxes carry pounds and pence. The engine already computes tax
 * from whole-pound values, so the boxes and the computation cannot drift.
 *
 * Trap, learned from the v1.994 spec doc: post-2023 marginal relief
 * (box 435) reuses the MarginalReliefForRingFenceTrades element, and needs
 * box 329 (StartingOrSmallCompaniesRate) set to "yes".
 */

import type { AvoidanceSchemeInput, CascInput, ParticipatorLoansInput, RepaymentBankDetails, ReturnInput } from "../model/types.ts";
import { ct600eFigures, isCasc } from "../engine/casc.ts";
import type { Computation } from "../engine/compute.ts";
import { ZERO_EMISSION_CAR_OTHER_ALLOWANCES_FROM } from "../engine/financialYears.ts";
import { el, type XmlElement } from "../xml/builder.ts";

/**
 * CT elements are emitted prefixed (ct:...), with the namespace declared
 * once at the top of the document (GovTalkMessage or the hashed Body) —
 * matching the style of accepted filings, and required for the IRmark:
 * a redundant declaration on IRenvelope would be suppressed by a real
 * C14N processor and change the hash.
 */
const ct = (
  name: string,
  attrs: Record<string, string> = {},
  ...children: (XmlElement | string | undefined)[]
): XmlElement => el(`ct:${name}`, attrs, ...children);

/**
 * Whole pounds, rounded down, in HMRC "N.00" transmission format. Use it
 * only for standalone box values: anything HMRC's rules relate to another
 * box by arithmetic must come from the engine's whole-pound chain
 * (`comp.wholePounds`) instead, or the rounding breaks the relationship.
 */
function pounds(pence: number): string {
  return `${Math.floor(pence / 100)}.00`;
}

/**
 * Box 775: "the total expenditure on machinery and plant" outside boxes 760
 * (first-year allowances) and 770 (integral features): the equipment
 * bought other than fixtures, every car that took no first-year
 * allowance, and equipment the company already owned or was brought in
 * (CT600 guide).
 */
function otherPlantExpenditure(input: ReturnInput): number {
  const ca = input.capitalAllowances;
  return ca.additionsQualifyingForAIA - (ca.fixturesInAdditions ?? 0)
    + (ca.carAdditionsToMainPool ?? 0) + (ca.carAdditionsToSpecialPool ?? 0) + (ca.equipmentBroughtIn ?? 0);
}

/** Format a value that is already a whole number of pounds. */
function wholePounds(pence: number): string {
  return `${pence / 100}.00`;
}

/** Pounds and pence, e.g. "22750.00". */
function poundsPence(pence: number): string {
  return (pence / 100).toFixed(2);
}

export interface Attachments {
  /** Base64-encoded iXBRL computations document; absent on a dormant return */
  computationsBase64?: string;
  /** Base64-encoded iXBRL accounts document; absent on a second return and on a dormant return */
  accountsBase64?: string;
  /** Base64-encoded PDF note standing in for the computations; an exempt CASC's only (D24) */
  explanationPdfBase64?: string;
}

/** The exempt CASC's note: a PDF of type "other", named for what it is. */
export const EXPLANATION_PDF_FILENAME = "No computation required - CASC exempt.pdf";

/**
 * Per-return variations for the two-returns-one-accounts case (long first
 * period of account). Defaults describe the ordinary single-return filing.
 */
export interface ReturnOptions {
  /** Period of account covered by more than one return (box on the CT600) */
  multipleReturns?: boolean;
  /**
   * this-period: accounts attached cover exactly this return's period.
   * different-period: accounts attached cover a different (longer) period.
   * with-accompanying-return: no accounts here — they're attached to the
   * accompanying return for the same period of account (HMRC's own reason
   * code for the second of two returns).
   * dormant: no accounts, with HMRC's "Company dormant" reason (D15).
   */
  accounts?: "this-period" | "different-period" | "with-accompanying-return" | "dormant";
  /**
   * this-period: computations attached; dormant: none, with HMRC's reason;
   * exempt: none, an exempt CASC's PDF note in their place (D24).
   */
  computations?: "this-period" | "dormant" | "exempt";
}

export function buildIRheader(input: ReturnInput, irmark?: string): XmlElement {
  return ct(
    "IRheader",
    {},
    ct("Keys", {}, ct("Key", { Type: "UTR" }, input.company.utr)),
    ct("PeriodEnd", {}, input.company.periodEnd),
    irmark !== undefined ? ct("IRmark", { Type: "generic" }, irmark) : undefined,
    ct("Sender", {}, "Company"),
  );
}

export function buildCT600(
  input: ReturnInput,
  comp: Computation,
  attachments: Attachments,
  options: ReturnOptions = {},
): XmlElement {
  const c = input.company;
  const accountsMode = options.accounts ?? "this-period";
  const computationsMode = options.computations ?? "this-period";
  const anyMarginalRelief = comp.totalMarginalRelief > 0;
  const smallProfitsRateApplies = comp.fyParts.some(
    (f) => f.rateApplied > 0 && f.rateApplied < 0.25,
  );

  const fyDetails = (part: (typeof comp.fyParts)[number]) =>
    ct(
      "Details",
      {},
      ct("Profit", {}, pounds(part.profits)),
      ct("TaxRate", {}, (part.rateApplied * 100).toFixed(2)),
      ct("Tax", {}, poundsPence(part.taxBeforeMarginalRelief)),
    );

  const fyOne = comp.fyParts[0]!;
  const fyTwo = comp.fyParts[1];

  const wp = comp.wholePounds;
  const hasDeductions =
    wp.lossSetAgainstSamePeriod > 0 || wp.lossesUsedAgainstOtherProfits > 0;
  const pl = comp.participatorLoans;
  const filesCT600A = pl !== undefined;
  const filesCT600E = isCasc(input) && input.casc !== undefined;
  // A CASC's schemes and repayment details are inert (D24): never on screen, never filed.
  const filesCT600J = input.avoidanceSchemes !== undefined && !filesCT600E;

  return ct(
    "CompanyTaxReturn",
    { ReturnType: "new" },
    ct(
      "CompanyInformation",
      {},
      ct("CompanyName", {}, c.name),
      ct("RegistrationNumber", {}, c.registrationNumber),
      ct("Reference", {}, c.utr),
      ct("CompanyType", {}, "0"),
      ct(
        "PeriodCovered",
        {},
        ct("From", {}, c.periodStart),
        ct("To", {}, c.periodEnd),
      ),
    ),
    ct(
      "ReturnInfoSummary",
      {},
      // Box 45: a claim in this return reduces an earlier period's tax.
      comp.lossCarriedBack > 0 ? ct("EarlierPeriod", {}, "yes") : undefined,
      options.multipleReturns ? ct("MultipleReturns", {}, "yes") : undefined,
      filesCT600J ? ct("RegisteredAvoidanceScheme", {}, "yes") : undefined,
      ct(
        "Accounts",
        {},
        accountsMode === "this-period" ? ct("ThisPeriodAccounts", {}, "yes") : undefined,
        accountsMode === "different-period" ? ct("DifferentPeriod", {}, "yes") : undefined,
        accountsMode === "with-accompanying-return"
          ? ct("NoAccountsReason", {}, "PoA differs from AP-a/cs with sep rtn")
          : undefined,
        accountsMode === "dormant" ? ct("NoAccountsReason", {}, "Company dormant") : undefined,
      ),
      ct(
        "Computations",
        {},
        computationsMode === "dormant"
          ? ct("NoComputationsReason", {}, "Company dormant")
          : computationsMode === "exempt"
            ? ct("NoComputationsReason", {}, "Other - PDF attached with explanation")
            : ct("ThisPeriodComputations", {}, "yes"),
      ),
      filesCT600A || filesCT600E || filesCT600J
        ? ct(
            "SupplementaryPages",
            {},
            filesCT600A ? ct("CT600A", {}, "yes") : undefined,
            filesCT600E ? ct("CT600E", {}, "yes") : undefined,
            filesCT600J ? ct("CT600J", {}, "yes") : undefined,
          )
        : undefined,
    ),
    // Box 145 is turnover from a taxed trade; an exempt CASC's goes on the CT600E (E50).
    ct("Turnover", {}, ct("Total", {}, pounds(filesCT600E ? 0 : comp.turnover))),
    ct(
      "CompanyTaxCalculation",
      {},
      ct(
        "Income",
        {},
        wp.tradingProfit > 0
          ? ct(
              "Trading",
              {},
              ct("Profits", {}, wholePounds(wp.tradingProfit)),
              wp.lossesUsedAgainstTrading > 0
                ? ct("LossesBroughtForward", {}, wholePounds(wp.lossesUsedAgainstTrading))
                : undefined,
              ct("NetProfits", {}, wholePounds(wp.netTradingProfits)),
            )
          : undefined,
        wp.nonTradingLoanProfits > 0
          ? ct("NonTradingLoanProfitsAndGains", {}, wholePounds(wp.nonTradingLoanProfits))
          : undefined,
        (input.property?.grossReceipts ?? 0) > 0
          ? ct("PropertyBusinessIncome", {}, wholePounds(wp.propertyBusinessIncome))
          : undefined,
      ),
      ct("ProfitsBeforeOtherDeductions", {}, wholePounds(wp.profitsBeforeOtherDeductions)),
      hasDeductions
        ? ct(
            "DeductionsAndReliefs",
            {},
            wp.lossSetAgainstSamePeriod > 0
              ? ct("TradingLosses", {}, wholePounds(wp.lossSetAgainstSamePeriod))
              : undefined,
            wp.lossesUsedAgainstOtherProfits > 0
              ? ct("TradingLossesCarriedForward", {}, wholePounds(wp.lossesUsedAgainstOtherProfits))
              : undefined,
            ct("Total", {}, wholePounds(wp.deductionsTotal)),
          )
        : undefined,
      ct(
        "ChargesAndReliefs",
        {},
        ct("ProfitsBeforeDonationsAndGroupRelief", {}, wholePounds(wp.profitsBeforeDonations)),
        wp.qualifyingDonationsUsed > 0
          ? ct("QualifyingDonations", {}, wholePounds(wp.qualifyingDonationsUsed))
          : undefined,
      ),
      ct("ChargeableProfits", {}, wholePounds(wp.taxableTotalProfits)),
      ct(
        "CorporationTaxChargeable",
        {},
        c.associatedCompanies > 0 || anyMarginalRelief || smallProfitsRateApplies
          ? ct(
              "AssociatedCompanies",
              {},
              ct("ThisPeriod", {}, String(c.associatedCompanies)),
              anyMarginalRelief || smallProfitsRateApplies
                ? ct("StartingOrSmallCompaniesRate", {}, "yes")
                : undefined,
            )
          : undefined,
        ct(
          "FinancialYearOne",
          {},
          ct("Year", {}, String(fyOne.fy)),
          fyDetails(fyOne),
        ),
        fyTwo
          ? ct(
              "FinancialYearTwo",
              {},
              ct("Year", {}, String(fyTwo.fy)),
              fyDetails(fyTwo),
            )
          : undefined,
      ),
      ct(
        "CorporationTax",
        {},
        poundsPence(comp.corporationTaxDue + comp.totalMarginalRelief),
      ),
      anyMarginalRelief
        ? ct("MarginalReliefForRingFenceTrades", {}, poundsPence(comp.totalMarginalRelief))
        : undefined,
      ct("NetCorporationTaxChargeable", {}, poundsPence(comp.corporationTaxDue)),
    ),
    ct(
      "CalculationOfTaxOutstandingOrOverpaid",
      {},
      ct("NetCorporationTaxLiability", {}, poundsPence(comp.corporationTaxDue)),
      // Rule 9428: box 480 must be present and equal A80 whenever A80 is —
      // and the schedule always states A80, including as 0.00 when a
      // company's only participator loans are ones from earlier periods.
      filesCT600A ? ct("LoansToParticipators", {}, poundsPence(comp.s455TaxPayable)) : undefined,
      ct("TaxChargeable", {}, poundsPence(comp.totalTaxPayable)),
      ct("TaxPayable", {}, poundsPence(comp.totalTaxPayable)),
    ),
    comp.aiaClaimed > 0 ||
    comp.zeroEmissionCarFyaClaimed > 0 ||
    comp.wdaClaimed > 0 ||
    comp.balancingCharge > 0 ||
    comp.specialPoolWdaClaimed > 0 ||
    comp.specialPoolBalancingCharge > 0
      ? ct(
          "AllowancesAndCharges",
          {},
          comp.aiaClaimed > 0
            ? ct("AIACapitalAllowancesInc", {}, pounds(comp.aiaClaimed))
            : undefined,
          // Boxes 695/700: cars over 50g/km and fixtures (D6). Box 695 is
          // the pool's allowances "including any Annual Investment
          // Allowance claimed" (CT600 guide): the AIA on fixtures. The
          // schema puts the special rate pool before the main pool.
          comp.aiaOnFixtures > 0 || comp.specialPoolWdaClaimed > 0 || comp.specialPoolBalancingCharge > 0
            ? ct(
                "MachineryAndPlantSpecialRatePool",
                {},
                comp.specialPoolBalancingCharge > 0
                  ? ct("BalancingCharges", {}, pounds(comp.specialPoolBalancingCharge))
                  : undefined,
                comp.aiaOnFixtures + comp.specialPoolWdaClaimed > 0
                  ? ct("CapitalAllowances", {}, pounds(comp.aiaOnFixtures + comp.specialPoolWdaClaimed))
                  : undefined,
              )
            : undefined,
          // Box 705 is the main pool's total allowances "including any
          // Annual Investment Allowance claimed" (CT600 guide), so the AIA
          // appears both here and on its own in box 690. The AIA on
          // fixtures goes to box 695 instead.
          comp.aiaClaimed - comp.aiaOnFixtures > 0 || comp.wdaClaimed > 0 || comp.balancingCharge > 0
            ? ct(
                "MachineryAndPlantMainPool",
                {},
                comp.balancingCharge > 0
                  ? ct("BalancingCharges", {}, pounds(comp.balancingCharge))
                  : undefined,
                comp.aiaClaimed - comp.aiaOnFixtures + comp.wdaClaimed > 0
                  ? ct("CapitalAllowances", {}, pounds(comp.aiaClaimed - comp.aiaOnFixtures + comp.wdaClaimed))
                  : undefined,
              )
            : undefined,
          comp.zeroEmissionCarFyaClaimed > 0
            ? c.periodStart >= ZERO_EMISSION_CAR_OTHER_ALLOWANCES_FROM
              // During HMRC's extension transition, periods beginning from
              // 1 April 2026 report an in-trade claim in box 725, because
              // rule F252.0 closes the dedicated box 726.
              ? ct(
                  "Others",
                  {},
                  ct("CapitalAllowances", {}, pounds(comp.zeroEmissionCarFyaClaimed)),
                )
              : ct(
                  "ZeroEmissionsCars",
                  {},
                  ct("CapitalAllowances", {}, pounds(comp.zeroEmissionCarFyaClaimed)),
                )
            : undefined,
        )
      : undefined,
    (input.capitalAllowances.zeroEmissionCarAdditions ?? 0) > 0 || otherPlantExpenditure(input) > 0
      || (input.capitalAllowances.fixturesInAdditions ?? 0) > 0
      ? ct(
          "QualifyingExpenditure",
          {},
          (input.capitalAllowances.zeroEmissionCarAdditions ?? 0) > 0
            ? ct(
                "MachineryAndPlantExpenditure",
                {},
                // Box 760 is expenditure on which a first-year allowance is
                // claimed. AIA is not an FYA; a qualifying zero-emission car is.
                pounds(input.capitalAllowances.zeroEmissionCarAdditions ?? 0),
              )
            : undefined,
          // Box 770: integral features, insulation, solar panels and
          // long-life assets, "including any Annual Investment Allowance
          // claimed" (CT600 guide): the fixtures figure (D6).
          (input.capitalAllowances.fixturesInAdditions ?? 0) > 0
            ? ct("MachineryAndPlantLongLife", {}, pounds(input.capitalAllowances.fixturesInAdditions ?? 0))
            : undefined,
          otherPlantExpenditure(input) > 0
            ? ct("OtherMachineryAndPlant", {}, pounds(otherPlantExpenditure(input)))
            : undefined,
        )
      : undefined,
    // Losses, deficits and excess amounts: box 780 records the trading loss
    // arising in the period (the amount a carry-back claim draws on).
    comp.tradingLossArising > 0
      ? ct(
          "LossesDeficitsAndExcess",
          {},
          ct(
            "AmountArising",
            {},
            ct("LossesOfTradesUK", {}, ct("Arising", {}, pounds(comp.tradingLossArising))),
          ),
        )
      : undefined,
    input.repayment && !filesCT600E ? buildRepayment(input.repayment) : undefined,
    ct(
      "Declaration",
      {},
      ct("AcceptDeclaration", {}, "yes"),
      ct("Name", {}, c.directorName),
      ct("Status", {}, "Director"),
    ),
    filesCT600A ? buildCT600A(input.participatorLoans!, pl) : undefined,
    filesCT600E ? buildCT600E(input.casc!) : undefined,
    filesCT600J ? buildCT600J(input.avoidanceSchemes!) : undefined,
    // A dormant return attaches nothing: the reasons above stand in for both.
    attachments.computationsBase64 !== undefined || attachments.accountsBase64 !== undefined
      ? ct(
          "AttachedFiles",
          {},
          ct(
            "XBRLsubmission",
            {},
            attachments.computationsBase64 !== undefined
              ? ct(
                  "Computation",
                  {},
                  ct(
                    "Instance",
                    {},
                    ct("EncodedInlineXBRLDocument", {}, attachments.computationsBase64),
                  ),
                )
              : undefined,
            attachments.accountsBase64 !== undefined
              ? ct(
                  "Accounts",
                  {},
                  ct(
                    "Instance",
                    {},
                    ct("EncodedInlineXBRLDocument", {}, attachments.accountsBase64),
                  ),
                )
              : undefined,
          ),
          attachments.explanationPdfBase64 !== undefined
            ? ct(
                "Attachment",
                { Filename: EXPLANATION_PDF_FILENAME, Format: "pdf", Type: "other" },
                attachments.explanationPdfBase64,
              )
            : undefined,
        )
      : undefined,
  );
}

/**
 * CT600E (Charity, XSD type CTE) for an exempt CASC (D24): exemption
 * claimed on all income and gains (E15, E20), then the income, expenditure
 * and tangible-asset boxes the club has. E90 and E125 are always stated,
 * as the schema requires, and are the sums of the boxes filed (rules 9614,
 * 9615). No repayment reference (E5) or charity registration (E10): a
 * CASC has neither on the register CTY reads.
 */
function buildCT600E(casc: CascInput): XmlElement {
  // E135's meaning moves with the period start (CT600E_ASSETS_ADDED_FROM); its element does not.
  const f = ct600eFigures(casc);
  const box = (name: string, pence: number) => (pence > 0 ? ct(name, {}, wholePounds(pence)) : undefined);
  const assets = f.tangibleDisposals > 0 || f.tangibleAddedOrHeld > 0;
  return ct(
    "Charity",
    {},
    ct(
      "ClaimExemption",
      {},
      ct("Status", {}, ct("ClaimingExemptionAllOrPart", {}, "yes"), ct("AllCharitable", {}, ct("AllExempt", {}, "yes"))),
    ),
    ct(
      "InformationRequired",
      {},
      ct(
        "Income",
        {},
        box("TotalTurnover", f.income.trading),
        box("InvestmentIncome", f.income.investment),
        box("UKlandBuildings", f.income.property),
        box("GiftAid", f.income.giftAid),
        box("OtherSources", f.income.otherSources),
        ct("Total", {}, wholePounds(f.incomeTotal)),
      ),
      ct(
        "Expenditure",
        {},
        box("TradingCosts", f.expenditure.trading),
        box("UKlandBuildings", f.expenditure.property),
        box("GeneralAdminCosts", f.expenditure.generalAdmin),
        box("OtherExpenditure", f.expenditure.other),
        ct("Total", {}, wholePounds(f.expenditureTotal)),
      ),
      assets
        ? ct(
            "Assets",
            {},
            ct(
              "TangibleFixed",
              {},
              box("Disposals", f.tangibleDisposals),
              box("Held", f.tangibleAddedOrHeld),
            ),
          )
        : undefined,
    ),
  );
}

/*
 * The side sections. Each builder takes only its own slice of the input, so
 * the type system is the proof that nothing else can move an element in it
 * (filing-universe-methodology.md, side-section factors). The tree above
 * decides only whether a section is present. The cross-references that
 * remain are listed in SIDE_SECTION_CROSS_REFERENCES in filingUniverse.ts.
 */

/** Boxes 920–940: where HMRC should pay any repayment (the carry-back refund for the earlier period is paid to the latest return's details). */
function buildRepayment(details: RepaymentBankDetails): XmlElement {
  return ct(
    "OverpaymentsAndRepayments",
    {},
    ct(
      "BankAccountDetails",
      {},
      ct("BankName", {}, details.bankName),
      ct("SortCode", {}, details.sortCode.replace(/[-\s]/g, "")),
      ct("AccountNumber", {}, details.accountNumber.replace(/\s/g, "")),
      ct("AccountName", {}, details.accountName),
    ),
  );
}

/** CT600J (TaxAvoidanceSchemes, XSD type CTJ), one row per SRN or PRN. */
function buildCT600J(schemes: readonly AvoidanceSchemeInput[]): XmlElement {
  return ct(
    "TaxAvoidanceSchemes",
    {},
    ...schemes.map((scheme) =>
      ct(
        "AvoidanceSchemes",
        {},
        ct("ReferenceNumber", {}, scheme.referenceNumber.trim()),
        ct("AccountingPeriod", {}, scheme.accountingPeriodEnd.trim()),
      )
    ),
  );
}

/**
 * The CT600A schedule (LoansByCloseCompanies, XSD type CTA). Parts 1 and 2
 * only — part 3 applies solely to returns filed after a later repayment's
 * relief has already fallen due (21+ months late), which CTY surfaces as a
 * separate-claim finding instead of preparing.
 *
 * Per HMRC's guide: repayments on one account are entered as a single total
 * with the date of the last repayment; each release or write-off is its own
 * entry.
 */
function buildCT600A(group: ParticipatorLoansInput, pl: NonNullable<Computation["participatorLoans"]>): XmlElement {

  const loanRows = group.loans.map((l) =>
    ct("Loan", {}, ct("Name", {}, l.name.trim()), ct("AmountOfLoan", {}, pounds(l.amount))),
  );

  // Part 2 rows come from the engine already whole-pounded, so boxes A30 and
  // A35 are exactly the sum of what is stated here (rule 9407).
  const reliefRows = pl.reliefRows.map((row) =>
    ct(
      "Loan",
      {},
      ct("Name", {}, row.name),
      row.repaid !== undefined ? ct("AmountRepaid", {}, wholePounds(row.repaid)) : undefined,
      row.releasedOrWrittenOff !== undefined
        ? ct("AmountReleasedOrWrittenOff", {}, wholePounds(row.releasedOrWrittenOff))
        : undefined,
      ct("Date", {}, row.date),
    ),
  );

  return ct(
    "LoansByCloseCompanies",
    {},
    ct("BeforeEndPeriod", {}, group.repaidBeforePeriodEnd ? "yes" : "no"),
    group.loans.length > 0
      ? ct(
          "LoansInformation",
          {},
          ...loanRows,
          ct("TotalLoans", {}, pounds(pl.totalLoans)),
          ct("TaxChargeable", {}, poundsPence(pl.taxChargeable)),
        )
      : undefined,
    reliefRows.length > 0
      ? ct(
          "ReliefEarlierThan",
          {},
          ...reliefRows,
          pl.totalRepaid > 0 ? ct("TotalAmountRepaid", {}, wholePounds(pl.totalRepaid)) : undefined,
          pl.totalReleased > 0
            ? ct("TotalAmountReleasedOrWritten", {}, wholePounds(pl.totalReleased))
            : undefined,
          ct("TotalLoans", {}, wholePounds(pl.totalRelieved)),
          ct("ReliefDue", {}, poundsPence(pl.reliefDue)),
        )
      : undefined,
    pl.totalOutstanding > 0
      ? ct("TotalLoansOutstanding", {}, pounds(pl.totalOutstanding))
      : undefined,
    ct("TaxPayable", {}, poundsPence(pl.taxPayable)),
  );
}

/** The full IRenvelope: header plus return, in the CT namespace. */
export function buildIRenvelope(
  input: ReturnInput,
  comp: Computation,
  attachments: Attachments,
  irmark?: string,
  options: ReturnOptions = {},
): XmlElement {
  return ct(
    "IRenvelope",
    {},
    buildIRheader(input, irmark),
    buildCT600(input, comp, attachments, options),
  );
}
