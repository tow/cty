import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

/**
 * The Python interpreter carrying the external oracles (lxml for IRmark and
 * Schematron, Arelle for iXBRL). Resolution order: the named environment
 * variable, then the repo's own `.venv` from `npm run setup:oracles`, then a
 * bare `python3`. The venv step is what lets a fresh checkout pass `npm test`
 * without every developer or agent rediscovering the oracle dependency.
 */
export function oraclePython(variable: string): string {
  const explicit = process.env[variable];
  if (explicit) return explicit;
  for (const candidate of [join(".venv", "bin", "python"), join(".venv", "Scripts", "python.exe")]) {
    const path = join(process.cwd(), candidate);
    if (existsSync(path)) return path;
  }
  return "python3";
}

/**
 * Whether oracles are strict: in CI (unless CTY_STRICT_ORACLES=0) or when
 * CTY_STRICT_ORACLES=1. A strict run fails when an oracle is missing,
 * because a skipped oracle test passes silently.
 */
export function strictOracles(): boolean {
  return process.env.CTY_STRICT_ORACLES === "1" || (!!process.env.CI && process.env.CTY_STRICT_ORACLES !== "0");
}

/** Whether `python` carries lxml (IRmark's C14N and Schematron). Throws when strict and it doesn't. */
export function lxmlAvailable(python: string): boolean {
  try {
    execFileSync(python, ["-c", "import lxml"], { stdio: "ignore" });
    return true;
  } catch {
    if (strictOracles()) {
      throw new Error(`The oracle Python (${python}) has no lxml, and oracles are strict here: a skipped oracle would pass silently. Run npm run setup:oracles.`);
    }
    return false;
  }
}
