// One snapshot of the board, cached for 10 minutes. Hubs, archetype and model
// pages, profile comparisons, the sitemap and the markdown twins all read it,
// so a page's noindex tag and the sitemap always agree.
import type { Env } from "./env";

export const MIN_CARDS = 5; // a hub, archetype or model page needs this many cards to be indexable
const TTL = 600;

export interface Card {
  handle: string;
  year: number;
  score: number;
  tier: string;
  archetype_id: string;
  archetype_name: string;
  prompts: number;
  hours: number;
  streak: number;
  rage: number;
  updated_at: number;
  agents: { id: string; prompts: number }[];
  models: string[];
}

export interface Snapshot {
  year: number;
  at: number;
  /** Sorted by score, then first published. */
  cards: Card[];
  /** Every published handle (any year), newest first, for the sitemap. */
  profiles: { handle: string; updated_at: number }[];
}

const demoOk = (env: Env) => (env.ALLOW_DEMO === "1" ? 1 : 0);
let memo: { key: string; until: number; snap: Snapshot } | null = null;

function cacheKey(req: Request, env: Env): Request {
  return new Request(new URL(`/__cache/snapshot?d=${demoOk(env)}`, req.url).toString(), { method: "GET" });
}

async function build(env: Env): Promise<Snapshot> {
  const d = demoOk(env);
  const y = await env.DB.prepare("SELECT MAX(year) AS y FROM entries WHERE demo <= ?1").bind(d).first<{ y: number | null }>();
  const year = y?.y ?? new Date().getUTCFullYear();
  const [cards, profiles] = await Promise.all([
    env.DB.prepare(
      `SELECT handle, year, score, tier, archetype_id, archetype_name, prompts, streak, rage, updated_at,
         json_extract(payload, '$.totals.hours') AS hours,
         json_extract(payload, '$.agents') AS agents,
         json_extract(payload, '$.topModels') AS models
       FROM entries WHERE year = ?1 AND demo <= ?2 ORDER BY score DESC, updated_at ASC LIMIT 5000`,
    )
      .bind(year, d)
      .all<Omit<Card, "agents" | "models"> & { agents: string | null; models: string | null }>(),
    env.DB.prepare(
      `SELECT handle, MAX(updated_at) AS updated_at FROM entries WHERE demo <= ?1
       GROUP BY handle ORDER BY updated_at DESC LIMIT 1000`,
    )
      .bind(d)
      .all<{ handle: string; updated_at: number }>(),
  ]);
  const parse = <T>(s: string | null, fallback: T): T => {
    try {
      return s ? (JSON.parse(s) as T) : fallback;
    } catch {
      return fallback;
    }
  };
  return {
    year,
    at: Date.now(),
    cards: cards.results.map((r) => ({
      ...r,
      hours: Number(r.hours) || 0,
      agents: parse<Card["agents"]>(r.agents, []).filter((a) => a && typeof a.id === "string"),
      models: parse<string[]>(r.models, []).filter((m) => typeof m === "string"),
    })),
    profiles: profiles.results,
  };
}

export async function snapshot(req: Request, env: Env, ctx: ExecutionContext): Promise<Snapshot> {
  const key = cacheKey(req, env);
  const id = key.url;
  if (memo && memo.key === id && Date.now() < memo.until) return memo.snap;
  const hit = await caches.default.match(key).catch(() => undefined);
  if (hit) {
    const snap = (await hit.json().catch(() => null)) as Snapshot | null;
    if (snap && Date.now() - snap.at < TTL * 1000) {
      memo = { key: id, until: snap.at + TTL * 1000, snap };
      return snap;
    }
  }
  const snap = await build(env);
  memo = { key: id, until: snap.at + TTL * 1000, snap };
  ctx.waitUntil(
    caches.default
      .put(key, new Response(JSON.stringify(snap), { headers: { "content-type": "application/json", "cache-control": `max-age=${TTL}` } }))
      .catch(() => {}),
  );
  return snap;
}

/** Drop the snapshot after a publish or a delete, so a removed card leaves the hubs and the sitemap at once. */
export async function purgeSnapshot(req: Request, env: Env): Promise<void> {
  const years = new Set([memo?.snap.year ?? new Date().getUTCFullYear(), new Date().getUTCFullYear()]);
  memo = null;
  const keys = [cacheKey(req, env)];
  for (const y of years) for (const b of ["score", "week", "rage", "streak"]) keys.push(leaderboardKey(req, env, b, y));
  await Promise.all(keys.map((k) => caches.default.delete(k).catch(() => false)));
}

/** Cache key for /api/leaderboard.json, shared with the route so a purge can find it. */
export function leaderboardKey(req: Request, env: Env, board: string, year: number): Request {
  return new Request(new URL(`/__cache/leaderboard?b=${board}&y=${year}&d=${demoOk(env)}`, req.url).toString(), { method: "GET" });
}

// Aggregates. Every number comes from the cards; nothing is filled in.
export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

export function topArchetypes(cards: Card[], n = 3): { id: string; name: string; count: number }[] {
  const m = new Map<string, { id: string; name: string; count: number }>();
  for (const c of cards) {
    const e = m.get(c.archetype_id) ?? { id: c.archetype_id, name: c.archetype_name, count: 0 };
    e.count++;
    m.set(c.archetype_id, e);
  }
  return [...m.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, n);
}

export const usesAgent = (c: Card, id: string) => c.agents.some((a) => a.id === id && a.prompts > 0);
export const agentPrompts = (c: Card, id: string) => c.agents.find((a) => a.id === id)?.prompts ?? 0;

/** URL slug for a model name. Different names can share a slug, so pages group by slug. */
export const modelSlug = (name: string) =>
  name
    .toLowerCase()
    .replace(/^[a-z0-9-]+\//, "") // "anthropic/claude-x" -> "claude-x"
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);

export interface ModelGroup {
  slug: string;
  name: string; // the most common spelling in the data
  cards: Card[];
}

export function modelGroups(snap: Snapshot): ModelGroup[] {
  const m = new Map<string, { names: Map<string, number>; cards: Card[] }>();
  for (const c of snap.cards) {
    const seen = new Set<string>();
    for (const name of c.models) {
      const slug = modelSlug(name);
      if (!slug || seen.has(slug)) continue;
      seen.add(slug);
      const g = m.get(slug) ?? { names: new Map<string, number>(), cards: [] as Card[] };
      g.names.set(name, (g.names.get(name) ?? 0) + 1);
      g.cards.push(c);
      m.set(slug, g);
    }
  }
  return [...m.entries()]
    .map(([slug, g]) => ({ slug, name: [...g.names.entries()].sort((a, b) => b[1] - a[1])[0][0], cards: g.cards }))
    .sort((a, b) => b.cards.length - a.cards.length);
}
