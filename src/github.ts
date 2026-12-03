// GitHub wrapped: an opt-in GitHub year from api.github.com.
//
// This file runs in Node and in a Cloudflare Worker. It uses only fetch, URL,
// URLSearchParams, Date, JSON and AbortSignal. Do not import Node modules here,
// and do not import util.ts or collect.ts (they pull in node:fs).
//
// Rules:
// - Public data only. Private repo names never leave this file.
// - Every number is a real count from the API, or null. Never estimated.
// - The token goes into the Authorization header and nowhere else. It is never
//   logged, returned, stored or put into an error message.
import type { GitHubStats } from "./types.js";

export type GitHubErrorKind = "invalid_input" | "not_found" | "rate_limit" | "auth" | "network" | "timeout" | "http";

export class GitHubError extends Error {
  readonly kind: GitHubErrorKind;
  readonly status: number | null;
  /** ISO time when the rate limit resets, when known. */
  readonly resetAt: string | null;
  constructor(kind: GitHubErrorKind, message: string, status: number | null = null, resetAt: string | null = null) {
    super(message);
    this.name = "GitHubError";
    this.kind = kind;
    this.status = status;
    this.resetAt = resetAt;
  }
}

export interface FetchGitHubOptions {
  year: number;
  /** A GitHub token. With it, the GraphQL API is used. */
  token?: string | null;
  /** A fetch to use instead of the global one (tests, Workers). */
  fetch?: typeof fetch;
  /** The current time. Tests pin it. */
  now?: Date;
  /** Timeout for each request in ms. Default 15 000. */
  timeoutMs?: number;
}

const API = "https://api.github.com";
const USER_AGENT = "devwrap (+https://github.com/heedeo/devwrap)";
const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const TOP_REPOS = 5;
const TOP_LANGUAGES = 8;

/** GitHub's username rule: 1 to 39 chars, letters, digits and single inner hyphens. */
export function isValidGitHubUser(u: unknown): boolean {
  return typeof u === "string" && /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i.test(u);
}

// ---------- requests ----------

interface Ctx {
  login: string;
  token: string | null;
  fetch: typeof fetch;
  now: Date;
  timeoutMs: number;
}

function hhmm(d: Date): string {
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")} UTC`;
}

/** A rate limit error that names the reset time from the response headers. */
function rateLimitError(ctx: Ctx, h: Headers, status: number): GitHubError {
  const reset = Number(h.get("x-ratelimit-reset"));
  const retryAfter = Number(h.get("retry-after"));
  let at: Date | null = null;
  if (reset > 0) at = new Date(reset * 1000);
  else if (retryAfter > 0) at = new Date(ctx.now.getTime() + retryAfter * 1000);
  const mins = at ? Math.max(1, Math.ceil((at.getTime() - ctx.now.getTime()) / 60_000)) : null;
  const when = at ? ` it resets at ${hhmm(at)} (in ${mins} min).` : " try again later.";
  const hint = ctx.token ? "" : " set GITHUB_TOKEN for a higher limit.";
  return new GitHubError("rate_limit", `github rate limit reached.${when}${hint}`, status, at ? at.toISOString() : null);
}

function errorFor(ctx: Ctx, res: Response, what: string): GitHubError {
  const h = res.headers;
  if (res.status === 429 || (res.status === 403 && (h.get("x-ratelimit-remaining") === "0" || Number(h.get("retry-after")) > 0))) {
    return rateLimitError(ctx, h, res.status);
  }
  if (res.status === 401) {
    return new GitHubError("auth", "github rejected the token (401). check GITHUB_TOKEN or GH_TOKEN.", 401);
  }
  if (res.status === 404) {
    return new GitHubError("not_found", `no github user named "${ctx.login}".`, 404);
  }
  return new GitHubError("http", `api.github.com answered ${res.status} for ${what}.`, res.status);
}

async function request(ctx: Ctx, path: string, what: string, body?: unknown): Promise<any> {
  return (await requestFull(ctx, path, what, body)).json;
}

async function requestFull(ctx: Ctx, path: string, what: string, body?: unknown): Promise<{ json: any; headers: Headers }> {
  const headers: Record<string, string> = {
    accept: "application/vnd.github+json",
    "user-agent": USER_AGENT,
    "x-github-api-version": "2022-11-28",
  };
  if (ctx.token) headers.authorization = `bearer ${ctx.token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  const fn = ctx.fetch; // called unbound: a bound global fetch throws in Workers
  // A plain timer, not AbortSignal.timeout: that timer is unref'd, so a hung request
  // could let Node exit before the timeout fires. This one keeps the process alive.
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(new DOMException("timeout", "TimeoutError")), ctx.timeoutMs);
  try {
    let res: Response;
    try {
      res = await fn(API + path, {
        method: body === undefined ? "GET" : "POST",
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: ac.signal,
      });
    } catch (e: any) {
      if (e?.name === "TimeoutError" || e?.name === "AbortError" || ac.signal.aborted) {
        throw new GitHubError("timeout", `api.github.com did not answer in ${Math.round(ctx.timeoutMs / 1000)} s.`);
      }
      throw new GitHubError("network", "could not reach api.github.com. check your connection.");
    }
    if (!res.ok) throw errorFor(ctx, res, what);
    try {
      return { json: await res.json(), headers: res.headers };
    } catch {
      if (ac.signal.aborted) throw new GitHubError("timeout", `api.github.com did not answer in ${Math.round(ctx.timeoutMs / 1000)} s.`);
      throw new GitHubError("http", `api.github.com sent a reply that is not json for ${what}.`, res.status);
    }
  } finally {
    clearTimeout(timer);
  }
}

// ---------- dates ----------

interface Win {
  year: number;
  from: string; // YYYY-MM-DD
  to: string; // YYYY-MM-DD
  fromIso: string;
  toIso: string;
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);

function windowFor(year: number, now: Date): Win {
  if (!Number.isInteger(year) || year < 2008 || year > now.getUTCFullYear()) {
    throw new GitHubError("invalid_input", `cannot get a github year for ${year}.`);
  }
  const current = year === now.getUTCFullYear();
  return {
    year,
    from: `${year}-01-01`,
    to: current ? ymd(now) : `${year}-12-31`,
    fromIso: `${year}-01-01T00:00:00Z`,
    toIso: current ? now.toISOString() : `${year}-12-31T23:59:59Z`,
  };
}

function daysIn(year: number): number {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 366 : 365;
}

function dateOf(year: number, index: number): string {
  return ymd(new Date(Date.UTC(year, 0, 1 + index)));
}

/** 0 = Monday .. 6 = Sunday. */
function weekdayOf(year: number, index: number): number {
  return (new Date(Date.UTC(year, 0, 1 + index)).getUTCDay() + 6) % 7;
}

function indexOf(year: number, date: string): number {
  const t = Date.parse(date + "T00:00:00Z");
  return Math.round((t - Date.UTC(year, 0, 1)) / 86_400_000);
}

function inWin(iso: string | null | undefined, w: Win): boolean {
  if (!iso) return false;
  const d = iso.slice(0, 10);
  return d >= w.from && d <= w.to;
}

// ---------- shared math ----------

type DailyFacts = Pick<GitHubStats, "streak" | "busiestDay" | "busiestWeekday" | "weekendPct">;

function dailyFacts(year: number, daily: number[] | null): DailyFacts {
  if (!daily) return { streak: null, busiestDay: null, busiestWeekday: null, weekendPct: null };
  let streak: GitHubStats["streak"] = null;
  let run = 0;
  let busiest: GitHubStats["busiestDay"] = null;
  const byWeekday = [0, 0, 0, 0, 0, 0, 0];
  let total = 0;
  for (let i = 0; i < daily.length; i++) {
    const c = daily[i];
    total += c;
    byWeekday[weekdayOf(year, i)] += c;
    if (c > 0 && (!busiest || c > busiest.count)) busiest = { date: dateOf(year, i), count: c };
    run = c > 0 ? run + 1 : 0;
    if (run > 0 && (!streak || run > streak.days)) streak = { days: run, from: dateOf(year, i - run + 1), to: dateOf(year, i) };
  }
  let wd = -1;
  for (let d = 0; d < 7; d++) if (byWeekday[d] > 0 && (wd < 0 || byWeekday[d] > byWeekday[wd])) wd = d;
  return {
    streak,
    busiestDay: busiest,
    busiestWeekday: wd < 0 ? null : { day: wd, name: WEEKDAYS[wd], count: byWeekday[wd] },
    weekendPct: total ? Math.round(((byWeekday[5] + byWeekday[6]) / total) * 1000) / 10 : null,
  };
}

function languageShares(weights: Map<string, number>): GitHubStats["languages"] {
  let total = 0;
  for (const v of weights.values()) total += v;
  if (!total) return [];
  return [...weights.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, TOP_LANGUAGES)
    .map(([name, v]) => ({ name, pct: Math.round((v / total) * 1000) / 10 }))
    .filter((l) => l.pct > 0);
}

const add = (m: Map<string, number>, k: string, n: number) => m.set(k, (m.get(k) ?? 0) + n);

/**
 * A fun name for the GitHub year. First rule that matches wins.
 * Only uses numbers that are known; null counts never match.
 */
export function githubTitle(g: Omit<GitHubStats, "title">): string {
  const { commits, prs, issues, reviews } = g;
  // The total is known from the calendar, or when every REST count is known.
  const total =
    g.contributions ??
    (commits != null && prs != null && issues != null ? commits + prs + issues + (reviews ?? 0) : null);
  const top = g.topRepos[0];
  if (total === 0) return "the quiet year";
  if (prs != null && commits != null && prs >= 100 && prs * 4 >= commits) return "the pr machine";
  if (reviews != null && prs != null && reviews >= 100 && reviews > prs) return "the gatekeeper";
  if (issues != null && prs != null && issues >= 50 && issues > prs) return "the bug hunter";
  if (g.weekendPct != null && g.weekendPct >= 35 && total != null && total >= 50) return "the weekend committer";
  if (g.streak && g.streak.days >= 60) return "the streak keeper";
  if (g.newRepoStars != null && g.newRepoStars >= 500) return "the star collector";
  if (g.newRepos != null && g.newRepos >= 15) return "the repo factory";
  if (top?.commits != null && commits != null && prs != null && commits >= 200 && top.commits >= commits * 0.8 && prs < 20) {
    return "the solo founder";
  }
  return "the steady shipper";
}

function finish(g: Omit<GitHubStats, "title">): GitHubStats {
  return { ...g, title: githubTitle(g) };
}

// ---------- graphql (with a token) ----------

const LANGS = "languages(first: 10, orderBy: {field: SIZE, direction: DESC}) { edges { size node { name } } }";

export const GRAPHQL_QUERY = `query($login: String!, $from: DateTime!, $to: DateTime!) {
  user(login: $login) {
    login
    name
    avatarUrl
    createdAt
    followers { totalCount }
    contributionsCollection(from: $from, to: $to) {
      totalCommitContributions
      totalPullRequestContributions
      totalIssueContributions
      totalPullRequestReviewContributions
      restrictedContributionsCount
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount } }
      }
      commitContributionsByRepository(maxRepositories: 25) {
        contributions { totalCount }
        repository {
          nameWithOwner
          isPrivate
          stargazerCount
          primaryLanguage { name }
          ${LANGS}
        }
      }
    }
    repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC, orderBy: {field: PUSHED_AT, direction: DESC}) {
      totalCount
      nodes {
        nameWithOwner
        createdAt
        pushedAt
        stargazerCount
        ${LANGS}
      }
    }
  }
}`;

async function viaGraphql(ctx: Ctx, w: Win): Promise<GitHubStats> {
  const { json, headers } = await requestFull(ctx, "/graphql", "the graphql query", {
    query: GRAPHQL_QUERY,
    variables: { login: ctx.login, from: w.fromIso, to: w.toIso },
  });
  const errors: any[] = Array.isArray(json?.errors) ? json.errors : [];
  const u = json?.data?.user;
  if (!u) {
    const type = errors[0]?.type;
    // GraphQL reports its rate limit as HTTP 200 with a RATE_LIMITED error.
    if (type === "RATE_LIMITED") throw rateLimitError(ctx, headers, 200);
    if (!errors.length || type === "NOT_FOUND") throw new GitHubError("not_found", `no github user named "${ctx.login}".`);
    throw new GitHubError("http", "the github graphql api answered with an error.");
  }
  const notes: string[] = [];
  if (errors.length) notes.push("github answered with some errors, so a few numbers may be missing.");

  const cc = u.contributionsCollection ?? {};
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

  // Daily calendar for the year, Jan 1 first.
  let daily: number[] | null = null;
  const weeks = cc.contributionCalendar?.weeks;
  if (Array.isArray(weeks)) {
    daily = new Array(daysIn(w.year)).fill(0);
    for (const wk of weeks) {
      for (const d of wk?.contributionDays ?? []) {
        const i = indexOf(w.year, String(d?.date));
        if (i >= 0 && i < daily.length) daily[i] = num(d?.contributionCount) ?? 0;
      }
    }
  }

  // Languages: bytes of code from public repos with commits this year, and
  // public repos the user owns that saw a push since the year began.
  const weights = new Map<string, number>();
  const seen = new Set<string>();
  const addLangs = (repo: any) => {
    if (!repo || repo.isPrivate || seen.has(repo.nameWithOwner)) return;
    seen.add(repo.nameWithOwner);
    for (const e of repo.languages?.edges ?? []) {
      if (e?.node?.name && num(e.size)) add(weights, e.node.name, e.size);
    }
  };

  const byRepo: any[] = (Array.isArray(cc.commitContributionsByRepository) ? [...cc.commitContributionsByRepository] : []).sort(
    (a, b) => (num(b?.contributions?.totalCount) ?? 0) - (num(a?.contributions?.totalCount) ?? 0),
  );
  const topRepos: GitHubStats["topRepos"] = [];
  let hiddenRepos = 0;
  for (const r of byRepo) {
    const repo = r?.repository;
    if (!repo) continue;
    if (repo.isPrivate) {
      hiddenRepos++;
      continue;
    }
    addLangs(repo);
    if (topRepos.length < TOP_REPOS) {
      topRepos.push({
        name: String(repo.nameWithOwner),
        commits: num(r.contributions?.totalCount),
        stars: num(repo.stargazerCount),
        language: repo.primaryLanguage?.name ?? null,
      });
    }
  }
  if (hiddenRepos) notes.push(`${hiddenRepos} private repo${hiddenRepos > 1 ? "s are" : " is"} left out of top repos and languages.`);

  const repos = u.repositories;
  const nodes: any[] = Array.isArray(repos?.nodes) ? repos.nodes : [];
  for (const r of nodes) if (r?.pushedAt && r.pushedAt.slice(0, 10) >= w.from) addLangs(r);
  const totalRepos = num(repos?.totalCount);
  const { newRepos, newRepoStars } = countNew(
    nodes.map((r) => ({ created: r?.createdAt, stars: r?.stargazerCount })),
    { full: totalRepos == null ? nodes.length >= 100 : nodes.length < totalRepos, lastPushed: nodes[nodes.length - 1]?.pushedAt ?? null },
    w,
    notes,
  );

  const g: Omit<GitHubStats, "title"> = {
    version: 1,
    year: w.year,
    source: "graphql",
    window: { from: w.from, to: w.to },
    user: {
      login: String(u.login ?? ctx.login),
      name: u.name || null,
      avatarUrl: u.avatarUrl || null,
      createdAt: u.createdAt || null,
      followers: num(u.followers?.totalCount),
    },
    contributions: num(cc.contributionCalendar?.totalContributions),
    commits: num(cc.totalCommitContributions),
    prs: num(cc.totalPullRequestContributions),
    issues: num(cc.totalIssueContributions),
    reviews: num(cc.totalPullRequestReviewContributions),
    private: num(cc.restrictedContributionsCount),
    daily,
    ...dailyFacts(w.year, daily),
    topRepos,
    languages: languageShares(weights),
    newRepos,
    newRepoStars,
    notes,
  };
  return finish(g);
}

/**
 * Count public repos created in the window. The repo list is sorted by last
 * push, newest first, and a repo created in the window was pushed in or after
 * it. So the count is complete when the page held every repo, or when the page
 * reaches a repo last pushed before the window. Otherwise it is unknown.
 */
function countNew(
  list: { created?: string | null; stars?: unknown }[],
  page: { full: boolean; lastPushed: string | null },
  w: Win,
  notes: string[],
): { newRepos: number | null; newRepoStars: number | null } {
  const complete = !page.full || (page.lastPushed != null && page.lastPushed.slice(0, 10) < w.from);
  if (!complete) {
    notes.push("too many repos to count new ones in one page, so new repos are unknown.");
    return { newRepos: null, newRepoStars: null };
  }
  let n = 0;
  let stars = 0;
  for (const r of list) {
    if (!inWin(r.created, w)) continue;
    n++;
    stars += typeof r.stars === "number" ? r.stars : 0;
  }
  return { newRepos: n, newRepoStars: stars };
}

// ---------- rest (no token) ----------

async function viaRest(ctx: Ctx, w: Win, notes: string[]): Promise<GitHubStats> {
  const u = await request(ctx, `/users/${encodeURIComponent(ctx.login)}`, "the user profile");
  if (u?.type === "Organization") {
    throw new GitHubError("not_found", `"${ctx.login}" is an organization. devwrap needs a user account.`, 404);
  }
  const range = `${w.from}..${w.to}`;
  const search = (kind: string, q: string, perPage: number) =>
    request(ctx, `/search/${kind}?${new URLSearchParams({ q, per_page: String(perPage) })}`, `the ${kind} search`);

  const [reposR, commitsR, prsR, issuesR] = await Promise.allSettled([
    request(ctx, `/users/${encodeURIComponent(ctx.login)}/repos?per_page=100&sort=pushed`, "the repo list"),
    search("commits", `author:${ctx.login} committer-date:${range}`, 100),
    search("issues", `type:pr author:${ctx.login} created:${range}`, 1),
    search("issues", `type:issue author:${ctx.login} created:${range}`, 1),
  ]);

  let limited = false;
  const failed = (r: PromiseSettledResult<any>, what: string) => {
    if (r.status === "fulfilled") return false;
    if (r.reason instanceof GitHubError && r.reason.kind === "rate_limit") limited = true;
    else notes.push(`could not get ${what} from github.`);
    return true;
  };
  /** total_count from a search, or null when it failed or was cut short. */
  const countOf = (r: PromiseSettledResult<any>, what: string): number | null => {
    if (failed(r, what)) return null;
    const j = (r as PromiseFulfilledResult<any>).value;
    if (j?.incomplete_results) {
      notes.push(`github's ${what} search timed out, so that count is unknown.`);
      return null;
    }
    return typeof j?.total_count === "number" ? j.total_count : null;
  };

  const commits = countOf(commitsR, "commit");
  const prs = countOf(prsR, "pull request");
  const issues = countOf(issuesR, "issue");
  const repoList: any[] = failed(reposR, "the repo list") ? [] : (reposR as PromiseFulfilledResult<any>).value;
  const repos = Array.isArray(repoList) ? repoList : [];
  if (limited) notes.push("github's search limit (10 a minute without a token) was reached, so some counts are unknown.");

  // Own, public, non-fork repos.
  const own = repos.filter((r) => r && !r.fork && !r.private);
  const live = own.filter((r) => r.pushed_at && r.pushed_at.slice(0, 10) >= w.from && (r.created_at ?? "").slice(0, 10) <= w.to);
  const byName = new Map<string, any>(own.map((r) => [String(r.full_name), r]));

  // Top repos. Exact commit counts only when the search returned every commit.
  let topRepos: GitHubStats["topRepos"] = [];
  const cj = commitsR.status === "fulfilled" ? commitsR.value : null;
  const items: any[] = Array.isArray(cj?.items) ? cj.items : [];
  if (commits != null && commits > 0 && items.length >= commits) {
    const tally = new Map<string, number>();
    const meta = new Map<string, any>();
    for (const it of items) {
      const repo = it?.repository;
      if (!repo?.full_name || repo.private) continue;
      add(tally, repo.full_name, 1);
      meta.set(repo.full_name, repo);
    }
    topRepos = [...tally.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, TOP_REPOS)
      .map(([name, c]) => {
        const r = byName.get(name) ?? meta.get(name);
        return {
          name,
          commits: c,
          stars: typeof r?.stargazers_count === "number" ? r.stargazers_count : null,
          language: r?.language ?? null,
        };
      });
  } else {
    topRepos = [...live]
      .sort((a, b) => (b.stargazers_count ?? 0) - (a.stargazers_count ?? 0))
      .slice(0, TOP_REPOS)
      .map((r) => ({
        name: String(r.full_name),
        commits: null,
        stars: typeof r.stargazers_count === "number" ? r.stargazers_count : null,
        language: r.language ?? null,
      }));
    if (topRepos.length) notes.push("top repos are your own public repos pushed this year, by stars. commit counts per repo need a token.");
  }

  // Languages: each repo's main language, weighted by repo size.
  const weights = new Map<string, number>();
  for (const r of live) if (r.language && r.size > 0) add(weights, r.language, r.size);

  const { newRepos, newRepoStars } =
    reposR.status === "fulfilled"
      ? countNew(
          own.map((r) => ({ created: r.created_at, stars: r.stargazers_count })),
          // The page holds forks too, so use the full page to judge completeness.
          { full: repos.length >= 100, lastPushed: repos[repos.length - 1]?.pushed_at ?? null },
          w,
          notes,
        )
      : { newRepos: null, newRepoStars: null };

  notes.push(
    "without a token, github gives no contribution calendar, reviews or private counts.",
    "commit counts cover the default branch of public repos only.",
  );

  return finish({
    version: 1,
    year: w.year,
    source: "rest",
    window: { from: w.from, to: w.to },
    user: {
      login: String(u?.login ?? ctx.login),
      name: u?.name || null,
      avatarUrl: u?.avatar_url || null,
      createdAt: u?.created_at || null,
      followers: typeof u?.followers === "number" ? u.followers : null,
    },
    contributions: null,
    commits,
    prs,
    issues,
    reviews: null,
    private: null,
    daily: null,
    ...dailyFacts(w.year, null),
    topRepos,
    languages: languageShares(weights),
    newRepos,
    newRepoStars,
    notes,
  });
}

// ---------- entry ----------

/**
 * Fetch a user's public GitHub year. With a token, uses the GraphQL API.
 * Without one, uses the public REST API and leaves unknown fields null.
 * Throws GitHubError for a bad username, an unknown user, a rate limit,
 * a timeout or a network error.
 */
export async function fetchGitHub(user: string, opts: FetchGitHubOptions): Promise<GitHubStats> {
  const login = typeof user === "string" ? user.trim().replace(/^@/, "") : "";
  if (!isValidGitHubUser(login)) {
    throw new GitHubError("invalid_input", `"${String(user).slice(0, 40)}" is not a valid github username.`);
  }
  const now = opts.now ?? new Date();
  const w = windowFor(opts.year, now);
  const token = typeof opts.token === "string" && opts.token.trim() ? opts.token.trim() : null;
  const ctx: Ctx = {
    login,
    token,
    fetch: opts.fetch ?? fetch,
    now,
    timeoutMs: opts.timeoutMs ?? 15_000,
  };
  if (token) {
    try {
      return await viaGraphql(ctx, w);
    } catch (e) {
      if (!(e instanceof GitHubError) || e.kind !== "auth") throw e;
      // A bad token should not cost the user their recap. Use the public API.
      return viaRest({ ...ctx, token: null }, w, ["github rejected the token, so the public api was used."]);
    }
  }
  return viaRest(ctx, w, []);
}
