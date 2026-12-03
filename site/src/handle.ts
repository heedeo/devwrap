// Handle rules for the board. The patterns live in src/handle.ts, shared with the CLI.
// A new claim must be a GitHub login. An old handle (with _) still reads and republishes.
import { GITHUB_HANDLE, GITHUB_RULE, isHandle } from "../../src/handle";

export { GITHUB_HANDLE, isHandle };
export const X_HANDLE = /^[A-Za-z0-9_]{1,15}$/;

// Routes and names nobody may claim.
const RESERVED = new Set([
  "admin", "api", "og", "u", "submit", "github", "fonts", "static", "assets", "www", "root",
  "heedeo", "devwrap", "devwrapped", "wrapped", "support", "help", "about", "official", "staff", "mod",
  "moderator", "null", "undefined", "me", "you", "anonymous",
]);

// A short slur list, rot13 so the repo does not print the words. Long stems
// match anywhere in the handle; short words match a whole handle part only.
const rot13 = (s: string) => s.replace(/[a-z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 97 + 13) % 26) + 97));
const STEMS = ["avtt", "snttbg", "ergneq", "xvxr", "genaal", "uvgyre", "anmv"].map(rot13);
const WORDS = new Set(["snt", "sntf", "fcvp", "puvax", "pbba", "qlxr", "phag", "juber", "fyhg"].map(rot13));
const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "9": "g" };

function blocked(handle: string): boolean {
  const plain = handle.replace(/[0-9]/g, (d) => LEET[d] ?? d);
  const joined = plain.replace(/[_-]/g, "");
  if (STEMS.some((s) => joined.includes(s))) return true;
  return plain.split(/[_-]+/).some((w) => WORDS.has(w)) || WORDS.has(joined);
}

/** The shape check for any request. Lowercase input. Old handles pass, so their owners can republish. */
export function handleShapeError(h: unknown): string | null {
  return isHandle(h) ? null : GITHUB_RULE;
}

/** The full check for a new claim: a GitHub login, not reserved, not blocked. Lowercase input. */
export function claimError(h: unknown): string | null {
  if (typeof h !== "string" || !GITHUB_HANDLE.test(h)) return GITHUB_RULE;
  if (RESERVED.has(h)) return "that name is reserved on devwrap.";
  if (blocked(h)) return "that name is not allowed on devwrap.";
  return null;
}

/** Where to report a handle that someone else took. A prefilled GitHub issue. */
export function reportUrl(display: string): string {
  const title = `handle report: @${display}`;
  const body = `@${display} is on devwrap, but it is not me.\n\nmy github profile: https://github.com/${display}\n`;
  return `https://github.com/heedeo/devwrap/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
}
