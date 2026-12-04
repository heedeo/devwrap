// The data contract between the CLI (which computes stats) and the story page
// (which renders them). Everything here is computed on the user's machine.
// Fields marked LOCAL-ONLY may contain the user's own words and must never be
// drawn on a share card or sent anywhere.
import type { Duel } from "./duel.js";

export type AgentId =
  | "claude"
  | "codex"
  | "cursor"
  | "opencode"
  | "gemini"
  | "copilot"
  | "cline"
  | "roo"
  | "kilo"
  | "aider";

/** Inclusive date window, YYYY-MM-DD in local time. */
export interface DateWindow {
  from: string;
  to: string;
}

export interface TokenCounts {
  input: number; // fresh input, cache reads excluded
  output: number; // includes reasoning tokens
  cacheRead: number;
  cacheWrite: number;
}

export interface AgentStats {
  id: AgentId;
  name: string; // display name, e.g. "Claude Code"
  prompts: number; // prompts the human typed
  sessions: number;
  activeDays: number;
  hours: number; // active hours with this agent, same rule as totals.hours
  /** Oldest and newest day with any data from this agent this year. */
  window: DateWindow | null;
  /** null means the tool does not keep token counts on disk. */
  tokens: TokenCounts | null;
  /** Window that the token counts cover. May be shorter than `window`. */
  tokenWindow: DateWindow | null;
  /** API-equivalent value in USD for priced tokens. null when tokens are null. */
  costUSD: number | null;
  /** Tokens for models with no known price. Not included in costUSD. */
  unpricedTokens: number;
  models: { name: string; tokens: number; messages: number }[];
  /** Plain sentence about data limits, e.g. "keeps transcripts for 30 days". */
  note: string | null;
}

export interface Gap {
  agent: AgentId;
  what: "tokens" | "prompts" | "transcripts";
  window: DateWindow;
  note: string;
}

export interface BotSignal {
  label: string; // e.g. "median prompt length"
  value: string; // e.g. "14 chars"
  points: number; // contribution to the bot score, 0..25
}

export type Verdict = "allow" | "challenge" | "block";

export interface Stats {
  version: 1;
  year: number;
  generatedAt: string; // ISO
  demo: boolean; // true when made with --demo synthetic data
  user: { name: string | null };

  agents: AgentStats[]; // only agents that were found, sorted by prompts desc

  totals: {
    prompts: number;
    sessions: number;
    activeDays: number;
    hours: number; // active hours, gaps over 30 min not counted
    tokensNoCache: number; // input + output
    tokensAll: number; // input + output + cache read + cache write
    costUSD: number; // API-equivalent value, priced tokens only
    cacheSavedUSD: number; // what cache reads would have cost at full input price, minus what they cost
    unpricedTokens: number;
    models: number;
    repos: number;
  };

  /** LOCAL-ONLY text. */
  firstPrompt: { date: string; time: string; agent: AgentId; text: string } | null;

  /** 12 entries, Jan..Dec. Prompts per agent per month. */
  monthly: { month: number; byAgent: Partial<Record<AgentId, number>> }[];
  /** 7 rows (Mon..Sun) x 24 cols (local hour). Prompt counts. */
  heatmap: number[][];
  /** 24 entries, prompts per local hour. */
  hours: number[];
  /** 365/366 entries, prompts per day of the year, Jan 1 first. */
  daily: number[];
  /**
   * Per-day counts per agent, for the share payload and the duel. Counts only.
   * Each row: [day of year (0 = Jan 1), sessions, prompts, fresh tokens, active minutes].
   */
  perDay: { a: AgentId; d: [number, number, number, number, number][] }[];

  streak: { days: number; from: string; to: string } | null;
  /** `holiday` is a lowercase name, e.g. "christmas", or null on other days. */
  busiestDay: { date: string; prompts: number; holiday: string | null } | null;
  busiestMonth: { month: number; prompts: number } | null;
  nightOwl: { prompts: number; pct: number }; // 00:00 to 04:59 local
  weekendPct: number;
  peakHour: number | null; // 0..23

  longestSession: { minutes: number; date: string; agent: AgentId; prompts: number } | null;

  words: {
    avgChars: number;
    medianChars: number;
    longestChars: number;
    oneWordPrompts: number;
    continueCount: number; // "continue", "go on", "keep going", "proceed", "next"
    yesCount: number; // "yes", "y", "ok", "okay", "sure", "do it"
    pleaseCount: number;
    thanksCount: number;
    sorryCount: number;
    swearCount: number;
    fixCount: number; // prompts containing "fix"
    brokenCount: number; // "still broken", "doesn't work", "not working", "same error"
    capsCount: number; // prompts mostly in CAPS
    questionCount: number; // prompts ending in "?"
    /** LOCAL-ONLY. Most repeated short prompts, normalised. */
    topPhrases: { text: string; count: number }[];
    /** LOCAL-ONLY. Most used words, stop words removed. */
    topWords: { text: string; count: number }[];
    /**
     * LOCAL-ONLY. Top 6 misspelled words and the likely word the user meant.
     * Cards never show it. A typo is a lowercase word that is not in the word
     * list and is one edit from exactly one list word the user typed 3+ times.
     */
    typos: { typo: string; fix: string; count: number }[];
    /** Prompts that push back on the agent. */
    pushback: {
      no: number; // starts with "no", "nope", "don't" or "dont"
      meant: number; // "i meant", "i mean", "that's not what"
      stop: number; // only "stop", or starts with "stop "
      /** LOCAL-ONLY. The user's own most-sent pushback prompt, at most 80 chars. Null when none is safe to show. */
      top?: string | null;
    };
    /** Prompts with the word "add", and prompts with "remove" or "delete". */
    netProgress: { add: number; remove: number };
    /** Images pasted into prompts (Claude Code, Codex, Cline family). */
    images: number;
  };

  tools: { name: string; count: number }[]; // top 10 agent tool calls
  slashCommands: { name: string; count: number }[]; // top 8, e.g. "/review"
  /** Files the agents edited most. Basename only, never a full path. */
  files: { name: string; edits: number }[];
  languages: { name: string; edits: number }[];
  /** Repo folder names. The page hides them on share cards by default. */
  repos: { name: string; prompts: number; commits: number }[];

  /**
   * What the user actually built, one entry per repo, sorted by prompts.
   * `name` is the project's own name (package.json name, Cargo/pyproject name,
   * README title, or git remote repo name), falling back to the folder name.
   * `kind` is what it is, detected from files and dependencies, e.g.
   * "mcp server", "chrome extension", "next.js app", "cli", "python tool".
   * Hidden on share cards by default, like repos.
   */
  projects: { name: string; kind: string | null; prompts: number; commits: number; stack: string[] }[];

  /** A name for the user based on what they shipped. Safe for share cards. */
  shipped: {
    title: string; // e.g. "the mcp plumber"
    line: string; // e.g. "3 mcp servers, 2 chrome extensions and a pen test kit."
    kinds: { kind: string; count: number }[]; // counts of project kinds, top first
  };

  /** Frustration stats. Counts are safe for cards. */
  rage: {
    count: number; // prompts with a swear, ALL CAPS, "!!", or a "still broken" phrase
    pct: number;
    swears: number; // total swear words, not prompts
    exclaims: number; // prompts with "!!" or more
    wtf: number; // "wtf", "why", "what the" style prompts
    peakDay: { date: string; count: number } | null;
    peakMonth: { month: number; count: number } | null;
    peakHour: number | null;
    /** Most used swear words. Cards must mask them (f***). */
    topSwears: { word: string; count: number }[];
    /** LOCAL-ONLY. The angriest prompt, at most 140 chars. */
    angriest: { text: string; date: string; agent: AgentId } | null;
  };

  /** The latest-at-night prompt of the year, local time. */
  latestPrompt: { date: string; time: string; agent: AgentId } | null;

  /** Top models across all agents. */
  topModels: { name: string; tokens: number; messages: number }[];

  git: {
    repos: number;
    commits: number;
    added: number;
    removed: number;
    agentCommits: number; // commits with an AI co-author trailer or AI signature
    agentCommitPct: number;
    activeDays: number;
    hours: number[]; // 24, commits per local hour
    biggestCommit: { added: number; removed: number; date: string; repo: string } | null;
    firstCommit: string | null; // date
  } | null;

  /** Estimated agent-written share of new lines. Always shown with method. */
  split: {
    agentLines: number;
    totalLines: number;
    agentPct: number;
    window: DateWindow;
    method: string;
  } | null;

  /** Count of auth, sign-up or login files the agents touched. */
  authFiles: { count: number; examples: string[] };

  bot: {
    score: number; // 0 (human) .. 100 (bot)
    band: string; // e.g. "certified human"
    verdict: Verdict;
    signals: BotSignal[];
  };

  /**
   * The devwrapped score, 1..100, computed locally. Safe for cards and the
   * leaderboard. Parts sum to `total`.
   */
  score: {
    total: number; // 1..100
    tier: "legend" | "cracked" | "shipper" | "builder" | "warming up";
    parts: { id: "volume" | "consistency" | "shipping" | "range" | "leverage" | "human"; label: string; points: number; max: number; detail: string }[];
  };

  archetype: {
    id: string;
    name: string; // e.g. "The Night Shift"
    line: string; // one sentence
    reasons: string[]; // 2 or 3 short facts that led to it
  };

  gaps: Gap[];
  tips: string[];

  /**
   * Opt-in GitHub year from api.github.com. Missing or null when the user did
   * not give a username, or when the fetch failed. Public data only, so it is
   * safe for share cards.
   */
  github?: GitHubStats | null;

  /** `npx devwrap vs <handle>`: the rows the CLI picked. Missing when there was no duel. */
  duel?: Duel | null;
  /** The user's own published handle, from ~/.devwrap/state.json. For the share image link. */
  me?: { handle: string; url?: string } | null;
}

/**
 * A GitHub year, built from public data. Every number is either a real count
 * from the GitHub API or null when the API cannot give it. Never estimated.
 * Dates are YYYY-MM-DD in UTC, like GitHub's contribution calendar.
 */
export interface GitHubStats {
  version: 1;
  year: number;
  /** "graphql" when a token was used, "rest" for the public, tokenless API. */
  source: "graphql" | "rest";
  /** The time span the counts cover. `to` is today for the current year. */
  window: DateWindow;
  user: {
    login: string;
    name: string | null;
    avatarUrl: string | null; // remote URL on avatars.githubusercontent.com
    createdAt: string | null; // ISO
    followers: number | null;
  };
  /** Total on the contribution calendar. null without a token. */
  contributions: number | null;
  commits: number | null;
  prs: number | null;
  issues: number | null;
  reviews: number | null;
  /** Contributions in private repos the API may not show. null without a token. */
  private: number | null;
  /** Contributions per day, Jan 1 first, 365/366 entries. null without a token. */
  daily: number[] | null;
  streak: { days: number; from: string; to: string } | null;
  busiestDay: { date: string; count: number } | null;
  /** 0 = Monday .. 6 = Sunday. */
  busiestWeekday: { day: number; name: string; count: number } | null;
  /** Share of contributions on Saturday and Sunday, 0..100. null without daily data. */
  weekendPct: number | null;
  /** Public repos only, top first. `commits` is null when no exact count exists. */
  topRepos: { name: string; commits: number | null; stars: number | null; language: string | null }[];
  /** Top 8, public repos only. Shares of all code: bytes (graphql) or repo size (rest). */
  languages: { name: string; pct: number }[];
  /** Public, non-fork repos the user created this year. */
  newRepos: number | null;
  /** Stars on those new repos, today. */
  newRepoStars: number | null;
  /** A fun name for the year, e.g. "the pr machine". */
  title: string;
  /** Plain sentences about data limits, e.g. "no daily calendar without a token". */
  notes: string[];
}
