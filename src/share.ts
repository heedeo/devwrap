// The share payload: the only data that can leave the user's machine, and only
// when the user presses publish on devwrap.heedeo.com. It is an allowlist.
// Each field is copied by name from Stats. Nothing here can hold a prompt, a
// word, a phrase, a file name, a repo or project name, a path, an email or a
// git remote. Pure code with no Node APIs, so the CLI, the story page and the
// Worker can all use it.
import { isGitHubLogin, isHandle } from "./handle.js";
import type { AgentId, Stats } from "./types.js";
import { computeScore } from "./score.js";
import type { AgentDays } from "./metrics.js";

type Score = Stats["score"];
export type Tier = Score["tier"];
export type PartId = Score["parts"][number]["id"];

/** 2 adds per-day counts. The site still reads 1 (older CLIs), but a v1 card never ranks. */
export const SHARE_VERSION = 2;
export const SHARE_VERSIONS: readonly number[] = [1, 2];
export const SITE_ORIGIN = "https://devwrap.heedeo.com";

export interface SharePayload {
  v: 1 | 2;
  /** True for `npx devwrap --demo`. The site keeps demo cards off the board. */
  demo: boolean;
  year: number;
  /** Points and max only. The detail text is not sent. */
  score: { total: number; tier: Tier; parts: { id: PartId; points: number; max: number }[] };
  archetype: { id: string; name: string };
  shipped: { title: string };
  totals: { prompts: number; hours: number; activeDays: number; costUSD: number };
  streak: { days: number } | null;
  split: { agentPct: number } | null;
  git: { commits: number } | null;
  agents: { id: AgentId; prompts: number }[];
  rage: { count: number; swears: number };
  bot: { score: number; band: string };
  nightOwl: { pct: number };
  /** Up to 3 model names, for example "claude-opus-5-5". */
  topModels: string[];
  /**
   * v2. Per-day counts per agent: [day of year, sessions, prompts, fresh
   * tokens, active minutes]. The server recomputes every board value from
   * these rows and never shows them. Counts only.
   */
  days?: AgentDays[];
  /** v2. The longest single session, in minutes. */
  longestSession?: { minutes: number } | null;
}

// Closed sets. The site accepts only these strings. test/share.test.mjs checks
// them against archetype.ts, projects.ts, bot.ts and types.ts.
export const AGENT_IDS: readonly AgentId[] = [
  "claude", "codex", "cursor", "opencode", "gemini", "copilot", "cline", "roo", "kilo", "aider",
];
export const ARCHETYPES: Readonly<Record<string, string>> = {
  "multi-agent-juggler": "The Multi-Agent Juggler",
  "night-shift": "The Night Shift",
  marathoner: "The Marathoner",
  delegator: "The Delegator",
  "polite-one": "The Polite One",
  novelist: "The Novelist",
  bulldozer: "The Bulldozer",
  "weekend-warrior": "The Weekend Warrior",
  surgeon: "The Surgeon",
  "pair-programmer": "The Pair Programmer",
};
export const SHIPPED_TITLES: readonly string[] = [
  "the mcp plumber", "the extension smith", "the next.js machine", "the frontend factory",
  "the terminal tinkerer", "the backend whisperer", "the model whisperer", "the python wrangler",
  "the rustacean", "the pocket builder", "the motion maker", "the desktop dealer", "the page painter",
  "the gopher", "the full-stack octopus", "the explorer",
];
export const BOT_BANDS: readonly string[] = [
  "definitely a bot", "cyborg", "suspiciously efficient", "mostly human", "certified human",
];
export const TIERS: readonly Tier[] = ["legend", "cracked", "shipper", "builder", "warming up"];

/** Part ids in score order, and each part's max, read from score.ts itself. */
const ZERO = computeScore({
  prompts: 0, hours: 0, activeDays: 0, streakDays: 0, commits: 0, knownProjects: 0, agents: 0,
  models: 0, languages: 0, splitPct: null, agentCommitPct: null, tokensNoCache: 0, botScore: 0,
});
export const PART_IDS: readonly PartId[] = ZERO.parts.map((p) => p.id);
export const PART_MAX: Readonly<Record<PartId, number>> = Object.fromEntries(
  ZERO.parts.map((p) => [p.id, p.max]),
) as Record<PartId, number>;

/** Model names are the only free text. Letters, digits and . _ : / - only. */
export const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9._:\/-]{0,47}$/;

const int = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0);
const pct = (n: unknown) => Math.min(100, int(n));

export function buildSharePayload(stats: Stats): SharePayload {
  const s = stats;
  return {
    v: SHARE_VERSION,
    demo: s.demo === true,
    year: int(s.year),
    score: {
      total: int(s.score.total),
      tier: s.score.tier,
      parts: s.score.parts.map((p) => ({ id: p.id, points: int(p.points), max: int(p.max) })),
    },
    archetype: { id: String(s.archetype.id), name: String(s.archetype.name) },
    shipped: { title: String(s.shipped.title) },
    totals: {
      prompts: int(s.totals.prompts),
      hours: int(s.totals.hours),
      activeDays: int(s.totals.activeDays),
      costUSD: int(s.totals.costUSD),
    },
    streak: s.streak ? { days: int(s.streak.days) } : null,
    split: s.split ? { agentPct: pct(s.split.agentPct) } : null,
    git: s.git ? { commits: int(s.git.commits) } : null,
    agents: s.agents.slice(0, AGENT_IDS.length).map((a) => ({ id: a.id, prompts: int(a.prompts) })),
    rage: { count: int(s.rage.count), swears: int(s.rage.swears) },
    bot: { score: pct(s.bot.score), band: String(s.bot.band) },
    nightOwl: { pct: pct(s.nightOwl.pct) },
    topModels: s.topModels
      .map((m) => String(m.name))
      .filter((n) => MODEL_NAME.test(n))
      .slice(0, 3),
    days: (s.perDay ?? [])
      .filter((a) => AGENT_IDS.includes(a.a))
      .slice(0, AGENT_IDS.length)
      .map((a) => ({ a: a.a, d: a.d.map((r) => [int(r[0]), int(r[1]), int(r[2]), int(r[3]), int(r[4])] as [number, number, number, number, number]) })),
    longestSession: s.longestSession ? { minutes: int(s.longestSession.minutes) } : null,
  };
}

/** base64url of UTF-8 JSON. Uses btoa, so it runs in Node, browsers and Workers. */
export function encodeSharePayload(payload: SharePayload): string {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** The reverse of encodeSharePayload. Returns unknown: the caller must validate it. */
export function decodeSharePayload(fragment: string): unknown {
  const b64 = fragment.replace(/^#/, "").replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

/**
 * The submit page URL. The data rides in the fragment (after #), which the
 * browser never sends to a server. The site reads it only in the page.
 * The fragment is "<payload>" or "<payload>.<github username>".
 */
export function shareUrl(payload: SharePayload, origin: string = SITE_ORIGIN, ref: string | null = null, github: string | null = null): string {
  const q = ref && isHandle(ref) ? `?ref=${ref}` : "";
  // The github username prefills the name on /submit. It rides after the payload, in the fragment too.
  const gh = github && isGitHubLogin(github) ? `.${github}` : "";
  return `${origin.replace(/\/+$/, "")}/submit${q}#${encodeSharePayload(payload)}${gh}`;
}
