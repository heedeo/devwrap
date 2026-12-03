// What a card shows, shared by the profile page and the OG image.
import type { SharePayload } from "../../src/share";
import { compact, fmt, plural } from "./html";

/** Three headline stats, picked to fit the archetype. */
export function cardStats(p: SharePayload): [string, string][] {
  const o: [string, string][] = [];
  if (p.totals.prompts > 0) o.push([compact(p.totals.prompts), "prompts"]);
  const id = p.archetype.id;
  if (id === "night-shift") o.push([p.nightOwl.pct + "%", "after midnight"]);
  else if (id === "multi-agent-juggler") o.push([String(p.agents.length), plural(p.agents.length, "agent")]);
  if (p.streak && p.streak.days > 0 && o.length < 3) o.push([fmt(p.streak.days), "day streak"]);
  if (p.split && o.length < 3) o.push([p.split.agentPct + "%", "code by agents"]);
  if (p.git && p.git.commits > 0 && o.length < 3) o.push([compact(p.git.commits), plural(p.git.commits, "commit")]);
  if (p.totals.hours > 0 && o.length < 3) o.push([compact(p.totals.hours), "hours"]);
  if (o.length < 3) o.push([fmt(p.totals.activeDays), "active days"]);
  return o.slice(0, 3);
}

/** The bot verdict stamp, from the same lines as src/bot.ts. */
export function verdictOf(botScore: number): "allow" | "challenge" | "block" {
  if (botScore >= 85) return "block";
  if (botScore >= 50) return "challenge";
  return "allow";
}

export const AGENT_NAMES: Record<string, string> = {
  claude: "claude code", codex: "codex", cursor: "cursor", opencode: "opencode", gemini: "gemini cli",
  copilot: "copilot", cline: "cline", roo: "roo code", kilo: "kilo code", aider: "aider",
};
