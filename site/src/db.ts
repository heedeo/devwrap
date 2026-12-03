// D1 queries. Every value is bound, never spliced into SQL.
import type { SharePayload } from "../../src/share";
import { weekOf, type AgentDays } from "../../src/metrics";
import type { Env } from "./env";
import { MIN_ACTIVE_DAYS, WAIT_MS, boardState, countRecruits, rankLabel, type BoardState, type Scored } from "./integrity";

/** The global boards rank bounded metrics only. Tokens show as bands, never rank. */
export type Board = "days" | "weeks" | "streak" | "week";
export const BOARDS: { id: Board; label: string }[] = [
  { id: "days", label: "active days" },
  { id: "weeks", label: "active weeks" },
  { id: "streak", label: "streak" },
  { id: "week", label: "this week" },
];
export const DEFAULT_BOARD: Board = "days";

export interface Row {
  handle: string;
  /** The handle as typed. Equals handle for old cards. */
  display?: string;
  year: number;
  score: number;
  tier: string;
  archetype_name: string;
  archetype_id: string;
  rage: number;
  streak: number;
  prompts: number;
  active_days: number;
  active_weeks: number;
  longest_streak: number;
  tokens: number;
  week_days: number;
  /** "top 1%", "top 10" or a number. Set by board(). */
  rank_label?: string;
}

export interface Entry extends Row {
  payload: SharePayload;
  x_handle: string | null;
  display: string;
  /** 1 when the handle was claimed as a GitHub username. */
  github: number;
  updated_at: number;
  created_at: number;
  has_days: number;
  suspect: number;
  agents_used: number;
  longest_session: number;
  week_key: number;
}

/**
 * Migration 0004 adds handles.display and handles.github. Until it runs on a
 * database, queries fall back to the handle and 0, so a deploy before the
 * migration keeps every page working. A yes is kept for the isolate.
 */
let meta = false;
export async function hasMeta(env: Env): Promise<boolean> {
  if (meta) return true;
  meta = await env.DB.prepare("SELECT display, github FROM handles LIMIT 0")
    .all()
    .then(() => true, () => false);
  return meta;
}
const metaCols = async (env: Env, h: string) =>
  (await hasMeta(env)) ? `COALESCE(${h}.display, ${h}.handle) AS display, ${h}.github AS github` : `${h}.handle AS display, 0 AS github`;

const demoOk = (env: Env) => (env.ALLOW_DEMO === "1" ? 1 : 0);
const DAY_MS = 86_400_000;
export const thisWeek = (nowMs: number) => weekOf(Math.floor(nowMs / DAY_MS));

const ROW_COLS = `handle, year, score, tier, archetype_id, archetype_name, rage, streak, prompts,
  active_days, active_weeks, longest_streak, tokens, week_key, week_days`;
/** A clean row: per-day counts, not suspect, 7+ active days, first published 24+ hours ago. Mirrors integrity.boardState. */
const CLEAN = `has_days = 1 AND suspect = 0 AND active_days >= ${MIN_ACTIVE_DAYS} AND created_at <= ?3`;

export async function boardYear(env: Env): Promise<number> {
  const r = await env.DB.prepare("SELECT MAX(year) AS y FROM entries WHERE demo <= ?1").bind(demoOk(env)).first<{ y: number | null }>();
  return r?.y ?? new Date().getUTCFullYear();
}

const ORDER: Record<Board, string> = {
  days: "active_days DESC, active_weeks DESC, longest_streak DESC, created_at ASC",
  weeks: "active_weeks DESC, active_days DESC, longest_streak DESC, created_at ASC",
  streak: "longest_streak DESC, active_days DESC, active_weeks DESC, created_at ASC",
  week: "wd DESC, active_days DESC, created_at ASC",
};

/** The top 100 clean rows, with their rank labels, the count of clean rows and the count withheld as suspect. */
export async function board(env: Env, which: Board, year: number, nowMs = Date.now()): Promise<{ rows: Row[]; total: number; withheld: number }> {
  const wk = thisWeek(nowMs);
  const disp = (await hasMeta(env)) ? "(SELECT COALESCE(h.display, h.handle) FROM handles h WHERE h.handle = entries.handle)" : "handle";
  const [list, counts] = await env.DB.batch<Row & { c?: number; w?: number }>([
    env.DB.prepare(
      `SELECT ${ROW_COLS}, ${disp} AS display, CASE WHEN week_key = ?4 THEN week_days ELSE 0 END AS wd FROM entries
       WHERE year = ?1 AND demo <= ?2 AND ${CLEAN} ${which === "week" ? "AND week_key = ?4 AND week_days > 0" : ""}
       ORDER BY ${ORDER[which]} LIMIT 100`,
    ).bind(year, demoOk(env), nowMs - WAIT_MS, wk),
    env.DB.prepare(
      `SELECT SUM(CASE WHEN ${CLEAN} ${which === "week" ? "AND week_key = ?4 AND week_days > 0" : ""} THEN 1 ELSE 0 END) AS c,
              SUM(CASE WHEN has_days = 1 AND suspect = 1 THEN 1 ELSE 0 END) AS w
       FROM entries WHERE year = ?1 AND demo <= ?2`,
      // D1 refuses a bound parameter that the SQL does not use: ?4 is only in the weekly board.
    ).bind(...[year, demoOk(env), nowMs - WAIT_MS, ...(which === "week" ? [wk] : [])]),
  ]);
  const total = Number(counts.results[0]?.c ?? 0);
  const rows = list.results.map((r, i) => ({ ...r, week_days: (r as Row & { wd: number }).wd, rank_label: rankLabel(i + 1, total) }));
  return { rows, total, withheld: Number(counts.results[0]?.w ?? 0) };
}

const ENTRY_COLS = `e.handle, e.year, e.score, e.tier, e.archetype_id, e.archetype_name, e.rage, e.streak, e.prompts, e.demo,
  e.payload, e.created_at, e.updated_at, e.has_days, e.active_days, e.active_weeks, e.longest_streak, e.agents_used,
  e.longest_session, e.tokens, e.week_key, e.week_days, e.suspect, h.x_handle`;

export async function getEntry(env: Env, handle: string, year?: number): Promise<Entry | null> {
  const r = await env.DB.prepare(
    `SELECT ${ENTRY_COLS}, ${await metaCols(env, "h")} FROM entries e JOIN handles h ON h.handle = e.handle
     WHERE e.handle = ?1 ${year ? "AND e.year = ?2" : ""} ORDER BY e.year DESC LIMIT 1`,
  )
    .bind(...(year ? [handle, year] : [handle]))
    .first<Omit<Entry, "payload"> & { payload: string }>();
  return r ? { ...r, payload: JSON.parse(r.payload) } : null;
}

export interface Rank {
  state: BoardState;
  /** 0 unless the row is clean. */
  rank: number;
  of: number;
  /** "top 1%", "top 10" or a number. Empty unless clean. */
  label: string;
}

/** The entry's place on the default board. Only a clean row has a rank. */
export async function rankOf(env: Env, e: Entry, nowMs = Date.now()): Promise<Rank> {
  const state = boardState(e, nowMs);
  const r = await env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM entries WHERE year = ?1 AND demo <= ?2 AND ${CLEAN} AND (
          active_days > ?4 OR (active_days = ?4 AND active_weeks > ?5) OR (active_days = ?4 AND active_weeks = ?5 AND longest_streak > ?6)
          OR (active_days = ?4 AND active_weeks = ?5 AND longest_streak = ?6 AND created_at < ?7))) + 1 AS rank,
       (SELECT COUNT(*) FROM entries WHERE year = ?1 AND demo <= ?2 AND ${CLEAN}) AS total`,
  )
    .bind(e.year, demoOk(env), nowMs - WAIT_MS, e.active_days, e.active_weeks, e.longest_streak, e.created_at)
    .first<{ rank: number; total: number }>();
  const of = r?.total ?? 0;
  if (state !== "clean") return { state, rank: 0, of, label: "" };
  const rank = r?.rank ?? 1;
  return { state, rank, of, label: rankLabel(rank, of) };
}

export async function handleOwner(env: Env, handle: string): Promise<{ token_hash: string } | null> {
  return env.DB.prepare("SELECT token_hash FROM handles WHERE handle = ?1").bind(handle).first<{ token_hash: string }>();
}

export async function handleExists(env: Env, handle: string): Promise<boolean> {
  return !!(await env.DB.prepare("SELECT 1 AS x FROM handles WHERE handle = ?1").bind(handle).first());
}

/** The stored, merged per-day counts for a card, or null on a first publish of that year. */
export async function storedDays(env: Env, handle: string, year: number): Promise<AgentDays[] | null> {
  const r = await env.DB.prepare("SELECT days FROM entries WHERE handle = ?1 AND year = ?2").bind(handle, year).first<{ days: string | null }>();
  if (!r?.days) return null;
  try {
    return JSON.parse(r.days) as AgentDays[];
  } catch {
    return null;
  }
}

export interface SaveExtra {
  /** null for a v1 payload (no per-day counts). */
  scored: Scored | null;
  /** Set on a new handle only. */
  ipHash: string | null;
  /** The inviter. Recorded on a new handle only; a duel row is added on every publish. */
  ref: string | null;
  nowMs: number;
  /** The handle as typed. Stored on a new handle only. */
  display?: string;
}

export async function saveEntry(
  env: Env,
  p: SharePayload,
  handle: string,
  x: string | null | undefined, // undefined keeps the stored x on a republish
  tokenHash: string | null, // set when the handle is new
  extra: SaveExtra = { scored: null, ipHash: null, ref: null, nowMs: Date.now() },
): Promise<void> {
  const now = extra.nowMs;
  const ref = extra.ref && extra.ref !== handle ? extra.ref : null;
  const stmts: D1PreparedStatement[] = [];
  if (tokenHash) {
    // A new claim is a GitHub username: keep it as typed and mark it.
    const display = extra.display && extra.display.toLowerCase() === handle ? extra.display : null;
    stmts.push(
      (await hasMeta(env))
        ? env.DB.prepare(
            "INSERT INTO handles (handle, token_hash, x_handle, created_at, ip_hash, referred_by, display, github) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 1)",
          ).bind(handle, tokenHash, x ?? null, now, extra.ipHash, ref, display)
        : env.DB.prepare("INSERT INTO handles (handle, token_hash, x_handle, created_at, ip_hash, referred_by) VALUES (?1, ?2, ?3, ?4, ?5, ?6)").bind(
            handle, tokenHash, x ?? null, now, extra.ipHash, ref,
          ),
    );
  } else if (x !== undefined) {
    stmts.push(env.DB.prepare("UPDATE handles SET x_handle = ?2 WHERE handle = ?1").bind(handle, x));
  }
  // The days live in their own column. The stored payload never holds them.
  const { days: _d, ...shown } = p;
  const s = extra.scored;
  const m = s?.metrics;
  const wk = thisWeek(now);
  let weekDays = 0;
  if (s) {
    const set = new Set<number>();
    for (const a of s.days) for (const r of a.d) if (weekOf(Math.floor(Date.UTC(p.year, 0, 1) / 86_400_000) + r[0]) === wk) set.add(r[0]);
    weekDays = set.size;
  }
  const suspect = s && s.reasons.length ? 1 : 0;
  stmts.push(
    env.DB.prepare(
      `INSERT INTO entries (handle, year, score, tier, archetype_id, archetype_name, rage, streak, prompts, demo, payload, created_at, updated_at,
         has_days, active_days, active_weeks, longest_streak, agents_used, longest_session, tokens, week_key, week_days, suspect, suspect_reason, days)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24)
       ON CONFLICT (handle, year) DO UPDATE SET score = excluded.score, tier = excluded.tier, archetype_id = excluded.archetype_id,
         archetype_name = excluded.archetype_name, rage = excluded.rage, streak = excluded.streak, prompts = excluded.prompts,
         demo = excluded.demo, payload = excluded.payload, updated_at = excluded.updated_at,
         has_days = excluded.has_days, active_days = excluded.active_days, active_weeks = excluded.active_weeks,
         longest_streak = excluded.longest_streak, agents_used = excluded.agents_used, longest_session = excluded.longest_session,
         tokens = excluded.tokens, week_key = excluded.week_key, week_days = excluded.week_days, days = excluded.days,
         suspect = MAX(entries.suspect, excluded.suspect),
         suspect_reason = CASE WHEN excluded.suspect = 1 THEN excluded.suspect_reason ELSE entries.suspect_reason END`,
    ).bind(
      handle, p.year, p.score.total, p.score.tier, p.archetype.id, p.archetype.name, p.rage.count, p.streak?.days ?? 0,
      p.totals.prompts, p.demo ? 1 : 0, JSON.stringify(shown), now,
      s ? 1 : 0,
      m ? m.activeDays : p.totals.activeDays,
      m ? m.activeWeeks : 0,
      m ? m.longestStreak : p.streak?.days ?? 0,
      m ? m.agentsUsed : p.agents.length,
      s ? s.longestSession : 0,
      m ? m.tokens : 0,
      wk,
      weekDays,
      suspect,
      suspect ? s!.reasons.join(",") : null,
      s ? JSON.stringify(s.days) : null,
    ),
  );
  if (ref) stmts.push(env.DB.prepare("INSERT OR IGNORE INTO duels (a, b, created_at) VALUES (?1, ?2, ?3)").bind(handle, ref, now));
  await env.DB.batch(stmts);
}

export async function deleteHandle(env: Env, handle: string): Promise<void> {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM entries WHERE handle = ?1").bind(handle),
    env.DB.prepare("DELETE FROM duels WHERE a = ?1 OR b = ?1").bind(handle),
    env.DB.prepare("DELETE FROM vs_hits WHERE target = ?1").bind(handle),
    env.DB.prepare("UPDATE handles SET referred_by = NULL WHERE referred_by = ?1").bind(handle),
    env.DB.prepare("DELETE FROM handles WHERE handle = ?1").bind(handle),
  ]);
}

/** Recruits that count, by integrity.countRecruits. */
export async function recruitCount(env: Env, handle: string, nowMs = Date.now()): Promise<number> {
  const [me, list] = await env.DB.batch<{ handle: string; ip_hash: string | null } & Record<string, unknown>>([
    env.DB.prepare("SELECT handle, ip_hash FROM handles WHERE handle = ?1").bind(handle),
    env.DB.prepare(
      `SELECT h.handle, h.ip_hash, h.referred_by, e.has_days, e.suspect, e.active_days, e.created_at
       FROM handles h JOIN entries e ON e.handle = h.handle WHERE h.referred_by = ?1 AND e.demo = 0 LIMIT 5000`,
    ).bind(handle),
  ]);
  const ref = me.results[0];
  if (!ref) return 0;
  return countRecruits(ref, list.results as unknown as Parameters<typeof countRecruits>[1], nowMs);
}

export interface CrewRow {
  handle: string;
  archetype_name: string;
  week_days: number;
  active_days: number;
  me: boolean;
}

/** The weekly crew board: the handle plus everyone it dueled, both ways. Clean rows only. Resets Monday 00:00 UTC. */
export async function crewBoard(env: Env, handle: string, year: number, nowMs = Date.now()): Promise<CrewRow[]> {
  const { results } = await env.DB.prepare(
    `SELECT handle, archetype_name, CASE WHEN week_key = ?4 THEN week_days ELSE 0 END AS week_days, active_days FROM entries
     WHERE year = ?1 AND demo <= ?2 AND ${CLEAN} AND handle IN (
       SELECT ?5 UNION SELECT b FROM duels WHERE a = ?5 UNION SELECT a FROM duels WHERE b = ?5)
     ORDER BY week_days DESC, active_days DESC, created_at ASC LIMIT 50`,
  )
    .bind(year, demoOk(env), nowMs - WAIT_MS, thisWeek(nowMs), handle)
    .all<Omit<CrewRow, "me">>();
  return results.map((r) => ({ ...r, me: r.handle === handle }));
}

/** One row per target, IP hash and UTC day. */
export async function recordVsHit(env: Env, target: string, ipHash: string, nowMs = Date.now()): Promise<void> {
  await env.DB.prepare("INSERT OR IGNORE INTO vs_hits (target, ip_hash, day, created_at) VALUES (?1, ?2, ?3, ?4)")
    .bind(target, ipHash, Math.floor(nowMs / DAY_MS), nowMs)
    .run();
}

/** Distinct people (IP hashes) who ran `npx devwrap vs <handle>` after `sinceMs`, without the owner's own IP. */
export async function dueledSince(env: Env, handle: string, sinceMs: number, ownIp: string): Promise<number> {
  const r = await env.DB.prepare("SELECT COUNT(DISTINCT ip_hash) AS n FROM vs_hits WHERE target = ?1 AND created_at > ?2 AND ip_hash != ?3")
    .bind(handle, sinceMs, ownIp)
    .first<{ n: number }>();
  return r?.n ?? 0;
}
