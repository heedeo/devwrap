// Does a GitHub user exist? Asked once for each new handle claim.
//
// Only a 404 from GitHub says "no". Any other answer (403, 429, 5xx, a timeout,
// a network error) is "unknown", and the publish goes ahead: a GitHub outage
// never blocks anyone. Answers are kept in D1 (github_users): a found user for
// 7 days, a missing one for 1 hour, so a brand new account can publish soon.
// "unknown" is never stored.
import type { Env } from "./env";

export type GitHubUser = { found: true; login: string } | { found: false } | { found: null };

const FOUND_TTL = 7 * 86_400_000;
const MISSING_TTL = 3_600_000;
const TIMEOUT_MS = 2500;

type Row = { found: number; login: string | null; fetched_at: number };

async function cached(env: Env, key: string, nowMs: number): Promise<GitHubUser | null> {
  try {
    const r = await env.DB.prepare("SELECT found, login, fetched_at FROM github_users WHERE key = ?1").bind(key).first<Row>();
    if (!r) return null;
    const ttl = r.found ? FOUND_TTL : MISSING_TTL;
    if (nowMs - r.fetched_at > ttl) return null;
    return r.found ? { found: true, login: r.login || key } : { found: false };
  } catch {
    // The table is missing until migration 0004 runs. Ask GitHub instead.
    return null;
  }
}

async function store(env: Env, key: string, u: GitHubUser, nowMs: number): Promise<void> {
  if (u.found === null) return;
  try {
    await env.DB.prepare(
      `INSERT INTO github_users (key, found, login, fetched_at) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT (key) DO UPDATE SET found = excluded.found, login = excluded.login, fetched_at = excluded.fetched_at`,
    )
      .bind(key, u.found ? 1 : 0, u.found ? u.login : null, nowMs)
      .run();
  } catch {}
}

async function ask(env: Env, login: string): Promise<GitHubUser> {
  const base = (env.GITHUB_API_URL || "https://api.github.com").replace(/\/+$/, "");
  const headers: Record<string, string> = {
    accept: "application/vnd.github+json",
    "user-agent": "devwrapped-site",
    "x-github-api-version": "2022-11-28",
  };
  if (env.GITHUB_TOKEN) headers.authorization = `Bearer ${env.GITHUB_TOKEN}`;
  try {
    const r = await fetch(`${base}/users/${encodeURIComponent(login)}`, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (r.status === 404) return { found: false };
    if (!r.ok) return { found: null };
    const j = (await r.json().catch(() => null)) as { login?: unknown } | null;
    const name = typeof j?.login === "string" && j.login.toLowerCase() === login.toLowerCase() ? j.login : login;
    return { found: true, login: name };
  } catch {
    return { found: null };
  }
}

/** Look up a GitHub login (lowercase). Never throws. */
export async function githubUser(env: Env, login: string, nowMs = Date.now()): Promise<GitHubUser> {
  const key = login.toLowerCase();
  const hit = await cached(env, key, nowMs);
  if (hit) return hit;
  const u = await ask(env, key);
  await store(env, key, u, nowMs);
  return u;
}
