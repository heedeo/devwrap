// devwrap.heedeo.com. One Worker, server-rendered pages, D1 for the board.
import geistWoff2 from "../../assets/Geist-Variable.woff2";
import { isShareKey, shareUrl } from "./share-key";
import pixelWoff2 from "../../assets/GeistPixel-Square.woff2";
import { artSvg } from "./art";
import {
  board, BOARDS, boardYear, crewBoard, DEFAULT_BOARD, deleteHandle, dueledSince, getEntry, handleExists, handleOwner, rankOf,
  recordVsHit, recruitCount, saveEntry, storedDays, type Board,
} from "./db";
import { parseBounds, scorePublish, type Bounds } from "./integrity";
import { duelCard } from "./duel";
import { heedeoOn, type Env } from "./env";
import { allow, b64url, checkChallenge, ipKey, makeChallenge, newToken, same, sha256 } from "./guard";
import { claimError, isHandle, reportUrl } from "./handle";
import { githubUser } from "./ghuser";
import { checkSignup } from "./heedeo";
import { FAVICON, ORIGIN, serverErrorPage } from "./html";
import { homeCard, profileCard } from "./og";
import { homePage } from "./pages/home";
import { githubRoute, githubOgRoute } from "./pages/github";
import { notFoundPage, profilePage, profileStoryHtml } from "./pages/profile";
import { submitPage } from "./pages/submit";
import { vsPage } from "./pages/vs";
import TOUCH_ICON from "../../assets/apple-touch-icon.png";
import { loadStars } from "./stars";
import { parseShareRequest } from "./validate";
import { CORS, homeMd, leaderboardJson, llmsFullTxt, llmsTxt, markdownResponse, preflight, profileMd, textResponse, wantsMarkdown, type PageLink } from "./agent";
import { robotsTxt, sitemapXml, type SitemapUrl } from "./seo";
import { MIN_CARDS, leaderboardKey, modelGroups, purgeSnapshot, snapshot, type Snapshot } from "./snapshot";
import { AGENT_HUBS, ARCHETYPE_INFO, archetypeInfo, hubBySlug } from "./hubs";
import { agentHubPage, archetypeCards, archetypeIndexPage, archetypePage, findModel, hubCards, hubChips, modelPage } from "./pages/hub";

// v2 payloads carry per-day counts: up to 10 agents x 366 rows.
const MAX_BODY = 192 * 1024;

let warnedBounds = false;
function bounds(env: Env): Bounds | null {
  const b = parseBounds(env.DW_BOUNDS);
  if (!b && !warnedBounds) {
    warnedBounds = true;
    console.warn("DW_BOUNDS is not set: no plausibility caps. Set it with wrangler secret put DW_BOUNDS.");
  }
  return b;
}

function nonce(): string {
  return b64url(crypto.getRandomValues(new Uint8Array(16)));
}

function csp(n: string, extraScript = ""): string {
  return [
    "default-src 'self'",
    `script-src 'nonce-${n}'${extraScript ? " " + extraScript : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src 'self'${extraScript ? " " + extraScript + " https://app.heedeo.com" : ""}`,
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join("; ");
}

function html(body: string, n: string, status = 200, extra: Record<string, string> = {}, extraScript = ""): Response {
  return new Response(body, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": csp(n, extraScript),
      "x-content-type-options": "nosniff",
      "referrer-policy": "strict-origin-when-cross-origin",
      "cache-control": "no-store",
      ...extra,
    },
  });
}

export function json(status: number, body: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...extra },
  });
}

const asset = (data: ArrayBuffer | string, type: string, maxAge = 31536000) =>
  new Response(data, { headers: { "content-type": type, "cache-control": `public, max-age=${maxAge}, immutable`, "access-control-allow-origin": "*" } });

/**
 * Render a PNG once per cache key. `version` goes into the key, so a new card
 * gets a new image. Callers check that the card exists before calling this,
 * so a deleted card never serves a cached image.
 */
async function cachedPng(req: Request, ctx: ExecutionContext, maxAge: number, make: () => Promise<Uint8Array | null>, version = ""): Promise<Response> {
  const cache = caches.default;
  const u = new URL(req.url);
  const key = new Request(`${u.origin}${u.pathname}?cv=${encodeURIComponent(version)}`, { method: "GET" });
  const hit = await cache.match(key);
  if (hit) return hit;
  const bytes = await make();
  if (!bytes) return new Response("not found", { status: 404, headers: { "cache-control": "no-store" } });
  const res = new Response(bytes, { headers: { "content-type": "image/png", "cache-control": `public, max-age=${maxAge}` } });
  ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}

async function publish(req: Request, env: Env): Promise<Response> {
  if (!(req.headers.get("content-type") ?? "").includes("application/json")) return json(415, { error: "bad_request", message: "send json." });
  const ip = await ipKey(req, env);
  if (!(await allow(env, "pub10m:" + ip, 600, 8)) || !(await allow(env, "pubday:" + ip, 86400, 40)))
    return json(429, { error: "rate_limited", message: "too many tries. wait a few minutes." });

  const text = await req.text();
  if (text.length > MAX_BODY) return json(413, { error: "too_large", message: "that is too much data." });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json(400, { error: "bad_request", message: "send json." });
  }
  const parsed = parseShareRequest(body, new Date().getUTCFullYear());
  if (!parsed.ok) return json(400, { error: "invalid", message: parsed.error });
  const r = parsed.value;
  if (r.payload.demo && env.ALLOW_DEMO !== "1")
    return json(400, { error: "demo", message: "demo cards stay off the board. run npx devwrap without --demo." });

  const nowMs = Date.now();
  // A ref counts only when it names a published handle that is not this one.
  const ref = r.ref && r.ref !== r.handle && (await handleExists(env, r.ref)) ? r.ref : null;
  const owner = await handleOwner(env, r.handle);
  if (owner) {
    // Republish: only the holder of the delete token may replace the card.
    if (!r.deleteToken || !same(await sha256(r.deleteToken), owner.token_hash)) return taken(r.display);
    const scored = r.payload.days ? scorePublish(r.payload, await storedDays(env, r.handle, r.payload.year), bounds(env), nowMs) : null;
    await saveEntry(env, r.payload, r.handle, r.x, null, { scored, ipHash: null, ref, nowMs });
    return json(200, { url: await shareUrl(env, ORIGIN, r.handle), handle: r.handle, deleteToken: r.deleteToken });
  }

  // A new claim must be a GitHub username that exists. Only a clear "no" from
  // GitHub refuses it: when GitHub is down or rate limited, the publish goes ahead.
  const cerr = claimError(r.handle);
  if (cerr) return json(400, { error: "invalid", message: cerr });
  const gh = await githubUser(env, r.handle, nowMs);
  if (gh.found === false)
    return json(400, { error: "no_github_user", message: `there is no github user @${r.display}. use your github username.` });
  // Shown as typed. The key stays lowercase.
  const display = r.display;

  // A new handle is a sign-up: run the Heedeo check.
  const secret = env.HEEDEO_SECRET_KEY ?? "";
  const passed = heedeoOn(env) && r.challenge ? await checkChallenge(secret, r.challenge, r.handle, ip) : false;
  if (!passed) {
    const check = await checkSignup(env, req, r.handle, r.heedeoToken);
    if (check === "block") return json(403, { error: "refused", message: "we could not publish this card." });
    if (check === "challenge") return json(202, { error: "challenge", challenge: await makeChallenge(secret, r.handle, ip), message: "press publish again to confirm." });
  }

  const token = newToken();
  try {
    const scored = r.payload.days ? scorePublish(r.payload, null, bounds(env), nowMs) : null;
    await saveEntry(env, r.payload, r.handle, r.x, await sha256(token), { scored, ipHash: ip, ref, nowMs, display });
  } catch (e) {
    if (String(e).includes("UNIQUE")) return taken(r.display);
    throw e;
  }
  return json(200, { url: await shareUrl(env, ORIGIN, r.handle), handle: r.handle, display, deleteToken: token });
}

/** 409 for a handle that has an owner. 0.4.0 CLIs read 409 as "taken" and cut the message at 200 characters. */
function taken(display: string): Response {
  return json(409, {
    error: "taken",
    message: `@${display} is already on devwrap. if it is you, publish from the computer you used first. if it is not you, report it.`,
    report: reportUrl(display),
  });
}

/** GET /api/vs/:handle: the public duel card, counts only. Each call counts as one duel against the handle, once per IP per day. */
async function vsRoute(req: Request, env: Env, handle: string): Promise<Response> {
  const ip = await ipKey(req, env);
  if (!(await allow(env, "vs10m:" + ip, 600, 60))) return json(429, { error: "rate_limited", message: "too many tries. wait a few minutes." });
  const e = await getEntry(env, handle);
  if (!e || (e.payload.demo && env.ALLOW_DEMO !== "1")) return json(404, { error: "not_found", message: "no card with that handle." });
  if (req.method === "GET") await recordVsHit(env, handle, ip);
  return json(200, duelCard(e));
}

/** GET /api/since/:handle?t=<ms>: how many people dueled this handle since t. Owner only (delete token). */
async function sinceRoute(req: Request, env: Env, handle: string, url: URL): Promise<Response> {
  const ip = await ipKey(req, env);
  if (!(await allow(env, "since10m:" + ip, 600, 20))) return json(429, { error: "rate_limited", message: "too many tries. wait a few minutes." });
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  const owner = token ? await handleOwner(env, handle) : null;
  if (!owner || !same(await sha256(token), owner.token_hash)) return json(403, { error: "forbidden", message: "that token does not match." });
  const t = Number(url.searchParams.get("t"));
  const since = Number.isFinite(t) && t > 0 ? Math.min(t, Date.now()) : 0;
  return json(200, { handle, since, dueled: await dueledSince(env, handle, since, ip) });
}

async function unpublish(req: Request, env: Env, handle: string): Promise<Response> {
  const ip = await ipKey(req, env);
  if (!(await allow(env, "pub10m:" + ip, 600, 8))) return json(429, { error: "rate_limited", message: "too many tries. wait a few minutes." });
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!isHandle(handle) || !token) return json(400, { error: "bad_request", message: "send the handle and the delete token." });
  const owner = await handleOwner(env, handle);
  if (!owner) return json(404, { error: "not_found", message: "no card with that handle." });
  if (!same(await sha256(token), owner.token_hash)) return json(403, { error: "forbidden", message: "that token does not match." });
  await deleteHandle(env, handle);
  return json(200, { deleted: true, handle });
}

/** /api/leaderboard.json: public, read only, cached 5 minutes. Public fields only. */
async function leaderboardRoute(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(req.url);
  const q = url.searchParams.get("board") as Board;
  const which: Board = BOARDS.some((b) => b.id === q) ? q : DEFAULT_BOARD;
  const y = Number(url.searchParams.get("year"));
  const year = Number.isInteger(y) && y >= 2024 && y <= new Date().getUTCFullYear() + 1 ? y : await boardYear(env);
  const key = leaderboardKey(req, env, which, year);
  const hit = await caches.default.match(key).catch(() => undefined);
  if (hit) return req.method === "HEAD" ? new Response(null, hit) : hit;
  const res = new Response(leaderboardJson((await board(env, which, year)).rows, which, year), {
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=300", "x-content-type-options": "nosniff", ...CORS },
  });
  ctx.waitUntil(caches.default.put(key, res.clone()).catch(() => {}));
  return req.method === "HEAD" ? new Response(null, res) : res;
}

/** Indexable pSEO pages, from one snapshot, so pages, sitemap and llms.txt agree. */
function indexable(snap: Snapshot): { path: string; title: string; note?: string; lastmod?: number }[] {
  const newest = (cards: { updated_at: number }[]) => cards.reduce((m, c) => Math.max(m, c.updated_at), 0) || undefined;
  const o: { path: string; title: string; note?: string; lastmod?: number }[] = [];
  for (const h of AGENT_HUBS) {
    const cards = hubCards(snap, h);
    o.push({ path: `/${h.slug}`, title: `${h.name} wrapped ${snap.year}`, note: cards.length ? `${cards.length} published cards` : "how to get it", lastmod: newest(cards) });
  }
  if (snap.cards.length >= MIN_CARDS) o.push({ path: "/archetypes", title: "the 10 ai coding archetypes", lastmod: newest(snap.cards) });
  for (const a of ARCHETYPE_INFO) {
    const cards = archetypeCards(snap, a.id);
    if (cards.length >= MIN_CARDS) o.push({ path: `/archetypes/${a.id}`, title: a.name.toLowerCase(), note: `${cards.length} cards`, lastmod: newest(cards) });
  }
  for (const g of modelGroups(snap)) {
    if (g.cards.length >= MIN_CARDS) o.push({ path: `/models/${g.slug}`, title: `${g.name} users on devwrap`, note: `${g.cards.length} cards`, lastmod: newest(g.cards) });
  }
  return o;
}

/** Pages listed for agents (llms.txt, index.md). */
async function agentPages(req: Request, env: Env, ctx: ExecutionContext): Promise<PageLink[]> {
  const snap = await snapshot(req, env, ctx);
  return [
    ...indexable(snap).map(({ path, title, note }) => ({ path, title, note })),
    { path: "/github/<user>", title: "github wrapped for a username", note: "public github data. not on the board, not indexed." },
    ...snap.cards.slice(0, 25).map((c) => ({ path: `/u/${c.handle}`, title: `${c.handle}'s devwrap ${c.year}`, note: `${c.archetype_name.toLowerCase()}, score ${c.score}` })),
  ];
}

/** Indexable pages only, with lastmod. Profiles of demo cards are never listed. */
async function sitemapUrls(req: Request, env: Env, ctx: ExecutionContext): Promise<SitemapUrl[]> {
  const snap = await snapshot(req, env, ctx);
  const newest = snap.profiles[0]?.updated_at;
  return [
    { path: "/", lastmod: newest, priority: "1.0" },
    ...indexable(snap).map(({ path, lastmod }) => ({ path, lastmod, priority: "0.8" })),
    ...snap.profiles.map((p) => ({ path: `/u/${p.handle}`, lastmod: p.updated_at, priority: "0.6" })),
  ];
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    // The site moved from wrapped.heedeo.com. 308 keeps the method for old CLI POSTs.
    if (url.hostname === "wrapped.heedeo.com") {
      url.hostname = "devwrap.heedeo.com";
      return Response.redirect(url.toString(), req.method === "GET" || req.method === "HEAD" ? 301 : 308);
    }
    const path = url.pathname;
    const m = req.method;
    const n = nonce();
    try {
      if (m === "GET" || m === "HEAD") {
        if (path === "/fonts/geist.woff2") return asset(geistWoff2, "font/woff2");
        if (path === "/fonts/geist-pixel.woff2") return asset(pixelWoff2, "font/woff2");
        if (path === "/favicon.svg" || path === "/favicon.ico") return asset(FAVICON, "image/svg+xml", 86400);
        const head = m === "HEAD";
        if (path === "/robots.txt") return textResponse(robotsTxt(), head);
        if (path === "/sitemap.xml") return textResponse(sitemapXml(await sitemapUrls(req, env, ctx)), head, "application/xml; charset=utf-8", "public, max-age=600");
        if (path === "/llms.txt") return textResponse(llmsTxt(await agentPages(req, env, ctx)), head, undefined, "public, max-age=600");
        if (path === "/llms-full.txt") return textResponse(llmsFullTxt(await agentPages(req, env, ctx)), head, undefined, "public, max-age=600");
        if (path === "/api/leaderboard.json") return leaderboardRoute(req, env, ctx);
        const vs = path.match(/^\/api\/vs\/([a-z0-9_-]{1,39})$/);
        if (vs) return vsRoute(req, env, vs[1]);
        const since = path.match(/^\/api\/since\/([a-z0-9_-]{1,39})$/);
        if (since) return sinceRoute(req, env, since[1], url);
        if (path === "/apple-touch-icon.png" || path === "/apple-touch-icon-precomposed.png") return asset(TOUCH_ICON, "image/png", 86400);
        if (path === "/index.md" || (path === "/" && wantsMarkdown(req))) {
          const year = await boardYear(env);
          const { rows } = await board(env, DEFAULT_BOARD, year);
          return markdownResponse(homeMd(rows, year, await agentPages(req, env, ctx)), { canonical: ORIGIN + "/", head });
        }

        // Every HTML page shows the star count in the navbar.
        if (!path.startsWith("/og/") && path !== "/github") await loadStars(req, env, ctx).catch(() => {});

        if (path === "/") {
          const q = url.searchParams.get("board") as Board;
          const which: Board = BOARDS.some((b) => b.id === q) ? q : DEFAULT_BOARD;
          const year = await boardYear(env);
          const b = await board(env, which, year);
          const snap = await snapshot(req, env, ctx);
          return html(
            homePage({ rows: b.rows, total: b.total, withheld: b.withheld, which, year, nonce: n, topArt: artSvg(b.rows[0]?.archetype_id ?? "night-shift"), chips: hubChips(snap) }),
            n, 200, { vary: "Accept" },
          );
        }
        if (path === "/submit") {
          const origin = env.HEEDEO_SCRIPT_ORIGIN || "https://heedeo.dev";
          const script = heedeoOn(env) ? `${origin}/i.js?key=${encodeURIComponent(env.HEEDEO_PUBLIC_KEY!)}` : null;
          return html(submitPage({ nonce: n, heedeoScript: script }), n, 200, { "referrer-policy": "no-referrer" }, script ? origin : "");
        }
        // GitHub names are shared as typed: /u/Octo-Cat goes to /u/octo-cat.
        const up = path.match(/^\/u\/([A-Za-z0-9_-]{1,39})(\/vs)?\/?$/);
        if (up && /[A-Z]/.test(up[1])) return Response.redirect(new URL(`/u/${up[1].toLowerCase()}${up[2] ?? ""}`, url).toString(), 301);
        const uvs = path.match(/^\/u\/([a-z0-9_-]{1,39})\/vs\/?$/);
        if (uvs) {
          const e = await getEntry(env, uvs[1]);
          if (!e || (e.payload.demo && env.ALLOW_DEMO !== "1")) return html(notFoundPage(n), n, 404);
          return html(vsPage({ card: duelCard(e), archetype: e.payload.archetype.name, nonce: n, name: e.display }), n, 200, { "cache-control": "public, max-age=60" });
        }
        const u = path.match(/^\/u\/([a-z0-9_-]{1,39})\/?$/);
        if (u) {
          const y = Number(url.searchParams.get("year")) || undefined;
          const e = await getEntry(env, u[1], y);
          if (wantsMarkdown(req)) {
            const canonical = `${ORIGIN}/u/${u[1]}`;
            if (!e) return markdownResponse("# not found\n\nno card with that handle.\n", { canonical, status: 404, head, cache: "no-store" });
            return markdownResponse(profileMd(e.handle, e.payload, await rankOf(env, e)), { canonical, head, cache: "public, max-age=60" });
          }
          if (!e) return html(notFoundPage(n), n, 404, { vary: "Accept" });
          // Stats only, unless the link carries the owner's share key: then the full story.
          const po = {
            e, rank: await rankOf(env, e), nonce: n, snap: await snapshot(req, env, ctx),
            recruits: await recruitCount(env, e.handle), crew: await crewBoard(env, e.handle, e.year),
          };
          const s = url.searchParams.get("s");
          const story = (await isShareKey(env, e.handle, s)) ? profileStoryHtml({ ...po, shareUrl: `${ORIGIN}/u/${e.handle}?s=${s}` }) : null;
          if (story) return html(story, n, 200, { "cache-control": "private, max-age=60", vary: "Accept", "x-robots-tag": "noindex" });
          return html(profilePage(po), n, 200, { "cache-control": "public, max-age=60", vary: "Accept" });
        }
        if (path === "/og/home.png") return cachedPng(req, ctx, 86400, homeCard);
        const og = path.match(/^\/og\/([a-z0-9_-]{1,39})\.png$/);
        if (og) {
          const e = await getEntry(env, og[1]);
          if (!e) return new Response("not found", { status: 404, headers: { "cache-control": "no-store" } });
          return cachedPng(req, ctx, 3600, () => profileCard(e.display || e.handle, e.payload), `${e.year}.${e.updated_at}`);
        }
        // pSEO pages, cached 10 minutes like the snapshot behind them.
        const HUB = { "cache-control": "public, max-age=600" };
        const hub = hubBySlug(path.slice(1));
        if (hub) return html(agentHubPage(hub, await snapshot(req, env, ctx), n), n, 200, HUB);
        if (path === "/archetypes" || path === "/archetypes/") return html(archetypeIndexPage(await snapshot(req, env, ctx), n), n, 200, HUB);
        const ar = path.match(/^\/archetypes\/([a-z-]{3,40})\/?$/);
        if (ar) {
          const a = archetypeInfo(ar[1]);
          if (!a) return html(notFoundPage(n, "no archetype with that name."), n, 404);
          return html(archetypePage(a, await snapshot(req, env, ctx), n), n, 200, HUB);
        }
        const md = path.match(/^\/models\/([a-z0-9-]{1,60})\/?$/);
        if (md) {
          const snap = await snapshot(req, env, ctx);
          const g = findModel(snap, md[1]);
          if (!g) return html(notFoundPage(n, "no cards with that model yet."), n, 404);
          return html(modelPage(g, snap, n), n, 200, HUB);
        }
        if (path === "/github") {
          const user = (url.searchParams.get("u") ?? "").trim().replace(/^@/, "");
          return Response.redirect(new URL(/^[A-Za-z0-9-]{1,39}$/.test(user) ? `/github/${user}` : "/#github", url).toString(), 302);
        }
        const gh = path.match(/^\/github\/([A-Za-z0-9-]{1,39})\/?$/);
        if (gh) return githubRoute(req, env, gh[1], n, html);
        const gho = path.match(/^\/og\/github\/([A-Za-z0-9-]{1,39})\.png$/);
        if (gho) return githubOgRoute(req, env, ctx, gho[1], cachedPng);
        return html(notFoundPage(n, "this page does not exist."), n, 404);
      }
      if (m === "OPTIONS") return preflight();
      if (path === "/api/share" && m === "POST") {
        const r = await publish(req, env);
        if (r.status === 200) await purgeSnapshot(req, env);
        return r;
      }
      const del = path.match(/^\/api\/share\/([^/]+)$/);
      if (del && m === "DELETE") {
        const r = await unpublish(req, env, decodeURIComponent(del[1]));
        if (r.status === 200) await purgeSnapshot(req, env);
        return r;
      }
      return json(405, { error: "method_not_allowed" }, { allow: "GET, HEAD, POST, DELETE, OPTIONS" });
    } catch (e) {
      console.error("error", path, e instanceof Error ? e.stack : String(e));
      if (path.startsWith("/api/")) return json(500, { error: "server_error", message: "something broke. try again." });
      return html(serverErrorPage(n), n, 500);
    }
  },
} satisfies ExportedHandler<Env>;
