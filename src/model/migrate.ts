import { SCHEMA_VERSION, type ReturnInput } from "./types.ts";

/**
 * Read a saved return. From 0.9.0 an update never strands a kept return: a
 * save at any earlier schema version is brought forward one step at a time
 * to the current one, and a format change adds a step here (with a saved
 * file from the release before it in `saves/`) instead of dropping the old
 * version. A save from a newer CTY, or anything malformed, is not read.
 */
const MIGRATIONS: Readonly<Record<number, (raw: Record<string, unknown>) => Record<string, unknown>>> = {
  // n: (raw) => ({ ...raw, schemaVersion: n + 1, ... }) — schema n to n + 1.
  // 1 to 2: every balance-sheet column gains its stocks line; a save from before it held none.
  1: (raw) => {
    const sheet = raw["balanceSheet"] as Record<string, unknown> | undefined;
    const withStocks = (col: unknown) => ({ ...(col as Record<string, unknown>), stocks: 0 });
    return {
      ...raw,
      schemaVersion: 2,
      ...(sheet ? {
        balanceSheet: {
          ...sheet,
          current: withStocks(sheet["current"]),
          ...(sheet["prior"] !== undefined ? { prior: withStocks(sheet["prior"]) } : {}),
        },
      } : {}),
    };
  },
};

export function readReturnInput(raw: unknown): ReturnInput | null {
  if (!raw || typeof raw !== "object") return null;
  let doc = structuredClone(raw) as Record<string, unknown>;
  const stored = doc["schemaVersion"];
  if (typeof stored !== "number" || !Number.isInteger(stored) || stored < 1 || stored > SCHEMA_VERSION) return null;
  let version: number = stored;
  while (version < SCHEMA_VERSION) {
    const step = MIGRATIONS[version];
    if (!step) return null;
    doc = step(doc);
    version = doc["schemaVersion"] as number;
  }
  return doc as unknown as ReturnInput;
}
