// Reads local agent history and git history, and computes the yearly Stats.
// Everything runs on this machine. No network calls. Prompt text stays in
// memory and reaches only the LOCAL-ONLY fields of Stats.
import os from "node:os";
import path from "node:path";
import type { AgentId, AgentStats, Gap, Stats } from "./types.js";
import { pickArchetype } from "./archetype.js";
import { computeBot } from "./bot.js";
import { gitUserName, readGit, summarizeGit, type GitData } from "./git.js";
import { priceUsage } from "./pricing.js";
import { readClaude } from "./providers/claude.js";
import { readCodex } from "./providers/codex.js";
import { readCursor } from "./providers/cursor.js";
import { readGemini } from "./providers/gemini.js";
import { readOpencode, REPORTED } from "./providers/opencode.js";
import { inspectProject, shippedFrom } from "./projects.js";
import { readAider } from "./providers/aider.js";
import { CLINE, KILO, ROO, readClineFamily } from "./providers/cline.js";
import { readCopilot } from "./providers/copilot.js";
import {
  checkDeadline,
  cleanPromptText,
  CollectTimeoutError,
  currentStep,
  inc,
  isDir,
  isTimeout,
  localDate,
  localTime,
  round,
  pool,
  setDeadline,
  setStep,
  sumTokens,
  top,
  type Ctx,
  type FileEdit,
  type Prompt,
  type ProviderResult,
} from "./util.js";
import { computeScore } from "./score.js";
import { computeRage, computeWords } from "./words.js";
import { holidayName } from "./holiday.js";

export interface CollectOptions {
  year: number;
  home?: string;
  now?: Date;
  onProgress?: (msg: string) => void;
  /** Overall time limit. Default 5 min: a heavy Cursor or Claude history on a slow laptop can take over 60 s. On timeout collect() rejects with CollectTimeoutError. */
  timeoutMs?: number;
}

export { CollectTimeoutError };

/**
 * Collect the yearly stats. Rejects with CollectTimeoutError (code
 * "COLLECT_TIMEOUT") when the run takes longer than `timeoutMs`.
 */
export async function collect(opts: CollectOptions): Promise<Stats> {
  const ms = opts.timeoutMs ?? 300_000;
  setDeadline(ms);
  let timer: NodeJS.Timeout | undefined;
  // Loops check the deadline themselves. The timer covers a stuck await.
  const guard = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new CollectTimeoutError(currentStep(), ms)), ms + 1000);
    timer.unref?.();
  });
  try {
    return await Promise.race([collectInner(opts), guard]);
  } finally {
    clearTimeout(timer);
    setDeadline(Infinity);
  }
}

const SESSION_GAP = 30 * 60_000;

const LANGS: Record<string, string> = {
  ts: "TypeScript", tsx: "TypeScript", mts: "TypeScript", cts: "TypeScript",
  js: "JavaScript", jsx: "JavaScript", mjs: "JavaScript", cjs: "JavaScript",
  py: "Python", ipynb: "Python", rs: "Rust", go: "Go", css: "CSS", scss: "CSS", sass: "CSS", less: "CSS",
  html: "HTML", htm: "HTML", md: "Markdown", mdx: "Markdown", swift: "Swift", kt: "Kotlin", kts: "Kotlin",
  java: "Java", rb: "Ruby", php: "PHP", sql: "SQL", sh: "Shell", bash: "Shell", zsh: "Shell", fish: "Shell",
  json: "JSON", jsonc: "JSON", yaml: "YAML", yml: "YAML", toml: "TOML", c: "C", h: "C", cpp: "C++", cc: "C++",
  hpp: "C++", cs: "C#", m: "Objective-C", mm: "Objective-C", dart: "Dart", lua: "Lua", ex: "Elixir", exs: "Elixir",
  erl: "Erlang", scala: "Scala", clj: "Clojure", hs: "Haskell", ml: "OCaml", r: "R", jl: "Julia", zig: "Zig",
  vue: "Vue", svelte: "Svelte", astro: "Astro", prisma: "Prisma", graphql: "GraphQL", gql: "GraphQL",
  proto: "Protobuf", tf: "Terraform", xml: "XML", svg: "SVG", txt: "Text", ps1: "PowerShell", sol: "Solidity",
};
// Path match only, never contents. "auth" must not match "author", and "session" is too broad.
const AUTH_RE = /(sign[-_]?up|sign[-_]?in|log[-_]?in|register|auth(?!or)|onboard)/i;

async function safe<T>(fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch (e) {
    if (isTimeout(e)) throw e;
    // Never print the error: messages can hold local paths.
    return null;
  }
}

function daysInYear(year: number) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 366 : 365;
}

function dayIndex(ts: number, year: number) {
  const d = new Date(ts);
  return Math.round((new Date(year, d.getMonth(), d.getDate()).getTime() - new Date(year, 0, 1).getTime()) / 864e5);
}

function displayModel(key: string) {
  return key.endsWith(REPORTED) ? key.slice(0, -REPORTED.length) : key;
}

function agentStats(r: ProviderResult): AgentStats & { cacheSavedUSD: number } {
  const days = [...r.days].sort();
  const window = days.length ? { from: days[0], to: days[days.length - 1] } : null;
  let tokens: AgentStats["tokens"] = null;
  let costUSD: number | null = null;
  let unpriced = 0;
  let saved = 0;
  const models = new Map<string, { tokens: number; messages: number }>();
  if (r.usage) {
    tokens = sumTokens(r.usage);
    costUSD = 0;
    for (const [key, u] of r.usage) {
      const name = displayModel(key);
      const p = priceUsage(name, u);
      costUSD += p.costUSD;
      saved += p.cacheSavedUSD;
      unpriced += p.unpricedTokens;
      const m = models.get(name) ?? { tokens: 0, messages: 0 };
      m.tokens += u.input + u.output + u.cacheRead + u.cacheWrite;
      m.messages += u.messages;
      models.set(name, m);
    }
    costUSD = round(costUSD, 2);
  }
  if (r.modelMessages)
    for (const [name, n] of r.modelMessages) {
      const m = models.get(name) ?? { tokens: 0, messages: 0 };
      m.messages += n;
      models.set(name, m);
    }
  return {
    id: r.id,
    name: r.name,
    prompts: r.prompts.length,
    sessions: r.sessions,
    activeDays: r.days.size,
    window,
    tokens,
    hours: activeHours(r.prompts.map((p) => p.ts).sort((a, b) => a - b)),
    tokenWindow: r.usage ? r.tokenWindow : null,
    costUSD,
    unpricedTokens: unpriced,
    models: [...models.entries()]
      .filter(([name, m]) => name !== "unknown" || m.tokens > 0)
      .map(([name, m]) => ({ name, tokens: m.tokens, messages: m.messages }))
      .sort((a, b) => b.tokens - a.tokens || b.messages - a.messages),
    note: r.note,
    cacheSavedUSD: saved,
  };
}

/** Active time in ms: the gaps of 30 minutes or less between prompts, plus 2 minutes per prompt. */
function activeMs(sortedTs: number[]): number {
  let ms = 0;
  for (let i = 1; i < sortedTs.length; i++) {
    const gap = sortedTs[i] - sortedTs[i - 1];
    if (gap <= SESSION_GAP) ms += gap;
  }
  return ms + sortedTs.length * 2 * 60_000;
}

/** Sum the gaps of 30 minutes or less between prompts, plus 2 minutes per prompt. */
export function activeHours(sortedTs: number[]): number {
  return Math.round(activeMs(sortedTs) / 3_600_000);
}

/**
 * Per-day counts per agent: [day of year, sessions, prompts, fresh tokens,
 * active minutes]. A day is in the list when the agent has any data on it,
 * the same rule as activeDays. Counts only, never text.
 */
export function perDayCounts(results: ProviderResult[], year: number): Stats["perDay"] {
  const start = new Date(year, 0, 1).getTime();
  const doy = (date: string) => {
    const [y, m, d] = date.split("-").map(Number);
    return y === year ? Math.round((new Date(y, m - 1, d).getTime() - start) / 864e5) : -1;
  };
  return results
    .map((r) => {
      const byDay = new Map<string, Prompt[]>();
      for (const p of r.prompts) {
        const k = localDate(p.ts);
        let g = byDay.get(k);
        if (!g) byDay.set(k, (g = []));
        g.push(p);
      }
      const all = new Set<string>([...r.days, ...byDay.keys(), ...r.dayTokens.keys()]);
      const d: [number, number, number, number, number][] = [];
      for (const day of all) {
        const i = doy(day);
        if (i < 0) continue;
        const ps = byDay.get(day) ?? [];
        const ts = ps.map((p) => p.ts).sort((a, b) => a - b);
        d.push([i, new Set(ps.map((p) => p.session)).size, ps.length, Math.round(r.dayTokens.get(day) ?? 0), Math.min(1440, Math.round(activeMs(ts) / 60_000))]);
      }
      d.sort((x, y) => x[0] - y[0]);
      return { a: r.id, d };
    })
    .filter((x) => x.d.length > 0);
}

export function longestSession(prompts: Prompt[]): Stats["longestSession"] {
  const groups = new Map<string, Prompt[]>();
  for (const p of prompts) {
    const k = `${p.agent}\u0000${p.session}`;
    let g = groups.get(k);
    if (!g) groups.set(k, (g = []));
    g.push(p);
  }
  let best: Stats["longestSession"] = null;
  for (const g of groups.values()) {
    g.sort((a, b) => a.ts - b.ts);
    let start = 0;
    for (let i = 1; i <= g.length; i++) {
      if (i === g.length || g[i].ts - g[i - 1].ts > SESSION_GAP) {
        const minutes = Math.round((g[i - 1].ts - g[start].ts) / 60_000);
        const count = i - start;
        if (count > 1 && (!best || minutes > best.minutes))
          best = { minutes, date: localDate(g[start].ts), agent: g[start].agent, prompts: count };
        start = i;
      }
    }
  }
  return best;
}

export function longestStreak(days: Set<string>, year: number): Stats["streak"] {
  let best: Stats["streak"] = null;
  let run = 0;
  let from = "";
  const n = daysInYear(year);
  for (let i = 0; i < n; i++) {
    const d = localDate(new Date(year, 0, 1 + i));
    if (days.has(d)) {
      if (run === 0) from = d;
      run++;
      if (!best || run > best.days) best = { days: run, from, to: d };
    } else run = 0;
  }
  return best;
}

/**
 * The latest-at-night prompt: 00:00 to 05:59 counts as later than 23:59.
 * Shifting the clock by 6 hours makes this one comparison.
 */
export function latestPrompt(prompts: Prompt[]): Stats["latestPrompt"] {
  let best: Prompt | null = null;
  let bestKey = -1;
  for (const p of prompts) {
    const d = new Date(p.ts);
    const secs = d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
    const key = (secs - 6 * 3600 + 86400) % 86400;
    if (key > bestKey) {
      bestKey = key;
      best = p;
    }
  }
  return best ? { date: localDate(best.ts), time: localTime(best.ts), agent: best.agent } : null;
}

function shortPath(p: string): string {
  const parts = p.split(/[\\/]+/).filter(Boolean);
  return parts.slice(-2).join("/");
}

async function collectInner(opts: CollectOptions): Promise<Stats> {
  const year = opts.year;
  const isolated = opts.home !== undefined;
  const home = path.resolve(opts.home ?? os.homedir());
  const ctx: Ctx = { year, home, isolated };
  // Report a step and yield to the event loop, so a spinner can repaint
  // even when the next step is CPU work.
  const progress = async (m: string) => {
    setStep(m);
    try {
      opts.onProgress?.(m);
    } catch {
      // ignore
    }
    await new Promise((r) => setImmediate(r));
    checkDeadline();
  };

  await progress("reading claude code and codex");
  const [claude, codex] = await Promise.all([safe(() => readClaude(ctx)), safe(() => readCodex(ctx))]);
  await progress("reading cursor");
  const cursor = await safe(() => readCursor(ctx));
  await progress("reading opencode");
  const opencode = await safe(() => readOpencode(ctx));
  await progress("reading gemini cli");
  const gemini = await safe(() => readGemini(ctx));
  await progress("reading copilot");
  const copilot = await safe(() => readCopilot(ctx));
  await progress("reading cline, roo code and kilo code");
  const cline = await safe(() => readClineFamily(ctx, CLINE));
  const roo = await safe(() => readClineFamily(ctx, ROO));
  const kilo = await safe(() => readClineFamily(ctx, KILO));

  // Git roots come from every agent's folders. Aider files live in those roots.
  await progress("reading git");
  const early = [claude, codex, cursor, opencode, gemini, copilot, cline, roo, kilo];
  const cwds = new Set<string>();
  for (const r of early) if (r) for (const c of r.cwds) cwds.add(c);
  const git: GitData | null = await safe(() => readGit(cwds, { year, home: isolated ? home : undefined }));
  const gitSummary = git && git.repos.length ? summarizeGit(git) : null;
  await progress("reading aider");
  const aiderDirs = new Set<string>(git?.repos ?? []);
  for (const c of cwds) if (isDir(c)) aiderDirs.add(c);
  const aider = await safe(() => readAider(ctx, aiderDirs));

  const results = [...early, aider].filter((r): r is ProviderResult => !!r && (r.prompts.length > 0 || r.sessions > 0));
  await progress("counting");

  const agentFull = results.map(agentStats).sort((a, b) => b.prompts - a.prompts);
  const agents: AgentStats[] = agentFull.map(({ cacheSavedUSD: _s, ...a }) => a);

  // All prompts, sorted by time.
  const prompts: Prompt[] = results.flatMap((r) => r.prompts).sort((a, b) => a.ts - b.ts);
  const ts = prompts.map((p) => p.ts);

  // Time charts.
  const monthly = Array.from({ length: 12 }, (_, m) => ({ month: m + 1, byAgent: {} as Partial<Record<AgentId, number>> }));
  const heatmap = Array.from({ length: 7 }, () => new Array(24).fill(0));
  const hours = new Array(24).fill(0);
  const daily = new Array(daysInYear(year)).fill(0);
  const dayCounts = new Map<string, number>();
  let night = 0;
  let weekend = 0;
  for (const p of prompts) {
    const d = new Date(p.ts);
    const by = monthly[d.getMonth()].byAgent;
    by[p.agent] = (by[p.agent] ?? 0) + 1;
    heatmap[(d.getDay() + 6) % 7][d.getHours()]++;
    hours[d.getHours()]++;
    daily[dayIndex(p.ts, year)]++;
    inc(dayCounts, localDate(p.ts));
    if (d.getHours() < 5) night++;
    if (d.getDay() === 0 || d.getDay() === 6) weekend++;
  }
  const n = prompts.length;
  const busiest = top(dayCounts, 1)[0];
  const monthTotals = monthly.map((m) => Object.values(m.byAgent).reduce((a, b) => a + (b ?? 0), 0));
  const bestMonth = monthTotals.reduce((bi, v, i) => (v > monthTotals[bi] ? i : bi), 0);
  const peak = hours.reduce((bi, v, i) => (v > hours[bi] ? i : bi), 0);

  const activeDays = new Set<string>();
  for (const r of results) for (const d of r.days) activeDays.add(d);

  // Words, bot score, first prompt. Slash commands are not words.
  const typed = prompts.filter((p) => !p.slash);
  // Names the user works with are never typos: file paths, folders, tools, models.
  const known = new Set<string>();
  for (const r of results) {
    for (const e of r.edits) known.add(e.path);
    for (const c of r.cwds) known.add(c);
    for (const k of r.tools.keys()) known.add(k);
    if (r.usage) for (const k of r.usage.keys()) known.add(k);
    if (r.modelMessages) for (const k of r.modelMessages.keys()) known.add(k);
  }
  for (const p of prompts) if (p.slash) known.add(p.slash);
  const words = computeWords(typed, { known });
  words.images = results.reduce((a, r) => a + r.images, 0);
  const rage = computeRage(typed);
  const bot = computeBot(prompts);
  const firstTyped = typed.find((p) => cleanPromptText(p.text).length > 0);
  const firstPrompt = firstTyped
    ? {
        date: localDate(firstTyped.ts),
        time: localTime(firstTyped.ts),
        agent: firstTyped.agent,
        text: cleanPromptText(firstTyped.text).slice(0, 140),
      }
    : null;
  const slash = new Map<string, number>();
  for (const p of prompts) if (p.slash) inc(slash, p.slash);

  // Tools, files, languages, auth files.
  const tools = new Map<string, number>();
  for (const r of results) for (const [k, v] of r.tools) inc(tools, k, v);
  const edits: FileEdit[] = results.flatMap((r) => r.edits);
  const files = new Map<string, number>();
  const langs = new Map<string, number>();
  const auth = new Set<string>();
  for (const e of edits) {
    const base = path.basename(e.path.replace(/\\/g, "/"));
    if (!base) continue;
    inc(files, base);
    const ext = base.includes(".") ? base.slice(base.lastIndexOf(".") + 1).toLowerCase() : "";
    const lang = LANGS[ext] ?? (base === "Dockerfile" ? "Docker" : base === "Makefile" ? "Make" : null);
    if (lang) inc(langs, lang);
    if (AUTH_RE.test(e.path)) auth.add(e.path);
  }


  // Repos: prompts and commits per project folder.
  const repoKey = (cwd: string | undefined): string | null => {
    if (!cwd) return null;
    const root = git?.roots.get(cwd);
    if (root) return root;
    const resolved = path.resolve(cwd);
    if (resolved === home || resolved === path.parse(resolved).root) return null;
    // A subfolder of a known repo.
    if (git) for (const r of git.repos) if (resolved.startsWith(r + path.sep)) return r;
    return resolved;
  };
  const repoPrompts = new Map<string, number>();
  for (const p of prompts) {
    const k = repoKey(p.cwd);
    if (k) inc(repoPrompts, k);
  }
  const repoCommits = new Map<string, number>();
  if (git) for (const c of git.commits) inc(repoCommits, c.repo);
  const repoKeys = new Set([...repoPrompts.keys(), ...repoCommits.keys()]);
  const repos = [...repoKeys]
    .map((k) => ({ name: path.basename(k), prompts: repoPrompts.get(k) ?? 0, commits: repoCommits.get(k) ?? 0 }))
    .filter((r) => r.name && (r.prompts > 0 || r.commits > 0))
    .sort((a, b) => b.prompts - a.prompts || b.commits - a.commits || a.name.localeCompare(b.name));

  // Projects: what each folder is. Folders that still exist only.
  await progress("naming projects");
  const projectKeys = [...repoKeys].filter((k) => (repoPrompts.get(k) ?? 0) + (repoCommits.get(k) ?? 0) > 0 && isDir(k));
  const infos = await pool(projectKeys, 6, (k) => inspectProject(k, home));
  const ranked = projectKeys
    .map((k, i) => ({
      folder: path.basename(k),
      name: infos[i].name,
      kind: infos[i].kind,
      prompts: repoPrompts.get(k) ?? 0,
      commits: repoCommits.get(k) ?? 0,
      stack: infos[i].stack,
    }))
    .sort((a, b) => b.prompts - a.prompts || b.commits - a.commits || a.name.localeCompare(b.name));
  // Two folders can carry the same package name. Later ones use their folder name.
  const usedNames = new Set<string>();
  const projects = ranked.map(({ folder, ...p }) => {
    let name = p.name;
    if (usedNames.has(name.toLowerCase()) && !usedNames.has(folder.toLowerCase())) name = folder;
    usedNames.add(name.toLowerCase());
    return { ...p, name };
  });
  const shipped = shippedFrom(projects.map((p) => p.kind));

  // Split: agent lines against git lines in the same window.
  const claudeStats = agents.find((a) => a.id === "claude");
  const splitWindow = claudeStats?.tokenWindow ?? { from: `${year}-01-01`, to: `${year}-12-31` };
  const inWindow = (t: number) => {
    const d = localDate(t);
    return d >= splitWindow.from && d <= splitWindow.to;
  };
  let agentLines = 0;
  for (const r of results) for (const l of r.lines) if (inWindow(l.ts)) agentLines += l.lines;
  let totalLines = 0;
  if (git) for (const c of git.commits) if (inWindow(c.ts)) totalLines += c.added;
  const sources = results.filter((r) => r.lines.length).map((r) => r.name);
  const windowText = claudeStats?.tokenWindow
    ? `from ${splitWindow.from} to ${splitWindow.to}, the days Claude Code still has transcripts for`
    : `for all of ${year}`;
  const split: Stats["split"] =
    totalLines > 0
      ? {
          agentLines,
          totalLines,
          agentPct: Math.min(100, round((agentLines / totalLines) * 100, 1)),
          window: splitWindow,
          method: `Lines the agents wrote (${sources.length ? sources.join(", ") : "none found"}) divided by lines added in your git commits, ${windowText}.`,
        }
      : null;

  // Totals.
  let tokensNoCache = 0;
  let tokensAll = 0;
  let costUSD = 0;
  let cacheSavedUSD = 0;
  let unpricedTokens = 0;
  const modelNames = new Set<string>();
  for (const a of agentFull) {
    if (a.tokens) {
      tokensNoCache += a.tokens.input + a.tokens.output;
      tokensAll += a.tokens.input + a.tokens.output + a.tokens.cacheRead + a.tokens.cacheWrite;
    }
    costUSD += a.costUSD ?? 0;
    cacheSavedUSD += a.cacheSavedUSD;
    unpricedTokens += a.unpricedTokens;
    for (const m of a.models) if (m.name !== "unknown") modelNames.add(m.name);
  }
  const mergedModels = new Map<string, { tokens: number; messages: number }>();
  for (const a of agentFull)
    for (const m of a.models) {
      if (m.name === "unknown") continue;
      const cur = mergedModels.get(m.name) ?? { tokens: 0, messages: 0 };
      cur.tokens += m.tokens;
      cur.messages += m.messages;
      mergedModels.set(m.name, cur);
    }
  const topModels = [...mergedModels.entries()]
    .map(([name, m]) => ({ name, tokens: m.tokens, messages: m.messages }))
    .sort((a, b) => b.tokens - a.tokens || b.messages - a.messages || a.name.localeCompare(b.name))
    .slice(0, 6);

  const streak = longestStreak(new Set(dayCounts.keys()), year);
  const nightPct = n ? round((night / n) * 100, 1) : 0;
  const weekendPct = n ? round((weekend / n) * 100, 1) : 0;

  const gaps: Gap[] = results.flatMap((r) => r.gaps);
  const tips = [...new Set(results.flatMap((r) => r.tips))];

  const archetype = pickArchetype({
    prompts: n,
    activeDays: activeDays.size,
    sessions: agents.reduce((a, b) => a + b.sessions, 0),
    agents: agents.map((a) => ({ name: a.name, prompts: a.prompts })),
    nightPct,
    weekendPct,
    peakHour: n ? peak : null,
    medianChars: words.medianChars,
    longestChars: words.longestChars,
    continueCount: words.continueCount,
    pleaseCount: words.pleaseCount,
    thanksCount: words.thanksCount,
    streak,
    splitPct: split?.agentPct ?? null,
    agentLines: results.reduce((a, r) => a + r.lines.reduce((x, l) => x + l.lines, 0), 0),
    edits: edits.length,
    // Lock files and huge generated files excluded, so a vendored import is not a "diff".
    biggestCommitAdded: git ? git.commits.reduce((m, c) => Math.max(m, c.added), 0) : 0,
  });

  const userName = await safe(() => gitUserName(isolated ? home : undefined));

  const score = computeScore({
    prompts: n,
    hours: activeHours(ts),
    activeDays: activeDays.size,
    streakDays: streak?.days ?? 0,
    commits: gitSummary?.commits ?? 0,
    knownProjects: shipped.kinds.reduce((a, k) => a + k.count, 0),
    agents: agents.length,
    models: modelNames.size,
    languages: langs.size,
    splitPct: split?.agentPct ?? null,
    agentCommitPct: gitSummary && gitSummary.commits ? gitSummary.agentCommitPct : null,
    tokensNoCache,
    botScore: bot.score,
  });

  return {
    version: 1,
    year,
    generatedAt: (opts.now ?? new Date()).toISOString(),
    demo: false,
    user: { name: userName ?? null },
    agents,
    totals: {
      prompts: n,
      sessions: agents.reduce((a, b) => a + b.sessions, 0),
      activeDays: activeDays.size,
      hours: activeHours(ts),
      tokensNoCache,
      tokensAll,
      costUSD: round(costUSD, 2),
      cacheSavedUSD: round(cacheSavedUSD, 2),
      unpricedTokens,
      models: modelNames.size,
      repos: repos.length,
    },
    firstPrompt,
    monthly,
    heatmap,
    hours,
    daily,
    perDay: perDayCounts(results, year),
    streak,
    busiestDay: busiest ? { date: busiest[0], prompts: busiest[1], holiday: holidayName(busiest[0]) } : null,
    busiestMonth: n ? { month: bestMonth + 1, prompts: monthTotals[bestMonth] } : null,
    nightOwl: { prompts: night, pct: nightPct },
    weekendPct,
    peakHour: n ? peak : null,
    longestSession: longestSession(prompts),
    words,
    tools: top(tools, 10).map(([name, count]) => ({ name, count })),
    slashCommands: top(slash, 8).map(([name, count]) => ({ name, count })),
    files: top(files, 10).map(([name, edits]) => ({ name, edits })),
    languages: top(langs, 10).map(([name, edits]) => ({ name, edits })),
    repos: repos.slice(0, 10),
    projects: projects.slice(0, 12),
    shipped,
    rage,
    latestPrompt: latestPrompt(prompts),
    topModels,
    score,
    git: gitSummary,
    split,
    authFiles: { count: auth.size, examples: [...auth].slice(0, 3).map(shortPath) },
    bot,
    archetype,
    gaps,
    tips,
  };
}
