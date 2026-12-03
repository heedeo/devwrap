// The stats a published story plays: /u/:handle fills the CLI story template
// with {mode: "published", ...}. Every value comes from a validated share
// payload (counts, closed-set names and model names) or from fixed text in
// this repo (the archetype line, the bot verdict). Each key is copied by name.
// Nothing here can hold a prompt, a word, a file, repo or project name, a path
// or an email, because the payload cannot hold them.
import type { SharePayload } from "../../src/share";
import { verdictOf } from "./card";
import { archetypeInfo } from "./hubs";

export interface PublishedStats {
  version: 1;
  mode: "published";
  handle: string;
  year: number;
  demo: boolean;
  agents: { id: string; prompts: number }[];
  totals: { prompts: number; hours: number; activeDays: number; costUSD: number };
  streak: { days: number } | null;
  split: { agentPct: number } | null;
  git: { commits: number } | null;
  rage: { count: number; swears: number };
  bot: { score: number; band: string; verdict: "allow" | "challenge" | "block" };
  nightOwl: { pct: number };
  score: { total: number; tier: string; parts: { id: string; points: number; max: number }[] };
  archetype: { id: string; name: string; line: string };
  shipped: { title: string };
  topModels: string[];
}

/** The keys a published story may hold. test/published.test.mjs checks the output against this list. */
export const PUBLISHED_KEYS = [
  "version", "mode", "handle", "year", "demo", "agents", "totals", "streak", "split", "git", "rage", "bot",
  "nightOwl", "score", "archetype", "shipped", "topModels",
] as const;

export function publishedStats(p: SharePayload, handle: string): PublishedStats {
  return {
    version: 1,
    mode: "published",
    handle,
    year: p.year,
    demo: p.demo,
    agents: p.agents.map((a) => ({ id: a.id, prompts: a.prompts })),
    totals: { prompts: p.totals.prompts, hours: p.totals.hours, activeDays: p.totals.activeDays, costUSD: p.totals.costUSD },
    streak: p.streak ? { days: p.streak.days } : null,
    split: p.split ? { agentPct: p.split.agentPct } : null,
    git: p.git ? { commits: p.git.commits } : null,
    rage: { count: p.rage.count, swears: p.rage.swears },
    bot: { score: p.bot.score, band: p.bot.band, verdict: verdictOf(p.bot.score) },
    nightOwl: { pct: p.nightOwl.pct },
    score: { total: p.score.total, tier: p.score.tier, parts: p.score.parts.map((q) => ({ id: q.id, points: q.points, max: q.max })) },
    archetype: { id: p.archetype.id, name: p.archetype.name, line: archetypeInfo(p.archetype.id)?.line ?? "" },
    shipped: { title: p.shipped.title },
    topModels: p.topModels.slice(0, 3),
  };
}
