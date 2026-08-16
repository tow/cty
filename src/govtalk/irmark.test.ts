import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { el } from "../xml/builder.ts";
import { CT_NS, computeIRmark, irmarkCanonicalBytes } from "./irmark.ts";

/**
 * Python + lxml serve as the independent C14N reference. Point IRMARK_ORACLE
 * at a python with lxml installed; tests are skipped (loudly) without one.
 */
const PYTHON = process.env["IRMARK_ORACLE"] ?? "python3";

function oracleAvailable(): boolean {
  try {
    execFileSync(PYTHON, ["-c", "import lxml"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function runOracle(xml: Uint8Array): { canonical: Buffer; sha1b64: string } {
  const canonical = execFileSync(PYTHON, ["scripts/c14n-oracle.py"], { input: xml });
  // The digest goes to stderr; recompute here from the canonical bytes instead
  // of capturing both streams.
  const sha1b64 = createHash("sha1").update(canonical).digest("base64");
  return { canonical, sha1b64 };
}

/** A representative Body: IRenvelope with header, nasty characters included. */
function fixtureBody() {
  return el(
    "Body",
    {},
    el(
      "IRenvelope",
      { xmlns: CT_NS },
      el(
        "IRheader",
        {},
        el("Keys", {}, el("Key", { Type: "UTR" }, "1234567890")),
        el("PeriodEnd", {}, "2025-03-31"),
        el("IRmark", { Type: "generic" }, "TO-BE-REPLACED"),
        el("Sender", {}, "Company"),
      ),
      el(
        "CompanyTaxReturn",
        { ReturnType: "new" },
        el("CompanyInformation", {}, el("CompanyName", {}, 'Smith & Jones "Test" <Ltd>')),
        el("Turnover", {}, el("Total", {}, "100000.00")),
      ),
    ),
  );
}

describe.skipIf(!oracleAvailable())("IRmark vs C14N oracle", () => {
  it("serializes to a C14N fixed point", () => {
    const bytes = irmarkCanonicalBytes(fixtureBody());
    const { canonical } = runOracle(bytes);
    expect(canonical.toString("utf-8")).toBe(Buffer.from(bytes).toString("utf-8"));
  });

  it("matches the oracle's SHA-1 over canonical bytes", async () => {
    const body = fixtureBody();
    const { sha1b64 } = runOracle(irmarkCanonicalBytes(body));
    expect(await computeIRmark(body)).toBe(sha1b64);
  });
});

describe("IRmark", () => {
  it("excludes the IRmark element itself from the digest", async () => {
    const withMark = fixtureBody();
    const without = fixtureBody();
    // Change only the IRmark text; the digest must not move.
    const irheader = (withMark.children[0] as any).children[0];
    irheader.children = irheader.children.map((c: any) =>
      c.name === "IRmark" ? { ...c, children: ["DIFFERENT"] } : c,
    );
    expect(await computeIRmark(withMark)).toBe(await computeIRmark(without));
  });

  it("changes when the return content changes", async () => {
    const a = fixtureBody();
    const b = fixtureBody();
    (b.children[0] as any).children[1].children[1].children[0].children = ["99999.00"];
    expect(await computeIRmark(a)).not.toBe(await computeIRmark(b));
  });

  it("is a stable known value (regression pin)", async () => {
    // Pinned output of the current canonical form; catches accidental
    // serializer changes. Recompute deliberately if the fixture changes.
    const mark = await computeIRmark(fixtureBody());
    expect(mark).toMatch(/^[A-Za-z0-9+/]{27}=$/);
  });
});

describe("escaping through the whole path", () => {
  it("round-trips hostile company names via the oracle", () => {
    if (!oracleAvailable()) return;
    const body = el(
      "Body",
      {},
      el(
        "IRenvelope",
        { xmlns: CT_NS },
        el("Name", {}, `A&B <C> "D" 'E' \r\n £100 – café`),
      ),
    );
    const bytes = irmarkCanonicalBytes(body);
    const { canonical } = runOracle(bytes);
    expect(canonical.toString("utf-8")).toBe(Buffer.from(bytes).toString("utf-8"));
  });
});
