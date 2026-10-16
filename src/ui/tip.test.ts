// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import { TIP_COPY, askAfterFiling } from "./tip.ts";

/** The tip ask (D17): after a real accepted filing and on the About, nowhere else. */

const accepted = { outcome: { state: "accepted" } };
const rejected = { outcome: { state: "rejected" } };

describe("when CTY asks for a tip after filing", () => {
  it("asks once every return HMRC was sent has been accepted for real", () => {
    expect(askAfterFiling(false, [accepted], 1)).toBe(true);
    expect(askAfterFiling(false, [accepted, accepted], 2)).toBe(true);
  });

  it("never asks in Test in Live, before filing, or while anything was rejected or unsent", () => {
    expect(askAfterFiling(true, [accepted], 1)).toBe(false);
    expect(askAfterFiling(false, [], 1)).toBe(false);
    expect(askAfterFiling(false, [], 0)).toBe(false);
    expect(askAfterFiling(false, [rejected], 1)).toBe(false);
    expect(askAfterFiling(false, [accepted], 2)).toBe(false);
    expect(askAfterFiling(false, [accepted, rejected], 2)).toBe(false);
  });
});

interface TestApi {
  view: (name: "help" | "about" | "notice") => HTMLElement;
  setTipUrl: (url: string | null) => void;
  tip: (where: "about" | "afterFiling") => HTMLElement | null;
}

let api: TestApi;

beforeAll(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  localStorage.setItem("cty-notice-accepted", "1");
  await import("./main.ts");
  api = (globalThis as { __ctyTest?: TestApi }).__ctyTest!;
});

describe("the ask on screen", () => {
  it("is absent from a build with no tip page", () => {
    api.setTipUrl(null);
    expect(api.tip("afterFiling")).toBeNull();
    expect(api.view("about").textContent).not.toContain(TIP_COPY.heading);
  });

  it("shows on the About, and never on the help or the first-run notice", () => {
    api.setTipUrl("https://example.com/tip");
    expect(api.view("about").textContent).toContain(TIP_COPY.button);
    expect(api.view("help").textContent).not.toContain(TIP_COPY.button);
    expect(api.view("notice").textContent).not.toContain(TIP_COPY.button);
    api.setTipUrl(null);
  });

  it("suggests £20, leaves the amount to the owner, and says a tip changes nothing", () => {
    api.setTipUrl("https://example.com/tip");
    const text = api.tip("afterFiling")!.textContent!;
    expect(text).toContain("£20 is suggested");
    expect(text).toContain("you choose the amount");
    expect(text).toContain("changes nothing in CTY");
    api.setTipUrl(null);
  });
});
