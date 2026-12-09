// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { UPDATES_COPY, UPDATES_PAGE } from "./updates.ts";

/** The updates list (D39): a way to CTY's website, never an email field in CTY. */

interface TestApi {
  view: (name: "help" | "about" | "notice") => HTMLElement;
  setTipUrl: (url: string | null) => void;
  updates: () => HTMLElement;
}

let api: TestApi;

beforeAll(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  localStorage.setItem("cty-notice-accepted", "1");
  await import("./main.ts");
  api = (globalThis as { __ctyTest?: TestApi }).__ctyTest!;
});

describe("the way to the updates list", () => {
  it("shows on the About whether or not the build has a tip page, and not on the help or the notice", () => {
    for (const tip of [null, "https://example.com/tip"]) {
      api.setTipUrl(tip);
      expect(api.view("about").textContent).toContain(UPDATES_COPY.button);
    }
    api.setTipUrl(null);
    expect(api.view("help").textContent).not.toContain(UPDATES_COPY.button);
    expect(api.view("notice").textContent).not.toContain(UPDATES_COPY.button);
  });

  it("is one button to the website, with no field for an email address", () => {
    const card = api.updates();
    expect(card.querySelector("input, textarea, form")).toBeNull();
    expect(card.querySelectorAll("button").length).toBe(1);
    expect(card.querySelector("button")!.textContent).toBe(UPDATES_COPY.button);
  });

  it("names the page the Rust core opens, with nothing about the install in it", () => {
    const core = readFileSync("src-tauri/src/lib.rs", "utf8");
    expect(core).toContain(`const UPDATES_URL: &str = "${UPDATES_PAGE}";`);
    expect(new URL(UPDATES_PAGE).search).toBe("");
    expect(new URL(UPDATES_PAGE).origin).toBe("https://www.datamediate.com");
  });
});
