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
