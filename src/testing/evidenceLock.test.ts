import { execFile, execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import lock from "../../.github/evidence-lock.json";

/**
 * The evidence lock (.github/evidence-lock.mjs) holds a pull request that
 * changes what CTY is judged by. It is only as good as its list, so the list
 * must name files that exist and everything the locked tests lean on.
 */
const ROOT = resolve(import.meta.dirname, "../..");

interface Changed { filename: string; status: string; previous_filename?: string }

function locked(...files: Changed[]): string[] {
  const out = execFileSync(process.execPath, [join(ROOT, ".github/evidence-lock.mjs"), "--explain"], {
    input: JSON.stringify(files), encoding: "utf8",
  });
  return (JSON.parse(out) as { path: string }[]).map((h) => h.path);
}

/** Runs the lock as the workflow does, against a stand-in for GitHub holding one pull request. */
async function run(action: string, changed: Changed[], labels: string[], { listed = changed.length, retargeted = false } = {}) {
  const held = new Set(labels);
  const server = createServer((request, response) => {
    const path = request.url!.split("?")[0]!;
    if (request.method === "DELETE") held.delete(decodeURIComponent(path.split("/").at(-1)!));
    const body = path.endsWith("/files") ? changed
      : path.endsWith("/labels") ? [...held].map((name) => ({ name }))
      : { changed_files: listed };
    response.end(JSON.stringify(body));
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const env = {
    PATH: process.env.PATH, GITHUB_API_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    GITHUB_REPOSITORY: "tow/cty", GH_TOKEN: "none", PR: "1", ACTION: action, RETARGETED: String(retargeted),
  };
  const passed = await new Promise<boolean>((done) => {
    execFile(process.execPath, [join(ROOT, ".github/evidence-lock.mjs")], { env }, (error) => done(!error));
  });
  server.close();
  return { passed, labels: [...held] };
}

const paths = lock.groups.flatMap((g) => g.paths);
const lockedCode = readdirSync(join(ROOT, "src"), { recursive: true, encoding: "utf8" })
  .map((f) => join("src", f).replaceAll("\\", "/"))
  .filter((f) => f.endsWith(".ts") && paths.includes(f));

describe("the evidence lock", () => {
  it("names only files and folders that exist", () => {
    const missing = paths.filter((p) => !p.endsWith("*") && !existsSync(join(ROOT, p)));
    expect(missing).toEqual([]);
  });

  it("covers every test helper, script and data file the locked tests use", () => {
    expect(lockedCode.length).toBeGreaterThan(5);
    const loose: string[] = [];
    for (const file of lockedCode) {
      const text = readFileSync(join(ROOT, file), "utf8");
      const used = [
        ...[...text.matchAll(/["'](\.{1,2}\/[^"'\s]+)["']/g)].map((m) => relative(ROOT, resolve(ROOT, dirname(file), m[1]!))),
        ...[...text.matchAll(/["']((?:scripts|vendor)\/[^"'\s]+)["']/g)].map((m) => m[1]!),
      ].map((f) => f.replaceAll("\\", "/"));
      // The code under test stays free to change. The evidence beside it doesn't.
      for (const path of used) {
        if (!/^(src\/testing|scripts|vendor)\//.test(path) || !existsSync(join(ROOT, path))) continue;
        const covered = paths.some((p) => (p.endsWith("/") ? `${path}/`.startsWith(p) : p === path));
        if (!covered) loose.push(`${file} uses ${path}`);
      }
    }
    expect(loose).toEqual([]);
  });

  it("holds a change to the evidence, and leaves the code it judges free", () => {
    expect(locked(
      { filename: "src/engine/compute.ts", status: "modified" },
      { filename: "src/ui/main.test.ts", status: "removed" },
      { filename: "src/engine/hmrcExamples.test.ts", status: "modified" },
      { filename: "vendor/hmrc/new.xsd", status: "added" },
    )).toEqual(["src/engine/hmrcExamples.test.ts", "vendor/hmrc/new.xsd"]);
  });

  it("lets a saved return be added, never changed, moved or removed", () => {
    const save = "src/model/saves/0.9.0.json";
    expect(locked({ filename: "src/model/saves/9.9.9.json", status: "added" })).toEqual([]);
    expect(locked({ filename: save, status: "modified" })).toEqual([save]);
    expect(locked({ filename: save, status: "removed" })).toEqual([save]);
    expect(locked({ filename: "src/model/saves/old.json", status: "renamed", previous_filename: save })).toEqual([save]);
  });

  it("holds a change to itself, and a new file that could take tests out of the run", () => {
    const own = [".github/evidence-lock.json", ".github/workflows/new.yml", "vitest.config.ts", "src/testing/evidenceLock.test.ts"];
    expect(locked(...own.map((filename) => ({ filename, status: "added" })))).toEqual(own);
  });

  const figures = [{ filename: "src/engine/statutoryFigures.json", status: "modified" }];
  const approved = [lock.label, "bug"];

  it("passes a pull request that changes no locked evidence", async () => {
    expect((await run("opened", [{ filename: "src/engine/compute.ts", status: "modified" }], [])).passed).toBe(true);
  });

  it("holds locked evidence until it is labelled, whatever else is edited meanwhile", async () => {
    expect((await run("opened", figures, [])).passed).toBe(false);
    expect((await run("labeled", figures, ["bug"])).passed).toBe(false);
    expect(await run("labeled", figures, approved)).toEqual({ passed: true, labels: approved });
    expect(await run("edited", figures, approved)).toEqual({ passed: true, labels: approved });
  });

  it.each(["synchronize", "reopened", "edited"])("takes the approval off when the change itself may differ (%s)", async (action) => {
    expect(await run(action, figures, approved, { retargeted: action === "edited" })).toEqual({ passed: false, labels: ["bug"] });
  });

  it("fails when GitHub lists fewer files than the pull request changes", async () => {
    expect((await run("labeled", [], approved, { listed: 3001 })).passed).toBe(false);
  });
});
