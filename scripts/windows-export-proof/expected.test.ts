// @vitest-environment happy-dom
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

/** What a complete export of return.cty holds, for prove.py to compare byte for byte. */
it.runIf(process.env.PROOF_EXPECTED)("writes the files a complete export holds", async () => {
  const out = process.env.PROOF_EXPECTED!;
  document.body.innerHTML = '<div id="app"></div>';
  localStorage.setItem("cty-notice-accepted", "1");
  await import("../../src/ui/main.ts");
  const api = (globalThis as unknown as { __ctyTest: {
    load: (t: string) => boolean; showStep: (i: number) => void; setSaveFolder: (d: string) => void; written: () => Record<string, string>;
  } }).__ctyTest;
  expect(api.load(readFileSync(join(import.meta.dirname, "return.cty"), "utf8"))).toBe(true);
  api.setSaveFolder("X");
  api.showStep(5);
  const button = () => [...document.querySelectorAll("button")].find((b) => b.textContent === "Export…");
  button()!.click();
  await expect.poll(() => document.querySelector(".exported")?.textContent, { timeout: 20000 }).toContain("Exported to");
  const written = Object.entries(api.written());
  mkdirSync(out, { recursive: true });
  for (const [path, text] of written) writeFileSync(join(out, path.split("/").at(-1)!), text);
  expect(written.map(([path]) => path.split("/").at(-1)).sort()).toEqual(["accounts.html", "computations.html", "ct600.html", "return.cty"]);
}, 60000);
