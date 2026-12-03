// GitHub Copilot, Cline, Roo Code, Kilo Code and Aider, plus rage,
// latestPrompt and topModels. All fixture data is synthetic.
process.env.TZ = "UTC";

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { appBase, loadCollect, root, tempHome } from "./helpers.mjs";

const { collect } = await loadCollect();
const agent = (s, id) => s.agents.find((a) => a.id === id);

// Place the editor fixtures where this platform keeps VS Code style app data.
const home = tempHome("agents2");
fs.cpSync(path.join(root, "test/fixtures/agents2/editor"), appBase(home), { recursive: true });
fs.rmSync(path.join(home, "editor"), { recursive: true, force: true });
const s = await collect({ year: 2026, home });

test("only agents with data are listed, with display names", () => {
  assert.deepEqual(
    s.agents.map((a) => a.id).sort(),
    ["aider", "cline", "copilot", "kilo", "roo"],
  );
  assert.equal(agent(s, "copilot").name, "GitHub Copilot");
  assert.equal(agent(s, "roo").name, "Roo Code");
  assert.equal(agent(s, "kilo").name, "Kilo Code");
});

test("copilot: VS Code journal replay and CLI events", () => {
  const c = agent(s, "copilot");
  assert.equal(c.prompts, 3); // 2 VS Code requests + 1 CLI message; the empty window has none
  assert.equal(c.sessions, 2);
  // CLI shutdown usage. Input includes cache reads, so 5000 - 4000.
  assert.deepEqual(c.tokens, { input: 1000, output: 300, cacheRead: 4000, cacheWrite: 0 });
  assert.match(c.note, /Copilot CLI only/);
  assert.ok(c.costUSD > 0, "claude-sonnet-4.5 is priced as claude-sonnet-4-5");
  assert.ok(c.models.some((m) => m.name === "gpt-4.1" && m.messages === 2));
  const tools = Object.fromEntries(s.tools.map((t) => [t.name, t.count]));
  assert.equal(tools.copilot_readFile, 1);
  assert.equal(tools.bash, 1);
  assert.ok(s.files.some((f) => f.name === "settings.css"));
});

test("cline: VS Code task and CLI task, tokens and reported cost", () => {
  const c = agent(s, "cline");
  assert.equal(c.prompts, 3); // task + user_feedback + CLI task; the 2025 message is out
  assert.equal(c.sessions, 2);
  assert.deepEqual(c.tokens, { input: 1200, output: 300, cacheRead: 2000, cacheWrite: 100 });
  assert.equal(c.costUSD, 0.02);
  assert.deepEqual(c.models.map((m) => m.name), ["claude-sonnet-4-5"]);
  const tools = Object.fromEntries(s.tools.map((t) => [t.name, t.count]));
  assert.equal(tools.newFileCreated, 1);
  assert.equal(tools.execute_command, 1);
});

test("roo and kilo: same layout, other editors, broken file skipped", () => {
  const r = agent(s, "roo");
  assert.equal(r.prompts, 1);
  assert.equal(r.tokens, null);
  assert.equal(r.costUSD, null);
  assert.ok(r.note);
  const k = agent(s, "kilo");
  assert.equal(k.prompts, 2);
  assert.equal(k.sessions, 1);
});

test("aider: input history prompts, chat history sessions and tokens", () => {
  const a = agent(s, "aider");
  assert.equal(a.prompts, 2);
  assert.equal(a.sessions, 1);
  assert.deepEqual(a.tokens, { input: 1500, output: 120, cacheRead: 1000, cacheWrite: 0 });
  assert.equal(a.costUSD, 0.01);
  assert.ok(s.slashCommands.some((c) => c.name === "/add"));
});

test("rage counts and the angriest prompt", () => {
  const r = s.rage;
  // "WHY IS THE TOGGLE STILL BROKEN!!" and "this shit still does not work".
  assert.equal(r.count, 2);
  assert.equal(r.swears, 1);
  assert.equal(r.exclaims, 1);
  assert.equal(r.wtf, 1);
  assert.deepEqual(r.topSwears, [{ word: "shit", count: 1 }]);
  assert.equal(r.angriest.agent, "cline"); // score 3 + 1 beats 1 + 1 + 1
  assert.ok(r.angriest.text.length <= 140);
  assert.equal(r.peakMonth.month, 4);
  assert.ok(r.pct > 0 && r.pct <= 100);
});

test("latestPrompt counts 04:51 as later than 23:12", () => {
  assert.deepEqual(s.latestPrompt, { date: "2026-07-01", time: "04:51", agent: "roo" });
});

test("topModels merges models across agents", () => {
  assert.ok(s.topModels.length <= 6);
  const sonnet = s.topModels.find((m) => m.name === "claude-sonnet-4-5");
  // Cline 3600 + Aider 2620 tokens under one name.
  assert.equal(sonnet.tokens, 3600 + 2620);
  for (let i = 1; i < s.topModels.length; i++) assert.ok(s.topModels[i - 1].tokens >= s.topModels[i].tokens);
});

test("per-agent hours exist and are numbers", () => {
  for (const a of s.agents) assert.equal(typeof a.hours, "number");
});
