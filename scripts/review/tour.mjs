// The baseline tour: each journey's every step, screenshot and text, into
// REVIEW_OUT. It moves by step buttons, never by labels, so a wording change
// can't break it. Owner-paced walks (typing, ticking, the order an owner
// meets things) are the reviewer's own scripts on lib.mjs.
//   REVIEW_OUT=<dir> REVIEW_PORT=5211 node scripts/review/tour.mjs [journey…]
import { existsSync, readFileSync } from "node:fs";
import { browser, session, step, capture, chPage } from "./lib.mjs";

// The filled return the demo recorder leaves behind (scripts/demo-video, `node record.mjs`).
const filledPath = new URL("../demo-video/filled.json", import.meta.url);
const filled = existsSync(filledPath) ? readFileSync(filledPath, "utf8") : undefined;
const withInput = (edit) => { if (!filled) return undefined; const s = JSON.parse(filled); delete s.input?.hmrcFiling; edit(s.input ?? s); return JSON.stringify(s); };

const journeys = {
  // First run: nothing entered.
  fresh: { opts: {} },
  // A typical trading company, filled by the demo recorder.
  trading: { opts: { save: withInput(() => {}) } },
  // A company CTY refuses at the register: a PLC.
  "refused-plc": { opts: { company: chPage({ name: "BIGCO PLC", type: "Public limited Company" }) }, crn: "01234567" },
};

const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(journeys);
for (const name of names) {
  const j = journeys[name];
  if (!j) { console.log(`no journey "${name}": ${Object.keys(journeys).join(", ")}`); continue; }
  if ("save" in j.opts && !j.opts.save) { console.log(`${name}: skipped, no filled return (run record.mjs in scripts/demo-video)`); continue; }
  const { context, page } = await session(name, j.opts);
  if (j.crn) { await page.getByLabel(/Company registration number/).fill(j.crn); await page.keyboard.press("Tab"); await page.waitForTimeout(1200); }
  for (let i = 0; i <= 6; i++) {
    const button = page.locator(`nav.steps button[data-step="${i}"]`);
    if (!(await button.count()) || (await button.isDisabled())) continue;
    await step(page, i);
    await capture(page, `${name}-${i}`);
  }
  await context.close();
  console.log(`${name}: done`);
}
await browser.close();
