import { open, CRN } from "./harness.mjs";
const { browser, context, page } = await open({ video: new URL("./raw", import.meta.url).pathname });
const wait = (ms) => page.waitForTimeout(ms);
// Overlay: a visible cursor and a caption bar, re-installed after any re-render.
await page.addStyleTag({ content: `
  #demo-cursor{position:fixed;z-index:99999;width:22px;height:22px;margin:-4px 0 0 -4px;pointer-events:none;
    background:url('data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22"><path d="M3 2 L3 18 L7.5 13.8 L10.5 20 L13 19 L10.2 12.8 L16 12.6 Z" fill="black" stroke="white" stroke-width="1.4"/></svg>') no-repeat;transition:transform .08s}
  #demo-cursor.down{transform:scale(.85)}
  #demo-caption{position:fixed;z-index:99998;left:228px;bottom:9px;max-width:780px;
    background:#1d1d1f;color:#fff;font:500 17px/1.3 -apple-system,system-ui,sans-serif;padding:10px 18px;
    border-radius:10px;opacity:0;transition:opacity .35s}
  #demo-caption.on{opacity:1}
  #demo-card{position:fixed;inset:0;z-index:100000;background:#fff;display:flex;flex-direction:column;align-items:center;
    justify-content:center;font:600 46px/1.2 -apple-system,system-ui,sans-serif;color:#1d1d1f;text-align:center;opacity:1;transition:opacity .5s}
  #demo-card small{display:block;font-weight:400;font-size:24px;color:#555;margin-top:18px;max-width:820px;line-height:1.45}
  #demo-card .logo{width:84px;height:84px;margin-bottom:26px;border-radius:18px}` });
await page.evaluate(() => {
  const c = document.createElement("div"); c.id = "demo-cursor"; document.body.append(c);
  const cap = document.createElement("div"); cap.id = "demo-caption"; document.body.append(cap);
  c.style.left = "640px"; c.style.top = "420px";
  document.addEventListener("mousemove", e => { c.style.left = e.clientX + "px"; c.style.top = e.clientY + "px"; }, true);
  document.addEventListener("mousedown", () => c.classList.add("down"), true);
  document.addEventListener("mouseup", () => c.classList.remove("down"), true);
});
let mouse = { x: 640, y: 420 };
async function moveTo(loc) {
  await loc.scrollIntoViewIfNeeded(); await wait(150);
  const b = await loc.boundingBox();
  const x = b.x + Math.min(b.width / 2, 60), y = b.y + b.height / 2;
  // Constant speed (about 1,100 px/s at ~60 steps/s), so short and long moves look alike.
  const steps = Math.max(8, Math.round(Math.hypot(x - mouse.x, y - mouse.y) / 18));
  await page.mouse.move(x, y, { steps }); mouse = { x, y };
}
async function click(loc) { await moveTo(loc); await wait(180); await page.mouse.down(); await wait(90); await page.mouse.up(); await wait(350); }
async function type(sel, text, nth = 0) {
  const loc = page.locator(`[data-field-control="${sel}"]`).nth(nth);
  await click(loc); await loc.fill(""); await page.keyboard.type(String(text), { delay: 55 });
  // Stay in the box until the pointer clicks the next one, as a person does.
  await wait(300);
}
async function caption(text, hold = 0) {
  await page.evaluate(t => { const c = document.getElementById("demo-caption"); if (!t) { c.classList.remove("on"); return; } c.textContent = t; c.classList.add("on"); }, text);
  if (hold) await wait(hold);
}
async function card(title, sub, ms) {
  await page.evaluate(([t, s]) => {
    const d = document.createElement("div"); d.id = "demo-card";
    d.innerHTML = `<img class="logo" src="${document.querySelector(".brand img")?.src ?? ""}">${t}<small>${s}</small>`; document.body.append(d);
  }, [title, sub]);
  await wait(ms);
}
async function uncard() { await page.evaluate(() => { const d = document.getElementById("demo-card"); d.style.opacity = 0; setTimeout(() => d.remove(), 600); }); await wait(700); }
const next = () => click(page.getByRole("button", { name: /^Next:/ }));
async function scrollBy(dy, ms = 1200) {
  await page.evaluate(([dy, ms]) => { const m = document.querySelector("main") ?? document.scrollingElement;
    const el = [m, ...m.querySelectorAll("*")].find(e => e.scrollHeight > e.clientHeight + 10 && getComputedStyle(e).overflowY !== "visible") ?? document.scrollingElement;
    el.scrollBy({ top: dy, behavior: "smooth" }); }, [dy, ms]);
  await wait(ms);
}

// ---- 1. Title
await card("CTY", "File your company's Corporation Tax return with HMRC yourself.<br>Free, open source, and it runs entirely on your computer.", 3800);
await uncard();
await caption("CTY is for small UK limited companies filing their own return.", 2400);
await click(page.getByRole("button", { name: "Continue" }));

// ---- 2. Your company
await caption("Start with the company registration number.");
await type("company.registrationNumber", CRN);
await caption("CTY reads the company from Companies House and checks it.", 3200);
await scrollBy(560, 1400);
await caption("It says up front which companies it can't do. No surprises at the end.", 2600);
await click(page.locator('[data-field-control="eligibility.confirmedNoSituations"]'));
await caption(""); await next();

// ---- 3. Company details
await caption("Most details are already filled in: period, director, activity.");
await type("company.utr", "1111111111");
await caption("Say when the directors approved the accounts.");
{ const d = page.locator('[data-field-control="company.accountsApprovedOn"]').first(); await click(d); await d.fill("2026-05-20"); await page.keyboard.press("Tab"); }
await wait(1400); await next();

// ---- 4. Income & expenses
await caption("Copy the totals from your bookkeeping.");
await type("income.turnover", "84000");
await type("expenses.costOfSales", "6500");
await type("expenses.staffCosts", "24000");
await type("expenses.premisesCosts", "3600");
await type("expenses.generalAdmin", "2400");
await type("expenses.motorAndTravel", "1200");
await type("expenses.advertising", "900");
await type("expenses.legalAndProfessional", "1500");
await type("expenses.bankChargesAndInterest", "180");
await type("expenses.depreciationAndDisposalLosses", "800");
await caption("Then say what isn't allowed for tax, such as client entertaining.");
await type("expenses.notAllowable.entertaining", "300");
await caption(""); await next();

// ---- 5. Allowances
await caption("Equipment and cars: CTY works out the capital allowances.");
await type("capitalAllowances.additionsQualifyingForAIA", "2400");
await type("capitalAllowances.mainPoolBroughtForward", "1800");
await page.keyboard.press("Tab");
await page.evaluate(() => { const m = [...document.querySelectorAll("main, main *")].find(e => e.scrollHeight > e.clientHeight + 10 && getComputedStyle(e).overflowY !== "visible") ?? document.scrollingElement; m.scrollTo({ top: m.scrollHeight, behavior: "smooth" }); });
await wait(1200);
await caption("The step ends with the Corporation Tax for the year, and how it's worked out.", 3200);
await caption(""); await next();

// ---- 6. Balance sheet
await caption("The balance sheet: this year and last year.");
const b = (k, v) => type(`balanceSheet.${k}`, v);
await b("current.fixedAssets", "3600"); await b("prior.fixedAssets", "2000");
await b("current.debtors", "6500"); await b("prior.debtors", "4000");
await b("current.cashAtBankAndInHand", "32273.76"); await b("prior.cashAtBankAndInHand", "19000");
await b("current.creditorsDueWithinOneYear", "1353.76"); await b("prior.creditorsDueWithinOneYear", "6900");
await b("current.calledUpShareCapital", "100"); await b("prior.calledUpShareCapital", "100");
await b("prior.profitAndLossReserve", "18000");
await type("dividendsPaid", "20000");
await caption("CTY adds this year's Corporation Tax and checks the sheet balances.", 2600);
await caption(""); await next();

// ---- 7. Review
await click(page.locator('[data-field-control="eligibility.returnType"]'));
await caption("The tax computation, line by line.", 3200);
await caption("Then the documents HMRC needs: accounts, computations and the CT600.");
await page.getByText("every box as HMRC will receive it").waitFor();
await wait(1800);
await scrollBy(520, 1600);
await caption("Every CT600 box is shown before anything is sent.", 2000);
await scrollBy(700, 2200);
await scrollBy(700, 1800);

// ---- 8. File
await caption("Confirm, then sign in with the company's own Government Gateway account.");
for (const cb of await page.locator('main input[type="checkbox"]').all()) {
  const lbl = (await cb.evaluate(e => e.closest("label")?.innerText || e.parentElement?.innerText || "")).toLowerCase();
  if (/i have checked|accept no responsibility/.test(lbl) && !(await cb.isChecked())) await click(cb);
}
const id = page.getByLabel(/Government Gateway user ID/i); await click(id); await page.keyboard.type("123456789012", { delay: 45 });
const pw = page.getByLabel(/Government Gateway password/i); await click(pw); await page.keyboard.type("demo-password", { delay: 45 });
await caption("File the return. It goes straight to HMRC, and HMRC replies in a minute or two.");
await click(page.getByRole("button", { name: /^File the return/ }));
await wait(3400);
await page.locator(".status.accepted").scrollIntoViewIfNeeded();
await caption("Accepted.", 1600);
const keep = page.locator(".card", { hasText: "Filed with HMRC" }).getByRole("button", { name: "Export…" });
await keep.scrollIntoViewIfNeeded(); await moveTo(keep);
await caption("Export puts the filed return and HMRC's reply in a folder with the company's records.", 3600);
const tip = page.locator(".card.tip").last();
await tip.scrollIntoViewIfNeeded(); await moveTo(tip.getByRole("button"));
await caption("CTY is free and stays free. If it helped, you can leave a tip.", 3600);
await caption("");

// ---- 9. Close
await card("CTY", "Free. Your figures and sign-in never leave your computer except to go to HMRC.<br><br>datamediate.com/cty", 4500);

// The filled return, for tour.mjs to start every screen from.
(await import("node:fs")).writeFileSync(new URL("./filled.json", import.meta.url), await page.evaluate(() => localStorage.getItem("cty-return")));
await context.close(); await browser.close();
