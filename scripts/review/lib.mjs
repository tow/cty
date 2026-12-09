// Headless walks of a built CTY for review: Tauri stubbed (a fake Companies
// House page, fake HMRC outcomes), localStorage seeded, each step screenshot
// and dumped as text with its controls annotated. Used by tour.mjs and by any
// reviewer's own journey scripts.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";

export const PORT = Number(process.env.REVIEW_PORT ?? 5211);
export const OUT = (process.env.REVIEW_OUT ?? "review-out").replace(/\/?$/, "/");
mkdirSync(OUT, { recursive: true });
export const browser = await chromium.launch();

export const chPage = ({ name = "LARKSPINDLE DESIGN LTD", status = "Active", type = "Private limited Company", sic = "74100 - specialised design activities", created = "3 May 2021", next = "31 March 2026", due = "31 December 2026", last = "31 March 2025" } = {}) =>
  `<html><body><h1 class="heading-xlarge">${name}</h1><dd id="company-status">${status}</dd><dd id="company-type-value">${type}</dd><span id="sic0">${sic}</span><dd id="company-creation-date">${created}</dd><p>Next accounts made up to <strong>${next}</strong> due by <strong>${due}</strong></p>${last ? `<p>Last accounts made up to <strong>${last}</strong></p>` : ""}</body></html>`;
/** A filing history listing the last accounts: `type` as the register words it ("Micro company accounts"), `madeUpTo` as "30 June 2025". */
export const historyPage = ({ type = "Micro company accounts", madeUpTo = "30 June 2025" } = {}) =>
  `<html><body><table><tr><td><strong>${type}</strong> made up to ${madeUpTo}</td></tr></table></body></html>`;
export const officersPage = `<html><body><span id="officer-name-1"><a href="#">MORGAN, Alex</a></span><span id="officer-status-tag-1">Active</span><dd id="officer-role-1">Director</dd></body></html>`;
export const outcomes = {
  accepted: { state: "accepted", correlation_id: "A1B2C3D4E5F60718293A4B5C6D7E8F90", response_xml: "<r/>" },
  rejected: { state: "rejected", errors: [{ number: "9319", text: "Box 475 must be completed if Box 440 is greater than 0 (zero)", kind: "business", location: "/GovTalkMessage/Body/IRenvelope/CompanyTaxReturn" }] },
  gateway: { state: "gateway-error", errors: [{ number: "1046", text: "Authentication Failure. The supplied user credentials failed validation for the requested service." }] },
};

/** A fresh browser context on the served build. `save` is a ReturnInput save (JSON string) to start from. */
export async function session(name, { save, submit = "accepted", company = chPage(), officers = officersPage, history = historyPage(), chStatus = 200, height = 1000 } = {}) {
  const storage = { "cty-notice-accepted": "1", ...(save ? { "cty-return": save } : {}) };
  const context = await browser.newContext({ viewport: { width: 1280, height } });
  await context.addInitScript(({ storage, company, officers, history, out, chStatus }) => {
    if (!sessionStorage.getItem("seeded")) { for (const [k, v] of Object.entries(storage)) localStorage.setItem(k, v); sessionStorage.setItem("seeded", "1"); }
    let cb = 0;
    window.__TAURI_INTERNALS__ = { transformCallback: () => ++cb, metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
      invoke: async (cmd, args) => {
        if (cmd === "companies_house_page") return { status: chStatus, body: company };
        if (cmd === "companies_house_officers") return { status: chStatus, body: officers };
        if (cmd === "companies_house_filing_history") return { status: chStatus, body: history };
        if (cmd === "submit_return") { await new Promise((r) => setTimeout(r, 800)); return out; }
        if (cmd === "recover_submissions") return [];
        if (cmd === "error_reports_enabled") return false;
        if (cmd === "track" || cmd.startsWith("plugin:")) return null;
        if (cmd === "tip_url") return "https://buy.stripe.com/demo";
        if (cmd === "endpoint_info") return ["https://transaction-engine.tax.service.gov.uk/submission", false];
        console.log("STUB-MISSING " + cmd + " " + JSON.stringify(args ?? {}).slice(0, 200));
        return null;
      } };
  }, { storage, company, officers, history, out: outcomes[submit], chStatus });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.log(`${name} pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.text().startsWith("STUB-MISSING")) console.log(`${name} ${m.text()}`); });
  await page.goto(`http://localhost:${PORT}/`); await page.waitForTimeout(700);
  return { context, page };
}

export const step = async (page, i) => { await page.locator(`nav.steps button[data-step="${i}"]`).click(); await page.waitForTimeout(350); };

export async function shot(page, name) {
  const h = await page.locator(".content").evaluate((e) => e.scrollHeight).catch(() => 900);
  await page.setViewportSize({ width: 1280, height: Math.min(Math.max(h + 120, 900), 12000) }); await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}${name}.png`, fullPage: true });
}

/** The content pane as text, with each control annotated ([checkbox _], [select#id=…], <Button>). */
export async function text(page, sel = ".content") {
  return page.evaluate((sel) => {
    const root = document.querySelector(sel) ?? document.body;
    const out = [];
    const walk = (n) => {
      if (n.nodeType === 3) { const s = n.textContent.replace(/\s+/g, " "); if (s.trim()) out.push(s); return; }
      if (n.nodeType !== 1) return;
      const cs = getComputedStyle(n); if (cs.display === "none" || cs.visibility === "hidden") return;
      const tag = n.tagName;
      if (tag === "INPUT") { out.push(` [${n.type}${n.id ? "#" + n.id : ""}${n.type === "checkbox" || n.type === "radio" ? (n.checked ? " x" : " _") : "=" + JSON.stringify(n.value)}${n.disabled ? " disabled" : ""}] `); return; }
      if (tag === "SELECT") { out.push(` [select#${n.id}=${JSON.stringify(n.selectedOptions[0]?.textContent)} of ${[...n.options].map((o) => o.textContent).join("|")}] `); return; }
      if (tag === "BUTTON") { out.push(` <${n.textContent.trim()}${n.disabled ? " (disabled)" : ""}> `); return; }
      const block = /^(DIV|P|H1|H2|H3|H4|LI|TR|SECTION|LABEL|DETAILS|SUMMARY|TABLE|UL|OL|FIELDSET|LEGEND|DT|DD)$/.test(tag);
      if (block) out.push("\n");
      if (/^H[1-4]$/.test(tag)) out.push("#".repeat(+tag[1]) + " ");
      for (const c of n.childNodes) walk(c);
      if (tag === "TD" || tag === "TH") out.push(" | ");
      if (block) out.push("\n");
    };
    walk(root);
    return out.join("").replace(/\n\s*\n+/g, "\n").trim();
  }, sel);
}

/** Screenshot and text of the current screen, both named `name`. */
export async function capture(page, name) {
  await shot(page, name);
  writeFileSync(`${OUT}${name}.txt`, await text(page));
}
