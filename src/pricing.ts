// Price lookup over the pinned LiteLLM snapshot in prices.json.
// models[name] = [input, output, cacheRead, cacheWrite] in USD per token.
import prices from "./prices.json" with { type: "json" };
import type { ModelUsage } from "./util.js";

type Row = [number, number, number | null, number | null];
const table = (prices as unknown as { models: Record<string, Row> }).models;

export interface Price {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

function toPrice(row: Row): Price {
  const [input, output, cr, cw] = row;
  return {
    input,
    output,
    cacheRead: cr ?? input * 0.1,
    cacheWrite: cw ?? input,
  };
}

const stripDate = (s: string) => s.replace(/[-@](\d{8}|\d{4}-\d{2}-\d{2})$/, "");
const stripPrefix = (s: string) => s.slice(s.lastIndexOf("/") + 1).replace(/^~/, "");
const stripBracket = (s: string) => s.replace(/\[[^\]]*\]$/, "");

const cache = new Map<string, Price | null>();

/** Exact name, then without a date suffix, then without a provider prefix. */
export function lookupPrice(model: string): Price | null {
  if (cache.has(model)) return cache.get(model)!;
  const base = stripBracket(model.trim()).toLowerCase();
  const plain = stripDate(stripPrefix(base));
  // "claude-sonnet-4.5" (Copilot, Aider style) -> "claude-sonnet-4-5".
  const dashed = plain.startsWith("claude") ? plain.replace(/(\d)\.(\d)/g, "$1-$2") : plain;
  const candidates = [base, stripDate(base), stripPrefix(base), plain, dashed];
  let found: Price | null = null;
  for (const c of candidates) {
    const row = Object.hasOwn(table, c) ? table[c] : undefined;
    if (row && typeof row[0] === "number" && typeof row[1] === "number") {
      found = toPrice(row);
      break;
    }
  }
  cache.set(model, found);
  return found;
}

export interface Priced {
  costUSD: number;
  cacheSavedUSD: number;
  unpricedTokens: number;
}

/**
 * Price one model's usage at full API price: no cache discount. Cache reads
 * cost the same as fresh input, cache writes never less than input. A cost
 * the tool reported itself (OpenCode) wins when it is higher. Unknown models
 * go to unpricedTokens, never into cost. cacheSavedUSD is always 0.
 */
export function priceUsage(model: string, u: ModelUsage): Priced {
  const p = lookupPrice(model);
  const tokens = u.input + u.output + u.cacheRead + u.cacheWrite;
  const full = p ? (u.input + u.cacheRead) * p.input + u.output * p.output + u.cacheWrite * Math.max(p.input, p.cacheWrite) : 0;
  if (u.reportedCost > 0) return { costUSD: Math.max(u.reportedCost, full), cacheSavedUSD: 0, unpricedTokens: 0 };
  if (!p) return { costUSD: 0, cacheSavedUSD: 0, unpricedTokens: tokens };
  return { costUSD: full, cacheSavedUSD: 0, unpricedTokens: 0 };
}
