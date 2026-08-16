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
import { CT_NS } from "../govtalk/irmark.ts";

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
  /** Base64-encoded iXBRL accounts document */
  accountsBase64: string;
}

export function buildIRheader(input: ReturnInput, irmark?: string): XmlElement {
  return el(
    "IRheader",
    {},
    el("Keys", {}, el("Key", { Type: "UTR" }, input.company.utr)),
    el("PeriodEnd", {}, input.company.periodEnd),
    irmark !== undefined ? el("IRmark", { Type: "generic" }, irmark) : undefined,
    el("Sender", {}, "Company"),
  );
}

export function buildCT600(
  input: ReturnInput,
  comp: Computation,
  attachments: Attachments,
): XmlElement {
  const c = input.company;
  const anyMarginalRelief = comp.totalMarginalRelief > 0;
  const smallProfitsRateApplies = comp.fyParts.some(
    (f) => f.rateApplied > 0 && f.rateApplied < 0.25,
  );

  const fyDetails = (part: (typeof comp.fyParts)[number]) =>
    el(
      "Details",
      {},
      el("Profit", {}, pounds(part.profits)),
      el("TaxRate", {}, (part.rateApplied * 100).toFixed(2)),
      el("Tax", {}, poundsPence(part.taxBeforeMarginalRelief)),
    );

  const fyOne = comp.fyParts[0]!;
  const fyTwo = comp.fyParts[1];

  return el(
    "CompanyTaxReturn",
    { ReturnType: "new" },
    el(
      "CompanyInformation",
      {},
      el("CompanyName", {}, c.name),
      el("RegistrationNumber", {}, c.registrationNumber),
      el("Reference", {}, c.utr),
      el("CompanyType", {}, "0"),
      el(
        "PeriodCovered",
        {},
        el("From", {}, c.periodStart),
        el("To", {}, c.periodEnd),
      ),
    ),
    el(
      "ReturnInfoSummary",
      {},
      el("Accounts", {}, el("ThisPeriodAccounts", {}, "yes")),
      el("Computations", {}, el("ThisPeriodComputations", {}, "yes")),
    ),
    el("Turnover", {}, el("Total", {}, pounds(comp.turnover))),
    el(
      "CompanyTaxCalculation",
      {},
      el(
        "Income",
        {},
        comp.tradingProfit > 0 || comp.lossesUsed > 0
          ? el(
              "Trading",
              {},
              el("Profits", {}, pounds(comp.tradingProfit)),
              comp.lossesUsed > 0
                ? el("LossesBroughtForward", {}, pounds(comp.lossesUsed))
                : undefined,
              el("NetProfits", {}, pounds(comp.tradingProfit - comp.lossesUsed)),
            )
          : undefined,
        comp.nonTradingProfits > 0
          ? el("NonTradingLoanProfitsAndGains", {}, pounds(comp.nonTradingProfits))
          : undefined,
      ),
      el(
        "ProfitsBeforeOtherDeductions",
        {},
        pounds(comp.tradingProfit - comp.lossesUsed + comp.nonTradingProfits),
      ),
      el(
        "ChargesAndReliefs",
        {},
        el("ProfitsBeforeDonationsAndGroupRelief", {}, pounds(comp.taxableTotalProfits)),
      ),
      el("ChargeableProfits", {}, pounds(comp.taxableTotalProfits)),
      el(
        "CorporationTaxChargeable",
        {},
        c.associatedCompanies > 0 || anyMarginalRelief || smallProfitsRateApplies
          ? el(
              "AssociatedCompanies",
              {},
              el("ThisPeriod", {}, String(c.associatedCompanies)),
              anyMarginalRelief || smallProfitsRateApplies
                ? el("StartingOrSmallCompaniesRate", {}, "yes")
                : undefined,
            )
          : undefined,
        el(
          "FinancialYearOne",
          {},
          el("Year", {}, String(fyOne.fy)),
          fyDetails(fyOne),
        ),
        fyTwo
          ? el(
              "FinancialYearTwo",
              {},
              el("Year", {}, String(fyTwo.fy)),
              fyDetails(fyTwo),
            )
          : undefined,
      ),
      el(
        "CorporationTax",
        {},
        poundsPence(comp.corporationTaxDue + comp.totalMarginalRelief),
      ),
      anyMarginalRelief
        ? el("MarginalReliefForRingFenceTrades", {}, poundsPence(comp.totalMarginalRelief))
        : undefined,
      el("NetCorporationTaxChargeable", {}, poundsPence(comp.corporationTaxDue)),
    ),
    el(
      "CalculationOfTaxOutstandingOrOverpaid",
      {},
      el("NetCorporationTaxLiability", {}, poundsPence(comp.corporationTaxDue)),
      el("TaxChargeable", {}, poundsPence(comp.corporationTaxDue)),
      el("TaxPayable", {}, poundsPence(comp.corporationTaxDue)),
    ),
    comp.aiaClaimed > 0 || comp.wdaClaimed > 0 || comp.balancingCharge > 0
      ? el(
          "AllowancesAndCharges",
          {},
          comp.aiaClaimed > 0
            ? el("AIACapitalAllowancesInc", {}, pounds(comp.aiaClaimed))
            : undefined,
          comp.wdaClaimed > 0 || comp.balancingCharge > 0
            ? el(
                "MachineryAndPlantMainPool",
                {},
                comp.balancingCharge > 0
                  ? el("BalancingCharges", {}, pounds(comp.balancingCharge))
                  : undefined,
                comp.wdaClaimed > 0
                  ? el("CapitalAllowances", {}, pounds(comp.wdaClaimed))
                  : undefined,
              )
            : undefined,
        )
      : undefined,
    input.capitalAllowances.additionsQualifyingForAIA > 0
      ? el(
          "QualifyingExpenditure",
          {},
          el(
            "MachineryAndPlantExpenditure",
            {},
            pounds(input.capitalAllowances.additionsQualifyingForAIA),
          ),
        )
      : undefined,
    el(
      "Declaration",
      {},
      el("AcceptDeclaration", {}, "yes"),
      el("Name", {}, c.directorName),
      el("Status", {}, "Director"),
    ),
    el(
      "AttachedFiles",
      {},
      el(
        "XBRLsubmission",
        {},
        el(
          "Computation",
          {},
          el(
            "Instance",
            {},
            el("EncodedInlineXBRLDocument", {}, attachments.computationsBase64),
          ),
        ),
        el(
          "Accounts",
          {},
          el(
            "Instance",
            {},
            el("EncodedInlineXBRLDocument", {}, attachments.accountsBase64),
          ),
        ),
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
): XmlElement {
  return el(
    "IRenvelope",
    { xmlns: CT_NS },
    buildIRheader(input, irmark),
    buildCT600(input, comp, attachments),
  );
}
