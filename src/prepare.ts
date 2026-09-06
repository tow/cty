/**
 * Top-level assembly: from a validated ReturnInput to the complete artifact
 * set — iXBRL accounts, iXBRL computations, CT600, and the byte-final
 * GovTalk submission (minus credentials, with the final IRmark).
 */

import type { ISODate, ReturnInput } from "./model/types.ts";
import { compute, type Computation } from "./engine/compute.ts";
import { computeLongPeriod, isLongPeriod } from "./engine/longPeriod.ts";
import { validate, type Finding } from "./engine/refusals.ts";
import { buildAccounts } from "./docs/accounts.ts";
import { buildComputations } from "./docs/computations.ts";
import { buildIRenvelope } from "./docs/ct600.ts";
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
  computationsHtml: string;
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
  /** One set of accounts covering the whole period of account */
  accountsHtml: string;
  /** One entry per CT600 to file: one normally, two for a long first period */
  parts: PreparedPart[];
  /** Whole-period computation (equals parts[0]'s for a single period) */
  computation: Computation;
  // Convenience aliases for the single-return case (= parts[0]).
  boxes: BoxValue[];
  computationsHtml: string;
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

/** Normalisations the user shouldn't have to think about. */
function normalize(input: ReturnInput): ReturnInput {
  const c = input.company;
  return {
    ...input,
    company: {
      ...c,
      // Saves from schemas 1–7 predate CIC support.
      status: c.status ?? "ordinary",
      // Saves from schemas 1–6 predate legal-form support.
      legalForm: c.legalForm ?? "shares",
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
  const input = normalize(rawInput);
  const findings = validate(input);
  if (findings.some((f) => f.severity === "error")) {
    throw new RefusalError(findings);
  }

  // A long first period of account is two CT accounting periods: two
  // returns, one set of accounts (attached to the first; the second cites
  // HMRC's "submitted with accompanying return" reason).
  interface PartSpec {
    label: string;
    apInput: ReturnInput;
    computation: Computation;
    withAccounts: boolean;
    returnOptions: { multipleReturns?: boolean; accounts?: "this-period" | "different-period" | "with-accompanying-return" };
  }
  let specs: PartSpec[];
  let wholePeriod: Computation;
  if (isLongPeriod(input)) {
    const lp = computeLongPeriod(input);
    wholePeriod = lp.combined;
    specs = [
      {
        label: lp.parts[0].label,
        apInput: lp.parts[0].input,
        computation: lp.parts[0].computation,
        withAccounts: true,
        returnOptions: { multipleReturns: true, accounts: "different-period" },
      },
      {
        label: lp.parts[1].label,
        apInput: lp.parts[1].input,
        computation: lp.parts[1].computation,
        withAccounts: false,
        returnOptions: { multipleReturns: true, accounts: "with-accompanying-return" },
      },
    ];
  } else {
    const computation = compute(input);
    wholePeriod = computation;
    specs = [
      { label: "", apInput: input, computation, withAccounts: true, returnOptions: {} },
    ];
  }

  const accountsHtml = buildAccounts(input, wholePeriod);
  const accountsBase64 = toBase64(accountsHtml);

  const config: EnvelopeConfig = {
    messageClass: options.mode === "live" ? CLASS_LIVE : CLASS_TEST_IN_LIVE,
    utr: input.company.utr,
    vendorId: options.vendorId,
    productName: options.productName,
    productVersion: options.productVersion,
    gatewayTest: options.gatewayTest ? "1" : "0",
  };

  const parts: PreparedPart[] = [];
  for (const spec of specs) {
    const computationsHtml = buildComputations(spec.apInput, spec.computation);
    const attachments = {
      computationsBase64: toBase64(computationsHtml),
      ...(spec.withAccounts ? { accountsBase64 } : {}),
    };
    const submissionXml = await buildSubmissionXml(config, (irmark) =>
      el("Body", {}, buildIRenvelope(spec.apInput, spec.computation, attachments, irmark, spec.returnOptions)),
    );
    const irmark = /<ct:IRmark Type="generic">([^<]+)<\/ct:IRmark>/.exec(submissionXml)![1]!;
    const envelope = buildIRenvelope(spec.apInput, spec.computation, attachments, undefined, spec.returnOptions);
    parts.push({
      label: spec.label,
      periodStart: spec.apInput.company.periodStart,
      periodEnd: spec.apInput.company.periodEnd,
      computation: spec.computation,
      computationsHtml,
      boxes: extractBoxes(envelope),
      ct600Xml: serializeDocument({ ...envelope, attrs: { "xmlns:ct": CT_NS } }),
      submissionXml,
      irmark,
    });
  }

  const first = parts[0]!;
  return {
    findings,
    accountsHtml,
    parts,
    computation: wholePeriod,
    boxes: first.boxes,
    computationsHtml: first.computationsHtml,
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
