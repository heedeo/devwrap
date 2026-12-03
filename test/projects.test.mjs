// Project names and kinds, the shipped title, the hang fixes and the time guard.
// All fixture data is synthetic and built at test time.
process.env.TZ = "UTC";

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadCollect, loadSrc, tempHome } from "./helpers.mjs";

const { collect } = await loadCollect();
const { shippedFrom } = await loadSrc("src/projects.ts");
const words = await loadSrc("src/words.ts");

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

test("projects: name sources, generic names, kinds and stack", async () => {
  const home = tempHome();
  const work = path.join(home, "work");
  // alpha: scoped package name, MCP SDK dependency.
  write(path.join(work, "alpha/package.json"), JSON.stringify({
    name: "@acme/shipit-mcp", dependencies: { "@modelcontextprotocol/sdk": "1.0.0" }, devDependencies: { typescript: "5.0.0" },
  }));
  // beta: generic package name "web", so the folder name wins. Next.js app.
  write(path.join(work, "beta/package.json"), JSON.stringify({ name: "web", dependencies: { next: "15.0.0", react: "19.0.0", tailwindcss: "4.0.0" } }));
  // gamma: Cargo package name.
  write(path.join(work, "gamma/Cargo.toml"), '[package]\nname = "fast-grep"\nversion = "0.1.0"\n\n[dependencies]\n');
  // delta: README title, and a Chrome extension manifest one level down.
  write(path.join(work, "delta/README.md"), "# Tab Tamer\n\nKeeps tabs in line.\n");
  write(path.join(work, "delta/ext/manifest.json"), JSON.stringify({ manifest_version: 3, name: "Tab Tamer" }));
  // A source file that must never be read for detection.
  write(path.join(work, "delta/ext/background.js"), "console.log('x')\n");

  const rows = [];
  const add = (dir, n) => {
    for (let i = 0; i < n; i++)
      rows.push({ display: `task ${dir} ${i}`, timestamp: Date.parse(`2026-03-0${i + 1}T10:00:00Z`), project: path.join(work, dir), sessionId: dir });
  };
  add("alpha", 4);
  add("beta", 3);
  add("gamma", 2);
  add("delta", 1);
  write(path.join(home, ".claude/history.jsonl"), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");

  const s = await collect({ year: 2026, home });
  const byName = Object.fromEntries(s.projects.map((p) => [p.name, p]));
  assert.deepEqual(s.projects.map((p) => p.name), ["shipit-mcp", "beta", "fast-grep", "Tab Tamer"]);
  assert.equal(byName["shipit-mcp"].kind, "mcp server");
  assert.ok(byName["shipit-mcp"].stack.includes("mcp"));
  assert.ok(byName["shipit-mcp"].stack.includes("typescript"));
  assert.equal(byName.beta.kind, "next.js app");
  assert.equal(byName.beta.stack[0], "next.js");
  assert.ok(byName.beta.stack.includes("tailwind"));
  assert.equal(byName["fast-grep"].kind, "rust tool");
  assert.equal(byName["Tab Tamer"].kind, "chrome extension");
  assert.equal(byName["shipit-mcp"].prompts, 4);
  for (const p of s.projects) assert.ok(p.stack.length <= 4);
  assert.equal(s.shipped.title, "the full-stack octopus");
  assert.equal(s.shipped.line, "1 mcp server, 1 chrome extension, 1 next.js app and 1 rust tool.");
});

test("shipped: title from the top kind, plurals, and the empty case", () => {
  const a = shippedFrom(["mcp server", "mcp server", "mcp server", "chrome extension", "chrome extension", null]);
  assert.equal(a.title, "the mcp plumber");
  assert.equal(a.line, "3 mcp servers and 2 chrome extensions.");
  assert.deepEqual(a.kinds, [{ kind: "mcp server", count: 3 }, { kind: "chrome extension", count: 2 }]);
  assert.equal(shippedFrom(["cli"]).title, "the terminal tinkerer");
  assert.equal(shippedFrom(["cli"]).line, "1 cli.");
  const none = shippedFrom([null, null]);
  assert.equal(none.title, "the explorer");
  assert.deepEqual(none.kinds, []);
});

test("hang fix: long punctuation runs and huge prompts stay fast", () => {
  const nasty = [
    { text: "a" + ".".repeat(1_000_000) + "b", ts: 0, agent: "claude" },
    { text: "[Image #1 " + "z".repeat(500_000), ts: 0, agent: "claude" },
    { text: ")".repeat(200_000) + "x", ts: 0, agent: "claude" },
    { text: "!".repeat(300_000), ts: 0, agent: "claude" },
  ];
  const t0 = Date.now();
  words.computeWords(nasty);
  words.computeRage(nasty);
  words.phraseKey("x" + ".".repeat(1_000_000) + "y");
  assert.ok(Date.now() - t0 < 2000, `took ${Date.now() - t0} ms`);
});

test("time guard: collect rejects with COLLECT_TIMEOUT", async () => {
  await assert.rejects(collect({ year: 2026, home: tempHome("basic"), timeoutMs: 1 }), (e) => {
    assert.equal(e.code, "COLLECT_TIMEOUT");
    assert.equal(e.name, "CollectTimeoutError");
    return true;
  });
});
