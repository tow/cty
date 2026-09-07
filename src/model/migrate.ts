import {
  READABLE_SCHEMA_VERSIONS,
  SCHEMA_VERSION,
  type ReturnInput,
} from "./types.ts";

/**
 * Upgrade the storage envelope without inventing eligibility answers. Schema
 * 1-8 returns deliberately emerge with eligibility/taxPath absent, so the
 * canonical validator blocks preparation until the user answers the new gate.
 */
export function migrateReturnInput(raw: unknown): ReturnInput | null {
  if (!raw || typeof raw !== "object") return null;
  const source = raw as { schemaVersion?: number };
  if (!READABLE_SCHEMA_VERSIONS.includes(source.schemaVersion ?? -1)) return null;

  const input = structuredClone(raw) as ReturnInput;
  if (source.schemaVersion === SCHEMA_VERSION) return input;
  input.donations ??= { charitable: 0, grassrootsBody: 0, grassrootsDirect: 0 };
  input.property ??= { grossReceipts: 0, expenses: 0 };
  input.company.status ??= "ordinary";
  input.company.legalForm ??= "shares";
  input.schemaVersion = SCHEMA_VERSION;
  return input;
}
