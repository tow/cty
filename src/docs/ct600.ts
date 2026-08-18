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

import type { ReturnInput } from "../model/types.ts";
import type { Computation } from "../engine/compute.ts";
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

/** Whole pounds, rounded down, in HMRC "N.00" transmission format. */
function pounds(pence: number): string {
  return `${Math.floor(pence / 100)}.00`;
}

/** Pounds and pence, e.g. "22750.00". */
function poundsPence(pence: number): string {
  return (pence / 100).toFixed(2);
}

export interface Attachments {
  /** Base64-encoded iXBRL computations document */
  computationsBase64: string;
  /** Base64-encoded iXBRL accounts document; absent on a second return */
  accountsBase64?: string;
}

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
   */
  accounts?: "this-period" | "different-period" | "with-accompanying-return";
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
      options.multipleReturns ? ct("MultipleReturns", {}, "yes") : undefined,
      ct(
        "Accounts",
        {},
        accountsMode === "this-period" ? ct("ThisPeriodAccounts", {}, "yes") : undefined,
        accountsMode === "different-period" ? ct("DifferentPeriod", {}, "yes") : undefined,
        accountsMode === "with-accompanying-return"
          ? ct("NoAccountsReason", {}, "PoA differs from AP-a/cs with sep rtn")
          : undefined,
      ),
      ct("Computations", {}, ct("ThisPeriodComputations", {}, "yes")),
    ),
    ct("Turnover", {}, ct("Total", {}, pounds(comp.turnover))),
    ct(
      "CompanyTaxCalculation",
      {},
      ct(
        "Income",
        {},
        comp.tradingProfit > 0 || comp.lossesUsed > 0
          ? ct(
              "Trading",
              {},
              ct("Profits", {}, pounds(comp.tradingProfit)),
              comp.lossesUsed > 0
                ? ct("LossesBroughtForward", {}, pounds(comp.lossesUsed))
                : undefined,
              ct("NetProfits", {}, pounds(comp.tradingProfit - comp.lossesUsed)),
            )
          : undefined,
        comp.nonTradingProfits > 0
          ? ct("NonTradingLoanProfitsAndGains", {}, pounds(comp.nonTradingProfits))
          : undefined,
      ),
      ct(
        "ProfitsBeforeOtherDeductions",
        {},
        pounds(comp.tradingProfit - comp.lossesUsed + comp.nonTradingProfits),
      ),
      ct(
        "ChargesAndReliefs",
        {},
        ct("ProfitsBeforeDonationsAndGroupRelief", {}, pounds(comp.taxableTotalProfits)),
      ),
      ct("ChargeableProfits", {}, pounds(comp.taxableTotalProfits)),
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
      ct("TaxChargeable", {}, poundsPence(comp.corporationTaxDue)),
      ct("TaxPayable", {}, poundsPence(comp.corporationTaxDue)),
    ),
    comp.aiaClaimed > 0 || comp.wdaClaimed > 0 || comp.balancingCharge > 0
      ? ct(
          "AllowancesAndCharges",
          {},
          comp.aiaClaimed > 0
            ? ct("AIACapitalAllowancesInc", {}, pounds(comp.aiaClaimed))
            : undefined,
          comp.wdaClaimed > 0 || comp.balancingCharge > 0
            ? ct(
                "MachineryAndPlantMainPool",
                {},
                comp.balancingCharge > 0
                  ? ct("BalancingCharges", {}, pounds(comp.balancingCharge))
                  : undefined,
                comp.wdaClaimed > 0
                  ? ct("CapitalAllowances", {}, pounds(comp.wdaClaimed))
                  : undefined,
              )
            : undefined,
        )
      : undefined,
    input.capitalAllowances.additionsQualifyingForAIA > 0
      ? ct(
          "QualifyingExpenditure",
          {},
          ct(
            "MachineryAndPlantExpenditure",
            {},
            pounds(input.capitalAllowances.additionsQualifyingForAIA),
          ),
        )
      : undefined,
    ct(
      "Declaration",
      {},
      ct("AcceptDeclaration", {}, "yes"),
      ct("Name", {}, c.directorName),
      ct("Status", {}, "Director"),
    ),
    ct(
      "AttachedFiles",
      {},
      ct(
        "XBRLsubmission",
        {},
        ct(
          "Computation",
          {},
          ct(
            "Instance",
            {},
            ct("EncodedInlineXBRLDocument", {}, attachments.computationsBase64),
          ),
        ),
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
    ),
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
