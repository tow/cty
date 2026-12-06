import { describe, expect, it } from "vitest";
import { buildEvent, newEventId, osName, parseStack, scrubText, withoutKnown } from "./errorReport.ts";

describe("the error report (D22)", () => {
  it("scrubs every number, quoted text and address from the message", () => {
    expect(scrubText(`Turnover 12345.67 for "Acme Ltd" (UTR 1234567890) owner jane@acme.co.uk 'Jane Doe'`))
      .toBe("Turnover # for '…' … # owner … '…'");
    // A path or link, an unquoted name, a company number with letters, a user ID: all go.
    expect(scrubText("could not write /Users/jane/Documents/Acme Ltd — CT600 (draft)/ct600.html"))
      .toBe("could not write … … … # …");
    expect(scrubText("failed to open C:\\Users\\Jane\\Documents\\x for Jane Smith"))
      .toBe("failed to open … for … …");
    expect(scrubText("error sending request for url https://transaction-engine.tax.service.gov.uk/submission?x"))
      .toBe("error sending request for url …");
    expect(scrubText("company SC123456 user 123456789012 rejected by HMRC")).toBe("company # user # rejected by HMRC");
    expect(scrubText("Cannot read properties of undefined")).toBe("Cannot read properties of undefined");
    expect(scrubText("x".repeat(500))).toHaveLength(300);
  });

  it("keeps only code locations from Chrome and Safari stacks, oldest call first", () => {
    const chrome = "TypeError: boom\n    at renderReview (tauri://localhost/assets/index-ab12.js:10:5)\n    at render (tauri://localhost/assets/index-ab12.js:20:7)";
    expect(parseStack(chrome)).toEqual([
      { function: "render", filename: "index-ab12.js", lineno: 20, colno: 7 },
      { function: "renderReview", filename: "index-ab12.js", lineno: 10, colno: 5 },
    ]);
    const safari = "renderReview@tauri://localhost/assets/index-ab12.js?x=1:10:5\n@tauri://localhost/assets/index-ab12.js:1:1";
    expect(parseStack(safari)).toEqual([
      { function: "?", filename: "index-ab12.js", lineno: 1, colno: 1 },
      { function: "renderReview", filename: "index-ab12.js", lineno: 10, colno: 5 },
    ]);
    expect(parseStack("C:\\Users\\Jane\\x.js:1:1")).toEqual([]);
  });

  it("builds an event with the scrubbed error, the version, the system and the screen, and nothing else", () => {
    const error = new TypeError("Cannot read 'turnover' of 42");
    const event = buildEvent(error, { version: "0.5.4", os: "macOS", screen: "Review & file" }, "0".repeat(32), new Date(1_700_000_000_000));
    expect(Object.keys(event).sort()).toEqual(["environment", "event_id", "exception", "level", "platform", "release", "tags", "timestamp"]);
    expect(event.release).toBe("cty@0.5.4");
    expect(event.tags).toEqual({ os: "macOS", screen: "Review & file" });
    const value = (event.exception as { values: { type: string; value: string }[] }).values[0]!;
    expect(value).toMatchObject({ type: "TypeError", value: "Cannot read '…' of #" });
    expect(buildEvent("plain text 9", { version: "1", os: "x", screen: "y" }, "a".repeat(32)).exception)
      .toMatchObject({ values: [{ type: "Error", value: "plain text #" }] });
  });

  it("drops the message when it names anything from the return or the sign-in", () => {
    const event = buildEvent(new Error("submission for meadowlark rejected"), { version: "1", os: "x", screen: "y" }, "a".repeat(32));
    const known = ["Meadowlark Consulting Ltd", "12345678", "1234567890", "Jane Smith", "hunter2pass", "secretword"];
    const kept = withoutKnown(event, known);
    expect(JSON.stringify(kept)).not.toMatch(/meadowlark/i);
    expect((kept.exception as { values: { value: string }[] }).values[0]!.value).toBe("(removed)");
    expect(kept.tags).toEqual(event.tags);
    // Lower-case words a password could be are caught the same way.
    const pass = buildEvent(new Error("bad secretword here"), { version: "1", os: "x", screen: "y" }, "a".repeat(32));
    expect(JSON.stringify(withoutKnown(pass, known))).not.toContain("secretword");
    // A message naming none of them is untouched; common words in a name do not count.
    const plain = buildEvent(new Error("the documents could not be built"), { version: "1", os: "x", screen: "y" }, "a".repeat(32));
    expect(withoutKnown(plain, ["The Consulting Company Ltd"])).toEqual(plain);
  });

  it("makes Sentry-shaped ids and names the system without the user agent", () => {
    expect(newEventId()).toMatch(/^[0-9a-f]{32}$/);
    expect(osName("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)")).toBe("macOS");
    expect(osName("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe("Windows");
    expect(osName("Mozilla/5.0 (X11; Linux x86_64)")).toBe("other");
  });
});
