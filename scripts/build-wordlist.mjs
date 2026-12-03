// Build src/wordlist.ts from SCOWL (http://wordlist.aspell.net/).
// Run: node scripts/build-wordlist.mjs <path to scowl-YYYY.MM.DD/final>
//
// The list holds:
// - every lowercase word in SCOWL levels 10 and 20 (common English, with
//   inflections),
// - the words from levels 35 and 40 that are one edit from exactly one base
//   word and are not a plain inflection of it. Without them, a real but rarer
//   word such as "bated" would look like a typo of "baked".
// Words are sorted and front coded: one digit (shared prefix length with the
// previous word, 0..9) and then the rest of the word.
import fs from "node:fs";
import path from "node:path";

const dir = process.argv[2];
if (!dir || !fs.existsSync(dir)) {
  console.error("usage: node scripts/build-wordlist.mjs <scowl final dir>");
  process.exit(1);
}

function load(levels) {
  const s = new Set();
  for (const lv of levels)
    for (const name of [`english-words.${lv}`, `american-words.${lv}`]) {
      const f = path.join(dir, name);
      if (!fs.existsSync(f)) continue;
      for (const w of fs.readFileSync(f, "latin1").split("\n")) if (/^[a-z]{2,15}$/.test(w)) s.add(w);
    }
  return s;
}

const A = "abcdefghijklmnopqrstuvwxyz";
function edits(w) {
  const out = new Set();
  for (let i = 0; i <= w.length; i++) for (const c of A) out.add(w.slice(0, i) + c + w.slice(i));
  for (let i = 0; i < w.length; i++) {
    out.add(w.slice(0, i) + w.slice(i + 1));
    for (const c of A) out.add(w.slice(0, i) + c + w.slice(i + 1));
  }
  for (let i = 0; i < w.length - 1; i++) out.add(w.slice(0, i) + w[i + 1] + w[i] + w.slice(i + 2));
  out.delete(w);
  return out;
}
const SUFFIXES = ["s", "d", "r", "y", "n", "ed", "es", "er", "ly", "ing"];
const inflection = (a, b) => {
  const [long, short] = a.length >= b.length ? [a, b] : [b, a];
  return SUFFIXES.some((s) => long === short + s);
};

const base = load([10, 20]);
const extra = [...load([35, 40])].filter((w) => !base.has(w) && w.length >= 4 && w.length <= 15);
const risky = extra.filter((w) => {
  const near = [...edits(w)].filter((x) => base.has(x));
  return near.length === 1 && !inflection(w, near[0]);
});
// Typos have 4+ letters, so a fix has 3+. Two-letter words never matter.
const all = [...new Set([...base, ...risky])].filter((w) => w.length >= 3).sort();

let out = "";
let prev = "";
for (const w of all) {
  let k = 0;
  while (k < 9 && k < prev.length && k < w.length && prev[k] === w[k]) k++;
  out += k + w.slice(k);
  prev = w;
}

const file = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../src/wordlist.ts");
const src = fs.readFileSync(file, "utf8");
const start = src.indexOf("const PACKED =");
const end = src.indexOf(";\n", start);
if (start < 0 || end < 0) throw new Error("PACKED not found in src/wordlist.ts");
fs.writeFileSync(file, src.slice(0, start) + `const PACKED =\n  ${JSON.stringify(out)}` + src.slice(end));
console.log(`${all.length} words (${base.size} base, ${risky.length} rarer neighbours), ${out.length} chars`);
