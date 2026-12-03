// Git stats for the repos the agents worked in. One `git log` per repo.
// execFile only (no shell), a pool of 6, and a 20 s timeout per call.
import { execFile } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { isDir, localDate, pool } from "./util.js";

const AGENT_MARKERS = [
  "co-authored-by: claude",
  "generated with [claude code]",
  "claude.com/claude-code",
  "noreply@anthropic.com",
  "co-authored-by: codex",
  "codex@openai.com",
  "cursor agent",
  "cursoragent@cursor.com",
  "opencode",
  "aider: ",
];

const LOCK_FILES =
  /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|Cargo\.lock|Gemfile\.lock|poetry\.lock|composer\.lock|go\.sum|uv\.lock|Pipfile\.lock|Podfile\.lock|flake\.lock|[^/]+\.lock)$/;
const BIG_FILE = 5000;

export function isAgentCommit(body: string): boolean {
  const b = body.toLowerCase();
  return AGENT_MARKERS.some((m) => b.includes(m));
}

export interface Commit {
  hash: string;
  ts: number;
  repo: string; // top-level path, in memory only
  added: number; // without lock files and files over 5,000 changed lines
  removed: number;
  rawAdded: number; // every file, for the biggest commit
  rawRemoved: number;
  agent: boolean;
}

export interface GitData {
  /** cwd -> main repo folder. Only cwds inside a git repo. */
  roots: Map<string, string>;
  repos: string[];
  commits: Commit[];
}

export interface GitOpts {
  year: number;
  /** When set, git runs with HOME pointing here (tests). */
  home?: string;
}

function git(args: string[], opts: GitOpts, timeout = 20_000): Promise<string | null> {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0", LC_ALL: "C" };
  if (opts.home) {
    env.HOME = opts.home;
    env.XDG_CONFIG_HOME = path.join(opts.home, ".config");
    env.GIT_CONFIG_NOSYSTEM = "1";
  }
  return new Promise((resolve) => {
    execFile(
      "git",
      args,
      { encoding: "utf8", timeout, maxBuffer: 512 * 1024 * 1024, env, windowsHide: true },
      (err, stdout) => resolve(err ? null : stdout),
    );
  });
}

/** Main repo folder for a worktree: the folder that holds the common .git dir. */
function canonicalRoot(top: string, commonDir: string | null): string {
  if (!commonDir) return top;
  const c = path.resolve(top, commonDir);
  return path.basename(c) === ".git" ? path.dirname(c) : c.replace(/\.git$/, "");
}

export async function readGit(cwds: Iterable<string>, opts: GitOpts): Promise<GitData | null> {
  const dirs = [...new Set(cwds)].filter((d) => d && path.isAbsolute(d) && isDir(d));
  if (!dirs.length) return null;
  if ((await git(["--version"], opts, 5000)) === null) return null;
  const home = path.resolve(opts.home ?? os.homedir());

  // cwd -> worktree top-level. A repo at the home folder itself (dotfiles) is skipped.
  const tops = new Map<string, string>();
  await pool(dirs, 6, async (dir) => {
    const out = await git(["-C", dir, "rev-parse", "--show-toplevel"], opts);
    const top = out?.trim();
    if (top && path.resolve(top) !== home) tops.set(dir, path.resolve(top));
  });
  // Worktrees of one repo share a common dir. Key repos by their main folder.
  const topList = [...new Set(tops.values())].sort();
  const canon = new Map<string, string>();
  await pool(topList, 6, async (top) => {
    const out = await git(["-C", top, "rev-parse", "--path-format=absolute", "--git-common-dir"], opts);
    canon.set(top, canonicalRoot(top, out?.trim() || null));
  });
  const roots = new Map<string, string>();
  for (const [dir, top] of tops) {
    const c = canon.get(top) ?? top;
    if (c !== home) roots.set(dir, c);
  }
  const repos = [...new Set(roots.values())].sort();
  if (!repos.length) return { roots, repos, commits: [] };

  const globalEmail = (await git(["config", "--global", "user.email"], opts, 5000))?.trim() || null;
  // One log per worktree (they can be on different branches). Outputs are
  // parsed in a fixed order, so shared commits always go to the same repo.
  const logTops = topList.filter((t) => repos.includes(canon.get(t) ?? t));
  const outputs = await pool(logTops, 6, async (top) => {
    const local = (await git(["-C", top, "config", "user.email"], opts, 5000))?.trim() || null;
    const emails = [...new Set([globalEmail, local].filter((e): e is string => !!e))];
    return git(
      [
        "-C",
        top,
        "-c",
        "core.quotepath=off",
        "log",
        "--no-merges",
        "--no-color",
        "--no-renames",
        `--since=${opts.year}-01-01T00:00:00`,
        `--until=${opts.year + 1}-01-01T00:00:00`,
        ...emails.map((e) => `--author=${e}`),
        "--pretty=format:%x1e%H%x1f%at%x1f%B%x1f",
        "--numstat",
      ],
      opts,
    );
  });
  const seen = new Set<string>();
  const commits: Commit[] = [];
  logTops.forEach((top, i) => {
    const out = outputs[i];
    if (!out) return;
    const repo = canon.get(top) ?? top;
    for (const rec of out.split("\x1e")) {
      if (!rec.trim()) continue;
      const parts = rec.split("\x1f");
      if (parts.length < 4) continue;
      const [hash, at, body] = parts;
      const stat = parts.slice(3).join("\x1f");
      const ts = Number(at) * 1000;
      if (!hash || !Number.isFinite(ts) || new Date(ts).getFullYear() !== opts.year) continue;
      if (seen.has(hash)) continue;
      seen.add(hash);
      const c: Commit = { hash, ts, repo, added: 0, removed: 0, rawAdded: 0, rawRemoved: 0, agent: isAgentCommit(body) };
      for (const line of stat.split("\n")) {
        const m = /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(line);
        if (!m || m[1] === "-" || m[2] === "-") continue; // binary
        const a = Number(m[1]);
        const d = Number(m[2]);
        c.rawAdded += a;
        c.rawRemoved += d;
        if (LOCK_FILES.test(m[3]) || a + d > BIG_FILE) continue;
        c.added += a;
        c.removed += d;
      }
      commits.push(c);
    }
  });
  commits.sort((a, b) => a.ts - b.ts || a.hash.localeCompare(b.hash));
  return { roots, repos, commits };
}

export function summarizeGit(data: GitData) {
  const days = new Set<string>();
  const hours = new Array(24).fill(0);
  let added = 0;
  let removed = 0;
  let agent = 0;
  let biggest: { added: number; removed: number; date: string; repo: string } | null = null;
  for (const c of data.commits) {
    days.add(localDate(c.ts));
    hours[new Date(c.ts).getHours()]++;
    added += c.added;
    removed += c.removed;
    if (c.agent) agent++;
    if (!biggest || c.rawAdded + c.rawRemoved > biggest.added + biggest.removed)
      biggest = { added: c.rawAdded, removed: c.rawRemoved, date: localDate(c.ts), repo: path.basename(c.repo) };
  }
  const n = data.commits.length;
  return {
    repos: data.repos.length,
    commits: n,
    added,
    removed,
    agentCommits: agent,
    agentCommitPct: n ? Math.round((agent / n) * 1000) / 10 : 0,
    activeDays: days.size,
    hours,
    biggestCommit: biggest,
    firstCommit: n ? localDate(data.commits[0].ts) : null,
  };
}

export async function gitUserName(home?: string): Promise<string | null> {
  const out = await git(["config", "--global", "user.name"], { year: 0, home }, 5000);
  return out?.trim() || null;
}
