// Tests for the opt-in GitHub year (src/github.ts). Every request goes to a
// mock fetch that answers from synthetic fixtures. No real network.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { loadSrc, root, tempHome } from "./helpers.mjs";

const { fetchGitHub, githubTitle, isValidGitHubUser, GitHubError } = await loadSrc("src/github.ts");
const { demoStats } = await loadSrc("src/demo.ts");

const NOW = new Date("2026-12-03T12:00:00Z");
const TOKEN = "ghp_test_token_never_printed_0000000000";
const fixture = (name) => JSON.parse(fs.readFileSync(path.join(root, "test/fixtures/github", name), "utf8"));

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

/** A mock fetch. `route(url, init)` returns a Response. Every call is recorded. */
function mockFetch(route) {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    return route(new URL(String(url)), init);
  };
  fn.calls = calls;
  return fn;
}

function restRoutes(overrides = {}) {
  return (u) => {
    const q = u.searchParams.get("q") ?? "";
    if (overrides[u.pathname]) return overrides[u.pathname](u);
    if (u.pathname === "/users/octo") return json(fixture("rest-user.json"));
    if (u.pathname === "/users/octo/repos") return json(fixture("rest-repos.json"));
    if (u.pathname === "/search/commits") return json(fixture("rest-search-commits.json"));
    if (u.pathname === "/search/issues" && q.startsWith("type:pr")) return json(fixture("rest-search-prs.json"));
    if (u.pathname === "/search/issues" && q.startsWith("type:issue")) return json(fixture("rest-search-issues.json"));
    return json({ message: "Not Found" }, 404);
  };
}

async function rejects(promise, kind) {
  try {
    await promise;
  } catch (e) {
    assert.ok(e instanceof GitHubError, `expected GitHubError, got ${e}`);
    assert.equal(e.kind, kind, e.message);
    return e;
  }
  assert.fail(`expected a ${kind} error`);
}

// ---------- graphql ----------

test("graphql path: counts, calendar, streak, repos and languages", async () => {
  const f = mockFetch(() => json(fixture("graphql.json")));
  const g = await fetchGitHub("octo", { year: 2026, token: TOKEN, fetch: f, now: NOW });

  assert.equal(f.calls.length, 1);
  const call = f.calls[0];
  assert.equal(call.url, "https://api.github.com/graphql");
  assert.equal(call.init.method, "POST");
  assert.equal(call.init.headers.authorization, `bearer ${TOKEN}`);
  assert.ok(call.init.headers["user-agent"].startsWith("devwrap "));
  assert.ok(call.init.signal, "each request has a timeout signal");
  const body = JSON.parse(call.init.body);
  assert.deepEqual(body.variables, { login: "octo", from: "2026-01-01T00:00:00Z", to: NOW.toISOString() });

  assert.equal(g.source, "graphql");
  assert.deepEqual(g.window, { from: "2026-01-01", to: "2026-12-03" });
  assert.deepEqual(g.user, {
    login: "octo", name: "Octo Cat", avatarUrl: "https://avatars.githubusercontent.com/u/1?v=4",
    createdAt: "2015-04-11T09:12:00Z", followers: 10,
  });
  assert.equal(g.contributions, 30);
  assert.equal(g.commits, 18);
  assert.equal(g.prs, 5);
  assert.equal(g.issues, 3);
  assert.equal(g.reviews, 4);
  assert.equal(g.private, 0);

  // Calendar: 365 days, the 2025 day is ignored.
  assert.equal(g.daily.length, 365);
  assert.equal(g.daily.reduce((a, b) => a + b, 0), 30);
  assert.equal(g.daily[0], 0);
  assert.deepEqual(g.streak, { days: 3, from: "2026-03-02", to: "2026-03-04" });
  assert.deepEqual(g.busiestDay, { date: "2026-03-07", count: 10 });
  assert.deepEqual(g.busiestWeekday, { day: 1, name: "tuesday", count: 11 });
  assert.equal(g.weekendPct, 43.3);

  // The private repo is left out, by name and by language.
  assert.deepEqual(g.topRepos, [
    { name: "octo/widget", commits: 7, stars: 42, language: "TypeScript" },
    { name: "other/lib", commits: 2, stars: 1000, language: "Go" },
  ]);
  assert.ok(!JSON.stringify(g).includes("secret-thing"));
  assert.ok(!g.languages.some((l) => l.name === "Elixir"));
  assert.ok(g.notes.some((n) => n.includes("1 private repo")));

  // Go 10000, TypeScript 9000, Python 5000, CSS 1000 bytes. Ruby repo was not pushed this year.
  assert.deepEqual(g.languages, [
    { name: "Go", pct: 40 }, { name: "TypeScript", pct: 36 }, { name: "Python", pct: 20 }, { name: "CSS", pct: 4 },
  ]);
  assert.equal(g.newRepos, 2);
  assert.equal(g.newRepoStars, 50);
  assert.equal(g.title, "the steady shipper");
  assert.ok(!JSON.stringify(g).includes(TOKEN), "token never in the result");
});

test("graphql path: a past year covers Jan 1 to Dec 31", async () => {
  const f = mockFetch(() => json(fixture("graphql.json")));
  const g = await fetchGitHub("octo", { year: 2025, token: TOKEN, fetch: f, now: NOW });
  const body = JSON.parse(f.calls[0].init.body);
  assert.equal(body.variables.to, "2025-12-31T23:59:59Z");
  assert.deepEqual(g.window, { from: "2025-01-01", to: "2025-12-31" });
});

test("graphql path: top repos are sorted by commits, whatever the api order", async () => {
  const body = fixture("graphql.json");
  body.data.user.contributionsCollection.commitContributionsByRepository.reverse();
  const f = mockFetch(() => json(body));
  const g = await fetchGitHub("octo", { year: 2026, token: TOKEN, fetch: f, now: NOW });
  assert.deepEqual(g.topRepos.map((r) => r.name), ["octo/widget", "other/lib"]);
});

test("graphql path: RATE_LIMITED with HTTP 200 names the reset time", async () => {
  const reset = Date.parse("2026-12-03T12:45:00Z") / 1000;
  const f = mockFetch(() =>
    json(
      { data: { user: null }, errors: [{ type: "RATE_LIMITED", message: "API rate limit exceeded for user ID 1." }] },
      200,
      { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(reset) },
    ),
  );
  const e = await rejects(fetchGitHub("octo", { year: 2026, token: TOKEN, fetch: f, now: NOW }), "rate_limit");
  assert.equal(e.resetAt, "2026-12-03T12:45:00.000Z");
  assert.match(e.message, /resets at 12:45 UTC \(in 45 min\)/);
  assert.ok(!e.message.includes(TOKEN));
});

test("graphql path: unknown user is a not_found error", async () => {
  const f = mockFetch(() => json(fixture("graphql-not-found.json")));
  const e = await rejects(fetchGitHub("nobody-here", { year: 2026, token: TOKEN, fetch: f, now: NOW }), "not_found");
  assert.match(e.message, /nobody-here/);
});

test("graphql path: a rejected token falls back to the public api without the token", async () => {
  const f = mockFetch((u) => (u.pathname === "/graphql" ? json({ message: "Bad credentials" }, 401) : restRoutes()(u)));
  const g = await fetchGitHub("octo", { year: 2026, token: TOKEN, fetch: f, now: NOW });
  assert.equal(g.source, "rest");
  assert.ok(g.notes.some((n) => n.includes("rejected the token")));
  for (const c of f.calls.slice(1)) assert.equal(c.init.headers.authorization, undefined);
});

// ---------- rest ----------

test("rest path: public counts, nulls for what it cannot get", async () => {
  const f = mockFetch(restRoutes());
  const g = await fetchGitHub("@octo", { year: 2026, fetch: f, now: NOW });

  const paths = f.calls.map((c) => new URL(c.url).pathname).sort();
  assert.deepEqual(paths, ["/search/issues", "/search/issues", "/users/octo", "/users/octo/repos"], "no commit search");
  for (const c of f.calls) {
    assert.equal(c.init.headers.authorization, undefined, "no auth header without a token");
    assert.ok(c.init.signal);
  }
  const repos = new URL(f.calls.find((c) => c.url.includes("/repos")).url);
  assert.equal(repos.searchParams.get("per_page"), "100");
  assert.equal(repos.searchParams.get("sort"), "pushed");
  const qs = f.calls.filter((c) => c.url.includes("/search/")).map((c) => new URL(c.url).searchParams.get("q")).sort();
  assert.deepEqual(qs, [
    "type:issue author:octo created:2026-01-01..2026-12-03",
    "type:pr author:octo created:2026-01-01..2026-12-03",
  ]);

  assert.equal(g.source, "rest");
  assert.equal(g.user.login, "octo");
  assert.equal(g.user.followers, 10);
  assert.equal(g.prs, 5);
  assert.equal(g.issues, 2);
  for (const k of ["contributions", "commits", "reviews", "private", "daily", "streak", "busiestDay", "busiestWeekday", "weekendPct"]) {
    assert.equal(g[k], null, `${k} is null without a token`);
  }
  // Own public repos pushed this year, by stars. No per-repo commit counts.
  assert.ok(g.topRepos.length > 0);
  for (const r of g.topRepos) assert.equal(r.commits, null);
  assert.equal(g.topRepos[0].name, "octo/widget");
  assert.ok(g.notes.some((n) => n.includes("commit counts need a token")));
  // Fork and the repo not pushed this year are left out. 900 + 500 KB.
  assert.deepEqual(g.languages, [{ name: "TypeScript", pct: 64.3 }, { name: "Python", pct: 35.7 }]);
  assert.equal(g.newRepos, 2);
  assert.equal(g.newRepoStars, 50);
  assert.equal(typeof g.title, "string");
  assert.ok(g.notes.some((n) => n.includes("without a token")));
});

test("rest path: commit search noise never becomes a commit count", async () => {
  // GitHub's commit search matched 11,016 octocat commits in 2026, all in other people's repos.
  const noisy = { total_count: 11016, incomplete_results: false, items: [{ repository: { full_name: "someone/else", owner: { login: "someone" }, private: false } }] };
  const f = mockFetch(restRoutes({ "/search/commits": () => json(noisy) }));
  const g = await fetchGitHub("octo", { year: 2026, fetch: f, now: NOW });
  assert.equal(g.commits, null);
  assert.ok(!g.topRepos.some((r) => r.name === "someone/else"));
  assert.ok(!f.calls.some((c) => c.url.includes("/search/commits")));
});

test("rest path: a full repo page that may go on leaves new repos unknown", async () => {
  const one = fixture("rest-repos.json")[0];
  const page = Array.from({ length: 100 }, (_, i) => ({ ...one, full_name: `octo/r${i}`, pushed_at: "2026-10-01T00:00:00Z" }));
  const f = mockFetch(restRoutes({ "/users/octo/repos": () => json(page) }));
  const g = await fetchGitHub("octo", { year: 2026, fetch: f, now: NOW });
  assert.equal(g.newRepos, null);
  assert.equal(g.newRepoStars, null);
});

test("rest path: an incomplete search gives null, never a partial count", async () => {
  const partial = { ...fixture("rest-search-prs.json"), incomplete_results: true };
  const f = mockFetch((u) => {
    const q = u.searchParams.get("q") ?? "";
    if (u.pathname === "/search/issues" && q.startsWith("type:pr")) return json(partial);
    return restRoutes()(u);
  });
  const g = await fetchGitHub("octo", { year: 2026, fetch: f, now: NOW });
  assert.equal(g.prs, null);
  assert.equal(g.issues, 2);
});

test("rest path: a search rate limit keeps the profile and nulls the counts", async () => {
  const limited = () => json({ message: "API rate limit exceeded" }, 403, { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1796301000" });
  const f = mockFetch(restRoutes({ "/search/issues": limited }));
  const g = await fetchGitHub("octo", { year: 2026, fetch: f, now: NOW });
  assert.equal(g.user.login, "octo");
  assert.equal(g.commits, null);
  assert.equal(g.prs, null);
  assert.equal(g.issues, null);
  assert.ok(g.notes.some((n) => n.includes("search limit")));
});

test("rest path: 404 is a not_found error", async () => {
  const f = mockFetch(() => json({ message: "Not Found" }, 404));
  const e = await rejects(fetchGitHub("nobody-here", { year: 2026, fetch: f, now: NOW }), "not_found");
  assert.match(e.message, /no github user named "nobody-here"/);
  assert.equal(f.calls.length, 1, "stops after the profile call");
});

test("rest path: an organization is not a user", async () => {
  const f = mockFetch(() => json({ ...fixture("rest-user.json"), type: "Organization" }));
  await rejects(fetchGitHub("octo", { year: 2026, fetch: f, now: NOW }), "not_found");
});

// ---------- errors ----------

test("403 rate limit names the reset time", async () => {
  const reset = Date.parse("2026-12-03T12:30:00Z") / 1000;
  const f = mockFetch(() =>
    json({ message: "API rate limit exceeded" }, 403, { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(reset) }),
  );
  const e = await rejects(fetchGitHub("octo", { year: 2026, fetch: f, now: NOW }), "rate_limit");
  assert.equal(e.status, 403);
  assert.equal(e.resetAt, "2026-12-03T12:30:00.000Z");
  assert.match(e.message, /resets at 12:30 UTC \(in 30 min\)/);
  assert.match(e.message, /GITHUB_TOKEN/);
});

test("429 with retry-after is a rate limit too", async () => {
  const f = mockFetch(() => json({ message: "slow down" }, 429, { "retry-after": "120" }));
  const e = await rejects(fetchGitHub("octo", { year: 2026, token: TOKEN, fetch: f, now: NOW }), "rate_limit");
  assert.equal(e.resetAt, "2026-12-03T12:02:00.000Z");
  assert.match(e.message, /in 2 min/);
  assert.ok(!e.message.includes(TOKEN));
});

test("a 403 without rate limit headers is a plain http error", async () => {
  const f = mockFetch(() => json({ message: "Forbidden" }, 403, { "x-ratelimit-remaining": "40" }));
  await rejects(fetchGitHub("octo", { year: 2026, fetch: f, now: NOW }), "http");
});

test("network errors and timeouts are clear, and never show the token", async () => {
  const down = mockFetch(() => {
    throw new TypeError("fetch failed");
  });
  const e1 = await rejects(fetchGitHub("octo", { year: 2026, token: TOKEN, fetch: down, now: NOW }), "network");
  assert.ok(!e1.message.includes(TOKEN));

  // A fetch that only ends when the timeout signal fires.
  const hang = (url, init) =>
    new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason)));
  const e2 = await rejects(fetchGitHub("octo", { year: 2026, fetch: hang, now: NOW, timeoutMs: 30 }), "timeout");
  assert.match(e2.message, /did not answer/);
});

test("usernames follow github's rule, and a bad one makes no request", async () => {
  for (const ok of ["a", "torvalds", "a-b", "A1-b2-c3", "x".repeat(39)]) assert.ok(isValidGitHubUser(ok), ok);
  for (const bad of ["", "-a", "a-", "a--b", "a b", "a_b", "x".repeat(40), "../etc", "a/b", null, 42]) {
    assert.ok(!isValidGitHubUser(bad), String(bad));
  }
  const f = mockFetch(() => json({}));
  await rejects(fetchGitHub("bad--name", { year: 2026, fetch: f, now: NOW }), "invalid_input");
  await rejects(fetchGitHub("octo", { year: 2027, fetch: f, now: NOW }), "invalid_input");
  assert.equal(f.calls.length, 0);
});

// ---------- title ----------

test("title rules pick the first match", () => {
  const base = {
    version: 1, year: 2026, source: "graphql", window: { from: "2026-01-01", to: "2026-12-03" },
    user: { login: "x", name: null, avatarUrl: null, createdAt: null, followers: null },
    contributions: 300, commits: 250, prs: 10, issues: 5, reviews: 5, private: 0,
    daily: null, streak: null, busiestDay: null, busiestWeekday: null, weekendPct: 10,
    topRepos: [], languages: [], newRepos: 1, newRepoStars: 0, notes: [],
  };
  const t = (o) => githubTitle({ ...base, ...o });
  assert.equal(t({ contributions: 0 }), "the quiet year");
  assert.equal(t({ prs: 120, commits: 300 }), "the pr machine");
  assert.equal(t({ reviews: 150 }), "the gatekeeper");
  assert.equal(t({ issues: 60 }), "the bug hunter");
  assert.equal(t({ weekendPct: 40 }), "the weekend committer");
  assert.equal(t({ streak: { days: 61, from: "2026-01-01", to: "2026-03-02" } }), "the streak keeper");
  assert.equal(t({ newRepoStars: 900 }), "the star collector");
  assert.equal(t({ newRepos: 20 }), "the repo factory");
  assert.equal(t({ topRepos: [{ name: "x/app", commits: 240, stars: 1, language: "Go" }] }), "the solo founder");
  assert.equal(t({}), "the steady shipper");
  // Unknown numbers never match a rule, and never read as zero.
  assert.equal(t({ contributions: null, commits: null, prs: 0, issues: 0, reviews: null, weekendPct: null }), "the steady shipper");
  assert.equal(t({ contributions: null, commits: 0, prs: 0, issues: 0, reviews: null, weekendPct: null }), "the quiet year");
  assert.equal(t({ commits: null, prs: 150 }), "the steady shipper");
  assert.equal(t({ prs: null, issues: 60 }), "the steady shipper");
});

// ---------- worker safety, demo, cli ----------

test("github.ts uses no node apis, so the worker can import it", () => {
  const src = fs.readFileSync(path.join(root, "src/github.ts"), "utf8");
  assert.ok(!/from\s+["']node:/.test(src), "no node: imports");
  assert.ok(!/\bprocess\./.test(src), "no process");
  assert.ok(!/\bBuffer\b/.test(src), "no Buffer");
  assert.ok(!/\brequire\(/.test(src), "no require");
  const imports = src.match(/^import .*$/gm) ?? [];
  for (const i of imports) assert.match(i, /^import type /, i);
});

test("demo stats carry a synthetic github year", () => {
  const g = demoStats(2026).github;
  assert.equal(g.user.login, "demo");
  assert.equal(g.daily.length, 365);
  assert.equal(g.contributions, g.daily.reduce((a, b) => a + b, 0));
  assert.ok(g.commits > 0);
  assert.equal(g.contributions, g.commits + g.prs + g.issues + g.reviews + g.private);
  assert.equal(typeof g.title, "string");
});

const cli = path.join(root, "dist/cli.mjs");
const run = (args, env = {}) =>
  spawnSync(process.execPath, [cli, ...args], {
    encoding: "utf8",
    timeout: 60_000,
    env: { ...process.env, GITHUB_TOKEN: "", GH_TOKEN: "", HOME: tempHome(), USERPROFILE: tempHome(), ...env },
  });

test("cli --demo without a name keeps demo github data and makes no request", { skip: !fs.existsSync(cli) }, () => {
  // Never pass a valid name to the built CLI here: --demo fetches a name it is given.
  const r = run(["--demo", "--json"]);
  assert.equal(r.status, 0, r.stderr);
  const s = JSON.parse(r.stdout);
  assert.equal(s.github.user.login, "demo");
  assert.ok(!r.stderr.includes("fetching"));
  const off = JSON.parse(run(["--demo", "--json", "--no-github"]).stdout);
  assert.equal(off.github, null);
});

test("cli warns on a bad username and still finishes", { skip: !fs.existsSync(cli) }, () => {
  const r = run(["--json", "--github", "bad--name"]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /github skipped: "bad--name" is not a valid github username/);
  assert.ok(!r.stderr.includes("fetching"), "no request for a bad name");
  assert.equal(JSON.parse(r.stdout).github, null);
});
