/**
 * Top-level assembly: from a validated ReturnInput to the complete artifact
 * set — iXBRL accounts, iXBRL computations, CT600, and the byte-final
 * GovTalk submission (minus credentials, with the final IRmark).
 */

import type { ReturnInput } from "./model/types.ts";
import { compute, type Computation } from "./engine/compute.ts";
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

export interface PreparedReturn {
  computation: Computation;
  findings: Finding[];
  /** Every populated CT600 box, in form order, for the review screen */
  boxes: BoxValue[];
  accountsHtml: string;
  computationsHtml: string;
  /** The CT600 IRenvelope alone (for review), without IRmark */
  ct600Xml: string;
  /** Byte-final GovTalk submission, credentials empty, IRmark stamped */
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
      name: c.name.trim(),
      registrationNumber: c.registrationNumber.trim().toUpperCase(),
      utr: c.utr.replace(/\s/g, ""),
      directorName: c.directorName.trim(),
    },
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

  const computation = compute(input);
  const accountsHtml = buildAccounts(input, computation);
  const computationsHtml = buildComputations(input, computation);
  const attachments = {
    accountsBase64: toBase64(accountsHtml),
    computationsBase64: toBase64(computationsHtml),
  };

  const config: EnvelopeConfig = {
    messageClass: options.mode === "live" ? CLASS_LIVE : CLASS_TEST_IN_LIVE,
    utr: input.company.utr,
    vendorId: options.vendorId,
    productName: options.productName,
    productVersion: options.productVersion,
    gatewayTest: options.gatewayTest ? "1" : "0",
  };

  const submissionXml = await buildSubmissionXml(config, (irmark) =>
    el("Body", {}, buildIRenvelope(input, computation, attachments, irmark)),
  );
  const irmark = /<ct:IRmark Type="generic">([^<]+)<\/ct:IRmark>/.exec(submissionXml)![1]!;

  const envelope = buildIRenvelope(input, computation, attachments);
  return {
    computation,
    findings,
    boxes: extractBoxes(envelope),
    accountsHtml,
    computationsHtml,
    ct600Xml: serializeDocument({ ...envelope, attrs: { "xmlns:ct": CT_NS } }),
    submissionXml,
    irmark,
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
