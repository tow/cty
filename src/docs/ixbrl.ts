/**
 * Inline XBRL primitives (plan §3.2/3.3): fixed templates with slots, built
 * on the XML builder — not a general tagging engine. Provides contexts,
 * units, and typed fact helpers shared by the accounts and computations
 * documents.
 */

import { longDate } from "../engine/dates.ts";
import { el, type XmlElement } from "../xml/builder.ts";

export const IX_NS = "http://www.xbrl.org/2013/inlineXBRL";
export const XBRLI_NS = "http://www.xbrl.org/2003/instance";
export const LINK_NS = "http://www.xbrl.org/2003/linkbase";
export const XLINK_NS = "http://www.w3.org/1999/xlink";
export const ISO4217_NS = "http://www.xbrl.org/2003/iso4217";

/** Companies House identifier scheme used in xbrli:identifier */
export const COMPANIES_HOUSE_SCHEME = "http://www.companieshouse.gov.uk/";

export interface Period {
  start: string;
  end: string;
}

export interface ContextSpec {
  id: string;
  companyNumber: string;
  /** Duration context when {start,end}; instant context when a single date */
  period: Period | { instant: string };
  /** Optional explicit dimension members: dimension QName → member QName */
  dimensions?: Record<string, string>;
  /** Optional typed dimension members: dimension QName → {element, value} */
  typedDimensions?: Record<string, { element: string; value: string }>;
}

export type IxbrlFactKind = "money" | "pure" | "percentage" | "text" | "date";

/** A date written out in words ("1 September 2026"), which the tag reads back as the ISO date. */
export const LONG_DATE_FORMAT = "ixt:datedaymonthyearen";
export type IxbrlPresence = "always" | "conditional";

/**
 * An emitter-owned fact definition. Tests inventory these definitions before
 * rendering any documents, so an unexercised emission site cannot disappear
 * from the coverage universe.
 */
export interface IxbrlFactSite {
  concept: string;
  contextRef: string;
  kind: IxbrlFactKind;
  presence: IxbrlPresence;
  /** A money fact given in pounds and pence, as the CT600 sends its tax boxes. */
  pence?: true;
}

export interface IxbrlContextSite {
  signature: string;
  presence: IxbrlPresence;
}

export function defineFactSites<T extends Record<string, IxbrlFactSite>>(sites: T): T {
  return sites;
}

export function factFromSite<T extends Record<string, IxbrlFactSite>>(
  sites: T,
  siteId: keyof T & string,
  value: number | string,
  opts: { sign?: "negative"; round?: "down" } = {},
): XmlElement {
  const site = sites[siteId];
  if (!site) throw new Error(`Unknown iXBRL emission site: ${siteId}`);
  if (site.kind === "money") return money(site.concept, site.contextRef, value as number, { ...opts, ...(site.pence ? { pence: true as const } : {}) });
  if (site.kind === "pure") return pureFact(site.concept, site.contextRef, value as number);
  if (site.kind === "percentage") {
    return el(
      "ix:nonFraction",
      {
        name: site.concept,
        contextRef: site.contextRef,
        unitRef: "pure",
        decimals: "2",
        format: "ixt:numdotdecimal",
        id: `f${++factCounter}`,
      },
      ((value as number) * 100).toFixed(2),
    );
  }
  if (site.kind === "date") {
    return el(
      "ix:nonNumeric",
      { name: site.concept, contextRef: site.contextRef, format: LONG_DATE_FORMAT, id: `f${++factCounter}` },
      longDate(value as string),
    );
  }
  return nonNumeric(site.concept, site.contextRef, value as string);
}

export function context(spec: ContextSpec): XmlElement {
  const periodEl =
    "instant" in spec.period
      ? el("xbrli:period", {}, el("xbrli:instant", {}, spec.period.instant))
      : el(
          "xbrli:period",
          {},
          el("xbrli:startDate", {}, spec.period.start),
          el("xbrli:endDate", {}, spec.period.end),
        );
  const dims = Object.entries(spec.dimensions ?? {});
  const typed = Object.entries(spec.typedDimensions ?? {});
  return el(
    "xbrli:context",
    { id: spec.id },
    el(
      "xbrli:entity",
      {},
      el("xbrli:identifier", { scheme: COMPANIES_HOUSE_SCHEME }, spec.companyNumber),
      dims.length + typed.length > 0
        ? el(
            "xbrli:segment",
            {},
            ...dims.map(([dim, member]) =>
              el("xbrldi:explicitMember", { dimension: dim }, member),
            ),
            ...typed.map(([dim, m]) =>
              el("xbrldi:typedMember", { dimension: dim }, el(m.element, {}, m.value)),
            ),
          )
        : undefined,
    ),
    periodEl,
  );
}

export function gbpUnit(): XmlElement {
  return el("xbrli:unit", { id: "GBP" }, el("xbrli:measure", {}, "iso4217:GBP"));
}

export function pureUnit(): XmlElement {
  return el("xbrli:unit", { id: "pure" }, el("xbrli:measure", {}, "xbrli:pure"));
}

let factCounter = 0;
/** Reset between documents so ids are deterministic. */
export function resetFactIds(): void {
  factCounter = 0;
}

/**
 * Monetary fact in whole pounds: to the nearest pound, or rounded down
 * (`round: "down"`) where the CT600 rounds the same figure down. A site
 * marked `pence` gives pounds and pence, as the CT600's tax boxes do. A
 * negative figure is printed in brackets, "(10,000)", as accounts show one;
 * the brackets sit outside the tag and the fact carries the sign in @sign,
 * per iXBRL transformation rules.
 */
function money(
  name: string,
  contextRef: string,
  pence: number,
  opts: { sign?: "negative"; round?: "down"; pence?: true } = {},
): XmlElement {
  const poundsAbs = opts.pence
    ? Math.abs(pence) / 100
    : Math.abs(opts.round === "down" ? Math.floor(pence / 100) : Math.round(pence / 100));
  const negative = pence < 0 || opts.sign === "negative";
  const fact = el(
    "ix:nonFraction",
    {
      name,
      contextRef,
      unitRef: "GBP",
      decimals: opts.pence ? "2" : "0",
      format: "ixt:numdotdecimal",
      id: `f${++factCounter}`,
      ...(negative ? { sign: "-" } : {}),
    },
    poundsAbs.toLocaleString("en-GB", opts.pence ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : {}),
  );
  // A figure that rounds to nil is printed as 0, not (0).
  return negative && poundsAbs > 0 ? el("span", {}, "(", fact, ")") : fact;
}

/** Plain decimal fact (e.g. employee counts) in the pure unit. */
function pureFact(name: string, contextRef: string, value: number): XmlElement {
  return el(
    "ix:nonFraction",
    {
      name,
      contextRef,
      unitRef: "pure",
      decimals: "0",
      format: "ixt:numdotdecimal",
      id: `f${++factCounter}`,
    },
    String(value),
  );
}

function nonNumeric(name: string, contextRef: string, text: string): XmlElement {
  return el("ix:nonNumeric", { name, contextRef, id: `f${++factCounter}` }, text);
}

/**
 * The ix:header with references and resources. `schemaRef` is the taxonomy
 * entry point; contexts and units go into ix:resources.
 */
export function ixHeader(
  schemaRefs: string | string[],
  resources: XmlElement[],
  hiddenFacts: XmlElement[] = [],
): XmlElement {
  const refs = Array.isArray(schemaRefs) ? schemaRefs : [schemaRefs];
  return el(
    "div",
    { style: "display:none" },
    el(
      "ix:header",
      {},
      // An empty ix:hidden is schema-invalid; omit it when there are no facts.
      hiddenFacts.length > 0 ? el("ix:hidden", {}, ...hiddenFacts) : undefined,
      el(
        "ix:references",
        {},
        ...refs.map((href) => el("link:schemaRef", { "xlink:type": "simple", "xlink:href": href })),
      ),
      el("ix:resources", {}, ...resources),
    ),
  );
}

/** Root html element with all required namespaces for an iXBRL document. */
export function ixhtml(
  namespaces: Record<string, string>,
  head: XmlElement,
  body: XmlElement,
): XmlElement {
  return el(
    "html",
    {
      xmlns: "http://www.w3.org/1999/xhtml",
      "xmlns:ix": IX_NS,
      // TR2, not TR3 (2015-02-26): HMRC's ChRIS processor rejects TR3 with
      // xbrl.ixbrl.FormatUndefined (proven on TPVS); it supports TR2/TR4.
      "xmlns:ixt": "http://www.xbrl.org/inlineXBRL/transformation/2011-07-31",
      "xmlns:xbrli": XBRLI_NS,
      "xmlns:xbrldi": "http://xbrl.org/2006/xbrldi",
      "xmlns:link": LINK_NS,
      "xmlns:xlink": XLINK_NS,
      "xmlns:iso4217": ISO4217_NS,
      ...namespaces,
    },
    head,
    body,
  );
}
