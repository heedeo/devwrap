// Ten deterministic archetypes. Each rule returns a strength (0 = no match,
// 1 = just over its threshold). The strongest match wins; ties keep list order.
import type { Stats } from "./types.js";
import { round } from "./util.js";

type Archetype = Stats["archetype"];

export interface ArchetypeInput {
  prompts: number;
  activeDays: number;
  sessions: number;
  agents: { name: string; prompts: number }[];
  nightPct: number;
  weekendPct: number;
  peakHour: number | null;
  medianChars: number;
  longestChars: number;
  continueCount: number;
  pleaseCount: number;
  thanksCount: number;
  streak: { days: number; from: string; to: string } | null;
  splitPct: number | null;
  agentLines: number;
  edits: number;
  biggestCommitAdded: number;
}

interface Rule {
  id: string;
  name: string;
  line: string;
  strength: (x: ArchetypeInput) => number;
  reasons: (x: ArchetypeInput) => string[];
}

const share = (a: number, b: number) => (b ? (a / b) * 100 : 0);
const fmt = (n: number) => round(n, 1).toLocaleString("en-US");
const hour = (h: number | null) => (h === null ? "none" : `${String(h).padStart(2, "0")}:00`);

const RULES: Rule[] = [
  {
    id: "multi-agent-juggler",
    name: "The Multi-Agent Juggler",
    line: "one agent was never going to be enough.",
    strength: (x) => {
      const s = [...x.agents].sort((a, b) => b.prompts - a.prompts);
      if (s.length < 3 || share(s[1].prompts, x.prompts) < 10) return 0;
      return 1 + (s.length - 3) * 0.25 + share(s[1].prompts, x.prompts) / 100;
    },
    reasons: (x) => {
      const s = [...x.agents].sort((a, b) => b.prompts - a.prompts);
      return [
        `${s.length} agents in one year`,
        `${s[1]?.name ?? "second agent"} took ${fmt(share(s[1]?.prompts ?? 0, x.prompts))}% of prompts`,
        `${fmt(x.prompts)} prompts in total`,
      ];
    },
  },
  {
    id: "night-shift",
    name: "The Night Shift",
    line: "you ship when the city sleeps. your agents never got a night off.",
    strength: (x) => (x.nightPct >= 12 ? x.nightPct / 12 : 0),
    reasons: (x) => [
      `${fmt(x.nightPct)}% of prompts between 00:00 and 05:00`,
      `peak hour ${hour(x.peakHour)}`,
      ...(x.streak ? [`${x.streak.days}-day streak`] : []),
    ],
  },
  {
    id: "marathoner",
    name: "The Marathoner",
    line: "you showed up every day. the streak is the proof.",
    strength: (x) => (x.streak && x.streak.days >= 21 ? x.streak.days / 21 : 0),
    reasons: (x) => [
      `${x.streak?.days ?? 0} days in a row, ${x.streak?.from} to ${x.streak?.to}`,
      `${x.activeDays} active days this year`,
    ],
  },
  {
    id: "delegator",
    name: "The Delegator",
    line: "you set the direction and let the agents drive.",
    strength: (x) => {
      const c = share(x.continueCount, x.prompts);
      const s = x.splitPct ?? 0;
      return c >= 5 || s >= 70 ? Math.max(c / 5, s / 70) : 0;
    },
    reasons: (x) => [
      `${fmt(x.continueCount)} prompts that only said "continue" or similar`,
      x.splitPct !== null ? `${fmt(x.splitPct)}% of new lines written by agents` : `${fmt(x.agentLines)} lines written by agents`,
    ],
  },
  {
    id: "polite-one",
    name: "The Polite One",
    line: "you said please to a language model. a lot.",
    strength: (x) => {
      const p = share(x.pleaseCount + x.thanksCount, x.prompts);
      return p >= 10 ? p / 10 : 0;
    },
    reasons: (x) => [`${fmt(x.pleaseCount)} prompts with "please"`, `${fmt(x.thanksCount)} prompts with "thanks"`],
  },
  {
    id: "novelist",
    name: "The Novelist",
    line: "your prompts have chapters. the agents read every word.",
    strength: (x) => (x.medianChars >= 250 ? x.medianChars / 250 : 0),
    reasons: (x) => [`median prompt ${fmt(x.medianChars)} characters`, `longest prompt ${fmt(x.longestChars)} characters`],
  },
  {
    id: "bulldozer",
    name: "The Bulldozer",
    line: "you do not refactor. you rebuild.",
    strength: (x) => {
      const perDay = x.activeDays ? x.agentLines / x.activeDays : 0;
      return perDay >= 1500 || x.biggestCommitAdded >= 10_000 ? Math.max(perDay / 1500, x.biggestCommitAdded / 10_000) : 0;
    },
    reasons: (x) => [
      `${fmt(x.agentLines)} lines written by agents`,
      `${fmt(x.activeDays ? x.agentLines / x.activeDays : 0)} agent lines per active day`,
      `biggest commit added ${fmt(x.biggestCommitAdded)} lines`,
    ],
  },
  {
    id: "weekend-warrior",
    name: "The Weekend Warrior",
    line: "weekdays are for meetings. saturdays are for shipping.",
    strength: (x) => (x.weekendPct >= 35 ? x.weekendPct / 35 : 0),
    reasons: (x) => [`${fmt(x.weekendPct)}% of prompts on Saturday or Sunday`, `${x.activeDays} active days this year`],
  },
  {
    id: "surgeon",
    name: "The Surgeon",
    line: "short prompts, small cuts, no wasted words.",
    strength: (x) => {
      const epp = x.prompts ? x.edits / x.prompts : 0;
      return x.prompts && x.medianChars > 0 && x.medianChars <= 60 && epp <= 0.5 ? Math.min(2, 60 / x.medianChars) : 0;
    },
    reasons: (x) => [
      `median prompt ${fmt(x.medianChars)} characters`,
      `${fmt(x.prompts ? x.edits / x.prompts : 0)} file edits per prompt`,
    ],
  },
];

const PAIR: Rule = {
  id: "pair-programmer",
  name: "The Pair Programmer",
  line: "a steady back and forth. you and the agent, one prompt at a time.",
  strength: () => 0.5,
  reasons: (x) => [
    `${fmt(x.activeDays ? x.prompts / x.activeDays : 0)} prompts per active day`,
    `${fmt(x.activeDays ? x.sessions / x.activeDays : 0)} sessions per active day`,
    `median prompt ${fmt(x.medianChars)} characters`,
  ],
};

export function pickArchetype(x: ArchetypeInput): Archetype {
  let best: Rule = PAIR;
  let bestScore = x.prompts ? PAIR.strength(x) : 0;
  if (x.prompts)
    for (const r of RULES) {
      // Cap, so one extreme number does not outvote every other trait.
      const s = Math.min(3, r.strength(x));
      if (s >= 1 && s > bestScore) {
        best = r;
        bestScore = s;
      }
    }
  const reasons = best.reasons(x).slice(0, 3);
  return { id: best.id, name: best.name, line: best.line, reasons };
}
