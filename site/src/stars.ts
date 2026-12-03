// GitHub stars for heedeo/devwrapped, shown in the navbar.
// The count is cached for 1 hour (a failure for 5 minutes) in the Cache API
// and in isolate memory. A page waits at most 800 ms for a refresh. If the
// fetch fails, the navbar shows the pill without a count.
import type { Env } from "./env";
import { setStars } from "./html";

const REPO = "heedeo/devwrapped";
const OK_TTL = 3600;
const FAIL_TTL = 300;
const WAIT_MS = 800;

type Memo = { n: number | null; until: number };
let memo: Memo | null = null;
let inflight: Promise<void> | null = null;

async function fetchStars(env: Env): Promise<number | null> {
  const base = env.GITHUB_API_URL || "https://api.github.com";
  const headers: Record<string, string> = {
    accept: "application/vnd.github+json",
    "user-agent": "devwrapped-site",
    "x-github-api-version": "2022-11-28",
  };
  if (env.GITHUB_TOKEN) headers.authorization = `Bearer ${env.GITHUB_TOKEN}`;
  try {
    const r = await fetch(`${base}/repos/${REPO}`, { headers, signal: AbortSignal.timeout(4000) });
    if (!r.ok) return null;
    const j = (await r.json()) as { stargazers_count?: unknown };
    const n = j.stargazers_count;
    return typeof n === "number" && Number.isInteger(n) && n >= 0 ? n : null;
  } catch {
    return null;
  }
}

function refresh(env: Env, key: Request): Promise<void> {
  inflight ??= (async () => {
    const n = await fetchStars(env);
    const ttl = n == null ? FAIL_TTL : OK_TTL;
    memo = { n, until: Date.now() + ttl * 1000 };
    await caches.default
      .put(key, new Response(JSON.stringify(memo), { headers: { "content-type": "application/json", "cache-control": `max-age=${ttl}` } }))
      .catch(() => {});
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}

/** Make the star count ready for this request's navbar. */
export async function loadStars(req: Request, env: Env, ctx: ExecutionContext): Promise<void> {
  if (memo && Date.now() < memo.until) return setStars(memo.n);
  const key = new Request(new URL("/__cache/stars", req.url).toString(), { method: "GET" });
  const hit = await caches.default.match(key).catch(() => undefined);
  if (hit) {
    const v = (await hit.json().catch(() => null)) as Memo | null;
    if (v && Date.now() < v.until) {
      memo = v;
      return setStars(v.n);
    }
  }
  const work = refresh(env, key);
  ctx.waitUntil(work);
  await Promise.race([work, new Promise((r) => setTimeout(r, WAIT_MS))]);
  setStars(memo?.n ?? null);
}
