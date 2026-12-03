// Suggest a GitHub username from the origin remote of the current folder.
// Runs `git remote get-url origin` only. Reads no gh config and no credential
// file. A remote URL can hold a token, so only the owner name leaves here,
// and the URL is never printed or stored.
import { execFile } from "node:child_process";
import { isValidGitHubUser } from "./github.js";

/** The owner of a github.com remote URL (https, ssh or scp form), or null. */
export function ownerFromRemote(url: string): string | null {
  const s = String(url ?? "").trim();
  const m =
    /^(?:git\+)?(?:https?|ssh|git):\/\/(?:[^@/\s]+@)?(?:www\.)?github\.com(?::\d+)?\/([^/\s]+)\/[^/\s]+?\/?$/i.exec(s) ??
    /^(?:[^@/\s]+@)?github\.com:\/?([^/\s]+)\/[^/\s]+$/i.exec(s);
  const owner = m?.[1];
  return owner && isValidGitHubUser(owner) ? owner : null;
}

/** The owner of `origin` in `cwd`, or null when there is none. Never throws. */
export function suggestGitHubUser(cwd: string = process.cwd(), timeoutMs = 1000): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      execFile(
        "git",
        ["remote", "get-url", "origin"],
        { cwd, timeout: timeoutMs, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } },
        (err, stdout) => resolve(err ? null : ownerFromRemote(String(stdout))),
      );
    } catch {
      resolve(null);
    }
  });
}
