import { SCHEMA_VERSION, type ReturnInput } from "./types.ts";

/**
 * Read a saved return. Pre-release there is no compatibility obligation: a
 * document is accepted only at exactly the current schema version, and a
 * format change bumps the version and regenerates the fixtures rather than
 * carrying a migration for saves nobody holds.
 */
export function readReturnInput(raw: unknown): ReturnInput | null {
  if (!raw || typeof raw !== "object") return null;
  if ((raw as { schemaVersion?: unknown }).schemaVersion !== SCHEMA_VERSION) return null;
  return structuredClone(raw) as ReturnInput;
}
