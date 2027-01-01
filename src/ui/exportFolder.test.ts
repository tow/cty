// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import capability from "../../src-tauri/capabilities/default.json";
import type { ReturnInput } from "../model/types.ts";
import { supportedReturnInput } from "../testing/return.ts";

/**
 * Export's own code, run against a stand-in for Tauri: what CTY asks of the
 * folder picker and the disk. Tauri's permission check is not run here. It
 * lets the page into the folder picked, and beneath it only if asked to.
 */
const picker = vi.hoisted(() => ({ ask: vi.fn(), message: vi.fn(), open: vi.fn() }));
const disk = vi.hoisted(() => ({ exists: vi.fn(), mkdir: vi.fn(), writeTextFile: vi.fn(), remove: vi.fn(), readTextFile: vi.fn() }));
const core = vi.hoisted(() => ({ invoke: vi.fn((_command: string, _args?: unknown): Promise<unknown> => Promise.resolve(null)) }));
vi.mock("@tauri-apps/api/core", () => core);
vi.mock("@tauri-apps/api/path", () => ({ documentDir: () => Promise.resolve("C:\\Users\\owner\\Documents") }));
vi.mock("@tauri-apps/plugin-dialog", () => picker);
vi.mock("@tauri-apps/plugin-fs", () => disk);

const PICKED = "D:\\CTY";
/** What stands on the stand-in disk. */
let folders: Set<string>;

beforeAll(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  localStorage.setItem("cty-notice-accepted", "1");
  localStorage.setItem("cty-error-reports", "on");
  await import("./main.ts");
}, 30000);

type Api = { load: (t: string) => boolean; showStep: (i: number) => void; setErrorReports: (on: boolean) => void; reportError: (e: unknown) => void };
const api = () => (globalThis as unknown as { __ctyTest: Api }).__ctyTest;

/** Opens a complete return, a draft unless filed, at Review & file. */
function openReturn(name?: string, filed = false, exportedTo?: string): ReturnInput {
  const input = supportedReturnInput();
  input.balanceSheet.otherCreditorsWithinOneYear = 9_900_00;
  if (name !== undefined) input.company.name = name;
  if (filed) input.hmrcFiling = { filedOn: "2026-02-01", source: "owner", ...(exportedTo ? { exportedTo } : {}) };
  api().load(JSON.stringify({ input }));
  api().showStep(5);
  return input;
}

beforeEach(() => {
  openReturn();
  folders = new Set([PICKED]);
  vi.resetAllMocks();
  picker.open.mockResolvedValue(PICKED);
  disk.exists.mockImplementation((path: string) => Promise.resolve(folders.has(path)));
  disk.mkdir.mockImplementation((path: string) => { folders.add(path); return Promise.resolve(); });
  disk.writeTextFile.mockResolvedValue(undefined);
  disk.remove.mockImplementation((path: string) => { folders.delete(path); return Promise.resolve(); });
});

const press = (within: string, text: string) =>
  [...document.querySelectorAll<HTMLButtonElement>(`${within} button`)].find((b) => b.textContent === text)!.click();
/** What the card says of the last export: where it went, the error, and its buttons. */
const card = () => ({
  went: [...document.querySelectorAll(".exported p")].map((p) => p.textContent!).find((t) => t.startsWith("Exported to")),
  failed: document.querySelector(".exported .rejected")?.textContent ?? undefined,
  buttons: [...document.querySelectorAll(".exported button")].map((b) => b.textContent),
});

/** Does what draws the card again as the built app runs it, and waits until it is drawn. */
async function redrawn(act: () => void): Promise<ReturnType<typeof card>> {
  vi.stubEnv("MODE", "production");
  try {
    const before = document.querySelector(".exported");
    act();
    await vi.waitFor(() => expect(document.querySelector(".exported")).not.toBe(before), { timeout: 20000 });
    return card();
  } finally {
    vi.unstubAllEnvs();
  }
}
/** Presses Export, and gives what the owner is then told. */
const exportReturn = () => redrawn(() => press("#app", "Export…"));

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

const PERIOD = "CT600, period to 31 March 2025";

it.each([
  [".Net Proof Ltd", "Net Proof Ltd"],
  ["...Dots Ltd", "Dots Ltd"],
  [" . .. Spaced Ltd", "Spaced Ltd"],
  // The slash can't be in a folder's name either, and taking it out puts the full stop first.
  ["/.Slash Ltd", "Slash Ltd"],
  ["...", "Company"],
  [". .", "Company"],
  // Full stops anywhere else stay.
  ["A.B. Smith & Co. Ltd.", "A.B. Smith & Co. Ltd."],
])("names the folder for %j without a full stop in front, which hides it and Tauri refuses", async (name, named) => {
  openReturn(name);
  const { went, failed } = await exportReturn();
  expect(failed).toBeUndefined();
  expect(disk.mkdir.mock.calls).toEqual([[`${PICKED}/${named} — ${PERIOD} (draft)`]]);
  expect(went).toContain(`${PICKED}/${named} — ${PERIOD} (draft)`);
});

it("leaves the company's name as typed in everything exported", async () => {
  openReturn(".Net Proof Ltd");
  await exportReturn();
  const written = Object.fromEntries(disk.writeTextFile.mock.calls.map(([path, text]) => [path.split("/").at(-1), text]));
  expect(JSON.parse(written["return.cty"]).input.company.name).toBe(".Net Proof Ltd");
  for (const file of ["ct600.html", "accounts.html", "computations.html"]) expect(written[file], file).toContain(".Net Proof Ltd");
});

it("shows a failed export alone, with nothing of the export before it", async () => {
  const first = await exportReturn();
  expect(first.went).toBeDefined();
  expect(first.buttons).toEqual(["Show the folder", "Done"]);

  disk.mkdir.mockRejectedValueOnce("access is denied");
  const second = await exportReturn();
  expect(second.failed).toContain("access is denied");
  expect(second.went).toBeUndefined();
  expect(second.buttons).toEqual(["Done"]);

  const third = await exportReturn();
  expect(third.failed).toBeUndefined();
  expect(third.went).toContain("(2)");
  expect(third.buttons).toEqual(["Show the folder", "Done"]);
});

it("still says where the export went when the owner cancels the next one", async () => {
  const first = await exportReturn();
  picker.open.mockResolvedValueOnce(null);
  expect(await exportReturn()).toEqual(first);
});

it.each([["still to file", false], ["filed", true]])("makes nothing and says nothing when another return, %s, is opened before the folder is picked", async (_, filed) => {
  openReturn("Alder Ltd");
  let pick!: (folder: string) => void;
  picker.open.mockReturnValueOnce(new Promise((resolve) => { pick = resolve; }));
  vi.stubEnv("MODE", "production");
  try {
    press("#app", "Export…");
    await vi.waitFor(() => expect(picker.open).toHaveBeenCalled(), { timeout: 20000 });
    openReturn("Birch Ltd", filed);
    pick(PICKED);
    await new Promise((resolve) => setTimeout(resolve, 50)); // longer than an export takes
  } finally {
    vi.unstubAllEnvs();
  }
  expect([disk.mkdir, disk.writeTextFile].flatMap((asked) => asked.mock.calls)).toEqual([]);
  expect(document.querySelector(".exported, .saved-to")).toBeNull();
  // Its own export, asked for after that, is made as ever.
  expect((await exportReturn()).went).toContain("Birch Ltd");
  expect(disk.writeTextFile.mock.calls.every(([path]) => path.includes("Birch Ltd"))).toBe(true);
});

it("still says where the export went when its folder can't be shown", async () => {
  const { went } = await exportReturn();
  core.invoke.mockRejectedValueOnce("no longer there");
  const after = await redrawn(() => press(".exported", "Show the folder"));
  expect(after.failed).toContain("no longer there");
  expect(after.went).toBe(went);
  expect(after.buttons).toEqual(["Show the folder", "Done"]);
});

it("keeps a filed return's record of its last export when the next one fails", async () => {
  openReturn("..Filed Ltd", true);
  await exportReturn();
  const made = `${PICKED}/Filed Ltd — ${PERIOD}`;
  expect(disk.mkdir.mock.calls).toEqual([[made]]);
  disk.mkdir.mockRejectedValueOnce("access is denied");
  const second = await exportReturn();
  expect(second.failed).toContain("access is denied");
  expect(second.went).toBeUndefined();
  expect(document.querySelector(".saved-to p")!.textContent).toContain(made);
});

describe("error reports, of an export or a file that can't be opened", () => {
  const FOLDER = "/media/usb/jane larkspur papers";
  /** The disk's refusal of a folder, in the words Linux gives. */
  const refusal = (path: string) => `failed to create directory at path: ${path} with error: Read-only file system (os error 30)`;
  const refuse = (path: string) => Promise.reject(refusal(path));
  /** What is sent of it: the reason, without the path. */
  const REASON = "failed to create directory at path: … with error: … file system (os error #";
  /** The message of each report sent. */
  const sent = () => core.invoke.mock.calls.filter(([command]) => command === "send_error_report")
    .map(([, args]) => (args as { event: { exception: { values: { value: string }[] } } }).event.exception.values[0]!.value);

  // CTY as just opened, so nothing an earlier test exported is remembered.
  beforeEach(async () => {
    vi.resetModules();
    await import("./main.ts");
    api().setErrorReports(true);
    openReturn();
    picker.open.mockResolvedValue(FOLDER);
  });
  // The window still tells each CTY started here of a promise no one caught.
  afterEach(() => api().setErrorReports(false));

  it("send no word of the folder when one works and the next two fail", async () => {
    expect((await exportReturn()).failed).toBeUndefined();
    disk.mkdir.mockImplementation(refuse);
    expect((await exportReturn()).failed).toContain(FOLDER);
    expect((await exportReturn()).failed).toContain(FOLDER);
    // The two say the same, and one fault is sent once.
    expect(sent()).toEqual([REASON]);
  });

  it.each(["exists", "mkdir", "writeTextFile"] as const)("send no word of the folder when the first export fails at %s", async (at) => {
    disk[at].mockImplementation(refuse);
    expect((await exportReturn()).failed).toContain(FOLDER);
    expect(sent()).toEqual([REASON]);
  });

  it("send no short word of it, which the check would not look for on its own", async () => {
    picker.open.mockResolvedValue("/media/usb/a jo b");
    disk.mkdir.mockImplementation(refuse);
    await exportReturn();
    expect(sent()).toEqual([REASON]);
  });

  it("send no word of a folder inside one exported before", async () => {
    await exportReturn();
    picker.open.mockResolvedValue(`${disk.mkdir.mock.calls[0]![0]}/a jo b`);
    disk.mkdir.mockImplementation(refuse);
    await exportReturn();
    expect(sent()).toEqual([REASON]);
  });

  it("say why Tauri refused a folder on Windows, and not which", async () => {
    // Not the usual Scope Test Ltd: "scope" is in the refusal, and a word of the company's name drops it whole.
    openReturn("Larkspur Ltd");
    picker.open.mockResolvedValue("D:\\jane's jo papers");
    disk.writeTextFile.mockImplementation((path: string) => Promise.reject(
      `forbidden path: ${path}, maybe it is not allowed on the scope for \`allow-write-text-file\` permission in your capability file`));
    await exportReturn();
    expect(sent()).toEqual(["forbidden path: … maybe it is not allowed on the scope for '…' permission in your capability file"]);
  });

  it.each([["worked", false], ["failed", true]])("send nothing when the folder is put another way, whose export %s, after Done and another return", async (_, fails) => {
    if (fails) disk.mkdir.mockRejectedValueOnce("refused");
    await exportReturn();
    await redrawn(() => press(".exported", "Done"));
    openReturn("Another Ltd");
    core.invoke.mockClear();
    picker.open.mockResolvedValue("/srv/elsewhere");
    disk.mkdir.mockRejectedValueOnce(refusal(FOLDER.replaceAll("/", "\\")));
    await exportReturn();
    expect(sent()).toEqual(["(removed)"]);
  });

  it.each([["a draft", false], ["a filed return", true]])("still say what else goes wrong after %s is exported, in words CTY names folders with", async (_, filed) => {
    openReturn("Larkspur Ltd", filed);
    await exportReturn();
    const [made] = disk.mkdir.mock.calls[0]!;
    api().reportError(new Error("the draft for this period is unreadable"));
    api().reportError(new Error(refusal(made)));
    await Promise.resolve();
    expect(sent()).toEqual(["the draft for this period is unreadable", REASON]);
  });

  it("send no word of the folder a filed return was exported to before CTY was started", async () => {
    const exportedTo = `/media/usb/a jo b/Scope Test Ltd — ${PERIOD}`;
    openReturn(undefined, true, exportedTo);
    api().reportError(refusal(exportedTo));
    await Promise.resolve();
    expect(sent()).toEqual([REASON]);
  });

  /** Presses Open on a file that can't be read, and waits until the owner is told. */
  async function openUnreadable(path: string): Promise<void> {
    picker.open.mockResolvedValue(path);
    disk.readTextFile.mockRejectedValue(`failed to open file at path: ${path} with error: Permission denied (os error 13)`);
    press("#app", "Open…");
    await vi.waitFor(() => expect(picker.message).toHaveBeenCalled());
  }
  const UNREADABLE = "failed to open file at path: … with error: … denied (os error #";

  const OLD = `/media/usb/Scope Test Ltd — ${PERIOD}`;
  it.each([
    ["with short words, after an export", "/media/usb/a jo b/smith.cty", async () => { await exportReturn(); }],
    ["with short words, with no export", "/media/usb/a jo b/smith.cty", () => undefined],
    ["with words the check passes over", "/media/usb/a trading group b/smith.cty", () => undefined],
    ["inside a filed return's old one", `${OLD}/a jo b/smith.cty`, () => { openReturn(undefined, true, OLD); }],
  ])("say why a file can't be opened, and no word of its folder: one %s", async (_, path, before) => {
    await before();
    await openUnreadable(path);
    expect(sent()).toEqual([UNREADABLE]);
  });

  it("send no word of an opened file's folder named without the file", async () => {
    await openUnreadable("D:\\a jo b\\smith.cty");
    api().reportError(refusal("D:\\a jo b"));
    await Promise.resolve();
    expect(sent()).toEqual([UNREADABLE, REASON]);
  });

  it.each([
    `D:\\larkspur\\Smith Ltd — ${PERIOD} (draft) (2)\\return.cty`,
    "D:\\larkspur\\smith.json",
  ])("look for the owner's words in %s, not CTY's", async (path) => {
    await openUnreadable(path);
    api().reportError(new Error("the draft return for this period is not JSON"));
    api().reportError(refusal("D:/a larkspur b"));
    await Promise.resolve();
    expect(sent()).toEqual([UNREADABLE, "the draft return for this period is not JSON", "(removed)"]);
  });

  it("still say what went wrong when no folder is in it", async () => {
    disk.mkdir.mockRejectedValueOnce("the disk is full");
    await exportReturn();
    expect(sent()).toEqual(["the disk is full"]);
  });
});
