// Microsoft Store art (design/microsoft-store.md): the 1:1 box art (required) and the 2:3 poster art,
// full-bleed, from the icon's lettermark in design/icon/i-serif.svg. Rendered here so the Mac's
// Hoefler Text draws the letters, as it does for the app icon.
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
const out = new URL("./store/", import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const art = (w, h) => {
  const s = Math.min(w, h) / 1024; // the icon's 1024 grid, scaled to the short side
  return `<!doctype html><html><body style="margin:0">
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8a2323"/><stop offset="1" stop-color="#571212"/></linearGradient>
  <linearGradient id="cream" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f7f0dd"/><stop offset="1" stop-color="#e2d5b4"/></linearGradient>
</defs>
<rect width="${w}" height="${h}" fill="url(#bg)"/>
<g transform="translate(${w / 2 - 512 * s} ${h / 2 - 512 * s}) scale(${s})">
  <text x="512" y="600" font-family="Hoefler Text, Baskerville, Times New Roman, serif" font-size="360" letter-spacing="-6" text-anchor="middle" fill="url(#cream)">CTY</text>
  <rect x="312" y="670" width="400" height="13" rx="6.5" fill="#d9b45a"/>
</g>
</svg></body></html>`;
};
const browser = await chromium.launch();
for (const [name, w, h] of [["box-art-2160x2160", 2160, 2160], ["poster-art-1440x2160", 1440, 2160]]) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  await page.setContent(art(w, h));
  await page.screenshot({ path: out + name + ".png" });
  await page.close();
}
await browser.close();
