import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compute } from "../engine/compute.ts";
import { wholePoundBalanceSheet } from "../engine/balanceSheet.ts";
import { buildAccounts } from "./accounts.ts";
import { buildComputations } from "./computations.ts";
import { buildIRenvelope } from "./ct600.ts";
import { extractBoxes } from "./boxes.ts";
import type { ReturnInput } from "../model/types.ts";
import qualification from "../testing/ixbrl-qualification.json";
import { oraclePython } from "../testing/oracles.ts";
import { validate } from "../engine/refusals.ts";
import { answeredSupportedScope } from "../testing/eligibility.ts";
import {
  buildCoverageCertificate,
  buildQualificationDocuments,
  observeFacts,
  type IxbrlQualificationCase,
  type IxbrlQualificationDocument,
} from "../testing/ixbrlQualification.ts";
import { keptInput } from "../testing/keptInput.ts";

function sampleInput(): ReturnInput {
  const zero = { total: 0, disallowable: 0 };
  return keptInput({
    schemaVersion: 2,
    ...answeredSupportedScope(),
    company: {
      status: "ordinary",
      legalForm: "shares",
      name: "Sample & Co Ltd",
      registrationNumber: "12345678",
      utr: "1234567890",
      periodStart: "2024-04-01",
      periodEnd: "2025-03-31",
      associatedCompanies: 0,
      directorName: "Jane Doe", accountsApprovedOn: "2026-01-15", principalActivity: "Software development",
      averageEmployees: 2,
    },
    income: { turnover: 150_000_00, otherIncome: 250_00 },
    expenses: {
      costOfSales: { total: 20_000_00, disallowable: 0 },
      staffCosts: { total: 30_000_00, disallowable: 0 },
      premisesCosts: { ...zero },
      repairsAndMaintenance: { ...zero },
      generalAdmin: { total: 5_000_00, disallowable: 500_00 },
      motorAndTravel: { ...zero },
      advertising: { ...zero },
      legalAndProfessional: { ...zero },
      bankChargesAndInterest: { ...zero },
      depreciationAndDisposalLosses: 2_000_00,
      otherExpenses: { ...zero },
    },
    capitalAllowances: {
      mainPoolBroughtForward: 8_000_00,
      additionsQualifyingForAIA: 3_000_00,
      disposalProceeds: 0,
    },
    losses: { broughtForward: 1_000_00 },
    balanceSheet: {
      current: {
        fixedAssets: 9_000_00,
        stocks: 0,
        debtors: 12_000_00,
        cashAtBankAndInHand: 40_000_00,
        creditorsDueWithinOneYear: 20_000_00,
        creditorsDueAfterOneYear: 0,
        calledUpShareCapital: 100_00,
        profitAndLossReserve: 40_900_00,
      },
    },
  });
}

describe("iXBRL documents", () => {
  const input = sampleInput();
  const comp = compute(input);

  it("escapes hostile text in both documents", () => {
    for (const html of [buildAccounts(input, comp), buildComputations(input, comp)]) {
      expect(html).toContain("Sample &amp; Co Ltd");
      expect(html).not.toContain("& Co");
    }
  });

  it("accounts carry the full members' set: P&L, balance sheet, statements", () => {
    const html = buildAccounts(input, comp);
    for (const concept of [
      "uk-core:TurnoverRevenue",
      "uk-core:ProfitLoss",
      "uk-core:NetAssetsLiabilities",
      "uk-core:Equity",
      "uk-core:AverageNumberEmployeesDuringPeriod",
      "uk-core:DirectorSigningFinancialStatements",
    ]) {
      expect(html).toContain(`name="${concept}"`);
    }
  });

  it("accounts call a period that is not 12 months a period, in the heading and the audit statement", () => {
    const year = buildAccounts(input, comp);
    expect(year).toContain("accounts for the year ended 31 March 2025");
    expect(year).toContain("For the year ending 31 March 2025 the company was entitled");
    for (const [start, end, range] of [
      ["2023-10-01", "2025-03-31", "1 October 2023 to 31 March 2025"],
      ["2024-07-01", "2025-03-31", "1 July 2024 to 31 March 2025"],
    ] as const) {
      const other = sampleInput();
      other.company.periodStart = start;
      other.company.periodEnd = end;
      const html = buildAccounts(other, comp);
      expect(html).toContain(`accounts for the period from ${range}`);
      expect(html).toContain("For the period ending 31 March 2025 the company was entitled");
      expect(html).not.toMatch(/year ended|year ending/);
    }
  });

  it("tags stock as uk-core:TotalInventories inside current assets, in both columns once either holds any", () => {
    const withStock = sampleInput();
    withStock.balanceSheet.prior = { ...withStock.balanceSheet.current };
    withStock.balanceSheet.current.stocks = 1_234_56;
    withStock.balanceSheet.current.cashAtBankAndInHand -= 1_234_56;
    const facts = observeFacts(buildAccounts(withStock, compute(withStock)));
    const value = (concept: string, context: string) => {
      const found = facts.filter((f) => f.concept === concept && f.contextId === context);
      expect(found, `${concept} at ${context}`).toHaveLength(1);
      return found[0]!.value as number;
    };
    expect(value("uk-core:TotalInventories", "end")).toBe(1235);
    expect(value("uk-core:TotalInventories", "prior-end")).toBe(0);
    for (const context of ["end", "prior-end"]) {
      expect(value("uk-core:CurrentAssets", context))
        .toBe(value("uk-core:TotalInventories", context) + value("uk-core:Debtors", context) + value("uk-core:CashBankOnHand", context));
    }
    // Neither column holds any: no fact and no line.
    const html = buildAccounts(input, comp);
    expect(observeFacts(html).filter((f) => f.concept === "uk-core:TotalInventories")).toEqual([]);
    expect(html).not.toContain(">Stocks<");
  });

  it("accounts omit prior-year contexts for a first year", () => {
    const html = buildAccounts(input, comp);
    expect(html).not.toContain('id="prior-end"');
  });

  it("emits guarantee-company legal form, members' funds and the no-share-capital note", () => {
    const guarantee = sampleInput();
    guarantee.company.legalForm = "guarantee";
    guarantee.company.guaranteeAmountPerMember = 100;
    guarantee.balanceSheet.current.calledUpShareCapital = 0;
    guarantee.balanceSheet.current.profitAndLossReserve += 100_00;
    const html = buildAccounts(guarantee, compute(guarantee));

    expect(html).toContain(
      'dimension="uk-bus:LegalFormEntityDimension">uk-bus:CompanyLimitedByGuarantee',
    );
    expect(html).not.toContain("uk-bus:PrivateLimitedCompanyLtd");
    expect(html).toContain("The company is limited by guarantee and has no share capital.");
    expect(html).toContain("Each member's liability is limited to £1.00");
    expect(html).toContain('name="uk-core:ShareCapitalFree-textComment"');
    expect(html).toContain("Members' funds");
    expect(html).not.toContain("Called up share capital not paid");
  });

  it("emits CIC status independently for share and guarantee CIC accounts", () => {
    for (const legalForm of ["shares", "guarantee"] as const) {
      const cic = sampleInput();
      cic.company.status = "cic";
      cic.company.cic = {};
      cic.company.legalForm = legalForm;
      if (legalForm === "guarantee") {
        cic.company.guaranteeAmountPerMember = 100;
        cic.balanceSheet.current.calledUpShareCapital = 0;
        cic.balanceSheet.current.profitAndLossReserve += 100_00;
      }
      const html = buildAccounts(cic, compute(cic));
      expect(html).toContain(
        'dimension="uk-bus:LegalFormEntityDimension">uk-bus:CommunityInterestCompanyCIC',
      );
      expect(html).toContain("The company is a community interest company and is subject to the statutory asset lock.");
      expect(html.includes("Members' funds")).toBe(legalForm === "guarantee");
    }
  });

  it("computations name the trade in the typed BusinessNameDimension", () => {
    const html = buildComputations(input, comp);
    expect(html).toContain('xbrldi:typedMember dimension="ct-comp:BusinessNameDimension"');
    expect(html).toContain("ct-comp:BusinessNameDomain");
  });

  it("computations mirror the engine's tax figures", () => {
    const html = buildComputations(input, comp);
    const ttp = Math.floor(comp.taxableTotalProfits / 100).toLocaleString("en-GB");
    expect(html).toContain(`>${ttp}<`);
    expect(html).toContain('name="ct-comp:TaxPayable"');
  });

  it("prints a negative figure in brackets around the tag, which keeps the sign", () => {
    const loss = sampleInput();
    loss.income.turnover = 20_000_00;
    loss.losses.broughtForward = 0;
    loss.balanceSheet.current.creditorsDueWithinOneYear = 60_000_00;
    loss.balanceSheet.current.profitAndLossReserve = 900_00;
    const lossComp = compute(loss);
    expect(lossComp.profitAfterTax).toBeLessThan(0);
    const accounts = buildAccounts(loss, lossComp);
    expect(accounts).toMatch(/<td>Profit \(loss\)<\/td><td class="num"><span>\(<ix:nonFraction\b[^>]*name="uk-core:ProfitLoss"[^>]*sign="-"[^>]*>[\d,]+<\/ix:nonFraction>\)<\/span>/);
    expect(accounts).toMatch(/Net current assets \(liabilities\)<\/td><td class="num"><span>\(<ix:nonFraction\b[^>]*sign="-"[^>]*>8,000<\/ix:nonFraction>\)<\/span>/);
    const computations = buildComputations(loss, lossComp);
    for (const label of ["Profit \\(loss\\) before tax", "Profit \\(loss\\) per accounts"]) {
      expect(computations).toMatch(new RegExp(`<td>${label}</td><td class="num"><span>\\(<ix:nonFraction\\b[^>]*sign="-"[^>]*>[\\d,]+</ix:nonFraction>\\)</span>`));
    }
    // A positive figure has neither brackets nor a sign.
    expect(buildAccounts(input, comp)).toMatch(/<td>Profit \(loss\)<\/td><td class="num"><ix:nonFraction\b(?![^>]*sign=)/);
  });

  it("prints the approval date in words, tagged so it reads back as the date (D32)", () => {
    const html = buildAccounts(input, comp);
    expect(html).toMatch(/ on <ix:nonNumeric\b[^>]*format="ixt:datedaymonthyearen"[^>]*name="uk-core:DateAuthorisationFinancialStatementsForIssue"[^>]*>15 January 2026<\/ix:nonNumeric>\./);
  });

  it("dates the balance sheet and heads each column with its date", () => {
    const first = buildAccounts(input, comp);
    expect(first).toContain("<caption>Balance sheet as at 31 March 2025</caption>");
    expect(first).not.toContain("<th");
    // No empty column: one figure per line where there are no comparatives.
    expect(first).not.toContain('<td class="num"></td>');
    const later = sampleInput();
    later.balanceSheet.prior = { ...later.balanceSheet.current, cashAtBankAndInHand: 30_000_00, profitAndLossReserve: 30_900_00 };
    const html = buildAccounts(later, compute(later));
    expect(html).toContain('<caption>Balance sheet as at 31 March 2025</caption><tr><th></th><th class="num">31 March 2025</th><th class="num">31 March 2024</th></tr>');
    expect(html).not.toContain('<td class="num"></td>');
  });

  it("the computation's profit and loss shows other income and the rate as a percentage", () => {
    const html = buildComputations(input, comp);
    expect(html).toContain('<td>Bank and other interest received</td><td class="num">250</td>');
    expect(html).toContain("<td>Rate of tax (%)</td>");
    const none = sampleInput();
    none.income.otherIncome = 0;
    expect(buildComputations(none, compute(none))).not.toContain("Bank and other interest received");
  });

  it("tags incidental rent in the UK property hypercube without a business-name dimension", () => {
    const propertyInput = sampleInput();
    propertyInput.property = { grossReceipts: 5_200_00, expenses: 1_200_00 };
    const html = buildComputations(propertyInput, compute(propertyInput));
    const propertyContext = /<xbrli:context id="property">([\s\S]*?)<\/xbrli:context>/.exec(html)?.[1];

    expect(propertyContext).toContain(
      'dimension="ct-comp:BusinessTypeDimension">ct-comp:PropertyBusiness',
    );
    expect(propertyContext).toContain(
      'dimension="ct-comp:TerritoryDimension">ct-comp:UK',
    );
    expect(propertyContext).toContain(
      'dimension="ct-comp:LossReformDimension">ct-comp:Post-lossReform',
    );
    expect(propertyContext).not.toContain("BusinessNameDimension");
    for (const concept of [
      "ct-comp:AdjustmentsPropertyReceiptsPerAccounts",
      "ct-comp:AdjustmentsPropertyExpensesPerAccounts",
      "ct-comp:AdjustedProfitForThePeriod",
      "ct-comp:IncomeFromAPropertyBusiness",
    ]) {
      expect(html).toContain(`name="${concept}"`);
    }
  });
});

const cases = qualification.cases.map((c) => ({ ...c, input: keptInput(c.input) })) as IxbrlQualificationCase[];

describe("iXBRL qualification corpus", () => {
  const documents = buildQualificationDocuments(cases);

  it("is cardinality-minimal for all four accounts states, both statuses, both legal forms and document topologies", () => {
    expect(cases).toHaveLength(qualification.expected.inputs);
    expect(
      new Set(cases.map((c) => `${c.priorComparatives}/${c.calledUpCapitalNotPaid}`)),
    ).toEqual(
      new Set(["absent/absent", "absent/present", "present/absent", "present/present"]),
    );
    expect(cases.filter((c) => c.topology === "long")).toHaveLength(1);
    expect(new Set(cases.map((c) => c.input.company.legalForm))).toEqual(
      new Set(["shares", "guarantee"]),
    );
    expect(new Set(cases.map((c) => c.input.company.status ?? "ordinary"))).toEqual(
      new Set(["ordinary", "cic"]),
    );
    expect(new Set(cases.map((c) => `${c.input.company.status ?? "ordinary"}/${c.input.company.legalForm}`))).toEqual(
      new Set(["ordinary/shares", "ordinary/guarantee", "cic/shares", "cic/guarantee"]),
    );
    expect(documents.filter((d) => d.type === "accounts")).toHaveLength(
      qualification.expected.accounts,
    );
    expect(documents.filter((d) => d.type === "computation")).toHaveLength(
      qualification.expected.computations,
    );
    expect(documents).toHaveLength(qualification.expected.documents);
  });

  it("qualifies only returns CTY would let a user prepare", () => {
    for (const c of cases) {
      const errors = validate(c.input).filter((finding) => finding.severity === "error");
      expect(errors.map((finding) => `${finding.field}: ${finding.code ?? finding.message}`), c.id).toEqual([]);
    }
  });

  it("has no removable qualification input", () => {
    for (const removed of cases) {
      const reducedCases = cases.filter((candidate) => candidate.id !== removed.id);
      const reduced = buildCoverageCertificate(
        reducedCases,
        buildQualificationDocuments(reducedCases),
      );
      expect(reduced.uncovered.length, removed.id).toBeGreaterThan(0);
    }
  });

  it("detects both missing defined sites and unregistered emitted facts", () => {
    const accountIndex = documents.findIndex((document) => document.type === "accounts");
    const account = documents[accountIndex]!;
    const turnoverPattern = /<ix:nonFraction\b[^>]*name="uk-core:TurnoverRevenue"[^>]*>[\s\S]*?<\/ix:nonFraction>/;
    const withoutTurnover = documents.map((document, index) => index === accountIndex
      ? { ...account, html: account.html.replace(turnoverPattern, "") }
      : document);
    expect(buildCoverageCertificate(cases, withoutTurnover).uncovered).toContain(
      "accounts:fact-site:pnl.turnover:present-in-every-document",
    );

    const unknownConcept = documents.map((document, index) => index === accountIndex
      ? { ...account, html: account.html.replace("uk-core:TurnoverRevenue", "uk-core:UnregisteredCoverageConcept") }
      : document);
    expect(buildCoverageCertificate(cases, unknownConcept).unknown).toContain(
      `${account.name}:unknown-fact:money:uk-core:UnregisteredCoverageConcept@period#1`,
    );
  });

  it("prevents emitter facts from bypassing the independent site inventory", () => {
    for (const relativePath of ["src/docs/accounts.ts", "src/docs/computations.ts"]) {
      const source = readFileSync(join(process.cwd(), relativePath), "utf8");
      expect(source, relativePath).not.toMatch(/\bel\(\s*["']ix:non(?:Fraction|Numeric)["']/);
    }
  });

  it("reconciles core facts to the engine and long-period parts", () => {
    const fact = (document: IxbrlQualificationDocument, concept: string, contextId?: string) => {
      const matches = observeFacts(document.html).filter(
        (candidate) => candidate.concept === concept && (!contextId || candidate.contextId === contextId),
      );
      expect(matches, `${document.name}: ${concept}@${contextId ?? "*"}`).toHaveLength(1);
      return matches[0]!.value;
    };
    const pounds = (pence: number) => Math.round(pence / 100);

    for (const document of documents) {
      expect(fact(document, document.type === "accounts" ? "uk-bus:EntityCurrentLegalOrRegisteredName" : "ct-comp:CompanyName"))
        .toBe(document.input.company.name);
      if (document.type === "accounts") {
        // Income as the return rounds it, and a profit the lines add up to (engine/incomeStatement.ts).
        expect(fact(document, "uk-core:TurnoverRevenue", "period")).toBe(Math.floor(document.computation.turnover / 100));
        const line = (concept: string) => fact(document, concept, "period") as number;
        expect(line("uk-core:ProfitLoss")).toBe(
          line("uk-core:TurnoverRevenue") + line("uk-core:OtherOperatingIncomeFormat2") - line("uk-core:RawMaterialsConsumablesUsed")
            - line("uk-core:StaffCostsEmployeeBenefitsExpense") - line("uk-core:DepreciationAmortisationImpairmentExpense")
            - line("uk-core:OtherOperatingExpensesFormat2") - line("uk-core:IncomeTaxExpenseCredit"),
        );
        expect(Math.abs(line("uk-core:ProfitLoss") - document.computation.profitAfterTax / 100)).toBeLessThan(4);
        // Net assets as the rounded lines add up (engine/balanceSheet.ts).
        expect(fact(document, "uk-core:NetAssetsLiabilities", "end")).toBe(
          pounds(wholePoundBalanceSheet(document.input.balanceSheet.current, document.input.company.legalForm === "guarantee").netAssets),
        );
      } else {
        // Pounds and pence, as box 525 has it.
        expect(fact(document, "ct-comp:TaxPayable")).toBe(document.computation.totalTaxPayable / 100);
        expect(fact(document, "ct-comp:TotalProfitsChargeableToCorporationTax")).toBe(
          pounds(document.computation.wholePounds.taxableTotalProfits),
        );
      }
    }

    const longAccounts = documents.find((document) => document.topology === "long")!;
    const longParts = documents.filter((document) => document.caseId === longAccounts.caseId && document.type === "computation");
    expect(longParts).toHaveLength(2);
    expect(longParts.reduce((sum, part) => sum + part.computation.turnover, 0)).toBe(longAccounts.computation.turnover);
    expect(longParts.reduce((sum, part) => sum + part.computation.totalTaxPayable, 0)).toBe(
      longAccounts.computation.totalTaxPayable,
    );
  });

  /**
   * The computation supports the return, so a figure that is in both is the
   * same figure: the CT600's whole pounds, rounded down, not the pence
   * rounded to the nearest pound; and for tax, the CT600's pounds and pence.
   */
  it("gives every computation figure that is also a CT600 box the box's figure", () => {
    const BOX_OF: [concept: string, contextId: string, box: string][] = [
      ["uk-core:TurnoverRevenue", "period", "145"],
      ["ct-comp:FY1TaxAtFirstRate", "company", "345"],
      ["ct-comp:FY2TaxAtFirstRate", "company", "395"],
      ["ct-comp:CorporationTaxChargeable", "company", "430"],
      ["ct-comp:MarginalRateReliefForRingFenceTradesPayable", "company", "435"],
      ["ct-comp:TaxPayableOnLoansToParticipators", "company", "480"],
      ["ct-comp:TaxChargeable", "company", "510"],
      ["ct-comp:TaxPayable", "company", "525"],
      ["ct-comp:MainPoolAnnualInvestmentAllowance", "trade", "690"],
      ["ct-comp:AdjustedLossOfPeriod", "trade", "780"],
      ["ct-comp:AdjustedTradingProfitOfThisPeriod", "company", "155"],
      ["ct-comp:TradingLossesBroughtForwardSetAgainstTradingProfits", "company", "160"],
      ["ct-comp:NetTradingProfits", "company", "165"],
      ["ct-comp:IncomeFromAPropertyBusiness", "company", "190"],
      ["ct-comp:ProfitsBeforeOtherDeductionsAndReliefs", "company", "235"],
      ["ct-comp:TradingLossesOfThisOrLaterAP", "company", "275"],
      ["ct-comp:TradingLossesBroughtForwardSetAgainstTotalProfits", "company", "285"],
      ["ct-comp:QualifyingDonations", "company", "305"],
      ["ct-comp:TotalProfitsChargeableToCorporationTax", "company", "315"],
      ["ct-comp:FY1AmountOfProfitChargeableAtFirstRate", "company", "335"],
      ["ct-comp:FY2AmountOfProfitChargeableAtFirstRate", "company", "385"],
    ];
    // Pence on every leaf: a profit, brought-forward losses, rent, a donation.
    const profit = sampleInput();
    profit.income.turnover = 150_000_55;
    profit.income.otherIncome = 250_75;
    profit.losses.broughtForward = 1_000_60;
    profit.property = { grossReceipts: 5_200_45, expenses: 1_200_10 };
    profit.donations = { charitable: 300_99, grassrootsBody: 0, grassrootsDirect: 0 };
    // A loss set against the same period's interest and rent.
    const loss = sampleInput();
    loss.income.turnover = 50_000_55;
    loss.income.otherIncome = 3_000_75;
    loss.losses.broughtForward = 0;
    loss.property = { grossReceipts: 9_200_45, expenses: 1_200_10 };
    const pairs = [
      ...documents.filter((d) => d.type === "computation").map((d) => ({ name: d.name, input: d.input, computation: d.computation, html: d.html })),
      ...[profit, loss].map((input, index) => {
        const computation = compute(input);
        return { name: `pence-${index}`, input, computation, html: buildComputations(input, computation) };
      }),
    ];
    const attachments = { computationsBase64: "eA==", accountsBase64: "eA==" };
    const compared = new Set<string>();
    for (const pair of pairs) {
      const boxes = new Map(extractBoxes(buildIRenvelope(pair.input, pair.computation, attachments)).map((b) => [b.box, Number(b.value)]));
      const facts = observeFacts(pair.html);
      for (const [concept, contextId, box] of BOX_OF) {
        const fact = facts.find((f) => f.concept === concept && f.contextId === contextId);
        if (fact && boxes.has(box)) compared.add(box);
        expect(fact?.value ?? 0, `${pair.name}: ${concept} against box ${box}`).toBe(boxes.get(box) ?? 0);
      }
    }
    // Every pairing was met with both sides present at least once.
    expect([...compared].sort()).toEqual(BOX_OF.map(([, , box]) => box).sort());
  });

  it("deducts non-trading income as boxes 170 and 190 have it, and rounds the profit per accounts down as the adjusted profit is", () => {
    const input = sampleInput();
    input.income.turnover = 150_000_55;
    input.income.otherIncome = 250_75;
    input.property = { grossReceipts: 5_200_45, expenses: 1_200_10 };
    const computation = compute(input);
    const boxes = new Map(extractBoxes(buildIRenvelope(input, computation, { computationsBase64: "eA==", accountsBase64: "eA==" })).map((b) => [b.box, Number(b.value)]));
    const facts = observeFacts(buildComputations(input, computation));
    const value = (concept: string, contextId: string) => facts.find((f) => f.concept === concept && f.contextId === contextId)!.value;
    expect(value("ct-comp:AdjustmentsOtherDeductions", "trade")).toBe(boxes.get("170")! + boxes.get("190")!);
    expect(value("ct-comp:ProfitLossPerAccounts", "trade")).toBe(Math.floor(computation.profitPerAccountsBeforeTax / 100));
    expect(value("uk-core:ProfitLossBeforeTax", "period")).toBe(value("ct-comp:ProfitLossPerAccounts", "trade"));
    // The tax lines carry pence, so they add up as the return's do.
    const tax = facts.filter((f) => ["ct-comp:FY1TaxAtFirstRate", "ct-comp:FY2TaxAtFirstRate"].includes(f.concept));
    expect(tax.every((f) => f.decimals === "2")).toBe(true);
    expect(Math.round(tax.reduce((sum, f) => sum + (f.value as number), 0) * 100)).toBe(
      Math.round((value("ct-comp:CorporationTaxChargeable", "company") as number) * 100),
    );
  });

  it("each table of the computation adds up to the figure it ends on, pence in the books or not", () => {
    // Label and whole-pound figure of every line, a bracketed figure negative.
    const lines = (html: string) =>
      [...html.matchAll(/<tr><td>([^<]*)<\/td><td class="num">(.*?)<\/td><\/tr>/g)].map(([, label, cell]) => {
        const figure = Number(cell!.replace(/<[^>]*>/g, "").replace(/[(),]/g, ""));
        return [label!, cell!.includes(">(") ? -figure : figure] as const;
      });
    const wda = sampleInput(); // 18% of 8,000 is whole pounds; 17.01% of 8,001 is not
    wda.capitalAllowances.mainPoolBroughtForward = 8_001_00;
    wda.company.periodStart = "2026-04-01";
    wda.company.periodEnd = "2027-03-31";
    wda.company.accountsApprovedOn = "2027-06-15";
    const pence = sampleInput();
    pence.income.turnover = 150_000_67;
    pence.income.otherIncome = 250_50;
    pence.expenses.generalAdmin.total = 5_000_50;
    const rent = sampleInput();
    rent.property = { grossReceipts: 3_000_60, expenses: 400_00 };
    const loss = sampleInput();
    loss.income.turnover = 20_000_00;
    loss.expenses.generalAdmin.total = 5_000_50;
    loss.losses.broughtForward = 0;
    for (const input of [sampleInput(), wda, pence, rent, loss]) {
      const computation = compute(input);
      const all = lines(buildComputations(input, computation));
      const at = (label: string, from = 0) => all.findIndex(([l], i) => i >= from && l === label);
      const figure = (label: string) => all[at(label)]?.[1] ?? 0;
      const between = (start: number, end: number) => all.slice(start, end).map(([, f]) => f);
      const sum = (figures: number[]) => figures.reduce((a, b) => a + b, 0);

      const income = ["Turnover", "Bank and other interest received", "Property income"];
      const costs = between(0, at("Total costs")).reduce((total, f, i) => (income.includes(all[i]![0]) ? total : total + f), 0);
      expect(costs).toBe(figure("Total costs"));
      expect(sum(income.map(figure)) - figure("Total costs")).toBe(figure("Profit (loss) before tax"));

      if (input.property) {
        expect(figure("Property income")).toBe(figure("Property receipts per accounts"));
        expect(figure("Property expenses")).toBe(figure("Less: property expenses per accounts"));
        expect(figure("Property receipts per accounts") - figure("Less: property expenses per accounts")).toBe(figure("Income from a UK property business"));
      }

      const start = at("Profit (loss) per accounts");
      expect(all[start]![1]).toBe(figure("Profit (loss) before tax"));
      const result = computation.tradingProfit > 0 ? at("Adjusted profit for the period", start) : at("Adjusted trading loss of the period");
      const taken = /^Less: non-trading income$|allowance/;
      const carried = /carried forward$/;
      const working = all.slice(start, result).filter(([l]) => !carried.test(l));
      expect(sum(working.map(([l, f]) => (taken.test(l) ? -f : f)))).toBe(computation.tradingProfit > 0 ? all[result]![1] : -all[result]![1]);
      if (computation.tradingLossArising > 0) {
        expect(figure("Trading losses carried forward")).toBe(figure("Adjusted trading loss of the period"));
      }
    }
  });

  it("uses profit concepts only for profits and the loss concept for losses", () => {
    const computations = documents.filter((d) => d.type === "computation");
    expect(computations.some((d) => d.html.includes('name="ct-comp:AdjustedProfitForThePeriod"'))).toBe(true);
    expect(computations.some((d) => d.html.includes('name="ct-comp:AdjustedLossOfPeriod"'))).toBe(true);
    for (const document of computations) {
      expect(document.html).not.toMatch(
        /name="ct-comp:AdjustedTradingProfitOfThisPeriod"[^>]*sign="-"/,
      );
    }
  });
});

/**
 * Arelle's UK plug-in adds the Joint Filing Common Validation Checks to core
 * XBRL validation. Its taxonomy auto-detection predates the 2024 computation
 * namespace, so the document type must be supplied explicitly.
 * ARELLE_PYTHON may select a non-default interpreter (else the repo's .venv);
 * the qualification is mandatory and deliberately fails if Arelle or its UK
 * plug-in is missing — `npm run setup:oracles` installs it.
 */
const ARELLE = oraclePython("ARELLE_PYTHON");

describe("Arelle UK qualification", () => {
  const dir = mkdtempSync(join(tmpdir(), "ixbrl-qualification-"));
  const documents = buildQualificationDocuments(cases);

  function runArelleBatch(batch: IxbrlQualificationDocument[]): { status: number | null; output: string } {
    expect(batch.length).toBeGreaterThan(0);
    expect(new Set(batch.map((document) => document.type)).size).toBe(1);
    const files: string[] = [];
    for (const document of batch) {
      const file = join(dir, document.name);
      writeFileSync(file, document.html);
      files.push(file);
    }
    const result = spawnSync(
      ARELLE,
      [join(process.cwd(), "scripts/arelle-batch.py"), "--type", batch[0]!.type, ...files],
      { timeout: 600_000, encoding: "utf8" },
    );
    return {
      status: result.status,
      output: [result.stdout, result.stderr].filter(Boolean).join("\n").trim(),
    };
  }

  it("validates all four accounts with an explicit accounts classification", { timeout: 600_000 }, () => {
    expect(runArelleBatch(documents.filter((d) => d.type === "accounts"))).toEqual({ status: 0, output: "" });
  });

  it("validates all five computations with an explicit computation classification", { timeout: 600_000 }, () => {
    expect(runArelleBatch(documents.filter((d) => d.type === "computation"))).toEqual({ status: 0, output: "" });
  });

  it("rejects concept, context, dimension, mandatory-fact and duplicate mutations", { timeout: 600_000 }, () => {
    const accounts = documents.find((d) => d.type === "accounts")!;
    const computation = documents.find((d) => d.type === "computation")!;
    const mutateFact = (html: string, concept: string, mutation: (fact: string) => string) => {
      const pattern = new RegExp(`<ix:(?:nonFraction|nonNumeric)\\b[^>]*name="${concept}"[^>]*>[\\s\\S]*?<\\/ix:(?:nonFraction|nonNumeric)>`);
      const found = html.match(pattern)?.[0];
      expect(found, concept).toBeTruthy();
      return html.replace(found!, mutation(found!));
    };
    const controls: IxbrlQualificationDocument[] = [
      { ...accounts, name: "mutation-bad-concept.html", html: accounts.html.replace("uk-core:TurnoverRevenue", "uk-core:DefinitelyNotAConcept") },
      { ...accounts, name: "mutation-wrong-context.html", html: mutateFact(accounts.html, "uk-core:TurnoverRevenue", (value) => value.replace('contextRef="period"', 'contextRef="end"')) },
      { ...accounts, name: "mutation-duplicate.html", html: mutateFact(accounts.html, "uk-core:TurnoverRevenue", (value) => `${value}${value.replace(/>[\d,]+</, ">999999999<")}`) },
      { ...accounts, name: "mutation-missing-mandatory.html", html: mutateFact(accounts.html, "uk-bus:EntityCurrentLegalOrRegisteredName", () => "") },
      { ...computation, name: "mutation-wrong-dimension.html", html: computation.html.replace("ct-comp:BusinessTypeDimension\">ct-comp:Trade", "ct-comp:BusinessTypeDimension\">ct-comp:Company") },
    ];
    for (const type of ["accounts", "computation"] as const) {
      const batch = controls.filter((control) => control.type === type);
      const result = runArelleBatch(batch);
      expect(result.status, result.output).toBe(1);
      for (const control of batch) expect(result.output).toContain(control.name);
    }
  });
});
