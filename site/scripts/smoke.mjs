// Local smoke test for the site. Needs `npm run dev` running.
//   node scripts/smoke.mjs [base]        default base http://127.0.0.1:8787
// Publishes synthetic cards (demo stats through buildSharePayload, re-scored
// with computeScore so sums and tiers are valid), then sends bad payloads that
// must be rejected. Local only: it refuses a non-local base.
// New handles must be github usernames that exist. Run the worker with
// GITHUB_API_URL pointed at a local stub that answers 404 for "ghost-*" and
// 200 for any other /users/<name>, or real GitHub decides.
import assert from "node:assert/strict";
import { loadSrc } from "../../test/helpers.mjs";

const base = (process.argv[2] ?? "http://127.0.0.1:8787").replace(/\/$/, "");
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(base)) throw new Error("smoke test runs against a local server only");

const { buildSharePayload, shareUrl, ARCHETYPES, BOT_BANDS } = await loadSrc("src/share.ts");
const { demoStats } = await loadSrc("src/demo.ts");
const { computeScore } = await loadSrc("src/score.ts");

const bandOf = (s) => (s >= 85 ? BOT_BANDS[0] : s >= 70 ? BOT_BANDS[1] : s >= 50 ? BOT_BANDS[2] : s >= 30 ? BOT_BANDS[3] : BOT_BANDS[4]);

function synthetic(i, o) {
  const s = demoStats(2026);
  s.demo = true;
  s.totals.prompts = o.prompts;
  s.totals.hours = o.hours;
  s.totals.activeDays = o.days;
  s.streak = { days: o.streak, from: "2026-09-01", to: "2026-10-01" };
  s.rage.count = o.rage;
  s.bot.score = o.bot;
  s.bot.band = bandOf(o.bot);
  const id = Object.keys(ARCHETYPES)[i % 10];
  s.archetype = { ...s.archetype, id, name: ARCHETYPES[id] };
  s.agents = s.agents.slice(0, o.agents).map((a, j, all) => ({ ...a, prompts: Math.floor(o.prompts / all.length) }));
  s.git.commits = o.commits;
  s.score = computeScore({
    prompts: o.prompts, hours: o.hours, activeDays: o.days, streakDays: o.streak, commits: o.commits, knownProjects: 6,
    agents: o.agents, models: 5, languages: 5, splitPct: s.split.agentPct, agentCommitPct: 50, tokensNoCache: 5e7, botScore: o.bot,
  });
  return buildSharePayload(s);
}

const PROFILES = [
  { handle: "nightowl", prompts: 9922, hours: 1312, days: 248, streak: 41, rage: 742, bot: 22, agents: 4, commits: 2104 },
  { handle: "steady-sam", prompts: 4100, hours: 610, days: 300, streak: 120, rage: 80, bot: 12, agents: 2, commits: 900 },
  { handle: "rage-queen", prompts: 2600, hours: 300, days: 120, streak: 9, rage: 1900, bot: 40, agents: 1, commits: 310 },
  { handle: "tourist", prompts: 140, hours: 12, days: 9, streak: 2, rage: 3, bot: 30, agents: 1, commits: 4 },
  { handle: "cyborg-9", prompts: 30000, hours: 2900, days: 350, streak: 200, rage: 50, bot: 78, agents: 4, commits: 6000 },
  { handle: "mid-dev", prompts: 900, hours: 70, days: 60, streak: 6, rage: 40, bot: 35, agents: 2, commits: 160 },
];

// wrangler dev passes cf-connecting-ip through, so each request can look like
// its own client. Cloudflare overwrites this header in production.
let ipn = 0;
const nextIp = () => `10.9.${Math.floor(++ipn / 250)}.${ipn % 250}`;
async function post(body, headers = {}) {
  const r = await fetch(base + "/api/share", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": nextIp(), ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => null) };
}

const tokens = {};
let n = 0;
for (const [i, p] of PROFILES.entries()) {
  const payload = synthetic(i, p);
  const r = await post({ payload, handle: p.handle, x: i === 0 ? "@heedeo" : undefined });
  assert.equal(r.status, 200, `${p.handle}: ${JSON.stringify(r.body)}`);
  assert.equal(r.body.handle, p.handle);
  assert.match(r.body.deleteToken, /^[A-Za-z0-9_-]{32}$/);
  tokens[p.handle] = r.body.deleteToken;
  console.log("published", p.handle, "score", payload.score.total, payload.score.tier);
  n++;
}
console.log("submit url for nightowl:", shareUrl(synthetic(0, PROFILES[0]), base));

const good = synthetic(0, PROFILES[0]);
const clone = () => JSON.parse(JSON.stringify(good));
const bad = [];
const reject = async (name, body, want = 400) => {
  const r = await post(body);
  assert.equal(r.status, want, `${name} should be ${want}, got ${r.status} ${JSON.stringify(r.body)}`);
  bad.push(`${name}: ${r.status} ${r.body?.message ?? r.body?.error}`);
};

let p = clone(); p.score.total += 1;
await reject("wrong sum", { payload: p, handle: "bad-sum" });
p = clone(); p.score.parts[0].points = 25; p.score.total = Math.max(1, p.score.parts.reduce((a, q) => a + q.points, 0));
await reject("part over max", { payload: p, handle: "bad-part" });
p = clone(); p.score.parts[0].max = 25;
await reject("wrong max", { payload: p, handle: "bad-max" });
p = clone(); p.score.tier = "legend";
await reject("wrong tier", { payload: p, handle: "bad-tier" });
p = clone(); p.firstPrompt = { text: "secret" };
await reject("extra payload field", { payload: p, handle: "bad-extra" });
p = clone(); p.totals.repoName = "secret-repo";
await reject("extra nested field", { payload: p, handle: "bad-extra2" });
await reject("extra envelope field", { payload: clone(), handle: "bad-extra3", email: "a@b.c" });
p = clone(); p.totals.prompts = 5_000_000;
await reject("huge prompts", { payload: p, handle: "bad-huge" });
p = clone(); p.totals.hours = 1e9;
await reject("huge hours", { payload: p, handle: "bad-huge2" });
p = clone(); p.totals.prompts = 12.5;
await reject("non-integer", { payload: p, handle: "bad-float" });
p = clone(); p.archetype.name = "<script>alert(1)</script>";
await reject("free text archetype", { payload: p, handle: "bad-arch" });
p = clone(); p.topModels = ["claude <b>"];
await reject("bad model name", { payload: p, handle: "bad-model" });
p = clone(); p.agents.push({ id: "claude", prompts: 1 });
await reject("repeated agent", { payload: p, handle: "bad-agent" });
await reject("handle starts with a hyphen", { payload: clone(), handle: "-ab" });
await reject("underscore in a new handle", { payload: clone(), handle: "bad_handle" });
await reject("double hyphen", { payload: clone(), handle: "bad--handle" });
await reject("not a github user", { payload: clone(), handle: "ghost-nobody" });
await reject("handle with space", { payload: clone(), handle: "bad handle" });
await reject("handle too long", { payload: clone(), handle: "a".repeat(40) });
await reject("reserved handle", { payload: clone(), handle: "admin" });
await reject("slur handle", { payload: clone(), handle: "x-" + Buffer.from("ZmFnZ290", "base64").toString() + "-1" });
await reject("not json", "{nope", 400);
await reject("taken handle", { payload: clone(), handle: "nightowl" }, 409);
await reject("taken handle, wrong token", { payload: clone(), handle: "nightowl", deleteToken: "x".repeat(32) }, 409);

// Republish with the token replaces the row.
p = synthetic(1, { ...PROFILES[0], rage: 999 });
let r = await post({ payload: p, handle: "nightowl", deleteToken: tokens.nightowl });
assert.equal(r.status, 200, JSON.stringify(r.body));
console.log("republish with token: 200");

// Delete: wrong token, then the right one.
const del = (h, t) => fetch(`${base}/api/share/${h}`, { method: "DELETE", headers: { "cf-connecting-ip": nextIp(), ...(t ? { authorization: "Bearer " + t } : {}) } }).then((x) => x.status);
assert.equal((await fetch(base + "/og/mid-dev.png")).status, 200, "og image before delete");
assert.equal(await del("mid-dev", "y".repeat(32)), 403);
assert.equal(await del("mid-dev", tokens["mid-dev"]), 200);
assert.equal(await del("mid-dev", tokens["mid-dev"]), 404);
assert.equal((await fetch(base + "/u/mid-dev")).status, 404);
assert.equal((await fetch(base + "/og/mid-dev.png")).status, 404, "og image is gone after delete");
console.log("delete: wrong token 403, right token 200, again 404, og image 404");

// Rate limit: 8 publish calls per 10 minutes per IP, the 9th is refused.
const codes = [];
for (let i = 0; i < 9; i++) codes.push((await post({ payload: clone(), handle: "bad_rate" }, { "cf-connecting-ip": "10.8.8.8" })).status);
assert.equal(codes[8], 429, "9th call from one IP is rate limited: " + codes.join(","));
console.log("rate limit: calls 1-8 from one IP", codes.slice(0, 8).join(","), "then", codes[8]);

console.log(`\n${n} published. ${bad.length} bad requests rejected:`);
for (const b of bad) console.log("  " + b);
