// Synthetic stats for `--demo`, tests and README screenshots.
// No real user data. Deterministic, so screenshots stay stable.
import type { GitHubStats, Stats } from "./types.js";
import { githubTitle } from "./github.js";
import { thanksgiving } from "./holiday.js";

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function demoStats(year = new Date().getFullYear()): Stats {
  const r = rng(2026);
  const daysInYear = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 366 : 365;
  const daily: number[] = [];
  for (let d = 0; d < daysInYear; d++) {
    const ramp = Math.min(1, d / 200);
    const on = r() < 0.35 + ramp * 0.5;
    daily.push(on ? Math.round(10 + r() * 90 * ramp + r() * 20) : 0);
  }
  const hours = [42, 61, 38, 19, 6, 2, 1, 3, 9, 40, 88, 120, 96, 110, 140, 152, 138, 117, 90, 104, 131, 160, 149, 98];
  const heatmap = Array.from({ length: 7 }, (_, w) =>
    hours.map((h) => Math.round((h / 7) * (w >= 5 ? 0.6 : 1.1) * (0.7 + r() * 0.6))),
  );
  const monthly = Array.from({ length: 12 }, (_, m) => ({
    month: m + 1,
    byAgent: {
      claude: Math.round(80 + m * m * 9 + r() * 40),
      codex: m >= 4 ? Math.round(30 + m * 22 + r() * 30) : 0,
      cursor: Math.round(Math.max(0, 220 - m * 18 + r() * 30)),
      opencode: m >= 8 ? Math.round(10 + r() * 40) : 0,
    },
  }));
  // Per-day counts: Claude Code every active day, Codex on some days from May.
  const perDay: Stats["perDay"] = [
    { a: "claude", d: [] },
    { a: "codex", d: [] },
  ];
  const today = Date.now();
  daily.forEach((p, d) => {
    // No counts for days that have not happened yet: the site refuses them.
    if (!p || new Date(year, 0, 1 + d).getTime() > today) return;
    const cx = d >= 121 && d % 3 === 0 ? Math.round(p * 0.3) : 0;
    const cl = p - cx;
    perDay[0].d.push([d, Math.max(1, Math.ceil(cl / 8)), cl, cl * 9_000, Math.min(720, cl * 6)]);
    if (cx) perDay[1].d.push([d, Math.max(1, Math.ceil(cx / 8)), cx, cx * 14_000, Math.min(480, cx * 6)]);
  });
  return {
    version: 1,
    year,
    generatedAt: new Date().toISOString(),
    demo: true,
    user: { name: "demo" },
    agents: [
      {
        id: "claude", name: "Claude Code", hours: 880, prompts: 6412, sessions: 811, activeDays: 201,
        window: { from: `${year}-01-09`, to: `${year}-12-02` },
        tokens: { input: 41_200_000, output: 18_900_000, cacheRead: 2_310_000_000, cacheWrite: 96_000_000 },
        tokenWindow: { from: `${year}-11-03`, to: `${year}-12-02` },
        costUSD: 4120.55, unpricedTokens: 0,
        models: [
          { name: "claude-opus-5-5", tokens: 1_700_000_000, messages: 21_400 },
          { name: "claude-sonnet-5-5", tokens: 640_000_000, messages: 9_100 },
          { name: "claude-haiku-5-5", tokens: 31_000_000, messages: 2_300 },
        ],
        note: "Claude Code keeps full transcripts for 30 days by default.",
      },
      {
        id: "codex", name: "Codex", hours: 260, prompts: 1980, sessions: 240, activeDays: 96,
        window: { from: `${year}-05-02`, to: `${year}-12-01` },
        tokens: { input: 22_000_000, output: 6_100_000, cacheRead: 410_000_000, cacheWrite: 0 },
        tokenWindow: { from: `${year}-05-02`, to: `${year}-12-01` },
        costUSD: 812.1, unpricedTokens: 12_000_000,
        models: [{ name: "gpt-5.5", tokens: 438_000_000, messages: 5_200 }],
        note: null,
      },
      {
        id: "cursor", name: "Cursor", hours: 140, prompts: 1320, sessions: 98, activeDays: 70,
        window: { from: `${year}-01-03`, to: `${year}-11-28` },
        tokens: null, tokenWindow: null, costUSD: null, unpricedTokens: 0, models: [],
        note: "Cursor does not keep token counts on disk.",
      },
      {
        id: "opencode", name: "OpenCode", hours: 32, prompts: 210, sessions: 31, activeDays: 19,
        window: { from: `${year}-09-12`, to: `${year}-11-30` },
        tokens: { input: 3_100_000, output: 900_000, cacheRead: 40_000_000, cacheWrite: 1_000_000 },
        tokenWindow: { from: `${year}-09-12`, to: `${year}-11-30` },
        costUSD: 61.4, unpricedTokens: 0,
        models: [{ name: "claude-sonnet-5-5", tokens: 45_000_000, messages: 900 }],
        note: null,
      },
    ],
    totals: {
      prompts: 9922, sessions: 1180, activeDays: 248, hours: 1312,
      tokensNoCache: 92_200_000, tokensAll: 2_949_200_000,
      costUSD: 4994.05, cacheSavedUSD: 9875.3, unpricedTokens: 12_000_000, models: 5, repos: 14,
    },
    firstPrompt: { date: `${year}-01-03`, time: "00:41", agent: "cursor", text: "make the navbar hide on scroll" },
    monthly,
    heatmap,
    hours,
    daily,
    perDay,
    streak: { days: 41, from: `${year}-09-30`, to: `${year}-11-09` },
    busiestDay: { date: `${year}-11-${thanksgiving(year)}`, prompts: 214, holiday: "thanksgiving" },
    busiestMonth: { month: 11, prompts: 1630 },
    nightOwl: { prompts: 1468, pct: 14.8 },
    weekendPct: 22.4,
    peakHour: 21,
    longestSession: { minutes: 412, date: `${year}-10-22`, agent: "claude", prompts: 188 },
    words: {
      avgChars: 96, medianChars: 41, longestChars: 6120, oneWordPrompts: 1203,
      continueCount: 612, yesCount: 934, pleaseCount: 288, thanksCount: 141, sorryCount: 12,
      swearCount: 377, fixCount: 1402, brokenCount: 263, capsCount: 58, questionCount: 1810,
      topPhrases: [
        { text: "continue", count: 402 }, { text: "yes", count: 388 }, { text: "fix it", count: 151 },
        { text: "still broken", count: 97 }, { text: "ship it", count: 64 },
      ],
      topWords: [
        { text: "fix", count: 1402 }, { text: "page", count: 990 }, { text: "button", count: 640 },
        { text: "deploy", count: 512 }, { text: "slop", count: 233 },
      ],
      typos: [
        { typo: "fucntion", fix: "function", count: 14 }, { typo: "databse", fix: "database", count: 9 },
        { typo: "becuase", fix: "because", count: 7 }, { typo: "componet", fix: "component", count: 5 },
        { typo: "lenght", fix: "length", count: 4 }, { typo: "seperate", fix: "separate", count: 3 },
      ],
      pushback: { no: 418, meant: 96, stop: 37, top: "no bro i meant the other button" },
      netProgress: { add: 1204, remove: 388 },
      images: 342,
    },
    tools: [
      { name: "Bash", count: 18_220 }, { name: "Read", count: 12_010 }, { name: "Edit", count: 9_870 },
      { name: "exec", count: 4_100 }, { name: "Write", count: 2_210 }, { name: "Grep", count: 1_980 },
      { name: "Agent", count: 840 }, { name: "WebSearch", count: 610 },
    ],
    slashCommands: [
      { name: "/review", count: 88 }, { name: "/ship", count: 61 }, { name: "/qa", count: 40 },
      { name: "/compact", count: 33 },
    ],
    files: [
      { name: "page.tsx", edits: 412 }, { name: "globals.css", edits: 301 }, { name: "route.ts", edits: 188 },
      { name: "README.md", edits: 120 }, { name: "layout.tsx", edits: 97 },
    ],
    languages: [
      { name: "TypeScript", edits: 3810 }, { name: "CSS", edits: 640 }, { name: "Python", edits: 410 },
      { name: "Markdown", edits: 330 }, { name: "Rust", edits: 60 },
    ],
    repos: [
      { name: "heedeo", prompts: 3120, commits: 640 }, { name: "landing", prompts: 1410, commits: 210 },
      { name: "film-src", prompts: 880, commits: 90 }, { name: "api", prompts: 610, commits: 155 },
      { name: "scratch", prompts: 402, commits: 0 },
    ],
    projects: [
      { name: "heedeo", kind: "next.js app", prompts: 3120, commits: 640, stack: ["next.js", "cloudflare", "typescript"] },
      { name: "kroda-mcp", kind: "mcp server", prompts: 1410, commits: 210, stack: ["typescript", "mcp"] },
      { name: "tab-guard", kind: "chrome extension", prompts: 880, commits: 90, stack: ["typescript"] },
      { name: "swar", kind: "python tool", prompts: 610, commits: 155, stack: ["python", "pytorch"] },
      { name: "film-src", kind: "video", prompts: 402, commits: 40, stack: ["remotion"] },
    ],
    shipped: {
      title: "the mcp plumber",
      line: "3 mcp servers, 2 chrome extensions and 4 next.js apps.",
      kinds: [
        { kind: "next.js app", count: 4 }, { kind: "mcp server", count: 3 },
        { kind: "chrome extension", count: 2 }, { kind: "python tool", count: 2 }, { kind: "cli", count: 1 },
      ],
    },
    rage: {
      count: 742, pct: 7.5, swears: 377, exclaims: 210, wtf: 96,
      peakDay: { date: `${year}-11-18`, count: 41 },
      peakMonth: { month: 11, count: 190 },
      peakHour: 2,
      topSwears: [{ word: "fuck", count: 201 }, { word: "shit", count: 88 }, { word: "damn", count: 40 }],
      angriest: { text: "WHY IS THE NAVBAR STILL BROKEN", date: `${year}-11-18`, agent: "claude" },
    },
    latestPrompt: { date: `${year}-08-02`, time: "04:51", agent: "claude" },
    topModels: [
      { name: "claude-opus-5-5", tokens: 1_700_000_000, messages: 21_400 },
      { name: "claude-sonnet-5-5", tokens: 685_000_000, messages: 10_000 },
      { name: "gpt-5.5", tokens: 438_000_000, messages: 5_200 },
    ],
    git: {
      repos: 14, commits: 2104, added: 412_300, removed: 160_800, agentCommits: 1290, agentCommitPct: 61.3,
      activeDays: 188, hours: hours.map((h) => Math.round(h / 3)),
      biggestCommit: { added: 18_402, removed: 2_210, date: `${year}-08-14`, repo: "heedeo" },
      firstCommit: `${year}-01-02`,
    },
    split: {
      agentLines: 61_200, totalLines: 74_900, agentPct: 81.7,
      window: { from: `${year}-11-03`, to: `${year}-12-02` },
      method: "Lines the agents wrote with edit tools, divided by lines added in your git commits, same 30 days.",
    },
    authFiles: { count: 9, examples: ["signup/page.tsx", "login/route.ts", "auth.ts"] },
    bot: {
      score: 71, band: "suspiciously efficient", verdict: "challenge",
      signals: [
        { label: "median prompt", value: "41 chars", points: 14 },
        { label: "one-word prompts", value: "12%", points: 16 },
        { label: "repeat prompts", value: "9%", points: 15 },
        { label: "after-midnight share", value: "15%", points: 12 },
        { label: "bursts under 10 s", value: "6%", points: 14 },
      ],
    },
    score: {
      total: 84, tier: "cracked",
      parts: [
        { id: "volume", label: "volume", points: 18, max: 20, detail: "9,922 prompts, 1,312 hours" },
        { id: "consistency", label: "consistency", points: 16, max: 20, detail: "248 active days, 41-day streak" },
        { id: "shipping", label: "shipping", points: 17, max: 20, detail: "2,104 commits, 14 projects" },
        { id: "range", label: "range", points: 13, max: 15, detail: "4 agents, 5 models, 5 languages" },
        { id: "leverage", label: "leverage", points: 14, max: 15, detail: "82% agent-written" },
        { id: "human", label: "human", points: 6, max: 10, detail: "bot score 71" },
      ],
    },
    archetype: {
      id: "night-shift", name: "The Night Shift",
      line: "you ship when the city sleeps. your agents never got a day off.",
      reasons: ["15% of prompts after midnight", "peak hour 21:00", "41-day streak"],
    },
    gaps: [
      { agent: "claude", what: "tokens", window: { from: `${year}-01-09`, to: `${year}-11-02` }, note: "Claude Code deleted older transcripts." },
    ],
    tips: [
      "Add \"cleanupPeriodDays\": 0 to ~/.claude/settings.json so next year's recap has the full year.",
    ],
    github: demoGitHub(year),
  };
}

/** Synthetic GitHub year for --demo. Never touches the network. */
export function demoGitHub(year = new Date().getFullYear()): GitHubStats {
  const r = rng(4242);
  const daysInYear = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 366 : 365;
  const daily: number[] = [];
  for (let d = 0; d < daysInYear; d++) {
    // A 41-day run from day 272 to 312, quiet days elsewhere.
    const run = d >= 272 && d <= 312;
    const weekday = (new Date(Date.UTC(year, 0, 1 + d)).getUTCDay() + 6) % 7;
    const on = run || r() < (weekday >= 5 ? 0.35 : 0.62);
    daily.push(d === 272 - 1 || d === 312 + 1 ? 0 : on ? Math.round(1 + r() * 14 + (run ? 6 : 0)) : 0);
  }
  daily[321] = 58; // the busiest day
  const contributions = daily.reduce((a, b) => a + b, 0);
  const day = (i: number) => new Date(Date.UTC(year, 0, 1 + i)).toISOString().slice(0, 10);
  const byWeekday = [0, 0, 0, 0, 0, 0, 0];
  daily.forEach((c, i) => (byWeekday[(new Date(Date.UTC(year, 0, 1 + i)).getUTCDay() + 6) % 7] += c));
  const top = byWeekday.indexOf(Math.max(...byWeekday));
  const names = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
  const prs = 212;
  const issues = 64;
  const reviews = 151;
  const priv = 380;
  const g: Omit<GitHubStats, "title"> = {
    version: 1,
    year,
    source: "graphql",
    window: { from: `${year}-01-01`, to: `${year}-12-03` },
    user: { login: "demo", name: "demo", avatarUrl: null, createdAt: "2015-04-11T09:12:00Z", followers: 312 },
    contributions,
    commits: contributions - prs - issues - reviews - priv,
    prs,
    issues,
    reviews,
    private: priv,
    daily,
    streak: { days: 41, from: day(272), to: day(312) },
    busiestDay: { date: day(321), count: 58 },
    busiestWeekday: { day: top, name: names[top], count: byWeekday[top] },
    weekendPct: Math.round(((byWeekday[5] + byWeekday[6]) / contributions) * 1000) / 10,
    topRepos: [
      { name: "demo/kroda-mcp", commits: 410, stars: 1_240, language: "TypeScript" },
      { name: "demo/tab-guard", commits: 188, stars: 96, language: "TypeScript" },
      { name: "demo/swar", commits: 141, stars: 37, language: "Python" },
      { name: "acme/docs", commits: 52, stars: 3_400, language: "MDX" },
      { name: "demo/dotfiles", commits: 40, stars: 8, language: "Shell" },
    ],
    languages: [
      { name: "TypeScript", pct: 61.2 }, { name: "Python", pct: 18.4 }, { name: "CSS", pct: 7.9 },
      { name: "Rust", pct: 5.1 }, { name: "Shell", pct: 3.3 }, { name: "MDX", pct: 2.2 },
    ],
    newRepos: 11,
    newRepoStars: 1_402,
    notes: [],
  };
  return { ...g, title: githubTitle(g) };
}
