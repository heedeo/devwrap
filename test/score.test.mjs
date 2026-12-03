// The devwrapped score. Three synthetic profiles check the tuning ranges.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadCollect, loadSrc, tempHome } from "./helpers.mjs";

const { computeScore, curve } = await loadSrc("src/score.ts");
const { collect } = await loadCollect();

const light = {
  prompts: 120, hours: 9, activeDays: 12, streakDays: 2, commits: 0, knownProjects: 0,
  agents: 1, models: 1, languages: 2, splitPct: null, agentCommitPct: null, tokensNoCache: 200_000, botScore: 25,
};
const medium = {
  prompts: 800, hours: 60, activeDays: 60, streakDays: 5, commits: 150, knownProjects: 2,
  agents: 1, models: 2, languages: 4, splitPct: null, agentCommitPct: 10, tokensNoCache: 3_000_000, botScore: 30,
};
const heavy = {
  prompts: 10_000, hours: 990, activeDays: 170, streakDays: 85, commits: 2_600, knownProjects: 20,
  agents: 4, models: 17, languages: 10, splitPct: 44, agentCommitPct: 41, tokensNoCache: 52_000_000, botScore: 40,
};
const maxed = {
  prompts: 50_000, hours: 5_000, activeDays: 360, streakDays: 200, commits: 10_000, knownProjects: 30,
  agents: 6, models: 20, languages: 15, splitPct: 95, agentCommitPct: 95, tokensNoCache: 5e9, botScore: 0,
};

function check(profile, lo, hi) {
  const s = computeScore(profile);
  assert.equal(s.total, s.parts.reduce((a, p) => a + p.points, 0), "parts sum to total");
  for (const p of s.parts) {
    assert.ok(Number.isInteger(p.points) && p.points >= 0 && p.points <= p.max, p.id);
    assert.ok(p.detail.length > 0);
  }
  assert.ok(s.total >= lo && s.total <= hi, `total ${s.total} not in ${lo}..${hi}`);
  return s;
}

test("light user stays low but gets human points", () => {
  const s = check(light, 10, 30);
  assert.equal(s.tier, "warming up");
  assert.equal(s.parts.find((p) => p.id === "human").points, 8);
});

test("casual user lands around 30 to 50", () => {
  check(medium, 30, 50);
});

test("heavy daily user lands around 75 to 88", () => {
  const s = check(heavy, 75, 88);
  assert.equal(s.tier, "cracked");
  assert.equal(s.parts.find((p) => p.id === "volume").detail, "10,000 prompts, 990 hours");
});

test("the maximum needs everything, including a human bot score", () => {
  assert.equal(computeScore(maxed).total, 100);
  // The same profile with a typical bot score cannot reach 95.
  assert.ok(computeScore({ ...maxed, botScore: 50 }).total < 96);
});

test("curves hit the anchors from the brief", () => {
  const PROMPTS = [[10, 0], [100, 0.15], [1_000, 0.5], [10_000, 0.9], [30_000, 1]];
  assert.equal(Math.round(20 * curve(1_000, PROMPTS, true)), 10);
  assert.equal(Math.round(20 * curve(10_000, PROMPTS, true)), 18);
  // Monotonic.
  let prev = -1;
  for (const x of [0, 5, 50, 500, 5_000, 50_000]) {
    const y = curve(x, PROMPTS, true);
    assert.ok(y >= prev);
    prev = y;
  }
});

test("empty home: score is 1 and tier is warming up", async () => {
  const s = await collect({ year: 2026, home: tempHome() });
  assert.equal(s.score.total, 1);
  assert.equal(s.score.tier, "warming up");
  assert.equal(s.score.parts.length, 6);
});
