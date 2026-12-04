// The integrity layer. The server cannot verify AI usage: local logs are
// editable and any key in the open-source CLI is public. So every card is
// "self-reported", and the server only does what it can check itself:
//   1. It recomputes every board value from the per-day counts.
//   2. It caps any day over its private plausibility bounds and marks the card
//      "suspect". A suspect card stays on its own page, off the global board.
//   3. It freezes days after a grace period, so a later publish cannot raise them.
//   4. It lets only a clean row onto the global board, crew boards and recruit counts.
// Pure functions, no D1, so test/integrity.test.mjs can run them.
//
// The bounds live in the DW_BOUNDS secret (JSON), never in this repo:
//   wrangler secret put DW_BOUNDS
// Keys (each optional; a missing key is no bound):
//   dayPrompts, dayTokens, daySessions   per agent per day
//   dayAllPrompts                         all agents on one day
//   tokensPerPrompt, promptsPerHour       ratios per agent per day
import { bounded, epochDay, type AgentDays, type Bounded, type DayRow } from "../../src/metrics";
import type { SharePayload } from "../../src/share";

export interface Bounds {
  dayPrompts?: number;
  dayTokens?: number;
  daySessions?: number;
  dayAllPrompts?: number;
  tokensPerPrompt?: number;
  promptsPerHour?: number;
}
const BOUND_KEYS: (keyof Bounds)[] = ["dayPrompts", "dayTokens", "daySessions", "dayAllPrompts", "tokensPerPrompt", "promptsPerHour"];

/** Parses DW_BOUNDS. Unknown keys and bad values are dropped. null when unset or not JSON. */
export function parseBounds(raw: string | undefined): Bounds | null {
  if (!raw) return null;
  let o: unknown;
  try {
    o = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!o || typeof o !== "object") return null;
  const b: Bounds = {};
  for (const k of BOUND_KEYS) {
    const v = (o as Record<string, unknown>)[k];
    if (typeof v === "number" && Number.isFinite(v) && v > 0) b[k] = v;
  }
  return b;
}

/** Days after which a day is frozen. */
export const GRACE_DAYS = 7;
/** A clean row needs this many active days. */
export const MIN_ACTIVE_DAYS = 7;
/** A clean row waits this long after its first publish. 0: a card joins the board as soon as it is published. */
export const WAIT_MS = 0;
/** Minutes in a day: a physical limit, not a plausibility bound. */
export const DAY_MINUTES = 1440;

const DAY_MS = 86_400_000;

export function isFrozen(year: number, doy: number, nowMs: number): boolean {
  return epochDay(year, doy) < Math.floor(nowMs / DAY_MS) - GRACE_DAYS;
}

/**
 * Merge a publish into the stored days.
 * - First publish (nothing stored): every row is taken. This is the one backfill.
 * - Later publish: a frozen day keeps its stored value, raised or lowered, and a
 *   frozen day that was not stored stays out. A day in the grace window takes
 *   the new value. A stored day that the new payload lacks is kept.
 */
export function mergeDays(stored: AgentDays[] | null, incoming: AgentDays[], year: number, nowMs: number): AgentDays[] {
  if (!stored) return incoming.map((a) => ({ a: a.a, d: a.d.map((r) => [...r] as DayRow) }));
  const map = new Map<string, Map<number, DayRow>>();
  for (const a of stored) map.set(a.a, new Map(a.d.map((r) => [r[0], [...r] as DayRow])));
  for (const a of incoming) {
    let m = map.get(a.a);
    if (!m) map.set(a.a, (m = new Map()));
    for (const r of a.d) if (!isFrozen(year, r[0], nowMs)) m.set(r[0], [...r] as DayRow);
  }
  return [...map.entries()]
    .map(([a, m]) => ({ a: a as AgentDays["a"], d: [...m.values()].sort((x, y) => x[0] - y[0]) }))
    .filter((a) => a.d.length > 0);
}

export interface Checked {
  days: AgentDays[];
  /** Short codes, never the numbers. Empty when every day is within bounds. */
  reasons: string[];
}

/** Cap every day to the bounds. Each cap adds a reason code. */
export function applyBounds(days: AgentDays[], b: Bounds | null): Checked {
  const reasons = new Set<string>();
  const out: AgentDays[] = days.map((a) => ({
    a: a.a,
    d: a.d.map((r) => {
      let [doy, s, p, t, m] = r;
      if (m > DAY_MINUTES) {
        m = DAY_MINUTES;
        reasons.add("minutes");
      }
      if (b?.daySessions && s > b.daySessions) {
        s = b.daySessions;
        reasons.add("sessions");
      }
      if (b?.dayPrompts && p > b.dayPrompts) {
        p = b.dayPrompts;
        reasons.add("prompts");
      }
      if (b?.promptsPerHour && p > 0) {
        // Active minutes include 2 per prompt, so an honest day stays far under any sane ratio.
        const max = Math.max(1, Math.floor((Math.max(m, 1) / 60) * b.promptsPerHour));
        if (p > max) {
          p = max;
          reasons.add("pace");
        }
      }
      if (b?.dayTokens && t > b.dayTokens) {
        t = b.dayTokens;
        reasons.add("tokens");
      }
      if (b?.tokensPerPrompt && p > 0 && t > p * b.tokensPerPrompt) {
        t = Math.floor(p * b.tokensPerPrompt);
        reasons.add("ratio");
      }
      return [doy, s, p, t, m] as DayRow;
    }),
  }));
  if (b?.dayAllPrompts) {
    const perDay = new Map<number, number>();
    for (const a of out) for (const r of a.d) perDay.set(r[0], (perDay.get(r[0]) ?? 0) + r[2]);
    for (const [doy, total] of perDay) {
      if (total <= b.dayAllPrompts) continue;
      reasons.add("day");
      const f = b.dayAllPrompts / total;
      for (const a of out) for (const r of a.d) if (r[0] === doy) r[2] = Math.floor(r[2] * f);
    }
  }
  return { days: out, reasons: [...reasons].sort() };
}

/**
 * The card's own totals against its days. An honest CLI sends equal numbers.
 * The card may claim a little less (days outside the year), never much more.
 */
export function totalsReasons(p: SharePayload, m: Bounded): string[] {
  const over = (claim: number, real: number) => claim > real + Math.max(5, Math.ceil(real * 0.02));
  const r: string[] = [];
  if (over(p.totals.prompts, m.prompts)) r.push("totals");
  if (over(p.totals.activeDays, m.activeDays)) r.push("days");
  return r;
}

/** Everything the server keeps from a v2 publish. */
export interface Scored {
  days: AgentDays[];
  metrics: Bounded;
  longestSession: number;
  reasons: string[];
}

export function scorePublish(p: SharePayload, stored: AgentDays[] | null, b: Bounds | null, nowMs: number): Scored {
  const merged = mergeDays(stored, p.days ?? [], p.year, nowMs);
  const checked = applyBounds(merged, b);
  const metrics = bounded(p.year, checked.days);
  // One session cannot be longer than all the active time.
  const longestSession = Math.min(p.longestSession?.minutes ?? 0, metrics.minutes, 2 * DAY_MINUTES);
  // The card's totals must match the days sent with them. Compare with the incoming days, not the merged ones:
  // a frozen day keeps its old value, so an honest republish (a day that was partial at the first publish,
  // or old history from a new machine) would otherwise look like a card that claims too much.
  const sent = bounded(p.year, p.days ?? []);
  return { days: checked.days, metrics, longestSession, reasons: [...new Set([...checked.reasons, ...totalsReasons(p, sent)])].sort() };
}

/** The columns that decide if a row may rank. */
export interface RowState {
  has_days: number;
  suspect: number;
  active_days: number;
  created_at: number;
}

export type BoardState = "clean" | "suspect" | "few_days" | "waiting" | "old_cli";

/** A clean row: per-day counts, not suspect, 7+ active days, first published 24+ hours ago. */
export function boardState(r: RowState, nowMs: number): BoardState {
  if (!r.has_days) return "old_cli";
  if (r.suspect) return "suspect";
  if (r.active_days < MIN_ACTIVE_DAYS) return "few_days";
  if (r.created_at > nowMs - WAIT_MS) return "waiting";
  return "clean";
}
export const isClean = (r: RowState, nowMs: number) => boardState(r, nowMs) === "clean";

export const APPEAL_URL = "https://github.com/heedeo/devwrap/issues/new";
export function appealUrl(handle: string): string {
  return `${APPEAL_URL}?title=${encodeURIComponent(`board appeal: ${handle}`)}&body=${encodeURIComponent(`my card devwrap.heedeo.com/u/${handle} was withheld from the board. here is why my numbers are real:\n\n`)}`;
}

/** The line a card shows about the global board. */
export function boardNote(s: BoardState): string {
  switch (s) {
    case "suspect":
      return "withheld from the global board: some counts did not pass our checks. it stays on this page.";
    case "few_days":
      return "not on the global board yet: it needs 7 active days.";
    case "waiting":
      return "on the global board soon. refresh in a minute.";
    case "old_cli":
      return "not on the global board: publish again with the latest npx devwrap.";
    default:
      return "";
  }
}

/**
 * The rank a board shows. No exact #1: the top rows show a band.
 * With 100+ rows: top 1%, top 5%, top 10%. With fewer: "top 10" for ranks 1 to 10.
 */
export function rankLabel(rank: number, total: number): string {
  if (total >= 100) {
    const p = (rank / total) * 100;
    if (p <= 1) return "top 1%";
    if (p <= 5) return "top 5%";
    if (p <= 10) return "top 10%";
    return String(rank);
  }
  return rank <= 10 ? "top 10" : String(rank);
}

/** What the recruit rule needs about one handle. */
export interface RecruitSide {
  handle: string;
  ip_hash: string | null;
}

/**
 * Recruit credit. A recruit counts when it is a clean row, it named the
 * referrer on its first publish, it is not the referrer, and it came from a
 * different ip_hash. The referrer gets one credit per ip_hash.
 */
export function countRecruits(
  referrer: RecruitSide,
  recruits: (RecruitSide & RowState & { referred_by: string | null })[],
  nowMs: number,
): number {
  const ips = new Set<string>();
  for (const r of recruits) {
    if (r.referred_by !== referrer.handle || r.handle === referrer.handle) continue;
    if (!r.ip_hash || r.ip_hash === referrer.ip_hash) continue;
    if (!isClean(r, nowMs)) continue;
    ips.add(r.ip_hash);
  }
  return ips.size;
}
