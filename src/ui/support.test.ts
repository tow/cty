// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import { SUPPORT_COPY, askAfterFiling } from "./support.ts";

/** The donation ask (D17): after a real accepted filing and on the About, nowhere else. */

const accepted = { outcome: { state: "accepted" } };
const rejected = { outcome: { state: "rejected" } };

describe("when CTY asks for support after filing", () => {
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
  setDonationUrl: (url: string | null) => void;
  support: (where: "about" | "afterFiling") => HTMLElement | null;
}

let api: TestApi;

beforeAll(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  localStorage.setItem("cty-notice-accepted", "1");
  await import("./main.ts");
  api = (globalThis as { __ctyTest?: TestApi }).__ctyTest!;
});

describe("the ask on screen", () => {
  it("is absent from a build with no donation page", () => {
    api.setDonationUrl(null);
    expect(api.support("afterFiling")).toBeNull();
    expect(api.view("about").textContent).not.toContain(SUPPORT_COPY.heading);
  });

  it("shows on the About, and never on the help or the first-run notice", () => {
    api.setDonationUrl("https://example.com/give");
    expect(api.view("about").textContent).toContain(SUPPORT_COPY.button);
    expect(api.view("help").textContent).not.toContain(SUPPORT_COPY.button);
    expect(api.view("notice").textContent).not.toContain(SUPPORT_COPY.button);
    api.setDonationUrl(null);
  });

  it("asks for £20 and says giving changes nothing", () => {
    api.setDonationUrl("https://example.com/give");
    const text = api.support("afterFiling")!.textContent!;
    expect(text).toContain("£20");
    expect(text).toContain("changes nothing in CTY");
    api.setDonationUrl(null);
  });
});
