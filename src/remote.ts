// Suggest a GitHub username before the scan. Local only, no network.
//
// Order:
//   1. `git config --get github.user`.
//   2. An owner of the github.com remotes in the repos your agents worked in
//      that matches `git config user.name` (spaces removed, any case).
//   3. The owner of a fork you push to: origin differs from another remote.
//   4. Nothing. A wrong name (often an organization) is worse than none.
//
// Reads no gh config and no credential file. A remote URL can hold a token,
// so only owner names leave this module. URLs are never printed or stored.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isValidGitHubUser } from "./github.js";
import { claudeRoots } from "./providers/claude.js";
import { codexRoot } from "./providers/codex.js";
import { walk } from "./util.js";

/** The owner of a github.com remote URL (https, ssh or scp form), or null. */
export function ownerFromRemote(url: string): string | null {
  const s = String(url ?? "").trim();
  const m =
    /^(?:git\+)?(?:https?|ssh|git):\/\/(?:[^@/\s]+@)?(?:www\.)?github\.com(?::\d+)?\/([^/\s]+)\/[^/\s]+?\/?$/i.exec(s) ??
    /^(?:[^@/\s]+@)?github\.com:\/?([^/\s]+)\/[^/\s]+$/i.exec(s);
  const owner = m?.[1];
  return owner && isValidGitHubUser(owner) ? owner : null;
}

/** github.com owners of one repo: its origin, and its other remotes. */
export interface RepoOwners {
  origin: string | null;
  others: string[];
}

export type SuggestionSource = "github.user" | "user.name" | "fork";
export interface Suggestion {
  user: string;
  source: SuggestionSource;
}

/** A name for loose matching: lowercase, without spaces, hyphens, dots or underscores. */
export function nameKey(s: string): string {
  return s.toLowerCase().replace(/[\s._-]+/g, "");
}

/** Owner names that end in an org word after a hyphen or underscore, like "acme-labs". */
export function looksLikeOrg(owner: string): boolean {
  return /[-_](?:org|orgs|inc|llc|ltd|gmbh|labs?|team|teams|hq|corp|co|company|studios?|foundation|community|official|group|oss|apps?|tech|io|ai|dev|devs|software|systems|works|project|projects|platform|cloud|network)$/i.test(
    owner,
  );
}

/** True when an owner matches the git user name: equal, or one ends with up to 3 extra chars. */
function matchesName(owner: string, key: string): boolean {
  const k = nameKey(owner);
  if (k === key) return true;
  const [short, long] = k.length < key.length ? [k, key] : [key, k];
  return short.length >= 4 && long.startsWith(short) && long.length - short.length <= 3;
}

function mostCommon(counts: Map<string, { owner: string; n: number }>): string | null {
  const best = [...counts.values()].sort((a, b) => b.n - a.n || a.owner.localeCompare(b.owner))[0];
  return best?.owner ?? null;
}

/** Pick a suggestion from local facts only. Returns null when nothing fits. */
export function pickSuggestion(input: { githubUser: string | null; userName: string | null; repos: RepoOwners[] }): Suggestion | null {
  const gu = input.githubUser?.trim().replace(/^@/, "");
  if (gu && isValidGitHubUser(gu)) return { user: gu, source: "github.user" };

  const bump = (m: Map<string, { owner: string; n: number }>, owner: string) => {
    const k = owner.toLowerCase();
    const e = m.get(k);
    if (e) e.n++;
    else m.set(k, { owner, n: 1 });
  };

  // 2. An owner that matches the git user name, counted once per repo.
  const key = input.userName ? nameKey(input.userName) : "";
  if (key.length >= 3) {
    const named = new Map<string, { owner: string; n: number }>();
    for (const r of input.repos) {
      const owners = new Map<string, string>();
      for (const o of [r.origin, ...r.others]) if (o) owners.set(o.toLowerCase(), o);
      for (const o of owners.values()) if (matchesName(o, key)) bump(named, o);
    }
    const hit = mostCommon(named);
    if (hit) return { user: hit, source: "user.name" };
  }

  // 3. Forks: the origin owner differs from another remote's owner (often "upstream").
  // Owners that are the source of a fork are left out, and so are org-like names.
  const sources = new Set<string>();
  for (const r of input.repos) for (const o of r.others) sources.add(o.toLowerCase());
  const forks = new Map<string, { owner: string; n: number }>();
  for (const r of input.repos) {
    const origin = r.origin;
    if (!origin || !r.others.some((o) => o.toLowerCase() !== origin.toLowerCase())) continue;
    if (sources.has(origin.toLowerCase()) || looksLikeOrg(origin)) continue;
    bump(forks, origin);
  }
  const fork = mostCommon(forks);
  return fork ? { user: fork, source: "fork" } : null;
}

// ---------- local facts ----------

const MAX_HISTORY = 64 * 1024 * 1024;
const MAX_DIRS = 40;

/**
 * Folders the agents worked in, found fast: the `project` field of Claude
 * Code's history.jsonl and the `cwd` of recent Codex sessions. The full scan
 * finds more later. This only feeds the suggestion.
 */
export function quickRepoDirs(home: string = os.homedir(), isolated = false): string[] {
  const ctx = { home, year: new Date().getFullYear(), isolated };
  const counts = new Map<string, number>();
  const add = (p: unknown) => {
    if (typeof p === "string" && path.isAbsolute(p)) counts.set(p, (counts.get(p) ?? 0) + 1);
  };
  const strings = (text: string, field: string) => {
    const re = new RegExp(`"${field}"\\s*:\\s*("(?:[^"\\\\]|\\\\.)*")`, "g");
    for (const m of text.matchAll(re)) {
      try {
        add(JSON.parse(m[1]));
      } catch {}
    }
  };
  for (const root of claudeRoots(ctx)) {
    try {
      const file = path.join(root, "history.jsonl");
      if (fs.statSync(file).size <= MAX_HISTORY) strings(fs.readFileSync(file, "utf8"), "project");
    } catch {}
  }
  try {
    // Rollout names start with a timestamp, so the last names are the newest.
    const files = walk(path.join(codexRoot(ctx), "sessions"), (n) => n.endsWith(".jsonl")).sort().slice(-300);
    const buf = Buffer.alloc(16 * 1024);
    for (const f of files) {
      let fd: number | null = null;
      try {
        fd = fs.openSync(f, "r");
        const n = fs.readSync(fd, buf, 0, buf.length, 0);
        strings(buf.subarray(0, n).toString("utf8"), "cwd");
      } catch {
      } finally {
        if (fd !== null) fs.closeSync(fd);
      }
    }
  } catch {}
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([d]) => d)
    .filter((d) => {
      try {
        return fs.statSync(d).isDirectory();
      } catch {
        return false;
      }
    })
    .slice(0, MAX_DIRS);
}

interface GitEnvOpts {
  home?: string;
}

function git(args: string[], opts: GitEnvOpts, cwd?: string): Promise<string | null> {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0", LC_ALL: "C" };
  if (opts.home) {
    env.HOME = opts.home;
    env.XDG_CONFIG_HOME = path.join(opts.home, ".config");
    env.GIT_CONFIG_NOSYSTEM = "1";
  }
  return new Promise((resolve) => {
    try {
      execFile("git", args, { cwd, timeout: 1500, env, windowsHide: true, encoding: "utf8" }, (err, stdout) =>
        resolve(err ? null : String(stdout)),
      );
    } catch {
      resolve(null);
    }
  });
}

/** github.com owners of each repo folder. Repos with the same remotes count once. */
export async function repoOwners(dirs: string[], opts: GitEnvOpts = {}): Promise<RepoOwners[]> {
  const seen = new Set<string>();
  const out: RepoOwners[] = [];
  const results = await Promise.all(dirs.map((d) => git(["config", "--get-regexp", "^remote\\..*\\.url$"], opts, d)));
  for (const text of results) {
    if (!text) continue;
    const remotes: [string, string][] = [];
    for (const line of text.split("\n")) {
      const m = /^remote\.(.+)\.url\s+(.+)$/.exec(line.trim());
      if (m) remotes.push([m[1], m[2]]);
    }
    const key = remotes.map(([, u]) => u).sort().join("\n");
    if (!remotes.length || seen.has(key)) continue;
    seen.add(key);
    let origin: string | null = null;
    const others: string[] = [];
    for (const [name, url] of remotes) {
      const owner = ownerFromRemote(url);
      if (!owner) continue;
      if (name === "origin") origin = owner;
      else others.push(owner);
    }
    if (origin || others.length) out.push({ origin, others });
  }
  return out;
}

/**
 * The suggestion for the github prompt. Never throws, and gives up after
 * `timeoutMs` so the prompt is never late.
 */
export function suggestGitHubUser(
  opts: { home?: string; cwd?: string; timeoutMs?: number } = {},
): Promise<Suggestion | null> {
  const work = (async () => {
    const g = { home: opts.home };
    const [githubUser, userName] = await Promise.all([
      git(["config", "--get", "github.user"], g, opts.cwd),
      git(["config", "--get", "user.name"], g, opts.cwd),
    ]);
    const first = pickSuggestion({ githubUser: githubUser?.trim() || null, userName: null, repos: [] });
    if (first) return first;
    const dirs = [...new Set([opts.cwd ?? process.cwd(), ...quickRepoDirs(opts.home ?? os.homedir(), !!opts.home)])];
    const repos = await repoOwners(dirs, g);
    return pickSuggestion({ githubUser: null, userName: userName?.trim() || null, repos });
  })().catch(() => null);
  const timeout = new Promise<null>((r) => setTimeout(() => r(null), opts.timeoutMs ?? 2500).unref());
  return Promise.race([work, timeout]);
}
