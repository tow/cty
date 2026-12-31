// Reads the page code back out of a built executable, where Tauri keeps it
// brotli-compressed after its name, and checks the vendor ID it carries.
// Only for a made-up ID: node built-id.mjs EXECUTABLE ID
import { readFileSync } from "node:fs";
import { brotliDecompressSync } from "node:zlib";

const [file, id] = process.argv.slice(2);
const app = readFileSync(file);
const found = [];
for (const m of app.toString("latin1").matchAll(/\/assets\/index-[\w-]{8}\.js/g)) {
  const at = m.index + m[0].length;
  try {
    const page = brotliDecompressSync(app.subarray(at, at + 3e6)).toString();
    found.push(...page.matchAll(/VENDOR_ID = "([^"]*)"/g).map((v) => v[1]));
  } catch { /* the name alone, not the file */ }
}
console.log("Vendor ID in the executable's page code:", found);
process.exit(found.length > 0 && found.every((v) => v === id) ? 0 : 1);
