// The data contract between the CLI (which computes stats) and the story page
// (which renders them). Everything here is computed on the user's machine.
// Fields marked LOCAL-ONLY may contain the user's own words and must never be
// drawn on a share card or sent anywhere.

export type AgentId = "claude" | "codex" | "cursor" | "opencode" | "gemini";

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

  streak: { days: number; from: string; to: string } | null;
  busiestDay: { date: string; prompts: number } | null;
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
  };

  tools: { name: string; count: number }[]; // top 10 agent tool calls
  slashCommands: { name: string; count: number }[]; // top 8, e.g. "/review"
  /** Files the agents edited most. Basename only, never a full path. */
  files: { name: string; edits: number }[];
  languages: { name: string; edits: number }[];
  /** Repo folder names. The page hides them on share cards by default. */
  repos: { name: string; prompts: number; commits: number }[];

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

  archetype: {
    id: string;
    name: string; // e.g. "The Night Shift"
    line: string; // one sentence
    reasons: string[]; // 2 or 3 short facts that led to it
  };

  gaps: Gap[];
  tips: string[];
}
