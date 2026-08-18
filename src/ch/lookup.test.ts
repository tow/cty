import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { compareWithInput, evaluateChPage, parseCompanyPage } from "./lookup.ts";

const page = readFileSync(new URL("./fixtures/google-uk.html", import.meta.url), "utf8");

describe("parseCompanyPage", () => {
  it("reads name, status and accounts dates from a real page", () => {
    const p = parseCompanyPage(page)!;
    expect(p.name).toBe("GOOGLE UK LIMITED");
    expect(p.status).toBe("Active");
    expect(p.incorporated).toBe("2000-04-20");
    expect(p.nextAccountsMadeUpTo).toBe("2025-12-31");
    expect(p.nextAccountsDueBy).toBe("2026-09-30");
    expect(p.lastAccountsMadeUpTo).toBe("2024-12-31");
  });

  it("returns null for pages that are not a company profile", () => {
    expect(parseCompanyPage("<html><body>Page not found</body></html>")).toBeNull();
  });
});

describe("compareWithInput", () => {
  it("accepts a matching name regardless of case and LTD/LIMITED", () => {
    const notes = compareWithInput(
      { name: "GOOGLE UK LIMITED" },
      { name: "Google UK Ltd", periodEnd: "2025-12-31" },
    );
    expect(notes[0]).toMatchObject({ level: "ok" });
  });

  it("warns on a name mismatch", () => {
    const notes = compareWithInput(
      { name: "GOOGLE UK LIMITED" },
      { name: "Broken Rule Test Ltd", periodEnd: "2025-12-31" },
    );
    expect(notes[0]?.level).toBe("warning");
    expect(notes[0]?.message).toContain("GOOGLE UK LIMITED");
  });

  it("confirms a period end that matches the next accounts date", () => {
    const notes = compareWithInput(
      { name: "X LTD", nextAccountsMadeUpTo: "2025-03-31" },
      { name: "X Ltd", periodEnd: "2025-03-31" },
    );
    expect(notes.some((n) => n.level === "ok" && n.message.includes("period end matches"))).toBe(true);
  });

  it("flags a differing period end but explains HMRC is authoritative", () => {
    const notes = compareWithInput(
      { name: "X LTD", nextAccountsMadeUpTo: "2025-03-31" },
      { name: "X Ltd", periodEnd: "2025-06-30" },
    );
    const warn = notes.find((n) => n.message.includes("Companies House expects"));
    expect(warn?.level).toBe("warning");
    expect(warn?.message).toContain("Test in Live");
  });

  it("warns when the company is not Active", () => {
    const notes = compareWithInput(
      { name: "X LTD", status: "Dissolved" },
      { name: "X Ltd", periodEnd: "2025-03-31" },
    );
    expect(notes.some((n) => n.level === "warning" && n.message.includes("Dissolved"))).toBe(true);
  });
});

describe("evaluateChPage", () => {
  it("treats 404 as company-not-found", () => {
    const { profile, notes } = evaluateChPage(404, "", { name: "X", periodEnd: "" });
    expect(profile).toBeNull();
    expect(notes[0]).toMatchObject({ level: "error" });
  });

  it("degrades gracefully on unparseable pages", () => {
    const { notes } = evaluateChPage(200, "<html>maintenance</html>", { name: "X", periodEnd: "" });
    expect(notes[0]?.level).toBe("warning");
    expect(notes[0]?.message).toContain("advisory");
  });

  it("produces the full comparison on a real page", () => {
    const { profile, notes } = evaluateChPage(200, page, {
      name: "Google UK Ltd",
      periodEnd: "2025-12-31",
    });
    expect(profile?.name).toBe("GOOGLE UK LIMITED");
    expect(notes.filter((n) => n.level === "ok").length).toBeGreaterThanOrEqual(3);
  });
});
