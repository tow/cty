import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validate } from "./refusals.ts";
import { compute } from "./compute.ts";
import { buildIRenvelope } from "../docs/ct600.ts";
import type { XmlElement } from "../xml/builder.ts";
import { supportedReturnInput } from "../testing/return.ts";
import { normalizeReturnInput } from "../prepare.ts";
import type { ReturnInput } from "../model/types.ts";

/**
 * The validator's format limits are held to the schema's own facets. For
 * every text field the CT600 carries, whatever the validator lets through
 * must be accepted by the XSD's pattern, lengths and bounds for that
 * element — read from the index, resolved through the type chain by the
 * XML parser — on the value the emitter actually writes. The validator may
 * be stricter than HMRC (a UTR's check digit, a registration number's
 * shape); it may never be looser.
 */
interface Facets { pattern?: string[]; minLength?: string; maxLength?: string; minInclusive?: string; maxInclusive?: string; base?: string }
const index = JSON.parse(readFileSync(new URL("../testing/schematron-rules.json", import.meta.url), "utf8")) as { elementFacets: Record<string, Facets> };

function schemaAccepts(facets: Facets, value: string): boolean {
  if (facets.minLength !== undefined && value.length < Number(facets.minLength)) return false;
  if (facets.maxLength !== undefined && value.length > Number(facets.maxLength)) return false;
  for (const pattern of facets.pattern ?? []) if (!new RegExp(`^(?:${pattern})$`).test(value)) return false;
  if (facets.base === "xsd:integer" || facets.base === "xsd:nonNegativeInteger") {
    if (!/^-?\d+$/.test(value)) return false;
    if (facets.maxInclusive !== undefined && Number(value) > Number(facets.maxInclusive)) return false;
    if (facets.minInclusive !== undefined && Number(value) < Number(facets.minInclusive)) return false;
  }
  if (facets.base === "xsd:date" && Number.isNaN(Date.parse(value))) return false;
  return true;
}

function findText(root: XmlElement, path: string): string | undefined {
  let nodes: XmlElement[] = [root];
  for (const step of path.split("/")) {
    nodes = nodes.flatMap((n) => n.children.filter((c): c is XmlElement => typeof c !== "string" && c.name.split(":").pop() === step));
    if (nodes.length === 0) return undefined;
  }
  return nodes[0]!.children.filter((c): c is string => typeof c === "string").join("");
}

interface Field {
  /** Where the value goes on the form, and the finding field the validator uses for it. */
  set: (input: ReturnInput, value: string) => void;
  field: string;
  element: string;
}

const withLoans = (input: ReturnInput) => {
  input.participatorLoans = { loans: [{ name: "Jane Doe", amount: 1_000_00 }], repayments: [], confirmedNoPart3Claim: true };
};
const withRepayment = (input: ReturnInput) => {
  input.repayment = { bankName: "Example Bank", sortCode: "123456", accountNumber: "12345678", accountName: "Scope Test Ltd" };
};
const withScheme = (input: ReturnInput) => {
  input.avoidanceSchemes = [{ referenceNumber: "12345678", accountingPeriodEnd: "2025-03-31" }];
};

const FIELDS: Field[] = [
  { set: (i, v) => { i.company.utr = v; }, field: "company.utr", element: "CompanyTaxReturn/CompanyInformation/Reference" },
  { set: (i, v) => { i.company.registrationNumber = v; }, field: "company.registrationNumber", element: "CompanyTaxReturn/CompanyInformation/RegistrationNumber" },
  { set: (i, v) => { i.company.name = v; }, field: "company.name", element: "CompanyTaxReturn/CompanyInformation/CompanyName" },
  { set: (i, v) => { i.company.directorName = v; }, field: "company.directorName", element: "CompanyTaxReturn/Declaration/Name" },
  { set: (i, v) => { withRepayment(i); i.repayment!.bankName = v; }, field: "repayment.bankName", element: "CompanyTaxReturn/OverpaymentsAndRepayments/BankAccountDetails/BankName" },
  { set: (i, v) => { withRepayment(i); i.repayment!.accountName = v; }, field: "repayment.accountName", element: "CompanyTaxReturn/OverpaymentsAndRepayments/BankAccountDetails/AccountName" },
  { set: (i, v) => { withRepayment(i); i.repayment!.sortCode = v; }, field: "repayment.sortCode", element: "CompanyTaxReturn/OverpaymentsAndRepayments/BankAccountDetails/SortCode" },
  { set: (i, v) => { withRepayment(i); i.repayment!.accountNumber = v; }, field: "repayment.accountNumber", element: "CompanyTaxReturn/OverpaymentsAndRepayments/BankAccountDetails/AccountNumber" },
  { set: (i, v) => { withLoans(i); i.participatorLoans!.loans[0]!.name = v; }, field: "participatorLoans.loans[0]", element: "CompanyTaxReturn/LoansByCloseCompanies/LoansInformation/Loan/Name" },
  { set: (i, v) => { withScheme(i); i.avoidanceSchemes![0]!.referenceNumber = v; }, field: "avoidanceSchemes.0.referenceNumber", element: "CompanyTaxReturn/TaxAvoidanceSchemes/AvoidanceSchemes/ReferenceNumber" },
  { set: (i, v) => { withScheme(i); i.avoidanceSchemes![0]!.accountingPeriodEnd = v; }, field: "avoidanceSchemes.0.accountingPeriodEnd", element: "CompanyTaxReturn/TaxAvoidanceSchemes/AvoidanceSchemes/AccountingPeriod" },
];

/** Values chosen to sit on and over every limit HMRC states: lengths, digit counts, characters, dates. */
const PROBES = [
  "", "A", "AB", "Jane Doe", "Example Bank Ltd", "x".repeat(28), "x".repeat(29), "x".repeat(56), "x".repeat(57),
  "1234567890", "1234567890K", "1234 567 890", "12345678", "123456", "1234567", "SC123456", "sc123456", "AB1234567", "12-34-56", "1234 5678", "99999999", "100000000",
  "£", "Name £1", "O'Neil & Sons", "Ålesund", "2025-03-31", "2025-13-40", "31/03/2025",
];

describe("the validator's format limits against the schema's facets", () => {
  for (const { set, field, element } of FIELDS) {
    const facets = index.elementFacets[element];
    it(`${field}: nothing the validator accepts is outside the schema's facets for ${element.split("/").slice(-2).join("/")}`, () => {
      expect(facets, `${element} has no facets in the index`).toBeDefined();
      let accepted = 0;
      const leaks: string[] = [];
      for (const probe of PROBES) {
        const raw = supportedReturnInput();
        set(raw, probe);
        // Judged on the form prepare files: trailing K and spaces off a UTR, the registration number upper-cased.
        const input = normalizeReturnInput(raw);
        const own = validate(input).filter((f) => f.severity === "error" && (f.field === field || f.field.startsWith(`${field}.`)));
        if (own.length > 0) continue;
        const emitted = findText(buildIRenvelope(input, compute(input), { computationsBase64: "", accountsBase64: "" }), element);
        if (emitted === undefined) continue;
        accepted++;
        if (!schemaAccepts(facets!, emitted)) leaks.push(`${JSON.stringify(probe)} → emitted ${JSON.stringify(emitted)}`);
      }
      expect(accepted, "no probe value passed the validator, so the check saw nothing").toBeGreaterThan(0);
      expect(leaks, "values the validator lets through that the schema rejects").toEqual([]);
    });
  }
});
