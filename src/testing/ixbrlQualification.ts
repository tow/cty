import { compute } from "../engine/compute.ts";
import { computeLongPeriod, isLongPeriod } from "../engine/longPeriod.ts";
import type { ReturnInput } from "../model/types.ts";
import {
  ACCOUNTS_IXBRL_CONTEXT_SITES,
  ACCOUNTS_IXBRL_FACT_SITES,
  ACCOUNTS_IXBRL_SCHEMA_REFS,
  buildAccounts,
} from "../docs/accounts.ts";
import {
  COMPUTATIONS_IXBRL_CONTEXT_SITES,
  COMPUTATIONS_IXBRL_FACT_SITES,
  COMPUTATIONS_IXBRL_SCHEMA_REFS,
  buildComputations,
} from "../docs/computations.ts";
import { LONG_DATE_FORMAT, type IxbrlFactKind, type IxbrlFactSite, type IxbrlPresence } from "../docs/ixbrl.ts";

export interface IxbrlQualificationCase {
  id: string;
  priorComparatives: "absent" | "present";
  calledUpCapitalNotPaid: "absent" | "present";
  topology: "ordinary" | "long";
  input: ReturnInput;
}

export interface IxbrlQualificationDocument {
  caseId: string;
  type: "accounts" | "computation";
  topology: "ordinary" | "long" | "long-ap1" | "long-ap2";
  name: string;
  html: string;
  input: ReturnInput;
  computation: ReturnType<typeof compute>;
}

export interface IxbrlCoverageCertificate {
  version: 2;
  obligationCount: number;
  uncovered: string[];
  unknown: string[];
  inputCount: number;
  documentCount: number;
  accountsCount: number;
  computationsCount: number;
  inventory: {
    accounts: {
      factSites: Record<string, IxbrlFactSite>;
      contextSites: Record<string, { signature: string; presence: IxbrlPresence }>;
      schemas: string[];
      valueClasses: string[];
      topologies: string[];
    };
    computation: {
      factSites: Record<string, IxbrlFactSite>;
      contextSites: Record<string, { signature: string; presence: IxbrlPresence }>;
      schemas: string[];
      valueClasses: string[];
      topologies: string[];
    };
  };
  obligations: Record<string, string[]>;
}

export function buildQualificationDocuments(
  cases: IxbrlQualificationCase[],
): IxbrlQualificationDocument[] {
  return cases.flatMap<IxbrlQualificationDocument>(({ id, input }) => {
    if (isLongPeriod(input)) {
      const result = computeLongPeriod(input);
      return [
        {
          caseId: id,
          type: "accounts" as const,
          topology: "long" as const,
          name: `${id}-accounts.html`,
          html: buildAccounts(input, result.combined),
          input,
          computation: result.combined,
        },
        ...result.parts.map((part, index) => ({
          caseId: id,
          type: "computation" as const,
          topology: (index === 0 ? "long-ap1" : "long-ap2") as "long-ap1" | "long-ap2",
          name: `${id}-computation-ap${index + 1}.html`,
          html: buildComputations(part.input, part.computation),
          input: part.input,
          computation: part.computation,
        })),
      ];
    }

    const result = compute(input);
    return [
      {
        caseId: id,
        type: "accounts" as const,
        topology: "ordinary" as const,
        name: `${id}-accounts.html`,
        html: buildAccounts(input, result),
        input,
        computation: result,
      },
      {
        caseId: id,
        type: "computation" as const,
        topology: "ordinary" as const,
        name: `${id}-computation.html`,
        html: buildComputations(input, result),
        input,
        computation: result,
      },
    ];
  });
}

function attribute(attrs: string, name: string): string {
  return new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attrs)?.[1] ?? "";
}

function contextSignatures(html: string): Map<string, string> {
  const contexts = new Map<string, string>();
  const contextPattern = /<xbrli:context\b([^>]*)>([\s\S]*?)<\/xbrli:context>/g;
  for (const match of html.matchAll(contextPattern)) {
    const id = attribute(match[1]!, "id");
    const body = match[2]!;
    const instant = /<xbrli:instant>([^<]+)<\/xbrli:instant>/.exec(body)?.[1];
    const duration = /<xbrli:startDate>([^<]+)<\/xbrli:startDate>[\s\S]*?<xbrli:endDate>([^<]+)<\/xbrli:endDate>/.exec(body);
    const period = instant ? "instant" : duration ? "duration" : "unknown";
    const explicit = [...body.matchAll(/<xbrldi:explicitMember dimension="([^"]+)">([^<]+)<\/xbrldi:explicitMember>/g)]
      .map((m) => `${m[1]}=${m[2]}`)
      .sort();
    const typed = [...body.matchAll(/<xbrldi:typedMember dimension="([^"]+)"><([^ >]+)[^>]*>/g)]
      .map((m) => `${m[1]}=<${m[2]}>`)
      .sort();
    contexts.set(id, [period, ...explicit, ...typed].join("|"));
  }
  return contexts;
}

export interface ObservedFact {
  concept: string;
  contextId: string;
  contextSignature: string;
  valueClass: string;
  value: number | string;
  kind: IxbrlFactKind;
  unitRef: string;
  decimals: string;
  format: string;
}

function decodeXmlText(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

export function observeFacts(html: string): ObservedFact[] {
  const contexts = contextSignatures(html);
  const facts: ObservedFact[] = [];
  const factPattern = /<ix:(nonFraction|nonNumeric)\b([^>]*)>([\s\S]*?)<\/ix:\1>/g;
  for (const match of html.matchAll(factPattern)) {
    const attrs = match[2]!;
    const concept = attribute(attrs, "name");
    const contextId = attribute(attrs, "contextRef");
    const raw = match[3]!;
    const unitRef = attribute(attrs, "unitRef");
    const decimals = attribute(attrs, "decimals");
    const format = attribute(attrs, "format");
    const kind: IxbrlFactKind = match[1] === "nonNumeric"
      ? format === "" ? "text" : "date"
      : unitRef === "GBP"
        ? "money"
        : decimals === "2"
          ? "percentage"
          : "pure";
    let valueClass: string;
    let value: number | string;
    if (match[1] === "nonFraction") {
      const magnitude = Number(raw.replace(/<[^>]+>/g, "").replace(/,/g, "").trim() || "0");
      value = attribute(attrs, "sign") === "-" ? -magnitude : magnitude;
      valueClass = value < 0 ? "negative" : value === 0 ? "zero" : "positive";
    } else if (raw === "") {
      value = "";
      valueClass = "empty-text";
    } else if (/&(?:amp|lt|gt|quot);|[^\x00-\x7F]/.test(raw)) {
      value = decodeXmlText(raw.replace(/<[^>]+>/g, ""));
      valueClass = "escaped-or-nonascii-text";
    } else {
      value = decodeXmlText(raw.replace(/<[^>]+>/g, ""));
      valueClass = "plain-text";
    }
    facts.push({
      concept,
      contextId,
      contextSignature: contexts.get(contextId) ?? `missing:${contextId}`,
      valueClass,
      value,
      kind,
      unitRef,
      decimals,
      format,
    });
  }
  return facts;
}

function schemaRefs(html: string): string[] {
  return [...html.matchAll(/<link:schemaRef\b[^>]*xlink:href="([^"]+)"/g)].map((m) => m[1]!);
}

export interface ObservedContext {
  id: string;
  signature: string;
}

export function observeContexts(html: string): ObservedContext[] {
  return [...contextSignatures(html)].map(([id, signature]) => ({ id, signature }));
}

const INVENTORY = {
  accounts: {
    facts: ACCOUNTS_IXBRL_FACT_SITES,
    contexts: ACCOUNTS_IXBRL_CONTEXT_SITES,
    schemas: ACCOUNTS_IXBRL_SCHEMA_REFS,
    valueClasses: ["empty-text", "escaped-or-nonascii-text", "negative", "plain-text", "positive", "zero"],
    topologies: ["ordinary", "long"],
  },
  computation: {
    facts: COMPUTATIONS_IXBRL_FACT_SITES,
    contexts: COMPUTATIONS_IXBRL_CONTEXT_SITES,
    schemas: COMPUTATIONS_IXBRL_SCHEMA_REFS,
    valueClasses: ["escaped-or-nonascii-text", "negative", "plain-text", "positive", "zero"],
    topologies: ["ordinary", "long-ap1", "long-ap2"],
  },
} as const;

function factGroup(site: IxbrlFactSite): string {
  return `${site.kind}:${site.concept}@${site.contextRef}`;
}

function factAttributesMatch(fact: ObservedFact, site: IxbrlFactSite): boolean {
  if (site.kind === "text") {
    return fact.unitRef === "" && fact.decimals === "" && fact.format === "";
  }
  if (site.kind === "date") {
    return fact.unitRef === "" && fact.decimals === "" && fact.format === LONG_DATE_FORMAT;
  }
  const expected = site.kind === "money"
    ? ["GBP", site.pence ? "2" : "0", "ixt:numdotdecimal"]
    : site.kind === "percentage"
      ? ["pure", "2", "ixt:numdotdecimal"]
      : ["pure", "0", "ixt:numdotdecimal"];
  return fact.unitRef === expected[0] && fact.decimals === expected[1] && fact.format === expected[2];
}

function presenceObligations(
  type: "accounts" | "computation",
  category: "fact-site" | "context-site",
  id: string,
  presence: IxbrlPresence,
): string[] {
  const base = `${type}:${category}:${id}`;
  return presence === "always" ? [`${base}:present-in-every-document`] : [`${base}:present`, `${base}:absent`];
}

export function buildCoverageCertificate(
  cases: IxbrlQualificationCase[],
  documents: IxbrlQualificationDocument[],
): IxbrlCoverageCertificate {
  const witnesses = new Map<string, Set<string>>();
  const unknown = new Set<string>();
  const add = (obligation: string, documentName: string) => {
    const found = witnesses.get(obligation) ?? new Set<string>();
    found.add(documentName);
    witnesses.set(obligation, found);
  };

  for (const type of ["accounts", "computation"] as const) {
    const inventory = INVENTORY[type];
    const typedDocuments = documents.filter((document) => document.type === type);
    const presentFacts = new Map<string, Set<string>>();
    const presentContexts = new Map<string, Set<string>>();
    const presentSchemas = new Map<string, Set<string>>();

    for (const [siteId, site] of Object.entries(inventory.facts)) {
      for (const obligation of presenceObligations(type, "fact-site", siteId, site.presence)) {
        witnesses.set(obligation, new Set());
      }
    }
    for (const [siteId, site] of Object.entries(inventory.contexts)) {
      for (const obligation of presenceObligations(type, "context-site", siteId, site.presence)) {
        witnesses.set(obligation, new Set());
      }
    }
    for (const schemaRef of inventory.schemas) witnesses.set(`${type}:schema:${schemaRef}:present-in-every-document`, new Set());
    for (const valueClass of inventory.valueClasses) witnesses.set(`${type}:value-class:${valueClass}`, new Set());
    for (const topology of inventory.topologies) witnesses.set(`${type}:topology:${topology}`, new Set());

    const definitionsByGroup = new Map<string, [string, IxbrlFactSite][]>();
    for (const [siteId, site] of Object.entries(inventory.facts)) {
      const group = factGroup(site);
      definitionsByGroup.set(group, [...(definitionsByGroup.get(group) ?? []), [siteId, site]]);
    }

    for (const document of typedDocuments) {
      const documentFactSites = new Set<string>();
      const observedByGroup = new Map<string, ObservedFact[]>();
      for (const observed of observeFacts(document.html)) {
        const group = `${observed.kind}:${observed.concept}@${observed.contextId}`;
        observedByGroup.set(group, [...(observedByGroup.get(group) ?? []), observed]);
        add(`${type}:value-class:${observed.valueClass}`, document.name);
      }
      for (const [group, observedFacts] of observedByGroup) {
        const definitions = definitionsByGroup.get(group) ?? [];
        for (const [index, observed] of observedFacts.entries()) {
          const definition = definitions[index];
          if (!definition) {
            unknown.add(`${document.name}:unknown-fact:${group}#${index + 1}`);
            continue;
          }
          const [siteId, site] = definition;
          if (!factAttributesMatch(observed, site)) {
            unknown.add(`${document.name}:attribute-mismatch:${siteId}`);
            continue;
          }
          documentFactSites.add(siteId);
        }
      }
      presentFacts.set(document.name, documentFactSites);

      const documentContextSites = new Set<string>();
      for (const observed of observeContexts(document.html)) {
        const expected = (inventory.contexts as Record<string, { signature: string }>)[observed.id];
        if (!expected) unknown.add(`${document.name}:unknown-context:${observed.id}`);
        else if (expected.signature !== observed.signature) unknown.add(`${document.name}:context-mismatch:${observed.id}`);
        else documentContextSites.add(observed.id);
      }
      presentContexts.set(document.name, documentContextSites);

      const observedSchemas = new Set(schemaRefs(document.html));
      for (const schemaRef of observedSchemas) {
        if (!(inventory.schemas as readonly string[]).includes(schemaRef)) {
          unknown.add(`${document.name}:unknown-schema:${schemaRef}`);
        }
      }
      presentSchemas.set(document.name, observedSchemas);
      add(`${type}:topology:${document.topology}`, document.name);
    }

    for (const [siteId, site] of Object.entries(inventory.facts)) {
      const present = typedDocuments.filter((document) => presentFacts.get(document.name)!.has(siteId));
      if (site.presence === "always") {
        if (present.length === typedDocuments.length) {
          for (const document of present) add(`${type}:fact-site:${siteId}:present-in-every-document`, document.name);
        }
      } else {
        for (const document of present) add(`${type}:fact-site:${siteId}:present`, document.name);
        for (const document of typedDocuments.filter((candidate) => !presentFacts.get(candidate.name)!.has(siteId))) {
          add(`${type}:fact-site:${siteId}:absent`, document.name);
        }
      }
    }
    for (const [siteId, site] of Object.entries(inventory.contexts)) {
      const present = typedDocuments.filter((document) => presentContexts.get(document.name)!.has(siteId));
      if (site.presence === "always") {
        if (present.length === typedDocuments.length) {
          for (const document of present) add(`${type}:context-site:${siteId}:present-in-every-document`, document.name);
        }
      } else {
        for (const document of present) add(`${type}:context-site:${siteId}:present`, document.name);
        for (const document of typedDocuments.filter((candidate) => !presentContexts.get(candidate.name)!.has(siteId))) {
          add(`${type}:context-site:${siteId}:absent`, document.name);
        }
      }
    }
    for (const schemaRef of inventory.schemas) {
      const present = typedDocuments.filter((document) => presentSchemas.get(document.name)!.has(schemaRef));
      if (present.length === typedDocuments.length) {
        for (const document of present) add(`${type}:schema:${schemaRef}:present-in-every-document`, document.name);
      }
    }
  }

  for (const state of ["absent", "present"]) {
    witnesses.set(`accounts:prior:${state}`, new Set());
    witnesses.set(`accounts:not-paid:${state}`, new Set());
    for (const notPaid of ["absent", "present"]) {
      witnesses.set(`accounts:prior+not-paid:${state}+${notPaid}`, new Set());
    }
  }
  for (const legalForm of ["shares", "guarantee"]) {
    witnesses.set(`accounts:legal-form:${legalForm}`, new Set());
    for (const companyStatus of ["ordinary", "cic"]) {
      witnesses.set(`accounts:company-status+legal-form:${companyStatus}+${legalForm}`, new Set());
    }
  }
  for (const companyStatus of ["ordinary", "cic"]) {
    witnesses.set(`accounts:company-status:${companyStatus}`, new Set());
  }
  for (const record of cases) {
    const account = documents.find((document) => document.caseId === record.id && document.type === "accounts")!;
    add(`accounts:prior:${record.priorComparatives}`, account.name);
    add(`accounts:not-paid:${record.calledUpCapitalNotPaid}`, account.name);
    add(
      `accounts:prior+not-paid:${record.priorComparatives}+${record.calledUpCapitalNotPaid}`,
      account.name,
    );
    const companyStatus = record.input.company.status ?? "ordinary";
    add(`accounts:legal-form:${record.input.company.legalForm}`, account.name);
    add(`accounts:company-status:${companyStatus}`, account.name);
    add(`accounts:company-status+legal-form:${companyStatus}+${record.input.company.legalForm}`, account.name);
  }

  const obligations = Object.fromEntries(
    [...witnesses.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([obligation, names]) => [obligation, [...names].sort()]),
  );
  const uncovered = Object.entries(obligations)
    .filter(([, names]) => names.length === 0)
    .map(([obligation]) => obligation);
  return {
    version: 2,
    obligationCount: Object.keys(obligations).length,
    uncovered,
    unknown: [...unknown].sort(),
    inputCount: cases.length,
    documentCount: documents.length,
    accountsCount: documents.filter((document) => document.type === "accounts").length,
    computationsCount: documents.filter((document) => document.type === "computation").length,
    inventory: {
      accounts: {
        factSites: { ...INVENTORY.accounts.facts },
        contextSites: { ...INVENTORY.accounts.contexts },
        schemas: [...INVENTORY.accounts.schemas],
        valueClasses: [...INVENTORY.accounts.valueClasses],
        topologies: [...INVENTORY.accounts.topologies],
      },
      computation: {
        factSites: { ...INVENTORY.computation.facts },
        contextSites: { ...INVENTORY.computation.contexts },
        schemas: [...INVENTORY.computation.schemas],
        valueClasses: [...INVENTORY.computation.valueClasses],
        topologies: [...INVENTORY.computation.topologies],
      },
    },
    obligations,
  };
}
