// Tests for the terminal flow: username input, remote owner parse, keys,
// block digits, colors, the html fill, and plain output without a TTY.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { loadSrc, root, tempHome } from "./helpers.mjs";

const term = await loadSrc("src/term.ts");
const { ownerFromRemote, pickSuggestion, looksLikeOrg, nameKey, quickRepoDirs, suggestGitHubUser } = await loadSrc("src/remote.ts");
const { renderHtml, shareUrlFor } = await loadSrc("src/html.ts");
const { demoStats } = await loadSrc("src/demo.ts");
const { typingState, applyKey, parseKeys, pasteText, renderPrompt, bigDigits, colorLevel, makePaint, strip, visibleLength, clip, shouldAskPublish, publishKey } = term;

// ---------- username input ----------

test("typing state: live validation while the name is typed", () => {
  const s = (v) => typingState(v).state;
  assert.equal(s(""), "empty");
  for (const v of ["a", "torvalds", "a-b", "@octo", "A1-b2", "x".repeat(39)]) assert.equal(s(v), "valid", v);
  assert.equal(s("octo-"), "partial", "a trailing hyphen can still become valid");
  assert.equal(typingState("octo-").message, "cannot end with a hyphen");
  for (const [v, msg] of [
    ["a b", "letters, numbers and hyphens only"],
    ["oc!to", "letters, numbers and hyphens only"],
    ["a_b", "letters, numbers and hyphens only"],
    ["-a", "cannot start with a hyphen"],
    ["a--b", "no double hyphens"],
    ["x".repeat(40), "39 characters at most"],
  ]) {
    const t = typingState(v);
    assert.equal(t.state, "invalid", v);
    assert.equal(t.message, msg, v);
  }
  assert.equal(typingState("@octo").user, "octo");
});

test("prompt keys: typing, editing, paste, enter and esc", () => {
  const st = { value: "", cursor: 0, suggested: false, error: null };
  const keys = (s) => parseKeys(s).keys.map((k) => applyKey(st, k)).filter(Boolean);
  keys("octx");
  keys("\x7f"); // backspace
  keys("o");
  assert.equal(st.value, "octo");
  keys("\x1b[D\x1b[D"); // left, left
  keys("-");
  assert.deepEqual([st.value, st.cursor], ["oc-to", 3]);
  keys("\x1b[3~"); // delete
  assert.equal(st.value, "oc-o");
  keys("\x01"); // ctrl+a home
  assert.equal(st.cursor, 0);
  keys("\x05\x15"); // end, ctrl+u
  assert.deepEqual([st.value, st.cursor], ["", 0]);
  keys("\x1b[200~ https://github.com/octo-cat/repo \x1b[201~");
  assert.equal(st.value, "octo-cat", "a pasted github url gives its owner");
  keys("\x17"); // ctrl+w deletes the last word
  assert.equal(st.value, "octo-");
  assert.deepEqual(keys("\r"), [], "enter on a partial name does not submit");
  assert.equal(st.error, "cannot end with a hyphen");
  keys("x");
  assert.equal(st.error, null);
  assert.deepEqual(keys("\r"), ["submit"]);
  assert.deepEqual(keys("\x1b"), [], "a lone esc waits: it may start an arrow key");
  assert.deepEqual(applyKey(st, { name: "esc" }), "skip");
  const empty = { value: "", cursor: 0, suggested: false, error: null };
  assert.equal(applyKey(empty, { name: "enter" }), "skip", "enter on an empty box skips");
  const long = { value: "", cursor: 0, suggested: false, error: null };
  applyKey(long, { name: "paste", text: "a".repeat(500) });
  assert.equal(long.value.length, 60, "input is capped");
});

test("a suggestion stays marked until it is edited", () => {
  const st = { value: "octo", cursor: 4, suggested: true, error: null };
  applyKey(st, { name: "left" });
  assert.equal(st.suggested, true, "moving the cursor is not an edit");
  applyKey(st, { name: "backspace" });
  assert.equal(st.suggested, false);
});

test("key parser: arrows, ctrl keys, split sequences and paste", () => {
  const names = (s) => parseKeys(s).keys.map((k) => k.name);
  assert.deepEqual(names("\x1b[A\x1b[B\x1b[C\x1b[D\x1bOH\x1b[F\x1b[3~"), ["up", "down", "right", "left", "home", "end", "delete"]);
  assert.deepEqual(names("\x03\x04\x15\x17\r\x7f"), ["ctrl-c", "ctrl-d", "kill", "word", "enter", "backspace"]);
  assert.deepEqual(parseKeys("ab\x1b"), { keys: [{ name: "char", text: "a" }, { name: "char", text: "b" }], rest: "\x1b" });
  assert.equal(parseKeys("\x1b[").rest, "\x1b[", "a split arrow key waits for the rest");
  assert.equal(parseKeys("\x1b[200~half").rest, "\x1b[200~half", "an open paste waits for its end");
  assert.deepEqual(parseKeys("\x1b[200~x y\x1b[201~").keys, [{ name: "paste", text: "x y" }]);
  assert.deepEqual(parseKeys("\x1b\x1b"), { keys: [{ name: "esc" }], rest: "\x1b" }, "double esc: one esc plus a waiting tail");
});

test("paste text: urls give the owner, other text loses spaces", () => {
  assert.equal(pasteText("https://github.com/torvalds"), "torvalds");
  assert.equal(pasteText("git@github.com:octo/repo.git"), "octo");
  assert.equal(pasteText("  octo \n"), "octo");
});

test("prompt box: placeholder, red state as text, equal widths", () => {
  const p = makePaint(0);
  const empty = renderPrompt({ value: "", cursor: 0, suggested: false, error: null }, p, 40, true);
  assert.equal(empty.length, 6);
  assert.match(empty[0], /add your github year/);
  assert.match(empty[0], /api\.github\.com/, "the box names where the request goes");
  assert.match(empty[2], /github\.com\/█github username/);
  assert.equal(empty[4].trim(), "enter to continue · esc to skip");
  const widths = (lines) => lines.slice(1, 4).map(visibleLength);
  assert.equal(new Set(widths(empty)).size, 1);
  const bad = renderPrompt({ value: "oc!to", cursor: 5, suggested: false, error: null }, p, 40, true);
  assert.match(bad[5], /× letters, numbers and hyphens only/, "with no color, the error is text");
  assert.equal(new Set(widths(bad)).size, 1);
  const sug = renderPrompt({ value: "octo", cursor: 4, suggested: true, source: "user.name", error: null }, p, 40, false);
  assert.match(sug[5], /suggested from your git name and repo remotes/);
  const gu = renderPrompt({ value: "octo", cursor: 4, suggested: true, source: "github.user", error: null }, p, 40, false);
  assert.match(gu[5], /suggested from git config github\.user/);
  const longv = "a".repeat(55);
  assert.equal(new Set(widths(renderPrompt({ value: longv, cursor: 55, suggested: false, error: null }, p, 40, true))).size, 1);
  // With color, an invalid name turns the border red (coral).
  const red = renderPrompt({ value: "a b", cursor: 3, suggested: false, error: null }, makePaint(3), 40, true);
  assert.ok(red[1].includes("38;2;255;77;46"), "red border");
});

// ---------- remote owner ----------

test("owner from remote: https and ssh forms", () => {
  const cases = [
    ["https://github.com/heedeo/devwrap.git", "heedeo"],
    ["https://github.com/heedeo/devwrap", "heedeo"],
    ["https://github.com/heedeo/devwrap/", "heedeo"],
    ["http://www.github.com/Octo-Cat/x.git", "Octo-Cat"],
    ["https://user:ghp_secret@github.com/octo/x.git", "octo"],
    ["git+https://github.com/octo/x.git", "octo"],
    ["git@github.com:octo/x.git", "octo"],
    ["git@github.com:octo/x", "octo"],
    ["github.com:octo/x.git", "octo"],
    ["ssh://git@github.com/octo/x.git", "octo"],
    ["ssh://git@github.com:22/octo/x.git", "octo"],
    ["git://github.com/octo/x.git", "octo"],
    ["  https://github.com/octo/x.git\n", "octo"],
  ];
  for (const [url, owner] of cases) assert.equal(ownerFromRemote(url), owner, url);
  for (const url of [
    "https://gitlab.com/octo/x.git",
    "git@gitlab.com:octo/x.git",
    "https://github.example.com/octo/x.git",
    "https://github.com.evil.io/octo/x.git",
    "https://github.com/octo",
    "https://github.com/-bad/x.git",
    "github-work:octo/x.git",
    "/local/path/repo.git",
    "",
  ]) {
    assert.equal(ownerFromRemote(url), null, url);
  }
});

// ---------- suggestion ----------

const repo = (origin, ...others) => ({ origin, others });

test("suggestion: git config github.user wins", () => {
  assert.deepEqual(pickSuggestion({ githubUser: "octocat", userName: "Someone Else", repos: [repo("heedeo")] }), {
    user: "octocat",
    source: "github.user",
  });
  assert.equal(pickSuggestion({ githubUser: "bad--name", userName: null, repos: [] }), null, "an invalid value is ignored");
});

test("suggestion: an organization owner alone gives no suggestion", () => {
  const repos = [repo("heedeo"), repo("heedeo"), repo("heedeo")];
  assert.equal(pickSuggestion({ githubUser: null, userName: "Arjan Chaudhary", repos }), null);
  assert.equal(pickSuggestion({ githubUser: null, userName: null, repos }), null);
});

test("suggestion: an owner that matches git user.name, spaces removed, any case", () => {
  const repos = [repo("heedeo"), repo("OctoCat"), repo("heedeo"), repo("acme", "octocat")];
  assert.deepEqual(pickSuggestion({ githubUser: null, userName: "Octo Cat", repos }), { user: "OctoCat", source: "user.name" });
  // A handle with a few extra chars still matches a long enough name.
  assert.deepEqual(pickSuggestion({ githubUser: null, userName: "arjanchaudhary", repos: [repo("heedeo"), repo("arjanchaudharyy")] }), {
    user: "arjanchaudharyy",
    source: "user.name",
  });
  assert.equal(pickSuggestion({ githubUser: null, userName: "bob", repos: [repo("bobby")] }), null, "short names match exactly only");
});

test("suggestion: the owner of a fork you push to", () => {
  const repos = [repo("octocat", "facebook"), repo("heedeo"), repo("octocat", "vercel")];
  assert.deepEqual(pickSuggestion({ githubUser: null, userName: null, repos }), { user: "octocat", source: "fork" });
  // An owner that is the source of another fork is an upstream, not you.
  assert.deepEqual(pickSuggestion({ githubUser: null, userName: null, repos: [repo("acme", "bigco"), repo("me", "acme")] }), {
    user: "me",
    source: "fork",
  });
  assert.equal(pickSuggestion({ githubUser: null, userName: null, repos: [repo("acme-labs", "x")] }), null, "org-like names are left out");
});

test("suggestion helpers: org-like names and name keys", () => {
  for (const o of ["acme-labs", "heedeo-hq", "foo-inc", "bar_org", "openai-dev", "zed-industries-oss"]) assert.ok(looksLikeOrg(o), o);
  for (const o of ["octocat", "arjanchaudharyy", "torvalds", "labsy", "dev"]) assert.ok(!looksLikeOrg(o), o);
  assert.equal(nameKey("Octo Cat"), "octocat");
  assert.equal(nameKey("octo-cat.dev_x"), "octocatdevx");
});

function gitIn(dir, ...args) {
  const r = spawnSync("git", args, { cwd: dir, encoding: "utf8", env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", HOME: dir } });
  assert.equal(r.status, 0, r.stderr);
}

/** A temp home with Claude history pointing at repos with the given remotes. */
function homeWith(gitconfig, remotes) {
  const home = tempHome();
  fs.writeFileSync(path.join(home, ".gitconfig"), gitconfig);
  const lines = [];
  remotes.forEach((url, i) => {
    const dir = path.join(home, "code", `r${i}`);
    fs.mkdirSync(dir, { recursive: true });
    gitIn(dir, "init", "-q");
    gitIn(dir, "remote", "add", "origin", url);
    lines.push(JSON.stringify({ display: "hi", timestamp: 1767225600000 + i, project: dir }));
  });
  fs.mkdirSync(path.join(home, ".claude"), { recursive: true });
  fs.writeFileSync(path.join(home, ".claude/history.jsonl"), lines.join("\n") + "\n");
  const cwd = path.join(home, "elsewhere");
  fs.mkdirSync(cwd);
  return { home, cwd };
}

test("quick repo dirs: claude history projects and codex session cwds", () => {
  const { home } = homeWith("", ["https://github.com/a/x.git"]);
  const extra = path.join(home, "code", "codex-proj");
  fs.mkdirSync(extra, { recursive: true });
  const sess = path.join(home, ".codex/sessions/2026/01/02");
  fs.mkdirSync(sess, { recursive: true });
  fs.writeFileSync(
    path.join(sess, "rollout-2026-01-02T10-00-00-abc.jsonl"),
    JSON.stringify({ type: "session_meta", payload: { id: "s1", cwd: extra } }) + "\n",
  );
  const dirs = quickRepoDirs(home, true);
  assert.ok(dirs.includes(path.join(home, "code", "r0")));
  assert.ok(dirs.includes(extra));
});

test("suggestGitHubUser: user.name match, github.user, and no guess for an org", async () => {
  const a = homeWith("[user]\n\tname = Octo Cat\n", [
    "https://github.com/heedeo/one.git",
    "git@github.com:OctoCat/dotfiles.git",
    "https://github.com/heedeo/two.git",
  ]);
  assert.deepEqual(await suggestGitHubUser({ home: a.home, cwd: a.cwd }), { user: "OctoCat", source: "user.name" });

  const b = homeWith("[github]\n\tuser = hubber\n", ["https://github.com/heedeo/one.git"]);
  assert.deepEqual(await suggestGitHubUser({ home: b.home, cwd: b.cwd }), { user: "hubber", source: "github.user" });

  const c = homeWith("[user]\n\tname = Arjan\n", ["https://github.com/heedeo/one.git", "https://github.com/heedeo/two.git"]);
  assert.equal(await suggestGitHubUser({ home: c.home, cwd: c.cwd }), null);
});

// ---------- digits and color ----------

test("block digits: three rows, same width per row", () => {
  for (const s of ["0", "7", "42", "100"]) {
    const rows = bigDigits(s);
    assert.equal(rows.length, 3);
    assert.equal(new Set(rows.map((r) => [...r].length)).size, 1, s);
    assert.equal([...rows[0]].length, s.length * 6 + (s.length - 1));
  }
});

test("color level: truecolor, 256, then plain", () => {
  assert.equal(colorLevel({ COLORTERM: "truecolor", TERM: "xterm-256color" }, true), 3);
  assert.equal(colorLevel({ TERM: "xterm-256color" }, true), 2);
  assert.equal(colorLevel({ TERM: "xterm" }, true), 1);
  assert.equal(colorLevel({ COLORTERM: "truecolor", NO_COLOR: "1" }, true), 0);
  assert.equal(colorLevel({ COLORTERM: "truecolor" }, false), 0, "no tty, no escapes");
  assert.equal(colorLevel({ TERM: "dumb" }, true), 0);
  assert.equal(makePaint(2).fg("#FF4D2E")("x"), "\x1b[38;5;209mx\x1b[39m");
  assert.equal(makePaint(0).grad("abc"), "abc");
});

test("clip: redrawn lines never wrap, escape codes stay whole", () => {
  assert.equal(clip("short", 10), "short");
  assert.equal(clip("abcdefghij", 5), "abcd…");
  const styled = makePaint(3).yellow("github rate limit reached. it resets at 12:30 UTC.");
  const c = clip(styled, 20);
  assert.equal(visibleLength(c), 20);
  assert.ok(c.startsWith("\x1b[38;2;"), "the color code is kept whole");
  assert.ok(c.includes("\x1b[0m"), "the style is reset after the cut");
});

// ---------- html ----------

test("renderHtml fills the stats json and the share url, escaped", () => {
  const tpl = `<script>const S = __STATS_JSON__; const U = "__SHARE_URL__";</script>`;
  const real = { ...demoStats(2026), demo: false };
  real.firstPrompt = { ...real.firstPrompt, text: "</script><b>$&  " };
  const html = renderHtml(tpl, real);
  assert.ok(!html.includes("__STATS_JSON__") && !html.includes("__SHARE_URL__"));
  const url = shareUrlFor(real);
  // The github username from the scan rides after the payload, in the fragment.
  assert.match(url, /^https:\/\/devwrap\.heedeo\.com\/submit#[A-Za-z0-9_-]+\.[A-Za-z0-9-]+$/);
  assert.ok(url.endsWith("." + real.github.user.login));
  assert.ok(html.includes(`const U = "${url}";`));
  assert.ok(!html.includes("</script><b>"), "no early script end");
  assert.ok(html.includes("$&"), "dollar patterns are not expanded");
  assert.ok(!html.includes(" "));
  const back = html.match(/const S = (.*); const U/)[1];
  assert.equal(JSON.parse(back).firstPrompt.text, real.firstPrompt.text);
});

test("renderHtml leaves the share url empty for demo data or a bad payload", () => {
  const tpl = `U="__SHARE_URL__"`;
  assert.equal(renderHtml(tpl, demoStats(2026)), `U=""`);
  const broken = { ...demoStats(2026), demo: false, score: null };
  assert.equal(renderHtml(tpl, broken), `U=""`);
  assert.equal(renderHtml("no placeholder", demoStats(2026)), "no placeholder");
});

// ---------- no tty ----------

const cli = path.join(root, "dist/cli.mjs");
test("without a tty: no prompt, no escape codes, no wait on stdin", { skip: !fs.existsSync(cli) }, () => {
  const home = tempHome();
  const out = path.join(home, "r.html");
  const r = spawnSync(process.execPath, [cli, "--demo", "--no-open", "--out", out], {
    encoding: "utf8",
    timeout: 20_000,
    input: "torvalds\n", // must be ignored: no prompt without a tty
    env: { ...process.env, GITHUB_TOKEN: "", GH_TOKEN: "", HOME: home, CI: "", NO_COLOR: "", COLORTERM: "truecolor" },
  });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!r.stdout.includes("\x1b") && !r.stderr.includes("\x1b"), "plain lines only");
  assert.ok(!r.stdout.includes("add your github year"));
  assert.ok(!r.stderr.includes("fetching"));
  assert.match(r.stderr, /github\s+demo data/);
  assert.match(r.stdout, /devwrap score/);
  assert.match(r.stdout, /tier {2}cracked/);
  assert.match(r.stdout, /wrote your wrapped/);
  assert.ok(fs.existsSync(out));
});

// ---------- the publish question ----------

test("publish question: asked only at a real terminal, for real data, once nothing turns it off", () => {
  const yes = { stdinTTY: true, stdoutTTY: true, ci: false, json: false, dumb: false, demo: false, noPublish: false, hasUrl: true };
  assert.equal(shouldAskPublish(yes), true);
  for (const [k, v] of [["stdinTTY", false], ["stdoutTTY", false], ["ci", true], ["json", true], ["dumb", true], ["demo", true], ["noPublish", true], ["hasUrl", false]])
    assert.equal(shouldAskPublish({ ...yes, [k]: v }), false, k);
});

test("publish question: y is yes; n, enter, esc and ctrl+d are no; other keys wait", () => {
  const ans = (s) => parseKeys(s).keys.map(publishKey);
  assert.deepEqual(ans("yY"), [true, true]);
  assert.deepEqual(ans("nN\r\x04"), [false, false, false, false]);
  assert.deepEqual(ans("\x1b "), [false, null], "esc is no, space waits");
  assert.deepEqual(ans("x\x1b[A\t"), [null, null, null]);
  assert.deepEqual(ans("\x1b[200~y\x1b[201~"), [null], "a paste is not an answer");
});

test("without a tty: real data, no publish question, nothing opens the submit page", { skip: !fs.existsSync(cli) || process.platform === "win32" }, () => {
  const home = tempHome("basic");
  const bin = path.join(home, "bin");
  const log = path.join(home, "open.log");
  fs.mkdirSync(bin);
  for (const name of ["open", "xdg-open"]) {
    fs.writeFileSync(path.join(bin, name), `#!/bin/sh\nprintf '%s\\n' "$@" >> "${log}"\n`, { mode: 0o755 });
  }
  const out = path.join(home, "r.html");
  const r = spawnSync(process.execPath, [cli, "--no-github", "--out", out], {
    encoding: "utf8",
    timeout: 30_000,
    input: "y\n", // must be ignored: no question without a tty
    env: { ...process.env, PATH: bin + path.delimiter + process.env.PATH, GITHUB_TOKEN: "", GH_TOKEN: "", HOME: home, USERPROFILE: home, CI: "", NO_MOTION: "1" },
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(fs.readFileSync(out, "utf8"), /devwrap\.heedeo\.com\/submit#/, "real data has a submit url, so only the tty gate stops the question");
  assert.ok(!r.stdout.includes("publish your card"), "no question without a tty");
  const opened = fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "";
  assert.ok(!opened.includes("/submit"), "the submit page never opens without a yes");
});
