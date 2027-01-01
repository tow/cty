import { chromium } from "playwright";
export const CRN = "29384756";
const company = `<html><body><h1 class="heading-xlarge">LARKSPINDLE DESIGN LTD</h1>
<dd id="company-status">Active</dd><dd id="company-type-value">Private limited Company</dd>
<span id="sic0">74100 - specialised design activities</span>
<dd id="company-creation-date">3 May 2021</dd>
<p>Next accounts made up to <strong>31 March 2026</strong> due by <strong>31 December 2026</strong></p>
<p>Last accounts made up to <strong>31 March 2025</strong></p></body></html>`;
const officers = `<html><body><span id="officer-name-1"><a href="#">MORGAN, Alex</a></span>
<span id="officer-status-tag-1">Active</span><dd id="officer-role-1">Director</dd></body></html>`;
export async function open({ video } = {}) {
  const browser = await chromium.launch({
    // Date boxes follow the browser's own language, not the page's: 20/05/2026, not 05/20/2026.
    env: { ...process.env, LANG: "en_GB.UTF-8", LANGUAGE: "en_GB", LC_ALL: "en_GB.UTF-8" },
  });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, locale: "en-GB", timezoneId: "Europe/London",
    ...(video ? { recordVideo: { dir: video, size: { width: 1280, height: 800 } } } : {}),
  });
  await context.addInitScript(({ company, officers }) => {
    let cb = 0;
    window.__TAURI_INTERNALS__ = {
      transformCallback: () => ++cb,
      invoke: async (cmd) => {
        if (cmd === "companies_house_page") { await new Promise(r => setTimeout(r, 600)); return { status: 200, body: company }; }
        if (cmd === "companies_house_officers") return { status: 200, body: officers };
        if (cmd === "submit_return") { await new Promise(r => setTimeout(r, 2500)); return { state: "accepted", correlation_id: "A1B2C3D4E5F60718293A4B5C6D7E8F90", response_xml: "" }; }
        // A release build carries the tip page (CTY_TIP_URL); the demo shows the ask, never opens it.
        if (cmd === "tip_url") return "https://buy.stripe.com/demo";
        if (cmd === "open_tip_page") return null;
        if (cmd === "endpoint_info") return ["https://transaction-engine.tax.service.gov.uk/submission", false];
        throw new Error("not in the demo: " + cmd);
      },
      metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
    };
  }, { company, officers });
  const page = await context.newPage();
  // After the period and before its deadlines, whenever this is recorded.
  await page.clock.setSystemTime(new Date("2026-06-08T10:00:00+01:00"));
  page.on("console", m => m.type() === "error" && console.log("console:", m.text()));
  page.on("pageerror", e => console.log("pageerror:", e.message));
  await page.goto("http://localhost:5198/");
  return { browser, context, page };
}
