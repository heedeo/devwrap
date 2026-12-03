// D1 queries. Every value is bound, never spliced into SQL.
import type { SharePayload } from "../../src/share";
import type { Env } from "./env";

export type Board = "score" | "week" | "rage" | "streak";
export const BOARDS: { id: Board; label: string }[] = [
  { id: "score", label: "top score" },
  { id: "week", label: "this week" },
  { id: "rage", label: "most rage" },
  { id: "streak", label: "longest streak" },
];

export interface Row {
  handle: string;
  year: number;
  score: number;
  tier: string;
  archetype_name: string;
  archetype_id: string;
  rage: number;
  streak: number;
  prompts: number;
}

export interface Entry extends Row {
  payload: SharePayload;
  x_handle: string | null;
  updated_at: number;
}

const demoOk = (env: Env) => (env.ALLOW_DEMO === "1" ? 1 : 0);
const WEEK = 7 * 24 * 3600 * 1000;

export async function boardYear(env: Env): Promise<number> {
  const r = await env.DB.prepare("SELECT MAX(year) AS y FROM entries WHERE demo <= ?1").bind(demoOk(env)).first<{ y: number | null }>();
  return r?.y ?? new Date().getUTCFullYear();
}

export async function board(env: Env, which: Board, year: number): Promise<Row[]> {
  const order = {
    score: "score DESC, updated_at ASC",
    week: "score DESC, updated_at ASC",
    rage: "rage DESC, score DESC",
    streak: "streak DESC, score DESC",
  }[which];
  const since = which === "week" ? Date.now() - WEEK : 0;
  const { results } = await env.DB.prepare(
    `SELECT handle, year, score, tier, archetype_id, archetype_name, rage, streak, prompts FROM entries
     WHERE year = ?1 AND demo <= ?2 AND updated_at >= ?3 ORDER BY ${order} LIMIT 100`,
  )
    .bind(year, demoOk(env), since)
    .all<Row>();
  return results;
}

export async function getEntry(env: Env, handle: string, year?: number): Promise<Entry | null> {
  const r = await env.DB.prepare(
    `SELECT e.*, h.x_handle FROM entries e JOIN handles h ON h.handle = e.handle
     WHERE e.handle = ?1 ${year ? "AND e.year = ?2" : ""} ORDER BY e.year DESC LIMIT 1`,
  )
    .bind(...(year ? [handle, year] : [handle]))
    .first<Omit<Entry, "payload"> & { payload: string }>();
  return r ? { ...r, payload: JSON.parse(r.payload) } : null;
}

export async function rankOf(env: Env, e: Row): Promise<{ rank: number; of: number }> {
  const r = await env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM entries WHERE year = ?1 AND demo <= ?2 AND score > ?3) + 1 AS rank,
       (SELECT COUNT(*) FROM entries WHERE year = ?1 AND demo <= ?2) AS total`,
  )
    .bind(e.year, demoOk(env), e.score)
    .first<{ rank: number; total: number }>();
  return { rank: r?.rank ?? 1, of: r?.total ?? 1 };
}

export async function handleOwner(env: Env, handle: string): Promise<{ token_hash: string } | null> {
  return env.DB.prepare("SELECT token_hash FROM handles WHERE handle = ?1").bind(handle).first<{ token_hash: string }>();
}

export async function saveEntry(
  env: Env,
  p: SharePayload,
  handle: string,
  x: string | null,
  tokenHash: string | null, // set when the handle is new
): Promise<void> {
  const now = Date.now();
  const stmts: D1PreparedStatement[] = [];
  if (tokenHash) {
    stmts.push(
      env.DB.prepare("INSERT INTO handles (handle, token_hash, x_handle, created_at) VALUES (?1, ?2, ?3, ?4)").bind(handle, tokenHash, x, now),
    );
  } else {
    stmts.push(env.DB.prepare("UPDATE handles SET x_handle = ?2 WHERE handle = ?1").bind(handle, x));
  }
  stmts.push(
    env.DB.prepare(
      `INSERT INTO entries (handle, year, score, tier, archetype_id, archetype_name, rage, streak, prompts, demo, payload, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12)
       ON CONFLICT (handle, year) DO UPDATE SET score = excluded.score, tier = excluded.tier, archetype_id = excluded.archetype_id,
         archetype_name = excluded.archetype_name, rage = excluded.rage, streak = excluded.streak, prompts = excluded.prompts,
         demo = excluded.demo, payload = excluded.payload, updated_at = excluded.updated_at`,
    ).bind(
      handle, p.year, p.score.total, p.score.tier, p.archetype.id, p.archetype.name, p.rage.count, p.streak?.days ?? 0,
      p.totals.prompts, p.demo ? 1 : 0, JSON.stringify(p), now,
    ),
  );
  await env.DB.batch(stmts);
}

export async function deleteHandle(env: Env, handle: string): Promise<void> {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM entries WHERE handle = ?1").bind(handle),
    env.DB.prepare("DELETE FROM handles WHERE handle = ?1").bind(handle),
  ]);
}
