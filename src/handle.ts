// Handle rules, shared by the CLI and the site.
//
// Your GitHub username is your devwrap handle. New claims must be a GitHub
// login: 1 to 39 characters, a to z and 0 to 9, single hyphens inside, no
// hyphen at the start or the end. The site stores it lowercased.
//
// Handles claimed before this rule (2 to 24 characters of a to z, 0 to 9,
// _ and -) stay valid: they still load, duel and republish.

/** A GitHub login, lowercased. The rule for new claims. */
export const GITHUB_HANDLE = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/;

/** The old rule. Still valid to read and to republish. */
export const LEGACY_HANDLE = /^[a-z0-9_-]{2,24}$/;

/** True for any handle the site can hold: a GitHub login or an old handle. Lowercase only. */
export function isHandle(h: unknown): h is string {
  return typeof h === "string" && (GITHUB_HANDLE.test(h) || LEGACY_HANDLE.test(h));
}

/** True when `h` (any case) is a valid GitHub login. */
export function isGitHubLogin(h: unknown): h is string {
  return typeof h === "string" && GITHUB_HANDLE.test(h.toLowerCase());
}

/** A handle as typed: "@Ash" becomes "ash". null when it is not a valid handle. */
export function cleanHandle(v: string | undefined | null): string | null {
  const h = String(v ?? "").trim().replace(/^@/, "").toLowerCase();
  return isHandle(h) ? h : null;
}

export const GITHUB_RULE = "use your github username: a to z, 0 to 9 and single hyphens, 39 at most.";
