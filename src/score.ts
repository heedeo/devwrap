// The devwrapped score: a 1..100 rating of the coding year. It goes on share
// cards and a public leaderboard, so it is deterministic, uses only counts,
// and saturates: every curve flattens near its cap, so maxing out is hard.
// Each part is an integer. The total is the sum of the parts, clamped to 1..100.
import type { Stats } from "./types.js";

type Score = Stats["score"];
type PartId = Score["parts"][number]["id"];

export interface ScoreInput {
  prompts: number;
  hours: number;
  activeDays: number;
  streakDays: number;
  commits: number;
  knownProjects: number; // projects with a detected kind
  agents: number;
  models: number;
  languages: number;
  splitPct: number | null;
  agentCommitPct: number | null;
  tokensNoCache: number;
  botScore: number; // 0..100
}

/**
 * Piecewise-linear interpolation through anchor points [x, y]. With `log`, the
 * x axis is log10, so equal ratios give equal steps. Below the first anchor
 * the result is the first y; above the last it is the last y.
 */
export function curve(x: number, anchors: [number, number][], log = false): number {
  if (!Number.isFinite(x) || x <= anchors[0][0]) return anchors[0][1];
  const last = anchors[anchors.length - 1];
  if (x >= last[0]) return last[1];
  const t = (v: number) => (log ? Math.log10(Math.max(v, 1e-9)) : v);
  for (let i = 1; i < anchors.length; i++) {
    const [x1, y1] = anchors[i];
    if (x <= x1) {
      const [x0, y0] = anchors[i - 1];
      return y0 + ((t(x) - t(x0)) / (t(x1) - t(x0))) * (y1 - y0);
    }
  }
  return last[1];
}

// Volume: 60% prompts, 40% hours. ~10 at 1,000 prompts, ~18 at 10,000, 20 near 30,000.
const PROMPTS: [number, number][] = [[10, 0], [100, 0.15], [1_000, 0.5], [10_000, 0.9], [30_000, 1]];
const HOURS: [number, number][] = [[1, 0], [10, 0.15], [100, 0.5], [1_000, 0.9], [3_000, 1]];
// Consistency: 16 for days, 4 for the streak.
const DAYS: [number, number][] = [[0, 0], [30, 4], [150, 12], [300, 16]];
const STREAK: [number, number][] = [[0, 0], [7, 1], [30, 2.5], [90, 4]];
// Shipping: 16 for commits (~14 at 1,000), 4 for projects with a known kind.
const COMMITS: [number, number][] = [[1, 0], [10, 2], [100, 7], [1_000, 14], [5_000, 16]];
const PROJECTS: [number, number][] = [[0, 0], [1, 1.5], [3, 3], [6, 4]];
// Range: diminishing returns per extra agent, model and language.
const AGENTS: [number, number][] = [[0, 0], [1, 2], [2, 4], [3, 5], [4, 6]];
const MODELS: [number, number][] = [[0, 0], [1, 1], [3, 2.5], [6, 3.5], [10, 4.5]];
const LANGS: [number, number][] = [[0, 0], [1, 1], [3, 2], [6, 3.5], [10, 4.5]];
// Leverage: 5 each for the split, agent commits and fresh tokens.
const PCT: [number, number][] = [[0, 0], [25, 2], [50, 4], [80, 5]];
const TOKENS: [number, number][] = [[1e5, 0], [1e6, 1.5], [1e7, 3], [1e8, 4.5], [1e9, 5]];

const fmt = (n: number) => Math.round(n).toLocaleString("en-US");
const fmtTokens = (n: number) =>
  n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n);
const plural = (n: number, one: string, many = one + "s") => `${fmt(n)} ${n === 1 ? one : many}`;

export function tierOf(total: number): Score["tier"] {
  if (total >= 90) return "legend";
  if (total >= 75) return "cracked";
  if (total >= 60) return "shipper";
  if (total >= 40) return "builder";
  return "warming up";
}

export function computeScore(x: ScoreInput): Score {
  const part = (id: PartId, label: string, max: number, raw: number, detail: string) => ({
    id,
    label,
    points: Math.max(0, Math.min(max, Math.round(raw))),
    max,
    detail,
  });
  const pct = (v: number | null) => (v === null ? "none" : `${Math.round(v)}%`);

  const parts: Score["parts"] = [
    part(
      "volume",
      "volume",
      20,
      20 * (0.6 * curve(x.prompts, PROMPTS, true) + 0.4 * curve(x.hours, HOURS, true)),
      `${plural(x.prompts, "prompt")}, ${plural(x.hours, "hour")}`,
    ),
    part(
      "consistency",
      "consistency",
      20,
      curve(x.activeDays, DAYS) + curve(x.streakDays, STREAK),
      `${plural(x.activeDays, "active day")}, ${plural(x.streakDays, "day")} longest streak`,
    ),
    part(
      "shipping",
      "shipping",
      20,
      curve(x.commits, COMMITS, true) + curve(x.knownProjects, PROJECTS),
      `${plural(x.commits, "commit")}, ${plural(x.knownProjects, "project")} with a known kind`,
    ),
    part(
      "range",
      "range",
      15,
      curve(x.agents, AGENTS) + curve(x.models, MODELS) + curve(x.languages, LANGS),
      `${plural(x.agents, "agent")}, ${plural(x.models, "model")}, ${plural(x.languages, "language")}`,
    ),
    part(
      "leverage",
      "leverage",
      15,
      curve(x.splitPct ?? 0, PCT) + curve(x.agentCommitPct ?? 0, PCT) + curve(x.tokensNoCache, TOKENS, true),
      `${pct(x.splitPct)} agent-written lines, ${pct(x.agentCommitPct)} agent commits, ${fmtTokens(x.tokensNoCache)} tokens without cache`,
    ),
    part(
      "human",
      "human",
      10,
      // No prompts means nothing to judge, so no human points.
      x.prompts > 0 ? 10 * (1 - Math.max(0, Math.min(100, x.botScore)) / 100) : 0,
      `bot score ${Math.round(x.botScore)} of 100`,
    ),
  ];
  const total = Math.max(1, Math.min(100, parts.reduce((a, p) => a + p.points, 0)));
  return { total, tier: tierOf(total), parts };
}
