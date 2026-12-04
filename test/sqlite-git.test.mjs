// Cursor and OpenCode (SQLite, built at test time) and git (a temp repo).
// All data is synthetic.
process.env.TZ = "UTC";

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { loadCollect, tempHome } from "./helpers.mjs";

const { collect } = await loadCollect();
const agent = (s, id) => s.agents.find((a) => a.id === id);

function cursorDbPath(home) {
  const rel = "Cursor/User/globalStorage/state.vscdb";
  if (process.platform === "darwin") return path.join(home, "Library/Application Support", rel);
  if (process.platform === "win32") return path.join(home, "AppData/Roaming", rel);
  return path.join(home, ".config", rel);
}

function makeCursor(home) {
  const file = cursorDbPath(home);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode=WAL; CREATE TABLE cursorDiskKV (key TEXT UNIQUE ON CONFLICT REPLACE, value BLOB)");
  const put = db.prepare("INSERT INTO cursorDiskKV VALUES (?, ?)");
  const ms = (s) => Date.parse(s);
  put.run("composerData:c1", JSON.stringify({
    composerId: "c1", createdAt: ms("2026-05-01T10:00:00Z"), totalLinesAdded: 40,
    modelConfig: { modelName: "composer-2.5" },
    workspaceIdentifier: { id: "w", uri: { fsPath: "/nonexistent/cursor-proj" } },
  }));
  put.run("composerData:c0", JSON.stringify({ composerId: "c0", createdAt: ms("2025-06-01T10:00:00Z"), totalLinesAdded: 999 }));
  put.run("bubbleId:c1:b1", JSON.stringify({ type: 1, createdAt: "2026-05-01T10:00:00Z", text: "make the header sticky" }));
  put.run("bubbleId:c1:b2", JSON.stringify({ type: 2, createdAt: "2026-05-01T10:00:05Z", text: "",
    toolFormerData: { name: "edit_file_v2", params: JSON.stringify({ relativeWorkspacePath: "src/signup/form.tsx" }) } }));
  put.run("bubbleId:c1:b3", JSON.stringify({ type: 1, createdAt: "2026-05-01T10:03:00Z", text: "ok" }));
  put.run("bubbleId:c0:b1", JSON.stringify({ type: 1, createdAt: "2025-06-01T10:00:00Z", text: "old" }));
  put.run("bubbleId:c1:bad", "not json");
  db.close();
}

function makeOpencode(home) {
  const dir = path.join(home, ".local/share/opencode");
  fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, "opencode.db"));
  db.exec(`
    CREATE TABLE session (id TEXT PRIMARY KEY, parent_id TEXT, directory TEXT, time_created INTEGER, summary_additions INTEGER);
    CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, time_updated INTEGER, data TEXT);
    CREATE TABLE part (id TEXT PRIMARY KEY, message_id TEXT, session_id TEXT, time_created INTEGER, time_updated INTEGER, data TEXT);
  `);
  const t = Date.parse("2026-07-01T12:00:00Z");
  db.prepare("INSERT INTO session VALUES (?,?,?,?,?)").run("s1", null, "/nonexistent/oc-proj", t, 12);
  db.prepare("INSERT INTO session VALUES (?,?,?,?,?)").run("s2", "s1", "/nonexistent/oc-proj", t, 3);
  const msg = db.prepare("INSERT INTO message VALUES (?,?,?,?,?)");
  msg.run("m1", "s1", t, t, JSON.stringify({ role: "user", time: { created: t } }));
  msg.run("m2", "s1", t + 1000, t, JSON.stringify({ role: "assistant", modelID: "claude-sonnet-4-5", providerID: "anthropic", cost: 0,
    tokens: { input: 1000, output: 100, reasoning: 0, cache: { read: 5000, write: 0 } }, time: { created: t + 1000 } }));
  msg.run("m3", "s1", t + 2000, t, JSON.stringify({ role: "assistant", modelID: "big-pickle", providerID: "opencode", cost: 0,
    tokens: { input: 70, output: 30, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: t + 2000 } }));
  msg.run("m4", "s1", t + 3000, t, JSON.stringify({ role: "assistant", modelID: "secret-model", providerID: "x", cost: 0.5,
    tokens: { input: 10, output: 10, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: t + 3000 } }));
  msg.run("m5", "s2", t + 4000, t, JSON.stringify({ role: "user", time: { created: t + 4000 } })); // subagent: not a prompt
  const part = db.prepare("INSERT INTO part VALUES (?,?,?,?,?,?)");
  part.run("p1", "m1", "s1", t, t, JSON.stringify({ type: "text", text: "rename the config loader" }));
  part.run("p2", "m1", "s1", t, t, JSON.stringify({ type: "text", text: "synthetic context", synthetic: true }));
  part.run("p3", "m2", "s1", t, t, JSON.stringify({ type: "tool", tool: "edit", state: { input: { filePath: "/nonexistent/oc-proj/src/config.ts" } } }));
  db.close();
}

test("cursor and opencode from SQLite", async () => {
  const home = tempHome();
  makeCursor(home);
  makeOpencode(home);
  const s = await collect({ year: 2026, home });

  const c = agent(s, "cursor");
  assert.equal(c.prompts, 2);
  assert.equal(c.sessions, 1);
  assert.equal(c.tokens, null);
  assert.equal(c.costUSD, null);
  assert.equal(c.note, "Cursor does not keep token counts on disk.");
  assert.deepEqual(c.models, [{ name: "composer-2.5", tokens: 0, messages: 2 }]);
  assert.ok(s.files.some((f) => f.name === "form.tsx"));

  const o = agent(s, "opencode");
  assert.equal(o.prompts, 1);
  assert.equal(o.sessions, 1);
  assert.deepEqual(o.tokens, { input: 1080, output: 140, cacheRead: 5000, cacheWrite: 0 });
  assert.equal(o.unpricedTokens, 100); // big-pickle has no price and cost 0
  // sonnet-4-5: 1000*3e-6 + 100*1.5e-5 + 5000*3e-7 = 0.006, plus reported 0.5
  assert.equal(o.costUSD, 0.52); // full api price beats the 0.51 opencode reported
  assert.equal(s.authFiles.count, 1); // src/signup/form.tsx
  assert.equal(s.tools.find((t) => t.name === "edit").count, 1);
  assert.equal(s.words.yesCount, 1);
});

test("git: author-less repo, agent trailer, lock files, year filter", async (t) => {
  try {
    execFileSync("git", ["--version"], { stdio: "ignore" });
  } catch {
    t.skip("git not installed");
    return;
  }
  const home = tempHome();
  const repo = path.join(home, "work", "demo-repo");
  fs.mkdirSync(repo, { recursive: true });
  const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, ".config"), GIT_CONFIG_NOSYSTEM: "1" };
  const g = (args, date) =>
    execFileSync("git", ["-C", repo, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", ...args], {
      env: date ? { ...env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : env,
      stdio: "ignore",
    });
  g(["init", "-q"]);
  const lines = (n) => Array.from({ length: n }, (_, i) => `line ${i}`).join("\n") + "\n";
  fs.writeFileSync(path.join(repo, "old.ts"), lines(3));
  g(["add", "."]);
  g(["commit", "-q", "-m", "last year"], "2025-12-31T12:00:00Z");
  fs.writeFileSync(path.join(repo, "a.ts"), lines(10));
  fs.writeFileSync(path.join(repo, "package-lock.json"), lines(100));
  g(["add", "."]);
  g(["commit", "-q", "-m", "add a\n\nCo-Authored-By: Claude <noreply@anthropic.com>"], "2026-02-01T12:00:00Z");
  fs.writeFileSync(path.join(repo, "b.ts"), lines(4));
  g(["add", "."]);
  g(["commit", "-q", "-m", "add b"], "2026-02-02T12:00:00Z");

  fs.mkdirSync(path.join(home, ".claude"), { recursive: true });
  fs.writeFileSync(
    path.join(home, ".claude/history.jsonl"),
    JSON.stringify({ display: "set up the repo", timestamp: Date.parse("2026-02-01T11:00:00Z"), project: repo, sessionId: "g1" }) + "\n",
  );

  const s = await collect({ year: 2026, home });
  assert.equal(s.git.repos, 1);
  assert.equal(s.git.commits, 2);
  assert.equal(s.git.added, 14); // package-lock.json excluded
  assert.equal(s.git.agentCommits, 1);
  assert.equal(s.git.agentCommitPct, 50);
  assert.equal(s.git.firstCommit, "2026-02-01");
  assert.equal(s.git.biggestCommit.added, 110); // lock file kept for the biggest commit
  assert.equal(s.git.biggestCommit.repo, "demo-repo");
  assert.deepEqual(s.repos, [{ name: "demo-repo", prompts: 1, commits: 2 }]);
  // No Claude transcripts, so the split window is the full year.
  assert.equal(s.split.totalLines, 14);
  assert.equal(s.split.agentLines, 0);
  assert.deepEqual(s.split.window, { from: "2026-01-01", to: "2026-12-31" });
});
