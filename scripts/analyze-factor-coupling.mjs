// Plan 2.10: which filing-universe factors are structurally coupled?
//
// Two factors A and B are structurally independent if the emitter's output
// is additive in them: for any legal signature s and alternative values a', b',
//   struct(s[A=a',B=b'])  ==  struct(s) Δ (struct(s[A=a']) Δ struct(s)) Δ (struct(s[B=b']) Δ struct(s))
// where struct() is the flat set of emitted element paths plus mapped-box
// value classes, and Δ is symmetric difference. A failure means some element
// or value class depends on both factors at once, so HMRC's rules on it can
// only be exercised by multiplying the two. Sampled over the universe; every
// counter-example is printed with the signature that produced it.
import {
  FACTOR_VALUES,
  enumerateFilingStructuralUniverse,
  isLegalStructuralSignature,
  materializeFilingCase,
  observeFiling,
  seededStructuralPermutation,
} from "../src/testing/filingUniverse.ts";

const SAMPLES = Number(process.argv[2] ?? 60);
const factors = Object.keys(FACTOR_VALUES);
const universe = enumerateFilingStructuralUniverse();
const sample = seededStructuralPermutation(20260915, universe).slice(0, 20_000);

const cache = new Map();
function structure(signature) {
  const key = JSON.stringify(signature);
  if (!cache.has(key)) {
    const set = new Set();
    for (const sub of observeFiling(materializeFilingCase(signature)).submissions) {
      const part = JSON.parse(sub.mappedBoxStructureKey);
      for (const p of sub.elementPaths) set.add(`${sub.role}:${p}`);
      for (const c of part.boxValueClasses) set.add(`${sub.role}:${c}`);
    }
    cache.set(key, set);
  }
  return cache.get(key);
}
const sym = (a, b) => { const out = new Set(a); for (const x of b) { if (out.has(x)) out.delete(x); else out.add(x); } return out; };
const same = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));

const coupled = new Map(); // "A|B" -> example
for (let i = 0; i < factors.length; i++) {
  for (let j = i + 1; j < factors.length; j++) {
    const A = factors[i], B = factors[j];
    let tested = 0;
    for (const { signature: s } of sample) {
      if (tested >= SAMPLES || coupled.has(`${A}|${B}`)) break;
      for (const a of FACTOR_VALUES[A]) {
        if (a === s[A]) continue;
        const sA = { ...s, [A]: a };
        if (!isLegalStructuralSignature(sA)) continue;
        for (const b of FACTOR_VALUES[B]) {
          if (b === s[B]) continue;
          const sB = { ...s, [B]: b };
          const sAB = { ...sA, [B]: b };
          if (!isLegalStructuralSignature(sB) || !isLegalStructuralSignature(sAB)) continue;
          tested++;
          const base = structure(s);
          const predicted = sym(sym(base, sym(structure(sA), base)), sym(structure(sB), base));
          const actual = structure(sAB);
          if (!same(predicted, actual)) {
            const diff = [...sym(predicted, actual)].slice(0, 4).join(", ");
            coupled.set(`${A}|${B}`, `${A}:${s[A]}→${a} × ${B}:${s[B]}→${b} on ${s.period}/${s.profitPath}: ${diff}`);
          }
          if (coupled.has(`${A}|${B}`)) break;
        }
        if (coupled.has(`${A}|${B}`)) break;
      }
    }
    if (tested === 0) coupled.set(`${A}|${B}`, "(never jointly variable: legality ties them)");
  }
}

// Connected components of the coupling graph.
const parent = new Map(factors.map((f) => [f, f]));
const find = (x) => (parent.get(x) === x ? x : (parent.set(x, find(parent.get(x))), parent.get(x)));
for (const key of coupled.keys()) { const [a, b] = key.split("|"); parent.set(find(a), find(b)); }
const groups = new Map();
for (const f of factors) (groups.get(find(f)) ?? groups.set(find(f), []).get(find(f))).push(f);

console.log(`${coupled.size} coupled pairs of ${(factors.length * (factors.length - 1)) / 2}; ${cache.size} materialisations\n`);
for (const [pair, why] of coupled) console.log(`${pair.padEnd(34)} ${why}`);
console.log("\ncomponents:");
for (const g of groups.values()) console.log("  " + g.join(" × "));
