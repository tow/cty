/**
 * Minimal XML element tree + serializer. All generated documents go through
 * this — never string concatenation (threat model, plan §5): every text and
 * attribute value is escaped here, so "Smith & Jones Ltd" just works.
 *
 * The serializer emits Canonical XML (C14N 1.0) byte-compatible output for
 * the trees we build: attributes in document order (we sort namespace
 * declarations first, then attributes lexicographically at build time),
 * no self-closing tags, C14N escaping rules. That makes our serialized
 * form a C14N fixed point, which the IRmark computation relies on.
 */

export interface XmlElement {
  name: string;
  attrs: Record<string, string>;
  children: (XmlElement | string)[];
}

export function el(
  name: string,
  attrs: Record<string, string> = {},
  ...children: (XmlElement | string | undefined)[]
): XmlElement {
  return {
    name,
    attrs,
    children: children.filter((c): c is XmlElement | string => c !== undefined),
  };
}

/** C14N text escaping: & < > and carriage return. */
export function escapeText(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\r/g, "&#xD;");
}

/** C14N attribute escaping: & < " tab newline carriage-return. */
export function escapeAttr(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/"/g, "&quot;")
    .replace(/\t/g, "&#x9;")
    .replace(/\n/g, "&#xA;")
    .replace(/\r/g, "&#xD;");
}

function attrSortKey(name: string): string {
  // C14N: namespace declarations precede other attributes; each group sorted.
  return name === "xmlns" || name.startsWith("xmlns:") ? `0:${name}` : `1:${name}`;
}

/** Serialize in canonical form (no XML declaration, no self-closing tags). */
export function serialize(node: XmlElement): string {
  const names = Object.keys(node.attrs).sort((a, b) =>
    attrSortKey(a) < attrSortKey(b) ? -1 : 1,
  );
  const attrs = names.map((n) => ` ${n}="${escapeAttr(node.attrs[n]!)}"`).join("");
  const inner = node.children
    .map((c) => (typeof c === "string" ? escapeText(c) : serialize(c)))
    .join("");
  return `<${node.name}${attrs}>${inner}</${node.name}>`;
}

/** Serialize as a document: XML declaration plus content. */
export function serializeDocument(root: XmlElement): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n${serialize(root)}`;
}
