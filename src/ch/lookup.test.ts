import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { identityFromProfile, registerDefaults } from "./lookup.ts";
import {
  compareWithInput,
  directorNote,
  evaluateChPage,
  accountsFiled,
  lastAccountsType,
  officerDisplayName,
  parseCompanyPage,
  parseOfficersPage,
} from "./lookup.ts";

const page = readFileSync(new URL("./fixtures/google-uk.html", import.meta.url), "utf8");

describe("parseCompanyPage", () => {
  it("reads name, status and accounts dates from a real page", () => {
    const p = parseCompanyPage(page)!;
    expect(p.name).toBe("GOOGLE UK LIMITED");
    expect(p.type).toBe("Private limited Company");
    expect(p.status).toBe("Active");
    expect(p.incorporated).toBe("2000-04-20");
    expect(p.nextAccountsMadeUpTo).toBe("2025-12-31");
    expect(p.nextAccountsDueBy).toBe("2026-09-30");
    expect(p.lastAccountsMadeUpTo).toBe("2024-12-31");
  });

  it("returns null for pages that are not a company profile", () => {
    expect(parseCompanyPage("<html><body>Page not found</body></html>")).toBeNull();
  });

  it("reads the separately rendered CIC subtype from Companies House markup", () => {
    const cic = parseCompanyPage(`
      <h1 class="heading-xlarge">EXAMPLE COMMUNITY INTEREST COMPANY</h1>
      <span id="company-status">Active</span>
      <span id="company-type-value">Private company limited by guarantee without share capital</span>
      <span id="company_subtype">Community Interest Company (CIC)</span>
    `)!;
    expect(cic.type).toBe("Private company limited by guarantee without share capital");
    expect(cic.subtype).toBe("Community Interest Company (CIC)");
  });
});

describe("compareWithInput", () => {
  it("says in one line what the register found, and nothing more when everything agrees", () => {
    const notes = compareWithInput(
      {
        name: "LARKSPINDLE DESIGN LTD",
        status: "Active",
        type: "Private limited Company",
        incorporated: "2019-05-02",
        nextAccountsMadeUpTo: "2026-03-31",
      },
      {
        name: "Larkspindle Design Limited",
        periodStart: "2025-04-01",
        periodEnd: "2026-03-31",
        legalForm: "shares",
        companyStatus: "ordinary",
      },
    );
    expect(notes).toEqual([
      { level: "ok", message: "Found at Companies House: LARKSPINDLE DESIGN LTD, an active private company limited by shares." },
    ]);
  });

  it("names a guarantee company and a CIC as an owner would", () => {
    const [guarantee] = compareWithInput(
      { name: "CLUB LTD", status: "Active", type: "Private company limited by guarantee without share capital" },
      { name: "Club Ltd", periodEnd: "2025-03-31" },
    );
    expect(guarantee?.message).toBe("Found at Companies House: CLUB LTD, an active private company limited by guarantee.");
    const [cic] = compareWithInput(
      { name: "GOOD CIC", status: "Active", type: "Private limited Company", subtype: "Community Interest Company (CIC)" },
      { name: "Good CIC", periodEnd: "2025-03-31" },
    );
    expect(cic?.message).toBe("Found at Companies House: GOOD CIC, an active community interest company limited by shares.");
  });

  it("accepts a matching name regardless of case and LTD/LIMITED", () => {
    const notes = compareWithInput(
      { name: "GOOGLE UK LIMITED" },
      { name: "Google UK Ltd", periodEnd: "2025-12-31" },
    );
    expect(notes.every((n) => n.level === "ok")).toBe(true);
  });

  it("warns on a name mismatch", () => {
    const notes = compareWithInput(
      { name: "GOOGLE UK LIMITED" },
      { name: "Broken Rule Test Ltd", periodEnd: "2025-12-31" },
    );
    const warning = notes.find((n) => n.level === "warning");
    expect(warning?.message).toContain("GOOGLE UK LIMITED");
  });

  it("says nothing more when the period end matches the next accounts date", () => {
    const notes = compareWithInput(
      { name: "X LTD", nextAccountsMadeUpTo: "2025-03-31" },
      { name: "X Ltd", periodEnd: "2025-03-31" },
    );
    expect(notes).toHaveLength(1);
  });

  it("flags a differing period end, in long dates, and says HMRC checks it", () => {
    const notes = compareWithInput(
      { name: "X LTD", nextAccountsMadeUpTo: "2025-03-31" },
      { name: "X Ltd", periodEnd: "2025-06-30" },
    );
    const warn = notes.find((n) => n.message.includes("Companies House expects"));
    expect(warn?.level).toBe("warning");
    expect(warn?.message).toContain("31 March 2025");
    expect(warn?.message).toContain("30 June 2025");
    expect(warn?.message).toContain("HMRC checks it against its records");
  });

  it("warns when the period starts before incorporation", () => {
    const notes = compareWithInput(
      { name: "X LTD", incorporated: "2024-06-15" },
      { name: "X Ltd", periodEnd: "2025-06-30", periodStart: "2024-04-01" },
    );
    const warn = notes.find((n) => n.level === "warning" && n.message.includes("only incorporated"));
    expect(warn?.message).toContain("15 June 2024");
  });

  it("warns on brought-forward amounts in the company's first period", () => {
    const notes = compareWithInput(
      { name: "X LTD", incorporated: "2024-06-15" },
      { name: "X Ltd", periodEnd: "2025-06-30", periodStart: "2024-06-15", broughtForward: 5_000_00 },
    );
    expect(notes.some((n) => n.message.includes("first period"))).toBe(true);
    const quiet = compareWithInput(
      { name: "X LTD", incorporated: "2024-06-15" },
      { name: "X Ltd", periodEnd: "2025-06-30", periodStart: "2024-06-15", broughtForward: 0 },
    );
    expect(quiet.some((n) => n.message.includes("first period"))).toBe(false);
  });

  it("warns when the company is not Active", () => {
    const notes = compareWithInput(
      { name: "X LTD", status: "Dissolved" },
      { name: "X Ltd", periodEnd: "2025-03-31" },
    );
    expect(notes.some((n) => n.level === "warning" && n.message.includes("Dissolved"))).toBe(true);
  });

  it("is silent on matching legal forms and warns on a Companies House mismatch", () => {
    const profile = {
      name: "MEMBERS CLUB LIMITED",
      type: "Private company limited by guarantee without share capital",
    };
    const matching = compareWithInput(profile, {
      name: "Members Club Ltd",
      periodEnd: "2025-03-31",
      legalForm: "guarantee",
    });
    expect(matching.filter((note) => note.level !== "ok")).toEqual([]);

    const mismatch = compareWithInput(profile, {
      name: "Members Club Ltd",
      periodEnd: "2025-03-31",
      legalForm: "shares",
    });
    expect(mismatch.some((note) => note.level === "warning" && note.message.includes("set to limited by shares"))).toBe(true);
  });

  it("is silent on a matching CIC status and warns on a status mismatch", () => {
    const profile = {
      name: "EXAMPLE COMMUNITY INTEREST COMPANY",
      type: "Private limited Company",
      subtype: "Community Interest Company (CIC)",
    };
    const matching = compareWithInput(profile, {
      name: profile.name,
      periodEnd: "2025-03-31",
      legalForm: "shares",
      companyStatus: "cic",
    });
    expect(matching.filter((note) => note.level !== "ok")).toEqual([]);

    const mismatch = compareWithInput(profile, {
      name: profile.name,
      periodEnd: "2025-03-31",
      legalForm: "shares",
      companyStatus: "ordinary",
    });
    expect(mismatch.some((note) => note.level === "warning" && note.message.includes("identifies this company as"))).toBe(true);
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
    expect(notes).toEqual([
      { level: "ok", message: "Found at Companies House: GOOGLE UK LIMITED, an active private company limited by shares." },
    ]);
  });
});

const officersPage = readFileSync(new URL("./fixtures/google-uk-officers.html", import.meta.url), "utf8");

describe("officers", () => {
  it("parses names, roles and statuses from a real page", () => {
    const officers = parseOfficersPage(officersPage);
    expect(officers.length).toBeGreaterThan(10);
    const bohan = officers.find((o) => o.name.startsWith("BOHAN"));
    expect(bohan).toMatchObject({ name: "BOHAN, Valentine Anthony", active: true });
    expect(officers.some((o) => o.active === false)).toBe(true);
  });

  it("formats display names forenames-first", () => {
    expect(officerDisplayName("BOHAN, Valentine Anthony")).toBe("Valentine Anthony Bohan");
    expect(officerDisplayName("O'BRIEN, Mary")).toBe("Mary O'Brien");
  });

  it("accepts exact, middle-name-tolerant and initial matches", () => {
    const officers = [{ name: "DOE, Jane Elizabeth", role: "Director", active: true }];
    // A match is nothing to say: only a disagreement shows.
    expect(directorNote(officers, "Jane Doe")).toBeNull();
    expect(directorNote(officers, "J. Doe")).toBeNull();
    expect(directorNote(officers, "Jane Elizabeth Doe")).toBeNull();
  });

  it("warns with the active directors listed on a mismatch", () => {
    const officers = [
      { name: "DOE, Jane", role: "Director", active: true },
      { name: "SMITH, Alan", role: "Director", active: false },
      { name: "JONES, Pat", role: "Secretary", active: true },
    ];
    const note = directorNote(officers, "John Doe")!;
    expect(note.level).toBe("warning");
    expect(note.message).toContain("Jane Doe");
    expect(note.message).not.toContain("Alan Smith");
    expect(note.message).not.toContain("Pat Jones");
  });

  it("matches a real director from the fixture", () => {
    const officers = parseOfficersPage(officersPage);
    expect(directorNote(officers, "Kenneth Yi")).toBeNull();
  });

  it("stays silent with no name or no directors", () => {
    expect(directorNote([], "Jane Doe")).toBeNull();
    expect(directorNote([{ name: "DOE, Jane", role: "Director", active: true }], "")).toBeNull();
  });
});

describe("identity from the register (D14)", () => {
  it("maps every company type string CTY recognises, and declines the rest", () => {
    const cases: [string, string | undefined, ReturnType<typeof identityFromProfile>][] = [
      ["Private limited Company", undefined, { legalEntity: "uk-private-company", legalForm: "shares", cic: false }],
      ["Private limited Company", "Community Interest Company", { legalEntity: "uk-private-company", legalForm: "shares", cic: true }],
      ["Private company limited by guarantee without share capital", undefined, { legalEntity: "uk-private-company", legalForm: "guarantee", cic: false }],
      ["Private company limited by guarantee without share capital, exempt under section 60", "Community Interest Company", { legalEntity: "uk-private-company", legalForm: "guarantee", cic: true }],
      ["Public limited Company", undefined, { legalEntity: "public-limited-company", cic: false }],
      ["Limited liability partnership", undefined, { legalEntity: "llp", cic: false }],
      ["Private unlimited Company", undefined, { legalEntity: "unlimited-company", cic: false }],
      ["Registered Society", undefined, { legalEntity: "registered-society", cic: false }],
      ["Overseas company", undefined, { legalEntity: "overseas-company", cic: false }],
      ["Charitable incorporated organisation", undefined, null],
    ];
    for (const [type, subtype, expected] of cases) {
      expect(identityFromProfile({ name: "X", type, ...(subtype ? { subtype } : {}) }), type).toEqual(expected);
    }
  });
});

describe("register defaults (D14)", () => {
  it("reads the nature of business without its SIC code, and the accounting period from the accounts dates", () => {
    const profile = parseCompanyPage(readFileSync("src/ch/fixtures/google-uk.html", "utf8"))!;
    expect(profile.natureOfBusiness).toEqual(["Other business support service activities not elsewhere classified"]);
    const defaults = registerDefaults({
      ...profile,
      lastAccountsMadeUpTo: "2025-03-31",
      nextAccountsMadeUpTo: "2026-03-31",
    });
    expect(defaults).toEqual({
      principalActivity: "other business support service activities not elsewhere classified",
      periodStart: "2025-04-01",
      periodEnd: "2026-03-31",
    });
  });

  it("reads a capitalised description in lower case, keeping words in capitals", () => {
    expect(registerDefaults({ name: "X", natureOfBusiness: ["Dormant Company"] }).principalActivity).toBe("dormant company");
    expect(registerDefaults({ name: "X", natureOfBusiness: ["Repair of IT equipment"] }).principalActivity).toBe("repair of IT equipment");
  });

  it("starts a first period at incorporation when no accounts have been filed", () => {
    expect(registerDefaults({ name: "X", incorporated: "2025-06-10", nextAccountsMadeUpTo: "2026-06-30" }))
      .toEqual({ periodStart: "2025-06-10", periodEnd: "2026-06-30" });
  });
});

describe("lastAccountsType", () => {
  const history = readFileSync(new URL("./fixtures/google-uk-filing-history.html", import.meta.url), "utf8");

  it("reads the type of the accounts made up to a date from a real filing history page", () => {
    expect(lastAccountsType(history, "2025-12-31")).toBe("Full accounts");
    expect(lastAccountsType(history, "2020-06-30")).toBe("Full accounts");
  });

  it("says nothing when the page lists no accounts for that date", () => {
    expect(lastAccountsType(history, "2025-03-31")).toBeUndefined();
    expect(lastAccountsType("<html><body>Page not found</body></html>", "2025-12-31")).toBeUndefined();
  });

  it("takes the most recently filed, so amended accounts replace the ones they amend", () => {
    const rows = "<td>\n<strong>Amended micro company accounts</strong> made up to 31 March 2025\n</td>" +
      "<td>\n<strong>Total exemption full accounts</strong> made up to 31 March 2025\n</td>" +
      "<td>\n<strong>Micro company accounts</strong> made up to 31 March 2024\n</td>";
    expect(lastAccountsType(rows, "2025-03-31")).toBe("Amended micro company accounts");
    expect(lastAccountsType(rows, "2024-03-31")).toBe("Micro company accounts");
    expect(accountsFiled(rows)).toEqual([
      { madeUpTo: "2025-03-31", type: "Amended micro company accounts" },
      { madeUpTo: "2024-03-31", type: "Micro company accounts" },
    ]);
  });
});
