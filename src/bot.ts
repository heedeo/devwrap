// Bot-likeness score, 0 (human) to 100 (bot). Five signals, 0 to 20 points each.
import type { Stats, Verdict } from "./types.js";
import { cleanPromptText, median, round } from "./util.js";
import { phraseKey } from "./words.js";

type Bot = Stats["bot"];

export interface BotInput {
  ts: number;
  text: string;
  slash?: string;
}

const clamp = (n: number) => Math.max(0, Math.min(20, n));
const pct = (n: number) => `${round(n * 100)}%`;

export function band(score: number): { band: string; verdict: Verdict } {
  if (score >= 85) return { band: "definitely a bot", verdict: "block" };
  if (score >= 70) return { band: "cyborg", verdict: "challenge" };
  if (score >= 50) return { band: "suspiciously efficient", verdict: "challenge" };
  if (score >= 30) return { band: "mostly human", verdict: "allow" };
  return { band: "certified human", verdict: "allow" };
}

/** `prompts` must be sorted by time. Slash commands count for timing only. */
export function computeBot(prompts: BotInput[]): Bot {
  const typed = prompts.filter((p) => !p.slash).map((p) => cleanPromptText(p.text)).filter(Boolean);
  const n = typed.length;
  const all = prompts.length;

  const med = median(typed.map((t) => t.length));
  // 10 chars or less scores 20. 120 chars or more scores 0.
  const medPts = n ? clamp(((120 - med) / 110) * 20) : 0;

  const keys = typed.map(phraseKey);
  const oneWord = n ? keys.filter((k) => k && !k.includes(" ")).length / n : 0;
  const repeats = n ? (n - new Set(keys).size) / n : 0;

  let night = 0;
  let bursts = 0;
  for (let i = 0; i < all; i++) {
    if (new Date(prompts[i].ts).getHours() < 5) night++;
    if (i > 0 && prompts[i].ts - prompts[i - 1].ts < 10_000) bursts++;
  }
  const nightShare = all ? night / all : 0;
  const burstShare = all > 1 ? bursts / (all - 1) : 0;

  const signals = [
    { label: "median prompt", value: `${Math.round(med)} chars`, points: round(medPts) },
    { label: "one-word prompts", value: pct(oneWord), points: round(clamp((oneWord / 0.3) * 20)) },
    { label: "repeat prompts", value: pct(repeats), points: round(clamp((repeats / 0.3) * 20)) },
    { label: "after-midnight share", value: pct(nightShare), points: round(clamp((nightShare / 0.25) * 20)) },
    { label: "bursts under 10 s", value: pct(burstShare), points: round(clamp((burstShare / 0.2) * 20)) },
  ];
  const score = Math.max(0, Math.min(100, Math.round(signals.reduce((a, s) => a + s.points, 0))));
  return { score, ...band(score), signals };
}
