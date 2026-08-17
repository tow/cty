/**
 * Protocol knowledge here derives from study of the `ct600` project,
 * Copyright (C) 2020-2026 Cyberapocalypse Limited, GPL-3.0
 * (https://github.com/cybermaggedon/ct600), distributed under the same
 * licence as this file.
 *
 * GovTalk submission envelope (plan §3.5). The UI layer builds the complete
 * message with the final IRmark and *empty* credential elements; the Rust
 * core injects SenderID and the password Value at submit time (they sit in
 * the Header, outside the IRmark hash) and never writes them anywhere.
 */

import { el, serializeDocument, type XmlElement } from "../xml/builder.ts";
import { CT_NS, ENVELOPE_NS, computeIRmark } from "./irmark.ts";

export const CLASS_LIVE = "HMRC-CT-CT600";
export const CLASS_TEST_IN_LIVE = "HMRC-CT-CT600-TIL";

export interface EnvelopeConfig {
  /** HMRC-CT-CT600 or HMRC-CT-CT600-TIL */
  messageClass: typeof CLASS_LIVE | typeof CLASS_TEST_IN_LIVE;
  utr: string;
  /** 4-digit vendor ID issued by SDST */
  vendorId: string;
  productName: string;
  productVersion: string;
  /** "1" against the test service, "0" for live */
  gatewayTest: "0" | "1";
}

/**
 * Build the full GovTalkMessage around a Body. Credentials are empty
 * placeholders by design — see module docs.
 */
export function buildGovTalkSubmission(config: EnvelopeConfig, body: XmlElement): XmlElement {
  return el(
    "GovTalkMessage",
    { xmlns: ENVELOPE_NS, "xmlns:ct": CT_NS },
    el("EnvelopeVersion", {}, "2.0"),
    el(
      "Header",
      {},
      el(
        "MessageDetails",
        {},
        el("Class", {}, config.messageClass),
        el("Qualifier", {}, "request"),
        el("Function", {}, "submit"),
        el("TransactionID", {}),
        el("CorrelationID", {}),
        el("Transformation", {}, "XML"),
        el("GatewayTest", {}, config.gatewayTest),
      ),
      el(
        "SenderDetails",
        {},
        el(
          "IDAuthentication",
          {},
          el("SenderID", {}),
          el(
            "Authentication",
            {},
            el("Method", {}, "clear"),
            el("Role", {}, "principal"),
            el("Value", {}),
          ),
        ),
      ),
    ),
    el(
      "GovTalkDetails",
      {},
      el("Keys", {}, el("Key", { Type: "UTR" }, config.utr)),
      el("TargetDetails", {}, el("Organisation", {}, "HMRC")),
      el(
        "ChannelRouting",
        {},
        el(
          "Channel",
          {},
          el("URI", {}, config.vendorId),
          el("Product", {}, config.productName),
          el("Version", {}, config.productVersion),
        ),
      ),
    ),
    body,
  );
}

/**
 * Produce the byte-final submission document (minus credentials): computes
 * the IRmark over the Body, stamps it into the IRheader, and serializes.
 * The returned string is exactly what the Rust core transmits after
 * credential injection — nothing else may touch it.
 */
export async function buildSubmissionXml(
  config: EnvelopeConfig,
  buildBody: (irmark: string | undefined) => XmlElement,
): Promise<string> {
  const irmark = await computeIRmark(buildBody(undefined));
  const finalBody = buildBody(irmark);
  return serializeDocument(buildGovTalkSubmission(config, finalBody));
}
