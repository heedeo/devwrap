// Published stories (/u/:handle): the site plays the CLI story template from a
// share payload. No private field may reach the page, and the page keeps the
// profile text, JSON-LD and links below the story.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadSrc, root } from "./helpers.mjs";

const { buildSharePayload } = await loadSrc("src/share.ts");
const { demoStats } = await loadSrc("src/demo.ts");
const { validatePayload } = await loadSrc("site/src/validate.ts");
const { publishedStats, PUBLISHED_KEYS } = await loadSrc("site/src/published.ts");
const { profileStoryHtml } = await loadSrc("site/src/pages/profile.ts");

const MARK = "SENTINEL_PRIVATE_9c1e";

/** Demo stats with every LOCAL-ONLY field, and every name, set to a marker. */
function poisoned() {
  const s = demoStats(2026);
  s.demo = false;
  s.user.name = MARK;
  s.firstPrompt.text = MARK + " first prompt";
  s.words.topPhrases = [{ text: MARK, count: 9 }];
  s.words.topWords = [{ text: MARK, count: 9 }];
  s.words.typos = [{ typo: MARK, fix: "fix", count: 3 }];
  s.rage.angriest = { text: MARK + " angriest", date: "2026-01-01", agent: "claude" };
  s.rage.topSwears = [{ word: MARK, count: 1 }];
  s.files = [{ name: MARK + ".ts", edits: 3 }];
  s.repos = [{ name: MARK + "-repo", prompts: 1, commits: 1 }];
  s.projects = [{ name: MARK + "-project", kind: "cli", prompts: 1, commits: 1, stack: [MARK] }];
  s.git.biggestCommit.repo = MARK;
  s.authFiles = { count: 1, examples: ["/Users/" + MARK + "/auth.ts"] };
  s.shipped.line = MARK;
  s.archetype.reasons = [MARK];
  s.github = { ...s.github, user: { ...s.github.user, login: MARK.toLowerCase().slice(0, 20) } };
  return s;
}

/** A published entry as the database returns it, from stats that went through the real allowlist and validator. */
function entry(stats, handle = "ash") {
  const payload = validatePayload(JSON.parse(JSON.stringify(buildSharePayload(stats))), 2026);
  return { handle, year: payload.year, payload, x_handle: null, updated_at: 1796300000000 };
}

/** Every key at any depth of a JSON value. */
function keysDeep(v, out = new Set()) {
  if (Array.isArray(v)) v.forEach((x) => keysDeep(x, out));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { out.add(k); keysDeep(x, out); }
  return out;
}

/** The JSON inside <script id="stats">, as the template reads it. */
function statsOf(html) {
  const m = html.match(/<script id="stats" type="application\/json">([\s\S]*?)<\/script>/g);
  assert.equal(m.length, 1, "exactly one stats block");
  return JSON.parse(m[0].replace(/^<script[^>]*>/, "").replace(/<\/script>$/, ""));
}

const LOCAL_ONLY = ["firstPrompt", "words", "topPhrases", "topWords", "typos", "angriest", "topSwears", "files", "repos", "projects", "authFiles", "examples", "github", "user", "reasons", "biggestCommit", "heatmap", "daily", "monthly"];

test("published stats: only allowlisted keys, no private field at any depth", () => {
  const s = publishedStats(entry(poisoned()).payload, "ash");
  assert.deepEqual(Object.keys(s).sort(), [...PUBLISHED_KEYS].sort());
  const keys = keysDeep(s);
  for (const k of LOCAL_ONLY) assert.ok(!keys.has(k), `published stats hold ${k}`);
  assert.ok(!JSON.stringify(s).includes(MARK));
  assert.equal(s.mode, "published");
  assert.equal(s.archetype.line.length > 0, true, "the archetype line comes from the fixed list");
});

test("the served /u/ page: the stats block holds the published keys only, and no marker anywhere", () => {
  const html = profileStoryHtml({ e: entry(poisoned()), rank: { rank: 3, of: 40 }, nonce: "N0NCE" });
  assert.ok(html, "the template hooks are in place");
  const st = statsOf(html);
  assert.deepEqual(Object.keys(st).sort(), [...PUBLISHED_KEYS].sort());
  for (const k of LOCAL_ONLY) assert.ok(!keysDeep(st).has(k), `the page stats hold ${k}`);
  assert.ok(!html.includes(MARK), "a private marker reached the page");
  assert.ok(!html.includes("__STATS_JSON__") && !html.includes("__DW_") && !html.includes("__SHARE_URL__"));
});

test("the served /u/ page keeps the seo profile: h1, json-ld, canonical, og image, hub links", () => {
  const html = profileStoryHtml({ e: entry({ ...demoStats(2026), demo: false }), rank: { rank: 3, of: 40 }, nonce: "N0NCE" });
  assert.match(html, /<link rel="canonical" href="https:\/\/devwrap\.heedeo\.com\/u\/ash">/);
  assert.match(html, /<meta property="og:image" content="https:\/\/devwrap\.heedeo\.com\/og\/ash\.png\?v=/);
  assert.match(html, /<script type="application\/ld\+json" nonce="N0NCE">\{"@context":"https:\/\/schema\.org","@type":"ProfilePage"/);
  assert.match(html, /<h1 class="dwp-h1" id="dwp-h">ash's 2026: \d+ points, /);
  assert.match(html, /href="\/archetypes\/[a-z-]+"/);
  assert.doesNotMatch(html, /name="robots" content="noindex"/, "a real card is indexable");
  // every executable script carries the nonce
  for (const tag of html.match(/<script(?![^>]*type="application\/(?:json|ld\+json)")(?![^>]*type="text\/plain")[^>]*>/g)) assert.match(tag, /nonce="N0NCE"/, tag);
  const demo = profileStoryHtml({ e: entry(demoStats(2026)), rank: { rank: 1, of: 1 }, nonce: "N0NCE" });
  assert.match(demo, /name="robots" content="noindex"/, "demo cards stay out of search");
});

test("text in the data can never act as a template hook", () => {
  const s = { ...demoStats(2026), demo: false };
  s.topModels = [{ name: "x__STATS_JSON__", tokens: 9, messages: 9 }, { name: "y__DW_AFTER__", tokens: 8, messages: 8 }, { name: "z__SHARE_URL__", tokens: 7, messages: 7 }];
  const html = profileStoryHtml({ e: entry(s), rank: { rank: 1, of: 1 }, nonce: "N0NCE" });
  const st = statsOf(html);
  assert.deepEqual(st.topModels, ["x__STATS_JSON__", "y__DW_AFTER__", "z__SHARE_URL__"]);
  assert.equal(html.split('<section class="dwp"').length, 2, "the profile section appears once");
});

test("the story template is default-deny in published mode", () => {
  const t = fs.readFileSync(path.join(root, "src/page/template.html"), "utf8");
  assert.match(t, /if \(PUBMODE \? !d\.pub : d\.pubOnly\) return false;/);
  // slides that need LOCAL-ONLY data never carry the pub flag
  for (const key of ["guess", "pushback", "race", "time", "ghyear", "ghwork"]) {
    const def = t.slice(t.indexOf(`key: "${key}"`), t.indexOf("\n", t.indexOf(`key: "${key}"`)));
    assert.ok(def && !/pub: true/.test(def), `${key} must not run on a published story`);
  }
  // the strip step empties every LOCAL-ONLY field
  const strip = t.slice(t.indexOf("function pubOnly()"), t.indexOf("function who("));
  for (const f of ["S.firstPrompt = null", "w.topPhrases = []", "w.topWords = []", "w.typos = []", "S.rage.angriest = null", "S.projects = []", "S.repos = []", "S.files = []"]) {
    assert.ok(strip.includes(f), `pubOnly() lost: ${f}`);
  }
});
