import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compute } from "../engine/compute.ts";
import { buildAccounts } from "./accounts.ts";
import { buildComputations } from "./computations.ts";
import type { ReturnInput } from "../model/types.ts";
import qualification from "../testing/ixbrl-qualification.json";
import coverageCertificate from "../testing/ixbrl-coverage-certificate.json";
import { prepare, RefusalError } from "../prepare.ts";
import { oraclePython } from "../testing/oracles.ts";
import { validate } from "../engine/refusals.ts";
import { migrateReturnInput } from "../model/migrate.ts";
import { answeredSupportedScope } from "../testing/eligibility.ts";
import {
  buildCoverageCertificate,
  buildQualificationDocuments,
  observeFacts,
  type IxbrlCoverageCertificate,
  type IxbrlQualificationCase,
  type IxbrlQualificationDocument,
} from "../testing/ixbrlQualification.ts";

function sampleInput(): ReturnInput {
  const zero = { total: 0, disallowable: 0 };
  return {
    schemaVersion: 10,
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
      directorName: "Jane Doe", principalActivity: "Software development",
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
        debtors: 12_000_00,
        cashAtBankAndInHand: 40_000_00,
        creditorsDueWithinOneYear: 20_000_00,
        creditorsDueAfterOneYear: 0,
        calledUpShareCapital: 100_00,
        profitAndLossReserve: 40_900_00,
      },
    },
  };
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

  it("loads pre-v7 inputs as companies limited by shares", async () => {
    const legacy = sampleInput();
    (legacy as any).schemaVersion = 6;
    delete (legacy.company as any).legalForm;
    delete legacy.eligibility;
    delete legacy.taxPath;
    const migrated = migrateReturnInput(legacy)!;
    await expect(prepare(migrated, {
      mode: "test-in-live", vendorId: "0000", productName: "CTY", productVersion: "0.0.1",
    })).rejects.toBeInstanceOf(RefusalError);
    Object.assign(migrated, answeredSupportedScope());
    const prepared = await prepare(migrated, {
      mode: "test-in-live",
      vendorId: "0000",
      productName: "CTY",
      productVersion: "0.0.1",
    });
    expect(prepared.accountsHtml).toContain("uk-bus:PrivateLimitedCompanyLtd");
    expect(prepared.accountsHtml).not.toContain("uk-bus:CompanyLimitedByGuarantee");
    expect(prepared.accountsHtml).not.toContain("uk-bus:CommunityInterestCompanyCIC");
  });

  it("loads schema-v7 legal forms as ordinary rather than silently making them CICs", async () => {
    const legacy = sampleInput();
    (legacy as any).schemaVersion = 7;
    legacy.company.legalForm = "guarantee";
    legacy.company.guaranteeAmountPerMember = 100;
    legacy.balanceSheet.current.calledUpShareCapital = 0;
    legacy.balanceSheet.current.profitAndLossReserve += 100_00;
    delete legacy.company.status;
    delete legacy.eligibility;
    delete legacy.taxPath;
    const migrated = migrateReturnInput(legacy)!;
    Object.assign(migrated, answeredSupportedScope());
    const prepared = await prepare(migrated, {
      mode: "test-in-live",
      vendorId: "0000",
      productName: "CTY",
      productVersion: "0.0.1",
    });
    expect(prepared.accountsHtml).toContain("uk-bus:CompanyLimitedByGuarantee");
    expect(prepared.accountsHtml).not.toContain("uk-bus:CommunityInterestCompanyCIC");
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

const cases = qualification.cases as IxbrlQualificationCase[];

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

  it("matches the reviewed zero-uncovered obligation certificate", () => {
    const actual = buildCoverageCertificate(cases, documents);
    expect(actual.uncovered).toEqual([]);
    expect(actual.unknown).toEqual([]);
    expect(actual.obligationCount).toBeGreaterThan(0);
    expect(actual).toEqual(coverageCertificate as IxbrlCoverageCertificate);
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
        expect(fact(document, "uk-core:TurnoverRevenue", "period")).toBe(pounds(document.computation.turnover));
        expect(fact(document, "uk-core:ProfitLoss", "period")).toBe(pounds(document.computation.profitAfterTax));
        expect(fact(document, "uk-core:NetAssetsLiabilities", "end")).toBe(
          pounds(
            document.input.balanceSheet.current.fixedAssets
              + document.input.balanceSheet.current.debtors
              + document.input.balanceSheet.current.cashAtBankAndInHand
              + (document.input.balanceSheet.current.calledUpShareCapitalNotPaid ?? 0)
              - document.input.balanceSheet.current.creditorsDueWithinOneYear
              - document.input.balanceSheet.current.creditorsDueAfterOneYear,
          ),
        );
      } else {
        expect(fact(document, "ct-comp:TaxPayable")).toBe(pounds(document.computation.totalTaxPayable));
        expect(fact(document, "ct-comp:TotalProfitsChargeableToCorporationTax")).toBe(
          pounds(document.computation.taxableTotalProfits),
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
