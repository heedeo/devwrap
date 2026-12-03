// The duel: `npx devwrap vs <handle>`. Pure code with no Node APIs, so the
// CLI, the tests and the Worker share it. Every row is a bounded metric.
// Token volume shows only as a band, never as a number.
import { TOKEN_BANDS, bounded, tokenBandIndex, type AgentDays } from "./metrics.js";

/** One side of a duel. null means "not known" (an older card): that row is skipped. */
export interface DuelSide {
  activeDays: number;
  activeWeeks: number | null;
  longestStreak: number;
  agentsUsed: number;
  /** Minutes. */
  longestSession: number | null;
  /** Index into TOKEN_BANDS from the low end: 0 is "under 1M". */
  tokenBand: number | null;
}

/** The public card that GET /api/vs/:handle returns. Counts only. */
export interface DuelCard extends DuelSide {
  v: 1;
  handle: string;
  year: number;
  /** Always true: the server cannot verify AI usage. */
  selfReported: true;
}

export type RowId = "activeDays" | "longestStreak" | "activeWeeks" | "agentsUsed" | "longestSession" | "tokenBand";
export type Outcome = "you" | "them" | "tie";

export interface DuelRow {
  id: RowId;
  label: string;
  you: string;
  them: string;
  win: Outcome;
}

export interface Duel {
  handle: string;
  rows: DuelRow[];
  you: number;
  them: number;
  result: Outcome;
  /** The headline, kind either way. */
  line: string;
}

/** Candidate rows in priority order. The token band is last: it shows only when it lets a side win a row. */
const ROWS: { id: RowId; label: string; f: (n: number) => string }[] = [
  { id: "activeDays", label: "active days", f: (n) => String(n) },
  { id: "longestStreak", label: "longest streak", f: (n) => `${n} ${n === 1 ? "day" : "days"}` },
  { id: "activeWeeks", label: "active weeks", f: (n) => String(n) },
  { id: "agentsUsed", label: "agents used", f: (n) => String(n) },
  { id: "longestSession", label: "longest session", f: minutesLabel },
  { id: "tokenBand", label: "tokens", f: (i) => TOKEN_BANDS[TOKEN_BANDS.length - 1 - i]?.label ?? "" },
];
export const DUEL_ROWS = 5;

export function minutesLabel(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
}

/** The local side, from the per-day counts and the longest session. */
export function localSide(year: number, perDay: AgentDays[], longestSessionMin: number | null): DuelSide {
  const b = bounded(year, perDay);
  return {
    activeDays: b.activeDays,
    activeWeeks: b.activeWeeks,
    longestStreak: b.longestStreak,
    agentsUsed: b.agentsUsed,
    longestSession: longestSessionMin,
    tokenBand: perDay.length ? tokenBandIndex(b.tokens) : null,
  };
}

function subsets<T>(xs: T[], k: number): T[][] {
  // In priority order: the first subset drops the lowest-priority rows.
  if (k === 0) return [[]];
  if (xs.length < k) return [];
  const [h, ...t] = xs;
  return [...subsets(t, k - 1).map((s) => [h, ...s]), ...subsets(t, k)];
}

/**
 * Pick up to 5 rows. When the data allows, each side wins at least one row.
 * Among the sets that allow it, the one with the highest-priority rows wins.
 * When no set allows it, the top 5 rows show as they are.
 */
export function pickRows(you: DuelSide, them: DuelSide): { id: RowId; you: number; them: number; win: Outcome }[] {
  const all = ROWS.map((r) => ({ id: r.id, you: you[r.id], them: them[r.id] }))
    .filter((r): r is { id: RowId; you: number; them: number } => r.you != null && r.them != null)
    .map((r) => ({ ...r, win: (r.you > r.them ? "you" : r.you < r.them ? "them" : "tie") as Outcome }));
  const k = Math.min(DUEL_ROWS, all.length);
  const both = (s: typeof all) => s.some((r) => r.win === "you") && s.some((r) => r.win === "them");
  return subsets(all, k).find(both) ?? all.slice(0, k);
}

export function makeDuel(handle: string, you: DuelSide, them: DuelSide): Duel {
  const picked = pickRows(you, them);
  const rows: DuelRow[] = picked.map((r) => {
    const def = ROWS.find((x) => x.id === r.id)!;
    return { id: r.id, label: def.label, you: def.f(r.you), them: def.f(r.them), win: r.win };
  });
  const y = rows.filter((r) => r.win === "you").length;
  const t = rows.filter((r) => r.win === "them").length;
  const result: Outcome = y > t ? "you" : y < t ? "them" : "tie";
  const line =
    result === "you"
      ? `you take this round. @${handle} gets a rematch next month.`
      : result === "them"
        ? `@${handle} takes this round. rematch next month.`
        : "dead even. rematch next month.";
  return { handle, rows, you: y, them: t, result, line };
}

/** Checks a card from the server. Returns null for anything unexpected. */
export function parseDuelCard(v: unknown, handle: string): DuelCard | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const n = (x: unknown, max: number) => (typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= max ? x : null);
  const ad = n(o.activeDays, 366);
  const ls = n(o.longestStreak, 366);
  const au = n(o.agentsUsed, 10);
  if (o.v !== 1 || o.handle !== handle || ad == null || ls == null || au == null) return null;
  return {
    v: 1,
    handle,
    year: n(o.year, 3000) ?? 0,
    activeDays: ad,
    activeWeeks: n(o.activeWeeks, 54),
    longestStreak: ls,
    agentsUsed: au,
    longestSession: n(o.longestSession, 100_000),
    tokenBand: n(o.tokenBand, TOKEN_BANDS.length - 1),
    selfReported: true,
  };
}
