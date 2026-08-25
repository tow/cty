import { compute } from "../engine/compute.ts";
import { computeLongPeriod, isLongPeriod } from "../engine/longPeriod.ts";
import type { ReturnInput } from "../model/types.ts";
import { buildAccounts } from "../docs/accounts.ts";
import { buildComputations } from "../docs/computations.ts";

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
  version: 1;
  obligationCount: number;
  uncovered: string[];
  inputCount: number;
  documentCount: number;
  accountsCount: number;
  computationsCount: number;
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
    });
  }
  return facts;
}

function schemaRefs(html: string): string[] {
  return [...html.matchAll(/<link:schemaRef\b[^>]*xlink:href="([^"]+)"/g)].map((m) => m[1]!);
}

export function buildCoverageCertificate(
  cases: IxbrlQualificationCase[],
  documents: IxbrlQualificationDocument[],
): IxbrlCoverageCertificate {
  const witnesses = new Map<string, Set<string>>();
  const add = (obligation: string, documentName: string) => {
    const found = witnesses.get(obligation) ?? new Set<string>();
    found.add(documentName);
    witnesses.set(obligation, found);
  };

  const conceptsByType = new Map<"accounts" | "computation", Set<string>>();
  const documentConcepts = new Map<string, Set<string>>();
  for (const document of documents) {
    const facts = observeFacts(document.html);
    const concepts = new Set(facts.map((fact) => fact.concept));
    documentConcepts.set(document.name, concepts);
    const all = conceptsByType.get(document.type) ?? new Set<string>();
    for (const concept of concepts) all.add(concept);
    conceptsByType.set(document.type, all);

    add(`${document.type}:topology:${document.topology}`, document.name);
    for (const schemaRef of schemaRefs(document.html)) {
      add(`${document.type}:schema:${schemaRef}`, document.name);
    }

    const occurrence = new Map<string, number>();
    for (const fact of facts) {
      const semanticSite = `${fact.concept}@${fact.contextSignature}`;
      const ordinal = (occurrence.get(semanticSite) ?? 0) + 1;
      occurrence.set(semanticSite, ordinal);
      add(`${document.type}:fact:${semanticSite}#${ordinal}`, document.name);
      add(`${document.type}:context:${fact.contextSignature}`, document.name);
      add(`${document.type}:value-class:${fact.valueClass}`, document.name);
    }
  }

  for (const type of ["accounts", "computation"] as const) {
    const typedDocuments = documents.filter((document) => document.type === type);
    for (const concept of conceptsByType.get(type) ?? []) {
      const present = typedDocuments.filter((document) => documentConcepts.get(document.name)!.has(concept));
      if (present.length === typedDocuments.length) continue;
      for (const document of present) add(`${type}:optional:${concept}:present`, document.name);
      for (const document of typedDocuments.filter((document) => !documentConcepts.get(document.name)!.has(concept))) {
        add(`${type}:optional:${concept}:absent`, document.name);
      }
    }
  }

  for (const record of cases) {
    const account = documents.find((document) => document.caseId === record.id && document.type === "accounts")!;
    add(`accounts:prior:${record.priorComparatives}`, account.name);
    add(`accounts:not-paid:${record.calledUpCapitalNotPaid}`, account.name);
    add(
      `accounts:prior+not-paid:${record.priorComparatives}+${record.calledUpCapitalNotPaid}`,
      account.name,
    );
  }

  const obligations = Object.fromEntries(
    [...witnesses.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([obligation, names]) => [obligation, [...names].sort()]),
  );
  return {
    version: 1,
    obligationCount: Object.keys(obligations).length,
    uncovered: [],
    inputCount: cases.length,
    documentCount: documents.length,
    accountsCount: documents.filter((document) => document.type === "accounts").length,
    computationsCount: documents.filter((document) => document.type === "computation").length,
    obligations,
  };
}
