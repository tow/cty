import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { build } from "vite";

/**
 * A release carries the vendor ID HMRC issued, or it stops. These run the
 * release workflow's own two checks, lifted out of release.yml, on made-up
 * IDs. GitHub gives a secret nobody has set as an empty value.
 */
const ROOT = resolve(import.meta.dirname, "../..");
const workflows = join(ROOT, ".github/workflows");
const release = readFileSync(join(workflows, "release.yml"), "utf8").replaceAll("\r\n", "\n");
const steps = release.slice(release.indexOf("\n  build:\n"), release.indexOf("\n  publish:\n")).split(/\n(?= {6}- )/).slice(1);

const at = (what: string) => {
  const found = steps.flatMap((s, i) => (s.includes(what) ? [i] : []));
  expect(found, what).not.toEqual([]);
  return found;
};
const BEFORE = "- name: A vendor ID to build with";
const AFTER = "- name: The built page code carries that vendor ID";

function run(name: string, id: string, cwd: string) {
  const step = steps[at(name)[0]!]!;
  const script = step.split("run: |\n")[1]!.replace(/^ {10}/gm, "");
  // As GitHub runs `shell: bash`.
  const { status, stdout, stderr } = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", script], {
    cwd, encoding: "utf8", env: { PATH: process.env.PATH, VITE_HMRC_VENDOR_ID: id },
  });
  return { passed: status === 0, said: stdout + stderr };
}

let folder: string;
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), "cty-release-")); });
afterEach(() => rmSync(folder, { recursive: true, force: true }));

/** Page code as vite leaves it, with these lines in it. */
function built(...lines: string[]) {
  mkdirSync(join(folder, "dist/assets"), { recursive: true });
  writeFileSync(join(folder, "dist/assets/index-AbCd1234.js"), ["//#region", ...lines, "const PRODUCT_NAME = \"CTY\";", ""].join("\n"));
}

describe("the vendor ID in a release", () => {
  it("comes from the release environment's secret, in the release workflow alone", () => {
    expect(release).toContain("      VITE_HMRC_VENDOR_ID: ${{ secrets.VITE_HMRC_VENDOR_ID }}\n");
    for (const file of readdirSync(workflows).filter((f) => f !== "release.yml")) {
      expect(readFileSync(join(workflows, file), "utf8"), file).not.toContain("secrets.VITE_HMRC_VENDOR_ID");
    }
  });

  it("is checked before every build and again before anything is uploaded", () => {
    const builds = at("npx tauri build");
    expect(builds).toHaveLength(4);
    expect(at(BEFORE)[0]).toBeLessThan(Math.min(...builds));
    expect(at(AFTER)[0]).toBeGreaterThan(Math.max(...builds));
    expect(at(AFTER)[0]).toBeLessThan(at("actions/upload-artifact")[0]!);
    for (const name of [BEFORE, AFTER]) {
      expect(steps[at(name)[0]!]).toContain("shell: bash");
      expect(steps[at(name)[0]!]).not.toMatch(/\bif:|continue-on-error/);
    }
  });

  it.each(["", "0000", "123", "12345", " 1234", "1234 ", "1234\n", "12a4", "1234\n5678"])("stops before building on %j", (id) => {
    const { passed, said } = run(BEFORE, id, folder);
    expect(passed).toBe(false);
    if (id.trim()) expect(said).not.toContain(id.trim());
  });

  it("builds with four digits, and says nothing of them", () => {
    const { passed, said } = run(BEFORE, "4321", folder);
    expect(passed).toBe(true);
    expect(said).not.toContain("4321");
  });

  it("stops unless the page code carries that same ID and no other", () => {
    const outcome = (...lines: string[]) => { built(...lines); return run(AFTER, "4321", folder); };
    expect(run(AFTER, "4321", folder).passed, "nothing built").toBe(false);
    expect(outcome().passed, "no ID").toBe(false);
    expect(outcome('const VENDOR_ID = "0000";').passed, "the placeholder").toBe(false);
    expect(outcome('const VENDOR_ID = "8765";').passed, "another ID").toBe(false);
    expect(outcome('const VENDOR_ID = "4321";', 'const VENDOR_ID = "0000";').passed, "both").toBe(false);
    const { passed, said } = outcome('const VENDOR_ID = "4321";');
    expect(passed).toBe(true);
    expect(said).not.toContain("4321");
  });

  it("finds the ID in what vite really builds", async () => {
    const before = process.env.VITE_HMRC_VENDOR_ID;
    process.env.VITE_HMRC_VENDOR_ID = "4321";
    try {
      await build({ root: ROOT, mode: "production", logLevel: "error", build: { outDir: join(folder, "dist"), emptyOutDir: true } });
    } finally {
      if (before === undefined) delete process.env.VITE_HMRC_VENDOR_ID;
      else process.env.VITE_HMRC_VENDOR_ID = before;
    }
    expect(run(AFTER, "4321", folder).passed).toBe(true);
    expect(run(AFTER, "8765", folder).passed).toBe(false);
  }, 60000);
});
