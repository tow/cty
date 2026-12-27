import { readReturnInput } from "../model/migrate.ts";
import type { ReturnInput } from "../model/types.ts";

/**
 * A test's return, written in the save format of its day and brought up to
 * date the way CTY opens an owner's old save. The evidence CTY is judged by
 * can then stay as it was written when the format gains a line: only a
 * change to its own figures touches it.
 */
export function keptInput(written: unknown): ReturnInput {
  const input = readReturnInput(written);
  if (!input) throw new Error("CTY cannot open this test's return: its save format is unknown.");
  return input;
}
