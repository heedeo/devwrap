// /github/:user: a public GitHub year, for people with no terminal.
// Data comes from src/github.ts (fetchGitHub). Without GITHUB_TOKEN it uses
// GitHub's public REST API, and many counts are null. A null count is hidden,
// never shown as 0. Results are kept in D1 for 6 hours. Lookups that reach
// GitHub are rate limited per IP. GitHub data is never put on the leaderboard.
import { fetchGitHub, GitHubError, isValidGitHubUser } from "../../../src/github";
import type { GitHubStats } from "../../../src/types";
import { githubMd, markdownResponse, wantsMarkdown } from "../agent";
import type { Env } from "../env";
import { allow, ipKey } from "../guard";
import { ORIGIN, compact, esc, fmt, page, plural } from "../html";
import { githubCard } from "../og";
import { githubStoryHtml } from "./story";

type Html = (body: string, n: string, status?: number, extra?: Record<string, string>) => Response;
type CachedPng = (req: Request, ctx: ExecutionContext, maxAge: number, make: () => Promise<Uint8Array | null>, version?: string) => Promise<Response>;

const TTL = 6 * 3600 * 1000;
const LOOKUPS_PER_HOUR = 20;

type Lookup = { ok: true; g: GitHubStats; fetchedAt: number } | { ok: false; status: number; message: string };

function yearOf(url: URL): number | null {
  const now = new Date().getUTCFullYear();
  const y = url.searchParams.get("year");
  if (!y) return now;
  const n = Number(y);
  return Number.isInteger(n) && n >= 2008 && n <= now ? n : null;
}

async function lookup(req: Request, env: Env, user: string, year: number): Promise<Lookup> {
  if (!isValidGitHubUser(user)) return { ok: false, status: 400, message: "that is not a valid github username." };
  const login = user.toLowerCase();
  const row = await env.DB.prepare("SELECT data, fetched_at FROM github_cache WHERE login = ?1 AND year = ?2")
    .bind(login, year)
    .first<{ data: string; fetched_at: number }>();
  const fresh = row && Date.now() - row.fetched_at < TTL;
  if (row && fresh) return { ok: true, g: JSON.parse(row.data), fetchedAt: row.fetched_at };

  const stale = row ? ({ ok: true, g: JSON.parse(row.data), fetchedAt: row.fetched_at } as const) : null;
  if (!(await allow(env, "gh1h:" + (await ipKey(req, env)), 3600, LOOKUPS_PER_HOUR))) {
    return stale ?? { ok: false, status: 429, message: "too many lookups from your network. try again in an hour." };
  }
  try {
    const g = await fetchGitHub(user, {
      year,
      token: env.GITHUB_TOKEN || null,
      // A wrapper: fetchGitHub calls it as a method, and the Workers fetch needs its own `this`.
      fetch: (input, init) => fetch(input, init),
      timeoutMs: 10_000,
    });
    const now = Date.now();
    await env.DB.prepare(
      `INSERT INTO github_cache (login, year, data, fetched_at) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT (login, year) DO UPDATE SET data = excluded.data, fetched_at = excluded.fetched_at`,
    )
      .bind(login, year, JSON.stringify(g), now)
      .run();
    return { ok: true, g, fetchedAt: now };
  } catch (e) {
    if (stale) return stale;
    if (e instanceof GitHubError) {
      if (e.kind === "not_found") return { ok: false, status: 404, message: "no github user with that name." };
      if (e.kind === "invalid_input") return { ok: false, status: 400, message: "that is not a valid github username." };
      if (e.kind === "rate_limit") {
        const at = e.resetAt ? new Date(e.resetAt) : null;
        const when = at ? ` try again after ${String(at.getUTCHours()).padStart(2, "0")}:${String(at.getUTCMinutes()).padStart(2, "0")} utc.` : " try again later.";
        return { ok: false, status: 503, message: "github is rate limiting this site right now." + when };
      }
      console.error("github lookup failed", e.kind, e.status);
    } else console.error("github lookup failed", e instanceof Error ? e.message : String(e));
    return { ok: false, status: 502, message: "could not reach github. try again in a minute." };
  }
}

/** Known counts only, biggest story first. Null counts never appear. */
function numbers(g: GitHubStats): [string, string][] {
  const o: [string, string][] = [];
  const push = (v: number | null, one: string, many = one + "s") => {
    if (v != null) o.push([compact(v), plural(v, one, many)]);
  };
  push(g.contributions, "contribution");
  push(g.commits, "commit");
  push(g.prs, "pull request");
  push(g.issues, "issue");
  push(g.reviews, "review");
  push(g.private, "private contribution");
  push(g.newRepos, "new repo");
  push(g.newRepoStars, "star on new repos", "stars on new repos");
  return o;
}

function ogStats(g: GitHubStats): [string, string][] {
  const o = numbers(g).filter(([, l]) => !l.startsWith("private"));
  if (g.streak) o.splice(1, 0, [fmt(g.streak.days), "day streak"]);
  return o;
}

/** The story page: the CLI recap template in github-only mode. */
function storyPage(g: GitHubStats, n: string, fetchedAt: number): string | null {
  const login = g.user.login;
  const hero = numbers(g)[0];
  return githubStoryHtml(g, n, {
    title: `${login}'s github wrapped ${g.year}: ${g.title}`,
    description: `${login}'s public github year: ${g.title}.${hero ? ` ${hero[0]} ${hero[1]}.` : ""} made with devwrap by heedeo.`,
    image: `${ORIGIN}/og/github/${encodeURIComponent(login)}.png?v=${fetchedAt.toString(36)}`,
    imageAlt: `${login}'s github ${g.year}: ${g.title}`,
  });
}

function errorPage(user: string, n: string, message: string): string {
  return page(
    { title: "github wrapped · devwrap", description: message, path: `/github/${encodeURIComponent(user)}`, noindex: true },
    `<main class="wrap" style="padding-top:96px"><div class="k">github.com/${esc(user)}</div>
<h1 class="h1" style="margin-top:10px">${esc(message)}</h1>
<p class="lede" style="margin-top:16px">or run <b>npx devwrap</b>. it reads your agent history and your git log on your machine.</p>
<p style="margin-top:28px"><a class="btn" href="/#github">try another username</a></p></main>`,
    { nonce: n },
  );
}

export async function githubRoute(req: Request, env: Env, user: string, n: string, html: Html): Promise<Response> {
  const year = yearOf(new URL(req.url));
  if (year === null) return html(errorPage(user, n, "pick a year from 2008 to now."), n, 400);
  const r = await lookup(req, env, user, year);
  const canonical = `${ORIGIN}/github/${encodeURIComponent(r.ok ? r.g.user.login : user)}`;
  if (wantsMarkdown(req)) {
    if (!r.ok) return markdownResponse(`# github wrapped\n\n${r.message}\n`, { canonical, status: r.status, cache: "no-store", head: req.method === "HEAD" });
    const g = r.g;
    const notes = [...g.notes, `fetched ${new Date(r.fetchedAt).toISOString().slice(0, 16).replace("T", " ")} utc. it refreshes every 6 hours.`];
    return markdownResponse(githubMd(g.user.login, g.year, g.title, numbers(g), notes), { canonical, head: req.method === "HEAD" });
  }
  if (!r.ok) return html(errorPage(user, n, r.message), n, r.status, { vary: "Accept" });
  // These pages are about real people who did not ask for them. Ownership of a
  // github login cannot be verified simply, so every /github/* page stays out of search.
  const story = storyPage(r.g, n, r.fetchedAt);
  if (!story) return html(errorPage(user, n, "this page is not available right now. try again later."), n, 503, { vary: "Accept" });
  return html(story, n, 200, { "cache-control": "public, max-age=300", vary: "Accept", "x-robots-tag": "noindex" });
}

export async function githubOgRoute(req: Request, env: Env, ctx: ExecutionContext, user: string, cachedPng: CachedPng): Promise<Response> {
  const year = yearOf(new URL(req.url));
  const r = year === null ? null : await lookup(req, env, user, year);
  if (!r || !r.ok) return new Response("not found", { status: r?.status ?? 400, headers: { "cache-control": "no-store" } });
  const g = r.g;
  return cachedPng(
    req,
    ctx,
    3600,
    () => githubCard({ login: g.user.login, year: g.year, headline: g.title, stats: ogStats(g) }),
    `v3.${g.user.login.toLowerCase()}.${g.year}.${r.fetchedAt}`,
  );
}
