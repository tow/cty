/**
 * Top-level assembly: from a validated ReturnInput to the complete artifact
 * set — iXBRL accounts, iXBRL computations, CT600, and the byte-final
 * GovTalk submission (minus credentials, with the final IRmark).
 */

import type { ISODate, ReturnInput } from "./model/types.ts";
import type { Computation } from "./engine/compute.ts";
import { validate, type Finding } from "./engine/refusals.ts";
import { buildAccounts } from "./docs/accounts.ts";
import { buildComputations } from "./docs/computations.ts";
import { bytesToBase64, textPdf } from "./docs/pdf.ts";
import { exemptionNote } from "./engine/casc.ts";
import { buildIRenvelope, type Attachments } from "./docs/ct600.ts";
import { filingPlan } from "./docs/filingPlan.ts";
import { extractBoxes, type BoxValue } from "./docs/boxes.ts";
import { el, serializeDocument } from "./xml/builder.ts";
import { CT_NS } from "./govtalk/irmark.ts";
import {
  buildSubmissionXml,
  CLASS_LIVE,
  CLASS_TEST_IN_LIVE,
  type EnvelopeConfig,
} from "./govtalk/envelope.ts";

/** One CT600 return: a long period of account prepares two of these. */
export interface PreparedPart {
  /** Empty for an ordinary single-period return */
  label: string;
  periodStart: ISODate;
  periodEnd: ISODate;
  computation: Computation;
  /** iXBRL computations for this return; absent on a dormant return (D15) and an exempt CASC's (D24) */
  computationsHtml?: string;
  /** The exempt CASC's note filed in place of computations, as PDF and as its paragraphs (D24) */
  explanationPdf?: Uint8Array;
  explanationText?: string[];
  /** Every populated CT600 box, in form order, for the review screen */
  boxes: BoxValue[];
  /** The CT600 IRenvelope alone (for review), without IRmark */
  ct600Xml: string;
  /** Byte-final GovTalk submission, credentials empty, IRmark stamped */
  submissionXml: string;
  irmark: string;
}

export interface PreparedReturn {
  findings: Finding[];
  /** One set of accounts covering the whole period of account; none for a dormant company (D15) */
  accountsHtml?: string;
  /** One entry per CT600 to file: one normally, two for a long first period */
  parts: PreparedPart[];
  /** Whole-period computation (equals parts[0]'s for a single period) */
  computation: Computation;
  // Convenience aliases for the single-return case (= parts[0]).
  boxes: BoxValue[];
  computationsHtml?: string;
  ct600Xml: string;
  submissionXml: string;
  irmark: string;
}

export interface PrepareOptions {
  mode: "live" | "test-in-live";
  vendorId: string;
  productName: string;
  productVersion: string;
  gatewayTest?: boolean;
}

function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

/** Normalisations the user shouldn't have to think about; what the validator accepts is judged on this form. */
export function normalizeReturnInput(input: ReturnInput): ReturnInput {
  const c = input.company;
  return {
    ...input,
    company: {
      ...c,
      name: c.name.trim(),
      registrationNumber: c.registrationNumber.trim().toUpperCase(),
      utr: c.utr.replace(/\s/g, "").replace(/[Kk]$/, ""),
      directorName: c.directorName.trim(),
      // Older saved returns predate this field.
      principalActivity: (c.principalActivity ?? "").trim(),
    },
    ...(input.avoidanceSchemes !== undefined
      ? {
          avoidanceSchemes: input.avoidanceSchemes.map((scheme) => ({
            referenceNumber: scheme.referenceNumber.trim(),
            accountingPeriodEnd: scheme.accountingPeriodEnd.trim(),
          })),
        }
      : {}),
  };
}

export async function prepare(
  rawInput: ReturnInput,
  options: PrepareOptions,
): Promise<PreparedReturn> {
  const input = normalizeReturnInput(rawInput);
  const findings = validate(input);
  if (findings.some((f) => f.severity === "error")) {
    throw new RefusalError(findings);
  }

  // Which returns, with what attached, is the filing plan's to say.
  const plan = filingPlan(input);
  const wholePeriod = plan.wholePeriod;
  const accountsHtml = plan.accounts ? buildAccounts(input, wholePeriod) : undefined;
  const accountsBase64 = accountsHtml === undefined ? undefined : toBase64(accountsHtml);

  const config: EnvelopeConfig = {
    messageClass: options.mode === "live" ? CLASS_LIVE : CLASS_TEST_IN_LIVE,
    utr: input.company.utr,
    vendorId: options.vendorId,
    productName: options.productName,
    productVersion: options.productVersion,
    gatewayTest: options.gatewayTest ? "1" : "0",
  };

  const parts: PreparedPart[] = [];
  for (const spec of plan.parts) {
    const withComputations = spec.attachments === "accounts-and-computations" || spec.attachments === "computations";
    const computationsHtml = withComputations ? buildComputations(spec.input, spec.computation) : undefined;
    const explanationText = spec.attachments === "accounts-and-exemption-note" ? exemptionNote(spec.input) : undefined;
    const explanationPdf = explanationText === undefined ? undefined : textPdf(explanationText);
    const withAccounts = spec.attachments === "accounts-and-computations" || spec.attachments === "accounts-and-exemption-note";
    const attachments: Attachments = {
      ...(computationsHtml === undefined ? {} : { computationsBase64: toBase64(computationsHtml) }),
      ...(withAccounts && accountsBase64 !== undefined ? { accountsBase64 } : {}),
      ...(explanationPdf === undefined ? {} : { explanationPdfBase64: bytesToBase64(explanationPdf) }),
    };
    const submissionXml = await buildSubmissionXml(config, (irmark) =>
      el("Body", {}, buildIRenvelope(spec.input, spec.computation, attachments, irmark, spec.options)),
    );
    const irmark = /<ct:IRmark Type="generic">([^<]+)<\/ct:IRmark>/.exec(submissionXml)![1]!;
    const envelope = buildIRenvelope(spec.input, spec.computation, attachments, undefined, spec.options);
    parts.push({
      label: spec.label,
      periodStart: spec.input.company.periodStart,
      periodEnd: spec.input.company.periodEnd,
      computation: spec.computation,
      ...(computationsHtml === undefined ? {} : { computationsHtml }),
      ...(explanationPdf === undefined || explanationText === undefined ? {} : { explanationPdf, explanationText }),
      boxes: extractBoxes(envelope),
      ct600Xml: serializeDocument({ ...envelope, attrs: { "xmlns:ct": CT_NS } }),
      submissionXml,
      irmark,
    });
  }

  const first = parts[0]!;
  return {
    findings,
    ...(accountsHtml === undefined ? {} : { accountsHtml }),
    parts,
    computation: wholePeriod,
    boxes: first.boxes,
    ...(first.computationsHtml === undefined ? {} : { computationsHtml: first.computationsHtml }),
    ct600Xml: first.ct600Xml,
    submissionXml: first.submissionXml,
    irmark: first.irmark,
  };
}

export class RefusalError extends Error {
  constructor(public findings: Finding[]) {
    super(
      "This return cannot be prepared: " +
        findings
          .filter((f) => f.severity === "error")
          .map((f) => f.message)
          .join(" "),
    );
  }
}
