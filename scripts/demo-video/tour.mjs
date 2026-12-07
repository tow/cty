import { chromium } from "playwright";
import { readFileSync } from "node:fs";
// record.mjs files the return; start unfiled so the filing screens are reached.
const saved = JSON.parse(readFileSync(new URL("./filled.json", import.meta.url), "utf8"));
delete saved.input.hmrcFiling;
const filled = JSON.stringify(saved);
const out = new URL("./tour/", import.meta.url).pathname;
const browser = await chromium.launch();
const company = `<html><body><h1 class="heading-xlarge">LARKSPINDLE DESIGN LTD</h1><dd id="company-status">Active</dd><dd id="company-type-value">Private limited Company</dd><span id="sic0">74100 - specialised design activities</span><dd id="company-creation-date">3 May 2021</dd><p>Next accounts made up to <strong>31 March 2026</strong> due by <strong>31 December 2026</strong></p><p>Last accounts made up to <strong>31 March 2025</strong></p></body></html>`;
const officers = `<html><body><span id="officer-name-1"><a href="#">MORGAN, Alex</a></span><span id="officer-status-tag-1">Active</span><dd id="officer-role-1">Director</dd></body></html>`;
const outcomes = {
  accepted: { state: "accepted", correlation_id: "A1B2C3D4E5F60718293A4B5C6D7E8F90", response_xml: "<r/>" },
  rejected: { state: "rejected", errors: [{ number: "9319", text: "Box 475 must be completed if Box 440 is greater than 0 (zero)", kind: "business", location: "/GovTalkMessage/Body/IRenvelope/CompanyTaxReturn" }] },
  gateway: { state: "gateway-error", errors: [{ number: "1046", text: "Authentication Failure. The supplied user credentials failed validation for the requested service." }] },
};
async function session(name, { storage = {}, submit = "accepted", recover, reports = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 2600 } });
  await context.addInitScript(({ storage, company, officers, out, recover, reports }) => {
    if (!sessionStorage.getItem("seeded")) { for (const [k, v] of Object.entries(storage)) localStorage.setItem(k, v); sessionStorage.setItem("seeded", "1"); }
    let cb = 0;
    window.__TAURI_INTERNALS__ = { transformCallback: () => ++cb, metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
      invoke: async (cmd) => {
        if (cmd === "companies_house_page") return { status: 200, body: company };
        if (cmd === "companies_house_officers") return { status: 200, body: officers };
        if (cmd === "submit_return") { await new Promise(r => setTimeout(r, 1500)); if (out === "throw") throw "could not reach HMRC: connection refused"; if (out === "noanswer") throw "no answer from HMRC: operation timed out"; return out; }
        if (cmd === "recover_submissions") return recover;
        if (cmd === "error_reports_enabled") return reports;
        if (cmd === "track") return null;
        if (cmd === "tip_url") return "https://buy.stripe.com/demo";
        if (cmd === "endpoint_info") return ["https://transaction-engine.tax.service.gov.uk/submission", false];
        throw new Error("stub: " + cmd);
      } };
  }, { storage, company, officers, out: submit === "throw" || submit === "noanswer" ? submit : outcomes[submit], recover, reports });
  const page = await context.newPage();
  page.on("pageerror", e => console.log(name, "pageerror:", e.message));
  await page.goto("http://localhost:5198/"); await page.waitForTimeout(600);
  return { context, page };
}
const shot = (page, name) => page.screenshot({ path: out + name + ".png" });
const notice = { "cty-notice-accepted": "1" };
const step = async (page, i) => { await page.locator(`nav.steps button[data-step="${i}"]`).click(); await page.waitForTimeout(300); };

// First run, and a fresh empty start
{ const { context, page } = await session("fresh"); await shot(page, "00-first-run"); await context.close(); }
{ const { context, page } = await session("empty", { storage: notice }); await shot(page, "01-empty-start"); await context.close(); }
// Every step, filled
{ const { context, page } = await session("steps", { storage: { ...notice, "cty-return": filled } });
  for (const i of [0, 1, 2, 3, 4, 6]) { await step(page, i); await shot(page, `1${i}-step-${i}`); }
  await step(page, 5); await shot(page, "15a-review-before-generate");
  await page.getByText("every box as HMRC will receive it").waitFor();
  await page.locator(".content").evaluate(e => e.scrollTop = e.scrollHeight); await page.waitForTimeout(200); await shot(page, "15b-review-generated-bottom");
  await page.locator(".utilities button", { hasText: "Help" }).click().catch(() => {}); await page.waitForTimeout(300); await shot(page, "20-help");
  await page.locator(".utilities button", { hasText: "About" }).click().catch(() => {}); await page.waitForTimeout(300); await shot(page, "21-about");
  await context.close(); }
// Filing outcomes
for (const kind of ["accepted", "rejected", "gateway", "throw", "noanswer"]) {
  const { context, page } = await session(kind, { storage: { ...notice, "cty-return": filled }, submit: kind,
    recover: [{ correlation_id: "C1", timestamp: "2026-12-04T14:00:05", outcome: null }] });
  await step(page, 5); await page.getByText("every box as HMRC will receive it").waitFor();
  for (const id of ["confirm-accuracy", "confirm-liability"]) await page.locator("#" + id).check();
  await page.getByLabel(/Government Gateway user ID/).fill("123456789012"); await page.getByLabel(/Government Gateway password/).fill("pw");
  await page.getByRole("button", { name: /^File the return/ }).click(); await page.waitForTimeout(400);
  const sc = () => page.locator(".content").evaluate(e => e.scrollTop = e.scrollHeight);
  if (kind === "accepted") { await sc(); await shot(page, "30-submitting"); }
  await page.waitForTimeout(kind === "noanswer" ? 3000 : 2000); await sc(); await page.waitForTimeout(200); await shot(page, `3${["accepted","rejected","gateway","throw","noanswer"].indexOf(kind)+1}-outcome-${kind}`);
  if (kind === "noanswer") { await page.reload(); await page.waitForTimeout(600); await shot(page, "35-reopened-awaiting-reply"); }
  await context.close();
}
// A build that can send: the pop-up asking how the owner filed last year and about error reports
{ const { context, page } = await session("reports", { storage: { ...notice, "cty-return": filled }, reports: true });
  await shot(page, "02-reports-and-came-from"); await context.close(); }
// An exempt CASC: the tick, its figures, and its review
{ const { context, page } = await session("casc", { storage: { ...notice, "cty-return": filled } });
  await step(page, 0); await page.locator("#casc").check(); await page.waitForTimeout(300); await shot(page, "50-casc-step-0");
  for (const i of [2, 3]) { await step(page, i); await shot(page, `5${i}-casc-step-${i}`); }
  await step(page, 5); await page.waitForTimeout(800); await shot(page, "55-casc-review");
  await context.close(); }
// Reopened mid-filing, then HMRC's reply fetched
{ const awaiting = JSON.stringify({ sentAt: "2026-12-04T14:00:00Z", testInLive: false, submissions: ["<x/>"] });
  const { context, page } = await session("recover", { storage: { ...notice, "cty-return": filled, "cty-awaiting-hmrc": awaiting },
    recover: [{ correlation_id: "C1", timestamp: "2026-12-04T14:00:05", outcome: outcomes.accepted }] });
  await shot(page, "40-awaiting-reply");
  await page.getByLabel(/Government Gateway password/).first().fill("pw");
  await page.getByRole("button", { name: "Get HMRC's reply" }).click(); await page.waitForTimeout(3000); await shot(page, "41-reply-recovered");
  await context.close(); }
await browser.close();
