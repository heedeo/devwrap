// The CLI's calls to devwrap.heedeo.com. Each one is opt-in:
// - `npx devwrap vs <handle>` reads <handle>'s public card (counts only).
// - publishing from the terminal sends the share payload (counts only) after a "y".
// - a later run asks how many people dueled you, with the token saved at publish.
// Every call has a 3 second timeout and fails silently: the recap never waits on the network.
import type { SharePayload } from "./share.js";
import { SITE_ORIGIN } from "./share.js";
import { parseDuelCard, type DuelCard } from "./duel.js";

export { cleanHandle } from "./handle.js";

/** The API origin. DEVWRAP_API may point at a local worker (http://localhost or 127.0.0.1) for testing. */
export function apiOrigin(env: NodeJS.ProcessEnv = process.env): string {
  const o = (env.DEVWRAP_API ?? "").trim().replace(/\/+$/, "");
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d{2,5})?$/.test(o) ? o : SITE_ORIGIN;
}

/** fetch with a ref'd timer, so a slow network cannot hang the run and a fast exit is not blocked. */
async function getJson(url: string, init: RequestInit = {}, timeoutMs = 3000): Promise<{ status: number; body: unknown } | null> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { ...init, signal: ctl.signal, headers: { "user-agent": "devwrap-cli", ...(init.headers ?? {}) } });
    const text = await r.text();
    let body: unknown = null;
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
    return { status: r.status, body };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** The opponent's public card, or null on any problem. */
export async function fetchDuelCard(handle: string, origin = apiOrigin()): Promise<DuelCard | null> {
  const r = await getJson(`${origin}/api/vs/${encodeURIComponent(handle)}`);
  return r && r.status === 200 ? parseDuelCard(r.body, handle) : null;
}

/** People who ran `npx devwrap vs <handle>` since `since` (ms). null on any problem. */
export async function fetchSince(handle: string, token: string, since: number, origin = apiOrigin()): Promise<number | null> {
  const r = await getJson(`${origin}/api/since/${encodeURIComponent(handle)}?t=${Math.max(0, Math.floor(since))}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!r || r.status !== 200 || !r.body || typeof r.body !== "object") return null;
  const n = (r.body as { dueled?: unknown }).dueled;
  return typeof n === "number" && Number.isInteger(n) && n >= 0 ? n : null;
}

export type PublishResult =
  | { ok: true; url: string; handle: string; token: string }
  | {
      ok: false;
      /** "invalid" covers a name that is not a github user. */
      error: "taken" | "refused" | "invalid" | "rate_limited" | "network";
      message: string;
      /** For "taken": where to report a handle someone else claimed. */
      report?: string;
    };

/**
 * POST /api/share from the terminal. A new handle may get a one-time challenge
 * (the Heedeo sign-up check): the second press is automatic, after 1.1 s, as on /submit.
 */
export async function publishCard(
  o: { payload: SharePayload; handle: string; token?: string | null; ref?: string | null; x?: string | null },
  origin = apiOrigin(),
  wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<PublishResult> {
  const body: Record<string, unknown> = { payload: o.payload, handle: o.handle };
  if (o.token) body.deleteToken = o.token;
  if (o.ref && o.ref.toLowerCase() !== o.handle.toLowerCase()) body.ref = o.ref;
  if (o.x) body.x = o.x;
  const send = () => getJson(`${origin}/api/share`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, 8000);
  let r = await send();
  const j = (x: typeof r) => (x?.body && typeof x.body === "object" ? (x.body as Record<string, unknown>) : {});
  if (r && r.status === 202 && typeof j(r).challenge === "string") {
    await wait(1100);
    body.challenge = j(r).challenge;
    r = await send();
  }
  if (!r) return { ok: false, error: "network", message: "could not reach devwrap.heedeo.com." };
  const b = j(r);
  if (r.status === 200 && typeof b.url === "string" && typeof b.deleteToken === "string" && typeof b.handle === "string")
    return { ok: true, url: b.url, handle: b.handle, token: b.deleteToken };
  const msg = typeof b.message === "string" ? b.message.slice(0, 200) : "we could not publish this card.";
  if (r.status === 409) {
    const report = typeof b.report === "string" && /^https:\/\/github\.com\/heedeo\/devwrap\/issues\/new\?[\x21-\x7e]{1,600}$/.test(b.report) ? b.report : undefined;
    return { ok: false, error: "taken", message: msg, ...(report ? { report } : {}) };
  }
  if (r.status === 429) return { ok: false, error: "rate_limited", message: msg };
  if (r.status === 400) return { ok: false, error: "invalid", message: msg };
  return { ok: false, error: "refused", message: msg };
}
