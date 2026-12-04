// The share key. /u/:handle shows stats only. /u/:handle?s=<key> shows the full
// wrapped story. Only the owner gets the key, at publish, so the board never
// opens anyone's story. The key is an HMAC of the handle: no database column.
import type { Env } from "./env";

const enc = new TextEncoder();

export async function shareKey(env: Env, handle: string): Promise<string> {
  const secret = env.SHARE_SECRET || env.IP_SALT || "";
  if (!secret) return "";
  const k = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode("share:" + handle.toLowerCase())));
  let s = "";
  for (let i = 0; i < 8; i++) s += sig[i].toString(16).padStart(2, "0");
  return s;
}

/** True when s is this handle's share key. A missing secret never matches. */
export async function isShareKey(env: Env, handle: string, s: string | null): Promise<boolean> {
  if (!s || !/^[0-9a-f]{16}$/.test(s)) return false;
  const k = await shareKey(env, handle);
  if (!k || k.length !== s.length) return false;
  let d = 0;
  for (let i = 0; i < k.length; i++) d |= k.charCodeAt(i) ^ s.charCodeAt(i);
  return d === 0;
}

/** The link the owner sends to friends. Without a secret it is the plain page. */
export async function shareUrl(env: Env, origin: string, handle: string): Promise<string> {
  const k = await shareKey(env, handle);
  return `${origin}/u/${handle}${k ? `?s=${k}` : ""}`;
}
