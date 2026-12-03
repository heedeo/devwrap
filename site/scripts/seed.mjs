// Seed a local board with 20 synthetic cards for pSEO tests. Local only.
//   node scripts/seed.mjs [base]        default base http://127.0.0.1:8787
// The spread is chosen so some pages cross the 5-card index threshold and some
// do not: claude 12 cards, cursor 7, codex 4; marathoner 6, night shift 4;
// claude-opus-5-5 7 cards, gpt-5.5-codex 3. Payloads are re-scored with
// computeScore, so they pass the site's strict validation.
import { loadSrc } from "../../test/helpers.mjs";

const base = (process.argv[2] ?? "http://127.0.0.1:8787").replace(/\/$/, "");
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(base)) throw new Error("seed runs against a local server only");

const { buildSharePayload, ARCHETYPES, BOT_BANDS } = await loadSrc("src/share.ts");
const { demoStats } = await loadSrc("src/demo.ts");
const { computeScore } = await loadSrc("src/score.ts");
const bandOf = (s) => (s >= 85 ? BOT_BANDS[0] : s >= 70 ? BOT_BANDS[1] : s >= 50 ? BOT_BANDS[2] : s >= 30 ? BOT_BANDS[3] : BOT_BANDS[4]);

// [handle, archetype, agents, models, prompts, hours, days, streak, rage, bot, commits]
const CARDS = [
  ["ada-ships", "marathoner", ["claude", "cursor"], ["claude-opus-5-5", "gpt-5.5"], 10247, 994, 290, 41, 120, 18, 1800],
  ["linus-t", "marathoner", ["claude"], ["claude-opus-5-5"], 8120, 760, 310, 88, 40, 12, 2400],
  ["grace-h", "marathoner", ["claude", "codex"], ["claude-opus-5-5", "gpt-5.5-codex"], 6400, 540, 270, 63, 210, 25, 1100],
  ["kenji", "marathoner", ["cursor"], ["claude-sonnet-5"], 3900, 410, 240, 30, 15, 20, 700],
  ["margo", "marathoner", ["claude", "cursor"], ["claude-opus-5-5"], 5100, 480, 260, 52, 90, 30, 950],
  ["dev-oz", "marathoner", ["claude"], ["claude-sonnet-5"], 2900, 300, 220, 25, 60, 15, 520],
  ["nightowl", "night-shift", ["claude", "codex", "cursor"], ["claude-opus-5-5", "gpt-5.5-codex"], 9922, 1312, 248, 19, 742, 22, 2104],
  ["moon-coder", "night-shift", ["claude"], ["claude-opus-5-5"], 4400, 520, 180, 12, 300, 33, 640],
  ["vamp", "night-shift", ["cursor"], ["gpt-5.5"], 2100, 260, 140, 8, 410, 28, 300],
  ["insomnia", "night-shift", ["codex"], ["gpt-5.5-codex"], 1800, 210, 120, 10, 95, 41, 280],
  ["juggler", "multi-agent-juggler", ["claude", "codex", "cursor", "opencode"], ["claude-opus-5-5", "gpt-5.5"], 12000, 1100, 300, 30, 200, 35, 3000],
  ["polite-pat", "polite-one", ["claude"], ["claude-sonnet-5"], 2400, 200, 150, 14, 2, 10, 400],
  ["the-boss", "delegator", ["claude", "cursor"], ["claude-sonnet-5"], 5000, 450, 200, 20, 50, 60, 1500],
  ["essayist", "novelist", ["claude"], ["claude-opus-5-5"], 1500, 260, 110, 9, 10, 8, 200],
  ["wrecker", "bulldozer", ["cursor"], ["gpt-5.5"], 3300, 380, 190, 15, 160, 45, 900],
  ["sat-sun", "weekend-warrior", ["aider"], ["gpt-5.5"], 900, 120, 70, 4, 30, 20, 180],
  ["scalpel", "surgeon", ["claude"], ["claude-sonnet-5"], 2200, 180, 160, 18, 5, 14, 600],
  ["pair-up", "pair-programmer", ["cursor"], ["claude-sonnet-5"], 1200, 140, 100, 7, 20, 18, 250],
  ["duo", "pair-programmer", ["claude", "codex"], ["gpt-5.5"], 1700, 170, 120, 11, 25, 22, 330],
  ["tourist", "pair-programmer", ["gemini"], ["gemini-3-pro"], 140, 12, 9, 2, 3, 30, 4],
];

function payload([, arch, agents, models, prompts, hours, days, streak, rage, bot, commits]) {
  const s = demoStats(2026);
  s.demo = false;
  s.totals.prompts = prompts;
  s.totals.hours = hours;
  s.totals.activeDays = days;
  s.streak = { days: streak, from: "2026-09-01", to: "2026-10-01" };
  s.rage.count = rage;
  s.bot.score = bot;
  s.bot.band = bandOf(bot);
  s.archetype = { ...s.archetype, id: arch, name: ARCHETYPES[arch] };
  const tpl = s.agents[0];
  s.agents = agents.map((id, i) => ({ ...tpl, id, name: id, prompts: Math.floor(prompts / agents.length) - i }));
  s.topModels = models.map((name, i) => ({ name, tokens: 1e6 - i, messages: 100 - i }));
  s.git.commits = commits;
  s.score = computeScore({
    prompts, hours, activeDays: days, streakDays: streak, commits, knownProjects: 6, agents: agents.length, models: models.length + 2,
    languages: 4, splitPct: s.split.agentPct, agentCommitPct: 40, tokensNoCache: 3e7, botScore: bot,
  });
  return buildSharePayload(s);
}

let ipn = 0;
for (const c of CARDS) {
  const r = await fetch(base + "/api/share", {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": `10.7.0.${++ipn}` },
    body: JSON.stringify({ payload: payload(c), handle: c[0] }),
  });
  const b = await r.json().catch(() => null);
  console.log(c[0], r.status, r.status === 200 ? "" : JSON.stringify(b));
}
