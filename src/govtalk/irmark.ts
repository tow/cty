/**
 * Protocol knowledge here derives from study of the `ct600` project,
 * Copyright (C) 2020-2026 Cyberapocalypse Limited, GPL-3.0
 * (https://github.com/cybermaggedon/ct600), distributed under the same
 * licence as this file.
 *
 * IRmark (plan §3.6): SHA-1 of the canonicalized GovTalk Body, base64.
 *
 * Procedure: take the Body element, remove the IRmark element from the
 * IRheader, materialize the in-scope namespace declarations onto the Body
 * (they normally live on the GovTalkMessage root), serialize in canonical
 * form, SHA-1, base64. Because our serializer emits C14N-compatible bytes
 * and we transmit exactly what we serialized, HMRC's recomputation over the
 * received document yields the same digest.
 *
 * Runs in both Node (node:crypto) and the webview (SubtleCrypto).
 */

import { serialize, type XmlElement } from "../xml/builder.ts";

export const ENVELOPE_NS = "http://www.govtalk.gov.uk/CM/envelope";
export const CT_NS = "http://www.govtalk.gov.uk/taxation/CT/5";

function withoutIRmark(node: XmlElement): XmlElement {
  return {
    ...node,
    children: node.children
      .filter((c) => typeof c === "string" || c.name !== "IRmark")
      .map((c) => (typeof c === "string" ? c : withoutIRmark(c))),
  };
}

/**
 * The canonical bytes the IRmark signs: the Body subtree, minus the IRmark
 * element, with the envelope and CT namespace declarations in place.
 */
export function irmarkCanonicalBytes(body: XmlElement): Uint8Array {
  const stripped = withoutIRmark(body);
  const rooted: XmlElement = {
    ...stripped,
    attrs: { xmlns: ENVELOPE_NS, "xmlns:ct": CT_NS, ...stripped.attrs },
  };
  return new TextEncoder().encode(serialize(rooted));
}

async function sha1(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof globalThis.crypto?.subtle?.digest === "function") {
    const buf = await globalThis.crypto.subtle.digest(
      "SHA-1",
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    );
    return new Uint8Array(buf);
  }
  const { createHash } = await import("node:crypto");
  return new Uint8Array(createHash("sha1").update(bytes).digest());
}

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

/** Compute the IRmark for a GovTalk Body element. */
export async function computeIRmark(body: XmlElement): Promise<string> {
  return toBase64(await sha1(irmarkCanonicalBytes(body)));
}
