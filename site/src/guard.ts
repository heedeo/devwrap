// Hashing, tokens, the per-IP rate limit and the signed challenge for a
// second click. Raw IPs and raw delete tokens never reach the database.
import type { Env } from "./env";

const enc = new TextEncoder();

export function b64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function sha256(s: string): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s))));
}

export function newToken(): string {
  return b64url(crypto.getRandomValues(new Uint8Array(24)));
}

/** Constant-time compare of two strings of the same length. */
export function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

let warnedSalt = false;
export function clientIp(req: Request): string {
  return req.headers.get("cf-connecting-ip") ?? "local";
}
export async function ipKey(req: Request, env: Env): Promise<string> {
  if (!env.IP_SALT && !warnedSalt) {
    warnedSalt = true;
    console.warn("IP_SALT is not set. Using a fixed development salt.");
  }
  return sha256((env.IP_SALT || "devwrapped-dev-salt") + "|" + clientIp(req));
}

/**
 * Fixed-window counter in D1. Returns true when the call is within the limit.
 * One row per key per window. Old rows are pruned now and then.
 */
export async function allow(env: Env, key: string, windowSec: number, max: number): Promise<boolean> {
  const now = Math.floor(Date.now() / 1000);
  const bucket = Math.floor(now / windowSec);
  const row = await env.DB.prepare(
    "INSERT INTO hits (key, bucket, count) VALUES (?1, ?2, 1) ON CONFLICT (key, bucket) DO UPDATE SET count = count + 1 RETURNING count",
  )
    .bind(key, bucket)
    .first<{ count: number }>();
  if (Math.random() < 0.02) {
    // Buckets are window numbers; anything older than a day of the largest window is gone.
    await env.DB.prepare("DELETE FROM hits WHERE bucket < ?1 AND key LIKE ?2").bind(bucket - 2, key.split(":")[0] + ":%").run();
  }
  return (row?.count ?? 1) <= max;
}

async function hmac(secret: string, msg: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(msg))));
}

/** A short-lived proof that this client saw the challenge for this handle. */
export async function makeChallenge(secret: string, handle: string, ip: string): Promise<string> {
  const ts = Date.now().toString(36);
  return `${ts}.${await hmac(secret, `${ts}|${handle}|${ip}`)}`;
}

/** Valid from 1 second to 10 minutes after it was made, for the same handle and IP. */
export async function checkChallenge(secret: string, c: string, handle: string, ip: string): Promise<boolean> {
  const [ts, sig] = c.split(".");
  if (!ts || !sig) return false;
  const age = Date.now() - parseInt(ts, 36);
  if (!(age >= 1000 && age <= 600_000)) return false;
  return same(sig, await hmac(secret, `${ts}|${handle}|${ip}`));
}
