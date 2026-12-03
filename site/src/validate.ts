// Strict validation for POST /api/share. Every key is named; any other key is
// an error. Every string comes from a closed set, except model names, which
// match a narrow pattern. Numbers are integers within sane caps.
import { tierOf } from "../../src/score";
import {
  AGENT_IDS, ARCHETYPES, BOT_BANDS, MODEL_NAME, PART_IDS, PART_MAX, SHARE_VERSION, SHIPPED_TITLES,
  type SharePayload,
} from "../../src/share";
import { X_HANDLE, handleError } from "./handle";

export interface ShareRequest {
  payload: SharePayload;
  handle: string;
  x: string | null;
  deleteToken: string | null;
  heedeoToken: string | null;
  challenge: string | null;
}

export const CAPS = {
  prompts: 1_999_999,
  hours: 8_784, // hours in a leap year
  days: 366,
  costUSD: 5_000_000,
  commits: 1_000_000,
  swears: 10_000_000,
};

class Bad extends Error {}
const fail = (msg: string): never => {
  throw new Bad(msg);
};

type Obj = Record<string, unknown>;
function obj(v: unknown, path: string, keys: string[], optional: string[] = []): Obj {
  if (typeof v !== "object" || v === null || Array.isArray(v)) fail(`${path} must be an object`);
  const o = v as Obj;
  for (const k of Object.keys(o)) if (!keys.includes(k) && !optional.includes(k)) fail(`${path}.${k} is not allowed`);
  for (const k of keys) if (!(k in o)) fail(`${path}.${k} is missing`);
  return o;
}
function int(v: unknown, path: string, min: number, max: number): number {
  if (typeof v !== "number" || !Number.isInteger(v)) fail(`${path} must be an integer`);
  const n = v as number;
  if (n < min || n > max) fail(`${path} must be between ${min} and ${max}`);
  return n;
}
function oneOf<T>(v: unknown, path: string, set: readonly T[]): T {
  if (!set.includes(v as T)) fail(`${path} is not a known value`);
  return v as T;
}
function nullable<T>(v: unknown, f: (v: unknown) => T): T | null {
  return v === null ? null : f(v);
}
function optString(v: unknown, path: string, re: RegExp): string | null {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v !== "string" || !re.test(v)) fail(`${path} is not valid`);
  return v as string;
}

export function validatePayload(v: unknown, nowYear: number): SharePayload {
  const p = obj(v, "payload", [
    "v", "demo", "year", "score", "archetype", "shipped", "totals", "streak", "split", "git", "agents",
    "rage", "bot", "nightOwl", "topModels",
  ]);
  if (p.v !== SHARE_VERSION) fail("payload.v is not supported");
  if (typeof p.demo !== "boolean") fail("payload.demo must be true or false");
  const year = int(p.year, "payload.year", 2024, nowYear);

  const s = obj(p.score, "payload.score", ["total", "tier", "parts"]);
  if (!Array.isArray(s.parts) || s.parts.length !== PART_IDS.length) fail(`payload.score.parts must have ${PART_IDS.length} parts`);
  const parts = (s.parts as unknown[]).map((raw, i) => {
    const path = `payload.score.parts[${i}]`;
    const q = obj(raw, path, ["id", "points", "max"]);
    const id = PART_IDS[i];
    if (q.id !== id) fail(`${path}.id must be "${id}"`);
    const max = int(q.max, `${path}.max`, PART_MAX[id], PART_MAX[id]);
    return { id, points: int(q.points, `${path}.points`, 0, max), max };
  });
  const total = int(s.total, "payload.score.total", 1, 100);
  // score.ts clamps the sum to 1..100, so a sum of 0 has total 1.
  const sum = parts.reduce((a, q) => a + q.points, 0);
  if (total !== Math.max(1, sum)) fail("payload.score.total must equal the sum of the parts");
  if (s.tier !== tierOf(total)) fail("payload.score.tier does not match the total");

  const a = obj(p.archetype, "payload.archetype", ["id", "name"]);
  const archId = oneOf(a.id, "payload.archetype.id", Object.keys(ARCHETYPES));
  if (a.name !== ARCHETYPES[archId]) fail("payload.archetype.name does not match the id");

  const sh = obj(p.shipped, "payload.shipped", ["title"]);
  const title = oneOf(sh.title, "payload.shipped.title", SHIPPED_TITLES);

  const t = obj(p.totals, "payload.totals", ["prompts", "hours", "activeDays", "costUSD"]);
  const prompts = int(t.prompts, "payload.totals.prompts", 0, CAPS.prompts);
  const totals = {
    prompts,
    hours: int(t.hours, "payload.totals.hours", 0, CAPS.hours),
    activeDays: int(t.activeDays, "payload.totals.activeDays", 0, CAPS.days),
    costUSD: int(t.costUSD, "payload.totals.costUSD", 0, CAPS.costUSD),
  };

  const streak = nullable(p.streak, (x) => {
    const o = obj(x, "payload.streak", ["days"]);
    return { days: int(o.days, "payload.streak.days", 0, totals.activeDays) };
  });
  const split = nullable(p.split, (x) => ({ agentPct: int(obj(x, "payload.split", ["agentPct"]).agentPct, "payload.split.agentPct", 0, 100) }));
  const git = nullable(p.git, (x) => ({ commits: int(obj(x, "payload.git", ["commits"]).commits, "payload.git.commits", 0, CAPS.commits) }));

  if (!Array.isArray(p.agents) || p.agents.length > AGENT_IDS.length) fail("payload.agents must be a list of at most 10");
  const seen = new Set<string>();
  const agents = (p.agents as unknown[]).map((raw, i) => {
    const o = obj(raw, `payload.agents[${i}]`, ["id", "prompts"]);
    const id = oneOf(o.id, `payload.agents[${i}].id`, AGENT_IDS);
    if (seen.has(id)) fail(`payload.agents[${i}].id is repeated`);
    seen.add(id);
    return { id, prompts: int(o.prompts, `payload.agents[${i}].prompts`, 0, prompts) };
  });
  if (agents.reduce((x, g) => x + g.prompts, 0) > prompts) fail("payload.agents prompts add up to more than the total");

  const r = obj(p.rage, "payload.rage", ["count", "swears"]);
  const rage = { count: int(r.count, "payload.rage.count", 0, prompts), swears: int(r.swears, "payload.rage.swears", 0, CAPS.swears) };
  const b = obj(p.bot, "payload.bot", ["score", "band"]);
  const bot = { score: int(b.score, "payload.bot.score", 0, 100), band: oneOf(b.band, "payload.bot.band", BOT_BANDS) };
  const nightOwl = { pct: int(obj(p.nightOwl, "payload.nightOwl", ["pct"]).pct, "payload.nightOwl.pct", 0, 100) };

  if (!Array.isArray(p.topModels) || p.topModels.length > 3) fail("payload.topModels must be a list of at most 3");
  const topModels = (p.topModels as unknown[]).map((m, i) => {
    if (typeof m !== "string" || !MODEL_NAME.test(m)) fail(`payload.topModels[${i}] is not a model name`);
    return m as string;
  });

  return {
    v: SHARE_VERSION, demo: p.demo as boolean, year,
    score: { total, tier: tierOf(total), parts },
    archetype: { id: archId, name: ARCHETYPES[archId] },
    shipped: { title }, totals, streak, split, git, agents, rage, bot, nightOwl, topModels,
  };
}

const TOKEN = /^[A-Za-z0-9_-]{16,128}$/;
const HEEDEO_TOKEN = /^[A-Za-z0-9._~+/=-]{1,2048}$/;
const CHALLENGE = /^[A-Za-z0-9._-]{1,512}$/;

export type Parsed = { ok: true; value: ShareRequest } | { ok: false; error: string };

export function parseShareRequest(body: unknown, nowYear: number): Parsed {
  try {
    const o = obj(body, "body", ["payload", "handle"], ["x", "deleteToken", "heedeoToken", "challenge"]);
    const herr = handleError(o.handle);
    if (herr) fail("handle: " + herr);
    const x = optString(typeof o.x === "string" ? o.x.replace(/^@/, "") : o.x, "x", X_HANDLE);
    return {
      ok: true,
      value: {
        payload: validatePayload(o.payload, nowYear),
        handle: o.handle as string,
        x,
        deleteToken: optString(o.deleteToken, "deleteToken", TOKEN),
        heedeoToken: optString(o.heedeoToken, "heedeoToken", HEEDEO_TOKEN),
        challenge: optString(o.challenge, "challenge", CHALLENGE),
      },
    };
  } catch (e) {
    if (e instanceof Bad) return { ok: false, error: e.message };
    throw e;
  }
}
