// /github/:user: a public GitHub year, for people with no terminal.
// Data comes from src/github.ts (fetchGitHub). Without GITHUB_TOKEN it uses
// GitHub's public REST API, and many counts are null. A null count is hidden,
// never shown as 0. Results are kept in D1 for 6 hours. Lookups that reach
// GitHub are rate limited per IP. GitHub data is never put on the leaderboard.
import { fetchGitHub, GitHubError, isValidGitHubUser } from "../../../src/github";
import type { GitHubStats } from "../../../src/types";
import { githubMd, markdownResponse, wantsMarkdown } from "../agent";
import { artSvg } from "../art";
import type { Env } from "../env";
import { allow, ipKey } from "../guard";
import { ORIGIN, compact, esc, fmt, page, plural } from "../html";
import { githubCard } from "../og";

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

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const dateLabel = (d: string) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}`;

/** The contribution calendar as an SVG: weeks as columns, Monday on top. */
function calendar(daily: number[], year: number): string {
  const first = (new Date(Date.UTC(year, 0, 1)).getUTCDay() + 6) % 7;
  const max = Math.max(1, ...daily);
  const fill = (v: number) =>
    v === 0 ? "#eef0ff" : v >= max * 0.75 ? "#2a3fff" : v >= max * 0.5 ? "#5c74ff" : v >= max * 0.25 ? "#aab6ff" : "#d8dcff";
  const cols = Math.ceil((daily.length + first) / 7);
  let rects = "";
  daily.forEach((v, i) => {
    const k = i + first;
    rects += `<rect x="${Math.floor(k / 7) * 12}" y="${(k % 7) * 12}" width="10" height="10" fill="${fill(v)}"/>`;
  });
  return `<svg class="cal" viewBox="0 0 ${cols * 12 - 2} ${7 * 12 - 2}" role="img" aria-label="contributions for each day of ${year}">${rects}</svg>`;
}

const CSS = `
.gh-hero{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,.8fr);margin-top:48px}
.gh-hero .l{padding:48px 48px 44px}
.gh-hero .h1{margin-top:14px}
.gh-hero .sub{margin-top:14px;font-size:18px;color:var(--b4)}
.gh-hero .r{display:flex;flex-direction:column;justify-content:flex-end;align-items:flex-end;padding:40px 48px 44px;border-left:1px solid rgba(255,255,255,.34)}
.gh-hero .big{font-size:150px;line-height:.82}
.gh-hero .bl{font-size:20px;font-weight:600;margin-top:12px;letter-spacing:-.02em}
.gh-hero .art{width:100%;max-width:260px}
.gh-hero .art svg{width:100%;height:auto;display:block}
.gh-hero .k{color:var(--b4)}
.slide{border:1px solid var(--line);border-top:0;background:var(--paper);padding:40px 48px}
.slide .h2{margin-top:8px}
.nums{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));border-top:1px solid var(--line);border-left:1px solid var(--line);margin-top:24px}
.nums > div{border-right:1px solid var(--line);border-bottom:1px solid var(--line);padding:16px 18px 18px}
.nums .px{font-size:40px;line-height:1}
.nums .sm{font-size:14px;color:var(--mute);margin-top:6px}
.calw{margin-top:24px}
.cal{display:block;width:100%;height:auto}
.facts{display:flex;flex-wrap:wrap;gap:12px 32px;margin-top:22px;font-size:16px}
.facts b{font-weight:620}
.repos{margin-top:20px;border-top:1px solid var(--line)}
.repos > div{display:flex;justify-content:space-between;align-items:baseline;gap:20px;padding:14px 0;border-bottom:1px solid var(--line)}
.repos .nm{font-weight:600;letter-spacing:-.01em;overflow-wrap:anywhere}
.repos .nm small{display:block;font-weight:450;font-size:14px;color:var(--mute);margin-top:2px}
.repos .ct{white-space:nowrap;font-variant-numeric:tabular-nums;color:#2a2d44}
.langs{margin-top:20px;display:grid;gap:12px}
.langs .row{display:flex;justify-content:space-between;font-size:15px;font-weight:560}
.langs .row span:last-child{color:var(--mute);font-weight:500;font-variant-numeric:tabular-nums}
.bar{height:6px;background:var(--soft);margin-top:6px}
.bar i{display:block;height:100%;background:var(--blue)}
.notes{margin-top:14px;font-size:14px;color:var(--mute);display:grid;gap:4px}
.slide.blue{background-color:var(--blue);background-image:var(--grain);background-size:180px 180px;color:#fff;border-color:var(--blue)}
.cta{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:24px;align-items:end;padding:40px 48px;border-top:0}
.cta .h2{color:#fff}
.cta p{margin-top:10px;color:var(--b4);font-size:16px}
.cta .cmd{display:flex;border:1px solid #fff;margin-top:20px;max-width:420px}
.cta .cmd code{flex:1;font-family:"Geist",sans-serif;font-size:26px;font-weight:600;letter-spacing:-.03em;padding:12px 16px;white-space:nowrap}
.cta .cmd button{border-left:1px solid #fff;padding:0 18px;color:#fff;font-weight:560}
.cta .cmd button:hover{background:#fff;color:var(--blue)}
.cta .btn{border-color:#fff;background:transparent;color:#fff}
.cta .btn:hover{background:#fff;color:var(--blue)}
.two{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
.two > .slide + .slide{border-left:0}
@media (max-width:900px){
  .gh-hero{grid-template-columns:minmax(0,1fr);margin-top:20px}
  .gh-hero .l{padding:28px 20px}
  .gh-hero .r{align-items:flex-start;border-left:0;border-top:1px solid rgba(255,255,255,.34);padding:24px 20px 28px}
  .gh-hero .big{font-size:96px}
  .slide{padding:28px 20px}
  .nums{grid-template-columns:repeat(2,minmax(0,1fr))}
  .nums .px{font-size:32px}
  .calw{overflow-x:auto}
  .cal{width:640px;max-width:none}
  .two{grid-template-columns:minmax(0,1fr)}
  .two > .slide + .slide{border-left:1px solid var(--line)}
  .cta{grid-template-columns:minmax(0,1fr);padding:28px 20px}
  .cta .cmd code{font-size:22px}
}
`;

function storyPage(g: GitHubStats, n: string, fetchedAt: number): string {
  const login = g.user.login;
  const nums = numbers(g);
  const hero = nums[0];
  const url = `${ORIGIN}/github/${encodeURIComponent(login)}`;
  const xText = `my ${g.year} on github: ${g.title}.${hero ? ` ${hero[0]} ${hero[1]}.` : ""} what's yours?`;
  const xHref = `https://x.com/intent/post?text=${encodeURIComponent(xText)}&url=${encodeURIComponent(url)}`;

  const facts: string[] = [];
  if (g.streak) facts.push(`<span>longest streak <b>${fmt(g.streak.days)} days</b></span>`);
  if (g.busiestDay) facts.push(`<span>busiest day <b>${esc(dateLabel(g.busiestDay.date))}</b> (${fmt(g.busiestDay.count)})</span>`);
  if (g.busiestWeekday) facts.push(`<span>best weekday <b>${esc(g.busiestWeekday.name)}</b></span>`);
  if (g.weekendPct != null) facts.push(`<span>on weekends <b>${g.weekendPct}%</b></span>`);

  const calSlide = g.daily
    ? `<section class="slide"><div class="k">every day of ${g.year}</div><h2 class="h2">${g.contributions != null ? `${fmt(g.contributions)} ${plural(g.contributions, "contribution")} on the calendar.` : "your calendar."}</h2><div class="calw">${calendar(g.daily, g.year)}</div>${facts.length ? `<div class="facts">${facts.join("")}</div>` : ""}</section>`
    : facts.length
      ? `<section class="slide"><div class="k">rhythm</div><div class="facts">${facts.join("")}</div></section>`
      : "";

  const repos = g.topRepos.length
    ? `<section class="slide"><div class="k">top public repos</div><div class="repos">${g.topRepos
        .map((r) => {
          const right = r.commits != null ? `${fmt(r.commits)} ${plural(r.commits, "commit")}` : r.stars != null ? `${fmt(r.stars)} ${plural(r.stars, "star")}` : "";
          return `<div><span class="nm">${esc(r.name)}${r.language ? `<small>${esc(r.language.toLowerCase())}</small>` : ""}</span><span class="ct">${esc(right)}</span></div>`;
        })
        .join("")}</div></section>`
    : "";
  const langs = g.languages.length
    ? `<section class="slide"><div class="k">languages</div><div class="langs">${g.languages
        .slice(0, 6)
        .map((l) => `<div><div class="row"><span>${esc(l.name.toLowerCase())}</span><span>${l.pct}%</span></div><div class="bar"><i style="width:${Math.min(100, l.pct)}%"></i></div></div>`)
        .join("")}</div></section>`
    : "";
  const pair = repos && langs ? `<div class="two">${repos}${langs}</div>` : repos + langs;

  const body = `<main class="wrap">
<section class="gh-hero blue">
  <div class="l">
    <div class="k">github.com/${esc(login)} · ${g.year}</div>
    <h1 class="h1">${esc(g.title)}.</h1>
    <p class="sub">${g.user.name ? `${esc(g.user.name)}'s` : "a"} public github year, ${esc(dateLabel(g.window.from))} to ${esc(dateLabel(g.window.to))}.</p>
  </div>
  <div class="r">${hero ? `<div class="big px">${esc(hero[0])}</div><div class="bl">${esc(hero[1])}</div>` : `<div class="art" aria-hidden="true">${artSvg("fallback")}</div>`}</div>
</section>
${nums.length > 1 ? `<section class="slide"><div class="k">the numbers</div><div class="nums">${nums.map(([v, l]) => `<div><div class="px">${esc(v)}</div><div class="sm">${esc(l)}</div></div>`).join("")}</div></section>` : ""}
${calSlide}
${pair}
<section class="slide"><div class="k">about this data</div><div class="notes">${[
    "public github data only. it is not on the leaderboard.",
    ...g.notes,
    `fetched ${new Date(fetchedAt).toISOString().slice(0, 16).replace("T", " ")} utc. it refreshes every 6 hours.`,
  ]
    .map((t) => `<span>${esc(t)}</span>`)
    .join("")}</div></section>
<section class="slide cta blue">
  <div>
    <div class="k" style="color:var(--b4)">the other half</div>
    <h2 class="h2">github shows what you pushed. your agents know the rest.</h2>
    <p>devwrap reads your claude code, codex and cursor history on your machine. 0 bytes sent unless you publish.</p>
    <div class="cmd"><code>npx devwrap</code><button type="button" id="cp" data-copy="npx devwrap">copy</button></div>
  </div>
  <a class="btn" href="${esc(xHref)}" target="_blank" rel="noopener">post on x</a>
</section>
</main>
<script nonce="${n}">
document.getElementById("cp").addEventListener("click",function(e){var b=e.currentTarget;function ok(){b.textContent="copied";setTimeout(function(){b.textContent="copy"},1400)}
if(navigator.clipboard){navigator.clipboard.writeText(b.getAttribute("data-copy")).then(ok,function(){})}});
</script>`;

  return page(
    {
      title: `${login}'s github wrapped ${g.year}: ${g.title}`,
      description: `${login}'s public github year: ${g.title}.${hero ? ` ${hero[0]} ${hero[1]}.` : ""} made with devwrap by heedeo.`,
      path: `/github/${encodeURIComponent(login)}`,
      image: `${ORIGIN}/og/github/${encodeURIComponent(login)}.png?v=${fetchedAt.toString(36)}`,
      imageAlt: `${login}'s github ${g.year}: ${g.title}`,
      // These pages are about real people who did not ask for them. Ownership of a
      // github login cannot be verified simply, so every /github/* page stays out of search.
      noindex: true,
      md: true,
    },
    body,
    { css: CSS, nonce: n },
  );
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
  return html(storyPage(r.g, n, r.fetchedAt), n, 200, { "cache-control": "public, max-age=300", vary: "Accept", "x-robots-tag": "noindex" });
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
