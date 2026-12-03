// The public duel card for GET /api/vs/:handle and the /u/:handle/vs page.
// Counts only, from the server's own recomputed columns. A card from an older
// CLI (no per-day counts) gives what its payload has and null for the rest.
import type { DuelCard } from "../../src/duel";
import { tokenBandIndex } from "../../src/metrics";
import type { Entry } from "./db";

export function duelCard(e: Entry): DuelCard {
  const v2 = e.has_days === 1;
  return {
    v: 1,
    handle: e.handle,
    year: e.year,
    activeDays: v2 ? e.active_days : e.payload.totals.activeDays,
    activeWeeks: v2 ? e.active_weeks : null,
    longestStreak: v2 ? e.longest_streak : e.payload.streak?.days ?? 0,
    agentsUsed: v2 ? e.agents_used : e.payload.agents.length,
    longestSession: v2 ? e.longest_session : null,
    tokenBand: v2 ? tokenBandIndex(e.tokens) : null,
    selfReported: true,
  };
}
