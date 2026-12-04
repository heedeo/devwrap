// Tests for typos, pushback, net progress, pasted images and holidays.
// All fixture data is synthetic.
process.env.TZ = "UTC";

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadCollect, loadSrc, tempHome } from "./helpers.mjs";

const { computeWords } = await loadSrc("src/words.ts");
const { isInflection, oneEdit } = await loadSrc("src/typos.ts");
const { holidayName, easter, thanksgiving } = await loadSrc("src/holiday.ts");
const { collect } = await loadCollect();

const P = (...texts) => texts.map((text) => ({ text }));
const times = (n, text) => Array.from({ length: n }, () => text);
const typos = (texts, opts) => computeWords(P(...texts), opts).typos;

test("typos: a misspelling of a word the user types often", () => {
  const t = typos([...times(6, "the function works"), "fix the fucntion", "fix the fucntion again"]);
  assert.deepEqual(t, [{ typo: "fucntion", fix: "function", count: 2 }]);
});

test("typos: swaps of two letters count as one edit", () => {
  assert.equal(oneEdit("thsi", "this"), true);
  assert.equal(oneEdit("lenght", "length"), true);
  assert.equal(oneEdit("abc", "cba"), false);
  const t = typos([...times(4, "check the length"), "the lenght is wrong"]);
  assert.deepEqual(t, [{ typo: "lenght", fix: "length", count: 1 }]);
});

test("typos: the fix must be typed 3 times, and much more often than the typo", () => {
  assert.deepEqual(typos([...times(2, "because it fails"), "becuase it fails"]), []);
  // 3 typos against 5 correct: too close, so it may be a word of its own.
  assert.deepEqual(typos([...times(5, "the function works"), ...times(3, "the fucntion works")]), []);
});

test("typos: words with two or more close list words are dropped", () => {
  // "utls" is one edit from both "utils" and "urls".
  assert.deepEqual(typos([...times(5, "check utils"), ...times(5, "check urls"), "check utls"]), []);
});

test("typos: identifiers, file names and urls are never typos", () => {
  const base = times(5, "the loop runs");
  // Control: on its own, "gloop" looks like a typo of "loop".
  assert.deepEqual(typos([...base, "the gloop runs"]), [{ typo: "gloop", fix: "loop", count: 1 }]);
  assert.deepEqual(typos([...base, "the gloop runs", "rename gloopHandler"]), []);
  assert.deepEqual(typos([...base, "the gloop runs", "open src/gloop.ts"]), []);
  assert.deepEqual(typos([...base, "the gloop runs", "see https://gloop.dev/docs"]), []);
  assert.deepEqual(typos([...base, "the gloop runs", "use gloop_v2 here"]), []);
  // Names from the user's files and repos.
  assert.deepEqual(typos([...base, "the gloop runs"], { known: ["/work/gloop/src/index.ts"] }), []);
});

test("typos: brand names written with a capital are never typos", () => {
  const base = times(5, "use the token");
  assert.deepEqual(typos([...base, "tokan is down"]), [{ typo: "tokan", fix: "token", count: 1 }]);
  assert.deepEqual(typos([...base, "tokan is down", "we deploy on Tokan today"]), []);
  // A capital at the start of a sentence says nothing.
  assert.deepEqual(typos([...base, "tokan is down", "Tokan again."]), [{ typo: "tokan", fix: "token", count: 1 }]);
  // Brands and code words in the list.
  assert.deepEqual(typos([...times(5, "the clause is long"), "ask claude", ...times(5, "the codes"), "run codex"]), []);
});

test("typos: code in backticks, fenced blocks and long pastes is skipped", () => {
  const base = times(5, "the function works");
  assert.deepEqual(typos([...base, "call `fucntion` here"]), []);
  assert.deepEqual(typos([...base, "see ```\nfucntion\n``` above"]), []);
  assert.deepEqual(typos([...base, "fucntion " + "word ".repeat(1000)]), []);
});

test("typos: inflections and capitalised words are not typos", () => {
  assert.equal(isInflection("tokens", "token"), true);
  assert.equal(isInflection("baked", "bake"), true);
  assert.equal(isInflection("fucntion", "function"), false);
  assert.deepEqual(typos([...times(5, "the function works"), "Fucntion is broken", "FUCNTION"]), []);
});

test("typos: top 6, most frequent first", () => {
  const words = ["function", "because", "component", "separate", "length", "this", "database"];
  const bad = ["fucntion", "becuase", "componet", "seperate", "lenght", "thsi", "databse"];
  const texts = [];
  words.forEach((w, i) => texts.push(...times(30, `the ${w}`), ...times(i + 1, `the ${bad[i]}`)));
  const t = typos(texts);
  assert.equal(t.length, 6);
  assert.deepEqual(t[0], { typo: "databse", fix: "database", count: 7 });
  assert.ok(!t.some((x) => x.typo === "fucntion"));
});

test("pushback: no, meant and stop", () => {
  const w = computeWords(P(
    "no, that's wrong", "nope", "No.", "don't touch the css", "dont do that", "don’t",
    "now do the footer", "node is broken", "not yet", "nothing changed", "donut chart",
    "i meant the other file", "I mean the header", "that's not what i asked", "thats not what I said", "meaning?",
    "stop", "STOP!", "stop doing that", "stopping point", "please stop", "nonstop",
  ));
  assert.deepEqual(w.pushback, { no: 6, meant: 4, stop: 3, top: "that's not what i asked" });
});

test("pushback top: the user's own most-sent pushback, multi-word first, never a path or key", () => {
  const w = computeWords(P("no", "no", "no", "no bro i meant the navbar", "no bro i meant the navbar", "stop", "no use ~/src/app/page.tsx"));
  assert.equal(w.pushback.top, "no bro i meant the navbar");
  assert.equal(computeWords(P("now do the footer")).pushback.top, null);
});

test("net progress: add against remove or delete", () => {
  const w = computeWords(P("add a button", "Add tests", "added it", "address bar", "remove the logo", "delete old files", "remove and delete", "deleted"));
  assert.deepEqual(w.netProgress, { add: 2, remove: 3 });
});

test("holidays: fixed dates, thanksgiving and easter", () => {
  assert.equal(thanksgiving(2026), 26);
  assert.equal(thanksgiving(2025), 27);
  assert.equal(thanksgiving(2027), 25);
  assert.deepEqual(easter(2026), { month: 4, day: 5 });
  assert.deepEqual(easter(2025), { month: 4, day: 20 });
  assert.deepEqual(easter(2024), { month: 3, day: 31 });
  assert.deepEqual(easter(2027), { month: 3, day: 28 });
  assert.equal(holidayName("2026-11-26"), "thanksgiving");
  assert.equal(holidayName("2026-11-19"), null);
  assert.equal(holidayName("2026-04-05"), "easter");
  assert.equal(holidayName("2026-01-01"), "new year's day");
  assert.equal(holidayName("2026-02-14"), "valentine's day");
  assert.equal(holidayName("2026-10-31"), "halloween");
  assert.equal(holidayName("2026-12-24"), "christmas eve");
  assert.equal(holidayName("2026-12-25"), "christmas");
  assert.equal(holidayName("2026-12-31"), "new year's eve");
  assert.equal(holidayName("2026-07-24"), null);
  assert.equal(holidayName("not a date"), null);
});

const img = await collect({ year: 2026, home: tempHome("images"), now: new Date("2026-12-31T00:00:00Z") });

test("images: claude transcripts and history markers, codex and cline", () => {
  // Claude, Dec 25: 3 history markers, 4 transcript images (u1 twice, so once).
  // The larger count wins: 4. Tool screenshots, sidechains and subagents do
  // not count. Dec 26: 1 history marker, no transcript: 1. 2025 is out.
  // Codex: 1 (a repeated line and a subagent file do not count). Cline: 2.
  assert.equal(img.words.images, 4 + 1 + 1 + 2);
});

test("busiest day names its holiday", () => {
  assert.deepEqual(img.busiestDay, { date: "2026-12-25", prompts: 3, holiday: "christmas" });
  assert.equal(img.words.pushback.no, 1);
});

test("share payload never carries typos", async () => {
  const { buildSharePayload } = await loadSrc("src/share.ts");
  const { demoStats } = await loadSrc("src/demo.ts");
  const s = demoStats(2026);
  assert.equal(s.words.typos.length, 6);
  s.words.typos = [{ typo: "SENTINEL_TYPO_91c2", fix: "SENTINEL_FIX_91c2", count: 1 }];
  const out = JSON.stringify(buildSharePayload(s));
  assert.ok(!out.includes("SENTINEL"));
});
