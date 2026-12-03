// Your github username is your devwrap name: the handle rules, the github
// user check, the auto-handle publish path and the optional x question.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadSrc } from "./helpers.mjs";

const H = await loadSrc("src/handle.ts");
const SH = await loadSrc("site/src/handle.ts");
const { parseShareRequest } = await loadSrc("site/src/validate.ts");
const { githubUser } = await loadSrc("site/src/ghuser.ts");
const { autoName, runPublish } = await loadSrc("src/publish.ts");
const T = await loadSrc("src/term.ts");
const { buildSharePayload, shareUrl } = await loadSrc("src/share.ts");
const { demoStats } = await loadSrc("src/demo.ts");

// ---------- the rules ----------

test("new claims follow github's login rule", () => {
  for (const ok of ["a", "octocat", "octo-cat", "a1-b2-c3", "x".repeat(39), "9lives"]) assert.equal(SH.claimError(ok), null, ok);
  for (const bad of ["", "-octo", "octo-", "oc--to", "x".repeat(40), "kushal_70", "Octo", "o.k", "o k"]) assert.ok(SH.claimError(bad), bad);
  assert.equal(H.isGitHubLogin("Octo-Cat"), true, "any case is a github login");
  assert.ok(SH.claimError("admin"), "reserved names stay reserved");
});

test("old handles stay readable: underscores and leading hyphens", () => {
  for (const h of ["kushal_70", "arjanchaudharyy", "rage_queen", "-a", "a-"]) {
    assert.equal(H.isHandle(h), true, h);
    assert.equal(SH.handleShapeError(h), null, h);
  }
  assert.equal(H.isHandle("a"), true, "a one-letter github login");
  assert.equal(H.isHandle("_"), false);
  assert.equal(H.isHandle("Ash"), false, "stored handles are lowercase");
});

test("parseShareRequest: lowercased key, display as typed, x sent or not", () => {
  const payload = buildSharePayload({ ...demoStats(2026), demo: false });
  const year = new Date().getUTCFullYear();
  const ok = parseShareRequest({ payload, handle: "@Octo-Cat", x: "@Octo_X" }, year);
  assert.equal(ok.ok, true);
  assert.equal(ok.value.handle, "octo-cat");
  assert.equal(ok.value.display, "Octo-Cat");
  assert.equal(ok.value.x, "Octo_X");
  assert.equal(parseShareRequest({ payload, handle: "octocat" }, year).value.x, undefined, "no x: a republish keeps the stored one");
  assert.equal(parseShareRequest({ payload, handle: "octocat", x: "" }, year).value.x, null);
  assert.equal(parseShareRequest({ payload, handle: "kushal_70" }, year).ok, true, "an old handle may republish");
  assert.equal(parseShareRequest({ payload, handle: "octocat", ref: "Kushal_70" }, year).value.ref, "kushal_70");
  assert.equal(parseShareRequest({ payload, handle: "x".repeat(40) }, year).ok, false);
  assert.equal(parseShareRequest({ payload, handle: "octocat", ref: 5 }, year).ok, false);
  assert.equal(parseShareRequest({ payload, handle: "octocat", x: "a-b" }, year).ok, false, "x names have no hyphens");
  assert.equal(parseShareRequest({ payload, handle: "\u212Aelvin" }, year).ok, false, "the kelvin sign lowercases to k: refused");
});

test("the taken message fits the old CLI's 200 characters, and the report link is a prefilled issue", () => {
  const name = "A" + "b".repeat(38);
  const msg = `@${name} is already on devwrap. if it is you, publish from the computer you used first. if it is not you, report it.`;
  assert.ok(msg.length <= 200);
  const u = SH.reportUrl("Octo-Cat");
  assert.match(u, /^https:\/\/github\.com\/heedeo\/devwrap\/issues\/new\?title=/);
  assert.ok(decodeURIComponent(u).includes("@Octo-Cat"));
});

// ---------- the github user check ----------

/** A fake D1 with one table. */
function fakeDb() {
  const rows = new Map();
  return {
    rows,
    prepare(sql) {
      return {
        bind(...a) {
          return {
            async first() {
              return rows.get(a[0]) ?? null;
            },
            async run() {
              if (/INSERT INTO github_users/.test(sql)) rows.set(a[0], { found: a[1], login: a[2], fetched_at: a[3] });
            },
          };
        },
      };
    },
  };
}

async function withFetch(fn, body) {
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push(String(url));
    return fn(String(url), init);
  };
  try {
    await body(calls);
  } finally {
    globalThis.fetch = real;
  }
}

test("githubUser: only a 404 says no; other answers allow; answers are cached", async () => {
  const env = { DB: fakeDb(), GITHUB_API_URL: "http://stub" };
  const now = 1_000_000_000_000;
  await withFetch(
    async (url) => {
      if (url.endsWith("/users/octocat")) return new Response(JSON.stringify({ login: "OctoCat" }), { status: 200 });
      if (url.endsWith("/users/ghost-nobody")) return new Response("{}", { status: 404 });
      if (url.endsWith("/users/limited")) return new Response("{}", { status: 403 });
      if (url.endsWith("/users/broken")) return new Response("{}", { status: 502 });
      throw new Error("network down");
    },
    async (calls) => {
      assert.deepEqual(await githubUser(env, "octocat", now), { found: true, login: "OctoCat" });
      assert.deepEqual(await githubUser(env, "ghost-nobody", now), { found: false });
      assert.deepEqual(await githubUser(env, "limited", now), { found: null });
      assert.deepEqual(await githubUser(env, "broken", now), { found: null });
      assert.deepEqual(await githubUser(env, "offline", now), { found: null });
      assert.equal(calls.length, 5);
      // Cached: a found user for 7 days, a missing one for 1 hour. "unknown" is never stored.
      assert.deepEqual(await githubUser(env, "octocat", now + 6 * 86_400_000), { found: true, login: "OctoCat" });
      assert.deepEqual(await githubUser(env, "ghost-nobody", now + 30 * 60_000), { found: false });
      assert.equal(calls.length, 5, "both answers came from the cache");
      assert.equal(env.DB.rows.has("limited"), false);
      await githubUser(env, "ghost-nobody", now + 2 * 3_600_000);
      assert.equal(calls.length, 6, "a missing user is asked again after an hour");
    },
  );
});

test("githubUser: a missing table (before migration 0004) still asks github", async () => {
  const env = {
    DB: { prepare: () => ({ bind: () => ({ first: async () => { throw new Error("no such table: github_users"); }, run: async () => { throw new Error("no such table"); } }) }) },
  };
  await withFetch(async () => new Response("{}", { status: 404 }), async () => {
    assert.deepEqual(await githubUser(env, "ghost-nobody"), { found: false });
  });
});

// ---------- the terminal publish path ----------

function deps(o = {}) {
  const log = { names: [], xs: 0, sent: [], notes: [] };
  const answers = [...(o.names ?? [])];
  return {
    log,
    d: {
      askName: async (s) => {
        log.names.push(s);
        return answers.shift() ?? null;
      },
      askX: async () => {
        log.xs++;
        return o.x ?? null;
      },
      send: async (b) => {
        log.sent.push(b);
        const r = (o.replies ?? []).shift();
        return r ?? { ok: true, url: "https://devwrap.heedeo.com/u/" + b.handle.toLowerCase(), handle: b.handle.toLowerCase(), token: "tok_0123456789abcdef" };
      },
      note: (t) => log.notes.push(t),
    },
  };
}

test("autoName: the saved card wins, then the github username, else ask", () => {
  assert.deepEqual(autoName({ handle: "kushal_70", token: "t" }, "octocat"), { handle: "kushal_70", source: "state" });
  assert.deepEqual(autoName(null, "@Octo-Cat"), { handle: "Octo-Cat", source: "github" });
  assert.equal(autoName(null, null), null);
  assert.equal(autoName(null, "not valid!"), null);
});

test("runPublish: a github username from the scan publishes with no name question", async () => {
  const { d, log } = deps({ x: "octo_x" });
  const r = await runPublish({ state: null, github: "Octo-Cat", suggestion: "someone-else", ref: "mira" }, d);
  assert.equal(r.ok, true);
  assert.equal(r.source, "github");
  assert.equal(r.handle, "octo-cat");
  assert.deepEqual(log.names, [], "no name question");
  assert.equal(log.xs, 1, "one x question");
  assert.deepEqual(log.sent, [{ handle: "Octo-Cat", token: null, ref: "mira", x: "octo_x" }]);
});

test("runPublish: skipped github asks once, prefilled with the suggestion; x is optional", async () => {
  const { d, log } = deps({ names: ["octocat"], x: null });
  const r = await runPublish({ state: null, github: null, suggestion: "octocat", ref: null }, d);
  assert.equal(r.ok, true);
  assert.equal(r.source, "prompt");
  assert.deepEqual(log.names, ["octocat"]);
  assert.equal(log.xs, 1);
  assert.equal(log.sent[0].x, null, "enter at the x question sends no x");
});

test("runPublish: esc at the name publishes nothing", async () => {
  const { d, log } = deps({ names: [] });
  assert.deepEqual(await runPublish({ state: null, github: null, suggestion: null, ref: null }, d), { ok: false, next: "cancel" });
  assert.equal(log.sent.length, 0);
  assert.equal(log.xs, 0, "no x question without a name");
});

test("runPublish: a saved card republishes with its token, no questions, x kept", async () => {
  const { d, log } = deps();
  const state = { handle: "kushal_70", token: "tok_saved_0123456789" };
  const r = await runPublish({ state, github: "octocat", suggestion: null, ref: null }, d);
  assert.equal(r.ok, true);
  assert.equal(r.source, "state");
  assert.deepEqual(log.names, []);
  assert.equal(log.xs, 0);
  assert.deepEqual(log.sent, [{ handle: "kushal_70", token: "tok_saved_0123456789", ref: null, x: null }]);
});

test("runPublish: taken prints the message and the report link, then opens /submit", async () => {
  // The browser may hold the token: this person may have published there first.
  const taken = { ok: false, error: "taken", message: "@octocat is already on devwrap.", report: "https://github.com/heedeo/devwrap/issues/new?title=x" };
  const { d, log } = deps({ names: ["octo-two"], x: "me", replies: [taken] });
  const r = await runPublish({ state: null, github: "octocat", suggestion: "octocat", ref: null }, d);
  assert.deepEqual(r, { ok: false, next: "browser" });
  assert.deepEqual(log.names, [], "no second name question");
  assert.equal(log.sent.length, 1);
  assert.ok(log.notes.includes("@octocat is already on devwrap."));
  assert.ok(log.notes.some((n) => n === "report it: " + taken.report));
});

test("runPublish: not a github user asks the name once more, x is asked once", async () => {
  const bad = { ok: false, error: "invalid", message: "there is no github user @octocta." };
  const { d, log } = deps({ names: ["octocat"], x: "me", replies: [bad] });
  const r = await runPublish({ state: null, github: "octocta", suggestion: "octocta", ref: null }, d);
  assert.equal(r.ok, true);
  assert.equal(r.handle, "octocat");
  assert.deepEqual(log.names, [""], "asked once, not prefilled with the bad name");
  assert.equal(log.xs, 1);
  assert.equal(log.sent[1].x, "me");
});

test("runPublish: a name that fails twice stops; a server error opens /submit", async () => {
  const bad = { ok: false, error: "invalid", message: "there is no github user @x." };
  const a = deps({ names: ["nobody-1", "nobody-2"], replies: [bad, bad] });
  assert.deepEqual(await runPublish({ state: null, github: null, suggestion: null, ref: null }, a.d), { ok: false, next: "cancel" });
  assert.equal(a.log.sent.length, 2);
  const b = deps({ replies: [{ ok: false, error: "network", message: "could not reach devwrap.heedeo.com." }] });
  assert.deepEqual(await runPublish({ state: null, github: "octocat", suggestion: null, ref: null }, b.d), { ok: false, next: "browser" });
});

// ---------- the one-line questions ----------

const key = (name, text) => ({ name, text });
function typeIn(f, s, start = "") {
  let v = start;
  for (const c of s) v = T.lineKey(f, v, key("char", c)).value;
  return v;
}

test("x question: optional. enter on empty or esc skips; @ and bad characters drop", () => {
  const f = T.X_FIELD;
  assert.equal(f.label, "x username (enter to skip)");
  assert.equal(T.lineKey(f, "", key("enter")).done, "skip");
  assert.equal(T.lineKey(f, "abc", key("esc")).done, "skip");
  assert.equal(T.lineKey(f, "abc", key("ctrl-c")).done, undefined, "ctrl+c quits in Term, never skips to a publish");
  assert.equal(typeIn(f, "@my-name!"), "myname");
  assert.equal(typeIn(f, "x".repeat(20)).length, 15);
  assert.equal(T.lineKey(f, "my_name", key("enter")).done, "submit");
  assert.equal(T.lineKey(f, "", key("paste", "https://x.com/some_one")).value, "some_one");
});

test("github question: needed. enter on empty waits; case and hyphens stay", () => {
  const f = T.GITHUB_FIELD;
  assert.equal(f.label, "your github username");
  assert.equal(T.lineKey(f, "", key("enter")).done, undefined);
  assert.equal(T.lineKey(f, "octo-", key("enter")).done, undefined, "no trailing hyphen");
  assert.equal(T.lineKey(f, "Octo-Cat", key("enter")).done, "submit");
  assert.equal(T.lineKey(f, "", key("esc")).done, "skip");
  assert.equal(typeIn(f, "Octo_Cat"), "OctoCat");
  assert.equal(T.lineKey(f, "", key("paste", "https://github.com/Octo-Cat")).value, "Octo-Cat");
  assert.equal(T.lineKey(f, "abc", key("backspace")).value, "ab");
});

// ---------- the /submit prefill ----------

test("shareUrl: the github username rides in the fragment, never in the query", () => {
  const p = buildSharePayload({ ...demoStats(2026), demo: false });
  const u = shareUrl(p, undefined, "mira", "Octo-Cat");
  assert.match(u, /^https:\/\/devwrap\.heedeo\.com\/submit\?ref=mira#[A-Za-z0-9_-]+\.Octo-Cat$/);
  assert.ok(!shareUrl(p, undefined, null, "bad name!").split("#")[1].includes("."), "a bad name is left out");
  assert.ok(!shareUrl(p).split("#")[1].includes("."));
});
