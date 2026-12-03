// Bounded metrics from per-day counts. Pure code with no Node APIs, so the
// CLI (for the duel), the story page data and the Worker (for the board) all
// compute the same numbers from the same rows.
import type { AgentId } from "./types.js";

/** One agent's counts on one local day: [day of year (0 = Jan 1), sessions, prompts, fresh tokens, active minutes]. */
export type DayRow = [number, number, number, number, number];
export interface AgentDays {
  a: AgentId;
  d: DayRow[];
}

export interface Bounded {
  /** Days with any data. */
  activeDays: number;
  /** Monday-start weeks with any data. */
  activeWeeks: number;
  /** Longest run of days in a row with prompts. */
  longestStreak: number;
  /** Agents with any data. */
  agentsUsed: number;
  prompts: number;
  tokens: number;
  minutes: number;
}

const DAY = 86_400_000;

/** Days since 1970-01-01 for a day of `year`. */
export function epochDay(year: number, doy: number): number {
  return Math.floor(Date.UTC(year, 0, 1) / DAY) + doy;
}

/** Monday-start week number. 1970-01-01 was a Thursday, so +3 puts Monday at the start. */
export function weekOf(epoch: number): number {
  return Math.floor((epoch + 3) / 7);
}

/** YYYY-MM-DD for a day of `year`. */
export function dayDate(year: number, doy: number): string {
  return new Date(Date.UTC(year, 0, 1 + doy)).toISOString().slice(0, 10);
}

/** Day of year (0 = Jan 1) for a YYYY-MM-DD date in `year`, or -1. */
export function doyOf(year: number, date: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m || Number(m[1]) !== year) return -1;
  return Math.round((Date.UTC(year, Number(m[2]) - 1, Number(m[3])) - Date.UTC(year, 0, 1)) / DAY);
}

export function bounded(year: number, days: AgentDays[]): Bounded {
  const active = new Set<number>();
  const prompted = new Set<number>();
  const agents = new Set<string>();
  let prompts = 0;
  let tokens = 0;
  let minutes = 0;
  for (const a of days) {
    if (a.d.length) agents.add(a.a);
    for (const [doy, , p, t, m] of a.d) {
      active.add(doy);
      if (p > 0) prompted.add(doy);
      prompts += p;
      tokens += t;
      minutes += m;
    }
  }
  const weeks = new Set<number>();
  for (const d of active) weeks.add(weekOf(epochDay(year, d)));
  let best = 0;
  let run = 0;
  const sorted = [...prompted].sort((x, y) => x - y);
  for (let i = 0; i < sorted.length; i++) {
    run = i > 0 && sorted[i] === sorted[i - 1] + 1 ? run + 1 : 1;
    best = Math.max(best, run);
  }
  return { activeDays: active.size, activeWeeks: weeks.size, longestStreak: best, agentsUsed: agents.size, prompts, tokens, minutes };
}

/** Active days in the Monday-start week that holds `nowMs`. */
export function daysThisWeek(year: number, days: AgentDays[], nowMs: number): number {
  const wk = weekOf(Math.floor(nowMs / DAY));
  const set = new Set<number>();
  for (const a of days) for (const [doy] of a.d) if (weekOf(epochDay(year, doy)) === wk) set.add(doy);
  return set.size;
}

/** Token volume as a band, never an exact number. */
export const TOKEN_BANDS: readonly { min: number; label: string }[] = [
  { min: 1_000_000_000, label: "1B+" },
  { min: 100_000_000, label: "100M+" },
  { min: 10_000_000, label: "10M+" },
  { min: 1_000_000, label: "1M+" },
  { min: 0, label: "under 1M" },
];
/** 0 is the lowest band, 4 the highest. */
export function tokenBandIndex(tokens: number): number {
  const i = TOKEN_BANDS.findIndex((b) => tokens >= b.min);
  return TOKEN_BANDS.length - 1 - (i < 0 ? TOKEN_BANDS.length - 1 : i);
}
export function tokenBand(tokens: number): string {
  return TOKEN_BANDS[TOKEN_BANDS.length - 1 - tokenBandIndex(tokens)].label;
}
