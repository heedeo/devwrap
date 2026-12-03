// The share payload is an allowlist. Private text must never reach it.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadSrc, root } from "./helpers.mjs";

const share = await loadSrc("src/share.ts");
const { demoStats } = await loadSrc("src/demo.ts");
const { computeScore, tierOf } = await loadSrc("src/score.ts");
const { buildSharePayload, shareUrl, encodeSharePayload, decodeSharePayload } = share;

const MARK = "SENTINEL_PRIVATE_7f3a";

/** Demo stats with every string that is not allowlisted replaced by a marker. */
function poisoned() {
  const s = demoStats(2026);
  s.user.name = MARK;
  s.firstPrompt.text = MARK + " first prompt";
  s.words.topPhrases = [{ text: MARK, count: 9 }];
  s.words.topWords = [{ text: MARK, count: 9 }];
  s.files = [{ name: MARK + ".ts", edits: 3 }];
  s.repos = [{ name: MARK, prompts: 1, commits: 1 }];
  s.projects = [{ name: MARK, kind: MARK, prompts: 1, commits: 1, stack: [MARK] }];
  s.shipped.line = MARK;
  s.shipped.kinds = [{ kind: MARK, count: 1 }];
  s.rage.angriest = { text: MARK, date: "2026-01-01", agent: "claude" };
  s.rage.topSwears = [{ word: MARK, count: 1 }];
  s.authFiles = { count: 1, examples: ["/Users/" + MARK + "/auth.ts"] };
  s.git.biggestCommit.repo = MARK;
  s.split.method = MARK;
  s.archetype.line = MARK;
  s.archetype.reasons = [MARK];
  s.score.parts.forEach((p) => (p.detail = MARK));
  s.bot.signals = [{ label: MARK, value: MARK, points: 1 }];
  s.agents.forEach((a) => { a.name = MARK; a.note = MARK; a.models = [{ name: MARK, tokens: 1, messages: 1 }]; });
  s.tools = [{ name: MARK, count: 1 }];
  s.slashCommands = [{ name: "/" + MARK, count: 1 }];
  s.languages = [{ name: MARK, edits: 1 }];
  s.gaps = [{ agent: "claude", what: "tokens", window: { from: "a", to: "b" }, note: MARK }];
  s.tips = [MARK];
  s.topModels = [{ name: "claude-opus-5-5", tokens: 1, messages: 1 }, { name: "has space " + MARK, tokens: 1, messages: 1 }];
  return s;
}

test("no private text reaches the payload or the URL", () => {
  const p = buildSharePayload(poisoned());
  const json = JSON.stringify(p);
  assert.ok(!json.includes(MARK), "payload holds a marker: " + json);
  assert.ok(!decodeURIComponent(shareUrl(p)).includes(MARK));
  assert.deepEqual(p.topModels, ["claude-opus-5-5"], "free-text model names are filtered");
});

test("the payload has exactly the allowlisted keys", () => {
  const p = buildSharePayload(demoStats(2026));
  assert.deepEqual(Object.keys(p).sort(), [
    "agents", "archetype", "bot", "days", "demo", "git", "longestSession", "nightOwl", "rage", "score", "shipped", "split",
    "streak", "topModels", "totals", "v", "year",
  ]);
  assert.equal(p.v, 2);
  assert.deepEqual(Object.keys(p.days[0]).sort(), ["a", "d"]);
  assert.ok(p.days[0].d.every((r) => r.length === 5 && r.every((n) => Number.isInteger(n) && n >= 0)), "day rows are 5 counts");
  assert.deepEqual(Object.keys(p.longestSession), ["minutes"]);
  assert.deepEqual(Object.keys(p.score).sort(), ["parts", "tier", "total"]);
  assert.deepEqual(Object.keys(p.score.parts[0]).sort(), ["id", "max", "points"]);
  assert.deepEqual(Object.keys(p.totals).sort(), ["activeDays", "costUSD", "hours", "prompts"]);
  assert.deepEqual(Object.keys(p.agents[0]).sort(), ["id", "prompts"]);
  assert.deepEqual(Object.keys(p.rage).sort(), ["count", "swears"]);
  assert.deepEqual(Object.keys(p.bot).sort(), ["band", "score"]);
  assert.deepEqual(Object.keys(p.archetype).sort(), ["id", "name"]);
  assert.deepEqual(Object.keys(p.shipped), ["title"]);
  assert.equal(p.totals.costUSD, 4994, "cost is rounded");
  assert.equal(p.demo, true);
});

test("the URL carries the data in the fragment and round-trips", () => {
  const p = buildSharePayload(demoStats(2026));
  const url = shareUrl(p);
  assert.ok(url.startsWith("https://devwrap.heedeo.com/submit#"));
  const frag = url.split("#")[1];
  assert.match(frag, /^[A-Za-z0-9_-]+$/, "base64url only");
  assert.deepEqual(decodeSharePayload(frag), p);
  assert.equal(shareUrl(p, "http://127.0.0.1:8787/"), "http://127.0.0.1:8787/submit#" + encodeSharePayload(p));
  // Unicode survives (model names cannot hold it, but the encoder must not break on it).
  const q = { ...p, shipped: { title: "café ü" } };
  assert.deepEqual(decodeSharePayload(encodeSharePayload(q)), q);
});

test("part max values come from score.ts", () => {
  const s = computeScore({
    prompts: 1, hours: 1, activeDays: 1, streakDays: 1, commits: 1, knownProjects: 1, agents: 1,
    models: 1, languages: 1, splitPct: 1, agentCommitPct: 1, tokensNoCache: 1, botScore: 1,
  });
  assert.deepEqual(share.PART_IDS, s.parts.map((p) => p.id));
  for (const p of s.parts) assert.equal(share.PART_MAX[p.id], p.max);
  assert.equal(Object.values(share.PART_MAX).reduce((a, b) => a + b, 0), 100);
  for (const t of [1, 39, 40, 59, 60, 74, 75, 89, 90, 100]) assert.ok(share.TIERS.includes(tierOf(t)));
});

// Parity: the closed sets in share.ts must match the source of truth.
const src = (p) => fs.readFileSync(path.join(root, p), "utf8");

test("archetype ids and names match archetype.ts", () => {
  const text = src("src/archetype.ts");
  const pairs = [...text.matchAll(/id: "([a-z-]+)",\s*name: "([^"]+)"/g)].map((m) => [m[1], m[2]]);
  assert.ok(pairs.length >= 10);
  assert.deepEqual(Object.fromEntries(pairs), share.ARCHETYPES);
});

test("shipped titles match projects.ts", () => {
  const text = src("src/projects.ts");
  const block = text.slice(text.indexOf("const TITLES"), text.indexOf("};", text.indexOf("const TITLES")));
  const titles = new Set([...block.matchAll(/: "([^"]+)"/g)].map((m) => m[1]));
  for (const m of text.matchAll(/title: "([^"]+)"|\? "(the [^"]+)"|\?\? "(the [^"]+)"/g)) titles.add(m[1] ?? m[2] ?? m[3]);
  assert.deepEqual([...titles].sort(), [...share.SHIPPED_TITLES].sort());
});

test("bot bands match bot.ts and agent ids match types.ts", () => {
  const bands = [...src("src/bot.ts").matchAll(/band: "([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(bands)].sort(), [...share.BOT_BANDS].sort());
  const types = src("src/types.ts");
  const union = types.slice(types.indexOf("export type AgentId"), types.indexOf(";", types.indexOf("export type AgentId")));
  const ids = [...union.matchAll(/"([a-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids.sort(), [...share.AGENT_IDS].sort());
});

test("site archetype pages match archetype.ts (id, name, line)", () => {
  const triples = (text) => [...text.matchAll(/id: "([a-z-]+)",\s*name: "([^"]+)",\s*line: "([^"]+)"/g)].map((m) => m.slice(1, 4).join("|")).sort();
  const core = triples(src("src/archetype.ts"));
  assert.equal(core.length, 10);
  assert.deepEqual(triples(src("site/src/hubs.ts")), core);
});

test("story template keeps the hooks the site's /github/:user page uses", () => {
  const t = src("src/page/template.html");
  for (const h of [
    "<title>devwrap</title>", "</head>", "<body>", "__STATS_JSON__", "__SHARE_URL__", "<script>", "<div class=\"dlg\" id=\"dlg\"",
    '<link rel="icon" href="data:,">', "url(data:font/woff2;base64,__GEIST_WOFF2__)", "url(data:font/woff2;base64,__GEIST_PIXEL_WOFF2__)",
  ]) assert.ok(t.includes(h), `template lost the hook ${h}`);
  assert.match(t, /<meta http-equiv="Content-Security-Policy"[^>]*>/);
  assert.match(t, /RAW\.mode === "github"/);
  assert.doesNotMatch(t, / on[a-z]+="/, "inline handlers would break the site's nonce CSP");
});

test("story sound: off by default, web audio only, started from a gesture, storage wrapped", () => {
  const t = src("src/page/template.html");
  assert.match(t, /var SND = \{ want: false,/, "sound starts off");
  assert.doesNotMatch(t, /<audio|new Audio\(|\.(mp3|wav|ogg|m4a)\b/i, "no audio files");
  assert.equal(t.match(/new AC\(\)/g).length, 1, "one place makes the audio context");
  const init = t.slice(t.indexOf("function sndInit()"), t.indexOf("function env("));
  assert.ok(init.includes("new AC()"), "only sndInit makes it");
  // sndInit runs from the toggle click or the first tap or key, never at load
  const calls = t.match(/sndInit\(\)/g).length;
  assert.equal(calls, 3, "declaration, toggle click, first gesture");
  assert.match(t, /\["pointerup", "touchend", "click", "keydown"\]\.forEach\(function \(ev\) \{ document\.addEventListener\(ev, sndArm, true\); \}\)/);
  for (const line of t.split("\n").filter((l) => l.includes("localStorage."))) assert.match(line, /try \{/, line.trim());
  assert.match(t, /master\.gain\.value = 0\.25;/);
  assert.match(t, /function fxOK\(\) \{ return SND\.want && SND\.ctx && !paused\(\) && !RM; \}/, "reduced motion: no event effects");
});
