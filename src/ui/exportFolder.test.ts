// @vitest-environment happy-dom
import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import capability from "../../src-tauri/capabilities/default.json";
import { supportedReturnInput } from "../testing/return.ts";

/**
 * Export's own code, run against a stand-in for Tauri: what CTY asks of the
 * folder picker and the disk. Tauri's permission check is not run here. It
 * lets the page into the folder picked, and beneath it only if asked to.
 */
const picker = vi.hoisted(() => ({ ask: vi.fn(), open: vi.fn() }));
const disk = vi.hoisted(() => ({ exists: vi.fn(), mkdir: vi.fn(), writeTextFile: vi.fn(), remove: vi.fn(), readTextFile: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: () => Promise.resolve(null) }));
vi.mock("@tauri-apps/api/path", () => ({ documentDir: () => Promise.resolve("C:\\Users\\owner\\Documents") }));
vi.mock("@tauri-apps/plugin-dialog", () => picker);
vi.mock("@tauri-apps/plugin-fs", () => disk);

const PICKED = "D:\\CTY";
/** What stands on the stand-in disk. */
let folders: Set<string>;

beforeAll(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  localStorage.setItem("cty-notice-accepted", "1");
  await import("./main.ts");
  const api = (globalThis as unknown as { __ctyTest: { load: (t: string) => boolean; showStep: (i: number) => void } }).__ctyTest;
  const input = supportedReturnInput();
  input.balanceSheet.otherCreditorsWithinOneYear = 9_900_00;
  api.load(JSON.stringify({ input }));
  api.showStep(5);
}, 30000);

beforeEach(() => {
  folders = new Set([PICKED]);
  vi.resetAllMocks();
  picker.open.mockResolvedValue(PICKED);
  disk.exists.mockImplementation((path: string) => Promise.resolve(folders.has(path)));
  disk.mkdir.mockImplementation((path: string) => { folders.add(path); return Promise.resolve(); });
  disk.writeTextFile.mockResolvedValue(undefined);
  disk.remove.mockImplementation((path: string) => { folders.delete(path); return Promise.resolve(); });
});

/** Presses Export as the built app runs it, and gives what the owner is then told. */
async function exportReturn(): Promise<{ failed: string | undefined }> {
  vi.stubEnv("MODE", "production");
  try {
    [...document.querySelectorAll("button")].find((b) => b.textContent === "Export…")!.click();
    await vi.waitFor(() => expect(document.querySelector(".exported")).not.toBeNull(), { timeout: 20000 });
    const failed = document.querySelector(".exported .rejected")?.textContent ?? undefined;
    [...document.querySelectorAll<HTMLButtonElement>(".exported button")].at(-1)!.click();
    return { failed };
  } finally {
    vi.unstubAllEnvs();
  }
}

it("asks for what is beneath the folder picked, where its new folder's files go", async () => {
  expect((await exportReturn()).failed).toBeUndefined();
  expect(picker.open.mock.calls[0]![0]).toMatchObject({ directory: true, recursive: true });
  const [made] = disk.mkdir.mock.calls[0]!;
  expect(made.startsWith(`${PICKED}/`)).toBe(true);
  expect(disk.writeTextFile.mock.calls.map(([path]) => path.replace(`${made}/`, "")).sort())
    .toEqual(["accounts.html", "computations.html", "ct600.html", "return.cty"]);
  expect(disk.remove).not.toHaveBeenCalled();
});

it("takes its own folder away when a file can't be written, and says why", async () => {
  disk.writeTextFile.mockResolvedValueOnce(undefined).mockRejectedValueOnce("the disk is full");
  expect((await exportReturn()).failed).toContain("the disk is full");
  expect(disk.remove.mock.calls).toEqual([[disk.mkdir.mock.calls[0]![0], { recursive: true }]]);
  expect([...folders]).toEqual([PICKED]);
});

it("gives the first error when the folder can't be taken away either", async () => {
  disk.writeTextFile.mockRejectedValueOnce("the disk is full");
  disk.remove.mockRejectedValueOnce("in use");
  const { failed } = await exportReturn();
  expect(failed).toContain("the disk is full");
  expect(failed).not.toContain("in use");
});

it("never takes away a folder it didn't make", async () => {
  // One of the same name turns up between CTY looking and making its own. Asked
  // to make missing parents too, the disk would pass it off as CTY's.
  disk.mkdir.mockImplementation((_path: string, options?: { recursive?: boolean }) =>
    options?.recursive ? Promise.resolve() : Promise.reject("already exists"));
  disk.writeTextFile.mockRejectedValue("refused");
  expect((await exportReturn()).failed).toContain("already exists");
  expect(disk.writeTextFile).not.toHaveBeenCalled();
  expect(disk.remove).not.toHaveBeenCalled();
});

it("gives the page no standing access to any folder, now that it may remove one", () => {
  // Tauri adds what the owner picks to these; a permission with paths of its own would be more.
  expect(capability.permissions.filter((p) => typeof p !== "string")).toEqual([]);
  expect(capability.permissions.filter((p) => String(p).startsWith("fs:")).sort()).toEqual([
    "fs:allow-exists", "fs:allow-mkdir", "fs:allow-read-text-file", "fs:allow-remove", "fs:allow-write-text-file",
  ]);
});
