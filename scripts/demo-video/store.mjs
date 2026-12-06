// Microsoft Store screenshots (design/microsoft-store.md): the sample company at 1366×768, doubled for sharpness (2732×1536).
// Run after record.mjs (it leaves filled.json), with the preview server up as in README.md.
import { chromium } from "playwright";
import { readFileSync, mkdirSync } from "node:fs";
// record.mjs files the return; start unfiled so the review and the filing are shown.
const saved = JSON.parse(readFileSync(new URL("./filled.json", import.meta.url), "utf8"));
delete saved.input.hmrcFiling;
const filled = JSON.stringify(saved);
const out = new URL("./store/", import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const accepted = { state: "accepted", correlation_id: "A1B2C3D4E5F60718293A4B5C6D7E8F90", response_xml: "<r/>" };
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 2 });
await context.addInitScript(({ filled, accepted }) => {
  if (!sessionStorage.getItem("seeded")) { localStorage.setItem("cty-notice-accepted", "1"); localStorage.setItem("cty-return", filled); sessionStorage.setItem("seeded", "1"); }
  let cb = 0;
  window.__TAURI_INTERNALS__ = { transformCallback: () => ++cb, metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
    invoke: async (cmd) => {
      if (cmd === "submit_return") { await new Promise(r => setTimeout(r, 800)); return accepted; }
      if (cmd === "recover_submissions") return [];
      if (cmd === "tip_url") return "https://buy.stripe.com/demo";
      if (cmd === "endpoint_info") return ["https://transaction-engine.tax.service.gov.uk/submission", false];
      throw new Error("stub: " + cmd);
    } };
}, { filled, accepted });
const page = await context.newPage();
await page.goto("http://localhost:5198/"); await page.waitForTimeout(600);
const step = async (i) => { await page.locator(`nav.steps button[data-step="${i}"]`).click(); await page.waitForTimeout(300); };
const shot = (name) => page.screenshot({ path: out + name + ".png" });
await step(0); await shot("1-eligibility");
await step(2); await shot("2-figures");
await step(5); await page.getByText("every box as HMRC will receive it").waitFor(); await shot("3-review");
for (const id of ["confirm-accuracy", "confirm-liability"]) await page.locator("#" + id).check();
await page.getByLabel(/Government Gateway user ID/).fill("123456789012"); await page.getByLabel(/Government Gateway password/).fill("demo-password");
await page.getByRole("button", { name: /^File the return/ }).click(); await page.waitForTimeout(2000);
await page.locator(".status.accepted").scrollIntoViewIfNeeded(); await page.waitForTimeout(200); await shot("4-filed");
await browser.close();
