// Handle rules for the board: 2 to 24 chars of a-z, 0-9, _ and -.

export const HANDLE = /^[a-z0-9_-]{2,24}$/;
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

/** Returns an error sentence, or null when the handle is fine. */
export function handleError(h: unknown): string | null {
  if (typeof h !== "string" || !HANDLE.test(h)) return "use 2 to 24 characters: a to z, 0 to 9, _ and -.";
  if (RESERVED.has(h)) return "that handle is reserved. pick another.";
  if (blocked(h)) return "pick another handle.";
  return null;
}
