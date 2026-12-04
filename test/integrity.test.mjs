// The integrity layer: per-day counts, private bounds, frozen days, suspect
// withholding, the clean-row rule, rank bands and the recruit rule.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadSrc } from "./helpers.mjs";

const I = await loadSrc("site/src/integrity.ts");
const M = await loadSrc("src/metrics.ts");
const { validatePayload } = await loadSrc("site/src/validate.ts");
const { buildSharePayload } = await loadSrc("src/share.ts");
const { demoStats } = await loadSrc("src/demo.ts");

// Test bounds only. The real numbers live in the DW_BOUNDS secret.
const B = { dayPrompts: 100, dayTokens: 1000, daySessions: 10, dayAllPrompts: 150, tokensPerPrompt: 50, promptsPerHour: 40 };
const NOW = Date.UTC(2026, 5, 30, 12); // 2026-06-30
const doy = (m, d) => M.doyOf(2026, `2026-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`);

test("metrics: active days, monday weeks, streak, agents, tokens", () => {
  // Mon 2026-06-01 .. Wed 06-03 in a row, then Mon 06-08. Codex on 06-03 only.
  const days = [
    { a: "claude", d: [[doy(6, 1), 1, 5, 100, 30], [doy(6, 2), 1, 5, 100, 30], [doy(6, 3), 1, 5, 100, 30], [doy(6, 8), 1, 5, 100, 30]] },
    { a: "codex", d: [[doy(6, 3), 1, 0, 50, 0]] },
  ];
  const b = M.bounded(2026, days);
  assert.equal(b.activeDays, 4);
  assert.equal(b.activeWeeks, 2, "06-01..06-03 is one monday week, 06-08 the next");
  assert.equal(b.longestStreak, 3);
  assert.equal(b.agentsUsed, 2);
  assert.equal(b.prompts, 20);
  assert.equal(b.tokens, 450);
  // A day with tokens but no prompts is active, but does not extend a streak.
  const t = M.bounded(2026, [{ a: "claude", d: [[doy(6, 1), 1, 5, 0, 1], [doy(6, 2), 0, 0, 9, 0], [doy(6, 3), 1, 5, 0, 1]] }]);
  assert.equal(t.activeDays, 3);
  assert.equal(t.longestStreak, 1);
});

test("metrics: token bands, never exact", () => {
  assert.equal(M.tokenBand(0), "under 1M");
  assert.equal(M.tokenBand(999_999), "under 1M");
  assert.equal(M.tokenBand(1_000_000), "1M+");
  assert.equal(M.tokenBand(12_000_000), "10M+");
  assert.equal(M.tokenBand(250_000_000), "100M+");
  assert.equal(M.tokenBand(4_000_000_000), "1B+");
  assert.equal(M.tokenBandIndex(0), 0);
  assert.equal(M.tokenBandIndex(4_000_000_000), 4);
});

test("bounds: parsed from DW_BOUNDS only, bad keys dropped", () => {
  assert.equal(I.parseBounds(undefined), null);
  assert.equal(I.parseBounds("not json"), null);
  assert.deepEqual(I.parseBounds(JSON.stringify({ dayPrompts: 5, dayTokens: -1, junk: 3, daySessions: "9" })), { dayPrompts: 5 });
});

test("bounds: a day over a bound is capped and gives a reason code", () => {
  const ok = I.applyBounds([{ a: "claude", d: [[10, 2, 50, 900, 120]] }], B);
  assert.deepEqual(ok.reasons, [], "a day within every bound is clean");
  assert.deepEqual(ok.days[0].d[0], [10, 2, 50, 900, 120]);

  const over = I.applyBounds([{ a: "claude", d: [[10, 20, 500, 5000, 60]] }], B);
  const r = over.days[0].d[0];
  assert.ok(over.reasons.includes("prompts") && over.reasons.includes("sessions") && over.reasons.includes("tokens"));
  assert.equal(r[1], 10, "sessions capped");
  assert.ok(r[2] <= 40, "prompts capped by the bound, then by prompts per active hour");
  assert.ok(r[3] <= 1000, "tokens capped");
  assert.ok(over.reasons.every((x) => /^[a-z]+$/.test(x)), "reasons are short codes, never numbers");

  const ratio = I.applyBounds([{ a: "claude", d: [[10, 1, 10, 999, 120]] }], B);
  assert.deepEqual(ratio.reasons, ["ratio"], "tokens per prompt");
  assert.equal(ratio.days[0].d[0][3], 500);

  const pace = I.applyBounds([{ a: "claude", d: [[10, 1, 90, 0, 60]] }], B);
  assert.deepEqual(pace.reasons, ["pace"], "prompts per active hour");
  assert.equal(pace.days[0].d[0][2], 40);

  const all = I.applyBounds([{ a: "claude", d: [[10, 1, 100, 0, 600]] }, { a: "codex", d: [[10, 1, 100, 0, 600]] }], B);
  assert.deepEqual(all.reasons, ["day"], "all agents together on one day");
  assert.ok(all.days[0].d[0][2] + all.days[1].d[0][2] <= 150);
});

test("bounds: unset bounds cap nothing but the minutes in a day", () => {
  const r = I.applyBounds([{ a: "claude", d: [[10, 9999, 99999, 9e9, 2000]] }], null);
  assert.deepEqual(r.reasons, ["minutes"]);
  assert.deepEqual(r.days[0].d[0], [10, 9999, 99999, 9e9, 1440]);
});

test("freeze: a later publish cannot raise a frozen day, and a first publish backfills once", () => {
  const old = doy(6, 1); // 29 days before NOW: frozen
  const recent = doy(6, 27); // 3 days before NOW: in the grace window
  assert.equal(I.isFrozen(2026, old, NOW), true);
  assert.equal(I.isFrozen(2026, recent, NOW), false);

  // First publish: every day comes in.
  const first = I.mergeDays(null, [{ a: "claude", d: [[old, 1, 10, 100, 30], [recent, 1, 10, 100, 30]] }], 2026, NOW);
  assert.deepEqual(first[0].d, [[old, 1, 10, 100, 30], [recent, 1, 10, 100, 30]]);

  // Later publish: the frozen day keeps its value (raised or lowered), the recent one takes the new value.
  const later = I.mergeDays(first, [{ a: "claude", d: [[old, 9, 99, 999, 300], [recent, 2, 20, 200, 60]] }], 2026, NOW);
  assert.deepEqual(later[0].d, [[old, 1, 10, 100, 30], [recent, 2, 20, 200, 60]]);
  const lowered = I.mergeDays(first, [{ a: "claude", d: [] }], 2026, NOW);
  assert.deepEqual(lowered[0].d, first[0].d, "days the CLI no longer has (deleted transcripts) stay stored");

  // A frozen day that was never stored cannot be added later, by any agent.
  const sneak = I.mergeDays(first, [{ a: "codex", d: [[doy(5, 1), 1, 10, 100, 30]] }, { a: "claude", d: [[doy(5, 2), 1, 10, 100, 30]] }], 2026, NOW);
  assert.equal(sneak.length, 1, "no codex rows");
  assert.deepEqual(sneak[0].d, first[0].d);
});

test("scorePublish: recompute from the days, check totals, cap the session", () => {
  const p = { year: 2026, totals: { prompts: 20, activeDays: 2 }, longestSession: { minutes: 9999 }, days: [{ a: "claude", d: [[doy(6, 28), 1, 10, 100, 30], [doy(6, 29), 1, 10, 100, 30]] }] };
  const s = I.scorePublish(p, null, B, NOW);
  assert.deepEqual(s.reasons, []);
  assert.equal(s.metrics.activeDays, 2);
  assert.equal(s.longestSession, 60, "a session cannot be longer than all active time");
  const lie = I.scorePublish({ ...p, totals: { prompts: 5000, activeDays: 300 } }, null, B, NOW);
  assert.deepEqual(lie.reasons, ["days", "totals"], "card totals far above the days");
});

test("scorePublish: an honest republish after the freeze is not suspect", () => {
  // First publish on 06-30, mid-day: 06-30 has 4 prompts so far.
  const first = { year: 2026, totals: { prompts: 24, activeDays: 3 }, days: [{ a: "claude", d: [[doy(6, 28), 1, 10, 100, 30], [doy(6, 29), 1, 10, 100, 30], [doy(6, 30), 1, 4, 40, 10]] }] };
  const s1 = I.scorePublish(first, null, B, NOW);
  assert.deepEqual(s1.reasons, []);
  // A month later: 06-30 is frozen at 4, but the card now counts the full day (40),
  // plus old history from a second machine on 05-01 (frozen, never stored).
  const later = NOW + 31 * 86_400_000;
  const again = {
    year: 2026, totals: { prompts: 80, activeDays: 4 },
    days: [{ a: "claude", d: [[doy(5, 1), 1, 20, 100, 30], [doy(6, 28), 1, 10, 100, 30], [doy(6, 29), 1, 10, 100, 30], [doy(6, 30), 1, 40, 400, 60]] }],
  };
  const s2 = I.scorePublish(again, s1.days, B, later);
  assert.deepEqual(s2.reasons, [], "totals match the days that were sent");
  assert.equal(s2.metrics.prompts, 24, "the board still uses the frozen values");
  assert.equal(s2.metrics.activeDays, 3);
  // A card that claims more than the days it sends is still caught after the freeze.
  const lie = I.scorePublish({ ...again, totals: { prompts: 900, activeDays: 4 } }, s1.days, B, later);
  assert.deepEqual(lie.reasons, ["totals"]);
});

test("clean row: suspect, thin and old-cli rows stay off the boards", () => {
  const base = { has_days: 1, suspect: 0, active_days: 30, created_at: NOW - 2 * 86_400_000 };
  assert.equal(I.boardState(base, NOW), "clean");
  assert.equal(I.boardState({ ...base, suspect: 1 }, NOW), "suspect");
  assert.equal(I.boardState({ ...base, active_days: 6 }, NOW), "few_days");
  assert.equal(I.boardState({ ...base, created_at: NOW - 60_000 }, NOW), "clean", "a new card joins the board at once");
  assert.equal(I.boardState({ ...base, has_days: 0 }, NOW), "old_cli");
  assert.match(I.boardNote("suspect"), /withheld from the global board/);
  assert.match(I.appealUrl("ash"), /^https:\/\/github\.com\/heedeo\/devwrap\/issues\/new\?title=/);
});

test("rank labels: no exact #1", () => {
  assert.equal(I.rankLabel(1, 12), "top 10");
  assert.equal(I.rankLabel(10, 12), "top 10");
  assert.equal(I.rankLabel(11, 12), "11");
  assert.equal(I.rankLabel(1, 1000), "top 1%");
  assert.equal(I.rankLabel(10, 1000), "top 1%");
  assert.equal(I.rankLabel(11, 1000), "top 5%");
  assert.equal(I.rankLabel(100, 1000), "top 10%");
  assert.equal(I.rankLabel(101, 1000), "101");
});

test("recruits: clean, not self, one credit per ip_hash", () => {
  const clean = { has_days: 1, suspect: 0, active_days: 9, created_at: NOW - 2 * 86_400_000 };
  const ref = { handle: "ash", ip_hash: "IPA" };
  const r = (handle, ip, extra = {}) => ({ handle, ip_hash: ip, referred_by: "ash", ...clean, ...extra });
  assert.equal(I.countRecruits(ref, [r("bo", "IPB")], NOW), 1);
  assert.equal(I.countRecruits(ref, [r("bo", "IPB"), r("cy", "IPB")], NOW), 1, "two handles from one ip_hash: one credit");
  assert.equal(I.countRecruits(ref, [r("bo", "IPA")], NOW), 0, "same ip_hash as the referrer: self-referral");
  assert.equal(I.countRecruits(ref, [r("ash", "IPB")], NOW), 0, "ref == handle");
  assert.equal(I.countRecruits(ref, [r("bo", "IPB", { suspect: 1 })], NOW), 0, "suspect");
  assert.equal(I.countRecruits(ref, [r("bo", "IPB", { active_days: 3 })], NOW), 0, "fewer than 7 active days");
  assert.equal(I.countRecruits(ref, [r("bo", "IPB", { created_at: NOW - 60_000 })], NOW), 1, "a new recruit counts at once");
  assert.equal(I.countRecruits(ref, [r("bo", "IPB", { referred_by: "zed" })], NOW), 0, "another referrer");
  assert.equal(I.countRecruits(ref, [r("bo", null)], NOW), 0, "no ip_hash");
  assert.equal(I.countRecruits(ref, [r("bo", "IPB"), r("cy", "IPC"), r("di", "IPD", { suspect: 1 })], NOW), 2);
});

test("validate: v2 day rows are checked for shape, order and the future", () => {
  const p = JSON.parse(JSON.stringify(buildSharePayload({ ...demoStats(2026), demo: false })));
  const ok = validatePayload(p, 2026, NOW + 200 * 86_400_000);
  assert.equal(ok.v, 2);
  assert.ok(ok.days.length > 0);
  const bad = (mut, re) => {
    const q = JSON.parse(JSON.stringify(p));
    mut(q);
    assert.throws(() => validatePayload(q, 2026, NOW + 200 * 86_400_000), re);
  };
  bad((q) => q.days[0].d.push([1, 1, 1, 1, 1]), /out of order/);
  bad((q) => (q.days[0].d[0] = [0, 1, 1, 1, 1441]), /between 0 and 1440/);
  bad((q) => (q.days[0].d[0] = [0, 1, 1, 1]), /5 numbers/);
  bad((q) => q.days.push({ ...q.days[0] }), /repeated/);
  bad((q) => (q.days[0].x = 1), /not allowed/);
  // A day after tomorrow (UTC) is refused.
  const q = JSON.parse(JSON.stringify(p));
  q.days = [{ a: "claude", d: [[doy(7, 5), 1, 1, 1, 1]] }];
  assert.throws(() => validatePayload(q, 2026, NOW), /between 0 and/);
  // v1 (older CLIs) still validates, without days.
  const v1 = JSON.parse(JSON.stringify(p));
  v1.v = 1;
  delete v1.days;
  delete v1.longestSession;
  assert.equal(validatePayload(v1, 2026, NOW).v, 1);
  v1.days = [];
  assert.throws(() => validatePayload(v1, 2026, NOW), /not allowed/);
});
