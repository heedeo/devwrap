// Tests for the data layer. Run: npm test (or: node --test test/).
// The helper bundles src/collect.ts with esbuild into a temp folder, so these
// tests do not need dist/ or src/cli.ts. All fixture data is synthetic.
process.env.TZ = "UTC";

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadCollect, tempHome } from "./helpers.mjs";

const { collect } = await loadCollect();
const agent = (s, id) => s.agents.find((a) => a.id === id);

const basic = await collect({ year: 2026, home: tempHome("basic"), now: new Date("2026-12-01T00:00:00Z") });

test("claude prompts come from history.jsonl only, with the year boundary", () => {
  const c = agent(basic, "claude");
  // 8 history lines: 1 in 2025 (23:59:59 on Dec 31) is out, 7 are in.
  // The transcript user lines (text and tool_result) are not added.
  assert.equal(c.prompts, 7);
  assert.equal(c.sessions, 3);
  assert.equal(c.window.from, "2026-01-01");
  // 24.5 min of gaps under 30 min, plus 2 min for each of 7 prompts.
  assert.equal(c.hours, 1);
  assert.deepEqual(basic.slashCommands, [{ name: "/review", count: 1 }]);
  assert.equal(basic.firstPrompt.date, "2026-01-01");
  assert.equal(basic.firstPrompt.time, "00:00");
  assert.ok(basic.firstPrompt.text.length <= 140);
});

test("claude usage is deduped by message.id + requestId across files", () => {
  const c = agent(basic, "claude");
  // msg_1 appears 3 times (2 lines in one file, 1 in a subagent file). msg_2 once. msg_3 is unknown.
  assert.deepEqual(c.tokens, { input: 200_010, output: 100_020, cacheRead: 2_000_000, cacheWrite: 400_000 });
  const sonnet = c.models.find((m) => m.name === "claude-sonnet-4-5-20250929");
  assert.equal(sonnet.messages, 2);
  // Tools are deduped by tool_use id: Write appears in 2 files but counts once.
  const tools = Object.fromEntries(basic.tools.map((t) => [t.name, t.count]));
  assert.equal(tools.Write, 1);
  assert.equal(tools.Edit, 1);
  assert.equal(tools.Bash, 1);
  assert.equal(basic.files.find((f) => f.name === "login.ts").edits, 1);
});

test("pricing: date suffix lookup, and unknown models go to unpricedTokens", () => {
  const c = agent(basic, "claude");
  // sonnet-4-5: 200k in * 3e-6 + 100k out * 1.5e-5 + 2M cr * 3e-7 + 400k cw * 3.75e-6 = 4.2
  assert.equal(c.costUSD, 4.2);
  assert.equal(c.unpricedTokens, 30); // mystery-model-1: 10 + 20
  // cache saved: 2M * (3e-6 - 3e-7) = 5.4
  assert.ok(basic.totals.cacheSavedUSD >= 5.4);
});

test("claude token window and gap for deleted transcripts", () => {
  const c = agent(basic, "claude");
  assert.deepEqual(c.tokenWindow, { from: "2026-03-02", to: "2026-03-02" });
  const gap = basic.gaps.find((g) => g.agent === "claude");
  assert.equal(gap.what, "tokens");
  assert.deepEqual(gap.window, { from: "2026-01-01", to: "2026-03-01" });
  assert.match(gap.note, /30 days/);
  assert.ok(basic.tips.some((t) => t.includes('"cleanupPeriodDays": 0')));
});

test("codex: seconds timestamps, cached input subtracted, last cumulative total", () => {
  const x = agent(basic, "codex");
  assert.equal(x.prompts, 2);
  assert.equal(x.sessions, 1);
  assert.equal(x.window.from, "2026-03-05");
  // Final cumulative: input 3000 (incl. 1000 cached), output 300 (incl. reasoning).
  assert.deepEqual(x.tokens, { input: 2000, output: 300, cacheRead: 1000, cacheWrite: 0 });
  assert.equal(x.models[0].name, "gpt-5");
  assert.equal(x.models[0].messages, 2); // the repeated equal total is skipped
  const tools = Object.fromEntries(basic.tools.map((t) => [t.name, t.count]));
  assert.equal(tools.apply_patch, 1);
  assert.ok(basic.files.some((f) => f.name === "session.ts"));
});

test("gemini fixture is read", () => {
  const g = agent(basic, "gemini");
  assert.equal(g.prompts, 2);
  assert.equal(g.sessions, 1);
  assert.deepEqual(g.tokens, { input: 300, output: 50, cacheRead: 200, cacheWrite: 0 });
  assert.equal(g.unpricedTokens, 550);
});

test("words, auth files and derived stats", () => {
  const w = basic.words;
  assert.equal(w.continueCount, 3);
  assert.equal(w.yesCount, 1);
  assert.equal(w.pleaseCount, 2);
  assert.equal(w.thanksCount, 2);
  assert.equal(w.brokenCount, 1);
  assert.equal(w.questionCount, 1);
  assert.deepEqual(w.topPhrases[0], { text: "continue", count: 3 });
  for (const p of w.topPhrases) assert.ok(p.text.length <= 40);
  assert.equal(basic.authFiles.count, 1); // src/auth/login.ts (session.ts no longer counts)
  for (const e of basic.authFiles.examples) assert.ok(e.split("/").length <= 2);
  assert.equal(basic.daily.length, 365);
  assert.equal(basic.daily[0], 5);
  assert.equal(basic.heatmap.length, 7);
  assert.equal(basic.totals.prompts, 11);
  assert.ok(basic.bot.score >= 0 && basic.bot.score <= 100);
  assert.equal(basic.bot.signals.length, 5);
  assert.ok(basic.archetype.reasons.length >= 2 && basic.archetype.reasons.length <= 3);
  assert.equal(basic.longestSession.agent, "claude");
  assert.equal(basic.longestSession.minutes, 25); // 00:00:30 to 00:25:00
  // Agents are sorted by prompts.
  assert.deepEqual(basic.agents.map((a) => a.id), ["claude", "codex", "gemini"]);
});

test("privacy: no full paths in files, repos or auth examples", () => {
  for (const f of basic.files) assert.ok(!f.name.includes("/"));
  for (const r of basic.repos) assert.ok(!r.name.includes("/"));
  const json = JSON.stringify({ ...basic, words: null, firstPrompt: null });
  assert.ok(!json.includes("/nonexistent/"), "no cwd or file path leaks into Stats");
});

test("empty home gives valid Stats with zero agents", async () => {
  const s = await collect({ year: 2026, home: tempHome() });
  assert.equal(s.version, 1);
  assert.deepEqual(s.agents, []);
  assert.equal(s.totals.prompts, 0);
  assert.equal(s.firstPrompt, null);
  assert.equal(s.streak, null);
  assert.equal(s.git, null);
  assert.equal(s.split, null);
  assert.equal(s.daily.length, 365);
  assert.equal(s.monthly.length, 12);
  assert.equal(s.bot.verdict, "allow");
  assert.ok(s.archetype.name);
});

test("broken or missing providers do not crash the run", async () => {
  const home = tempHome("basic");
  // Garbage where SQLite files and JSONL should be.
  const cursorDb =
    process.platform === "darwin"
      ? path.join(home, "Library/Application Support/Cursor/User/globalStorage/state.vscdb")
      : process.platform === "win32"
        ? path.join(home, "AppData/Roaming/Cursor/User/globalStorage/state.vscdb")
        : path.join(home, ".config/Cursor/User/globalStorage/state.vscdb");
  fs.mkdirSync(path.dirname(cursorDb), { recursive: true });
  fs.writeFileSync(cursorDb, "this is not a database");
  fs.mkdirSync(path.join(home, ".local/share/opencode"), { recursive: true });
  fs.writeFileSync(path.join(home, ".local/share/opencode/opencode.db"), "nope");
  fs.appendFileSync(path.join(home, ".codex/history.jsonl"), "{not json\n\n[]\n");
  fs.writeFileSync(path.join(home, ".gemini/tmp/abc123/chats/session-bad.json"), "{");
  const s = await collect({ year: 2026, home });
  assert.equal(agent(s, "claude").prompts, 7);
  assert.equal(agent(s, "codex").prompts, 2);
  assert.equal(agent(s, "cursor"), undefined);
  assert.equal(agent(s, "opencode"), undefined);
});

test("no retention tip when cleanupPeriodDays is 0", async () => {
  const home = tempHome("basic");
  fs.writeFileSync(path.join(home, ".claude/settings.json"), JSON.stringify({ cleanupPeriodDays: 0 }));
  const s = await collect({ year: 2026, home });
  assert.ok(!s.tips.some((t) => t.includes("cleanupPeriodDays")));
});

test("per-day counts add up to the card totals, so an honest card is never suspect", async () => {
  const { bounded } = await (await import("./helpers.mjs")).loadSrc("src/metrics.ts");
  const m = bounded(2026, basic.perDay);
  assert.ok(basic.perDay.length > 0);
  assert.equal(m.prompts, basic.totals.prompts, "sum of per-day prompts");
  assert.equal(m.activeDays, basic.totals.activeDays, "days with any data");
  assert.equal(m.longestStreak, basic.streak ? basic.streak.days : 0, "streak from days with prompts");
  assert.equal(m.tokens, basic.totals.tokensNoCache, "fresh tokens per day add up");
  for (const a of basic.perDay)
    for (const r of a.d) {
      assert.equal(r.length, 5);
      assert.ok(r.every((n) => Number.isInteger(n) && n >= 0));
      assert.ok(r[4] <= 1440, "minutes fit in a day");
    }
});
