// Aider. Looks in the repo roots the other agents worked in, and in $HOME.
// .aider.input.history: "# <local date time>" then "+<line>" lines, one prompt each.
// .aider.chat.history.md: "# aider chat started at <date time>" per session,
// "> Model: ..." lines, and "> Tokens: 12k sent, 2k cache write, 1k cache hit, 133 received. Cost: $0.04 message, ..." lines.
import path from "node:path";
import {
  addUsage,
  emptyResult,
  exists,
  inc,
  inYear,
  lines,
  localDate,
  slashName,
  windowOf,
  REPORTED,
  type Ctx,
  type ModelUsage,
  type ProviderResult,
} from "../util.js";

/** "2026-05-01 12:34:56.123456" in local time. */
function localStamp(s: string): number {
  const m = /(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(s);
  if (!m) return NaN;
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
}

/** "12k", "1.2M", "133" -> number. */
function amount(s: string): number {
  const m = /^([\d.,]+)\s*([kKmM]?)$/.exec(s.trim());
  if (!m) return 0;
  const n = Number(m[1].replace(/,/g, ""));
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * (m[2].toLowerCase() === "k" ? 1e3 : m[2].toLowerCase() === "m" ? 1e6 : 1));
}

export function parseTokenLine(line: string): { sent: number; received: number; cacheWrite: number; cacheHit: number; cost: number } | null {
  const i = line.indexOf("Tokens:");
  if (i < 0) return null;
  const body = line.slice(i + 7);
  const [tokPart, costPart = ""] = body.split("Cost:");
  const out = { sent: 0, received: 0, cacheWrite: 0, cacheHit: 0, cost: 0 };
  for (const piece of tokPart.split(",")) {
    const m = /^\s*([\d.,]+\s*[kKmM]?)\s+(sent|received|cache write|cache hit)/.exec(piece);
    if (!m) continue;
    const n = amount(m[1]);
    if (m[2] === "sent") out.sent = n;
    else if (m[2] === "received") out.received = n;
    else if (m[2] === "cache write") out.cacheWrite = n;
    else out.cacheHit = n;
  }
  const c = /\$\s*([\d.]+)\s+message/.exec(costPart);
  if (c) out.cost = Number(c[1]) || 0;
  return out.sent || out.received ? out : null;
}

export async function readAider(ctx: Ctx, dirs: Iterable<string>): Promise<ProviderResult | null> {
  const candidates = [...new Set([...dirs, ctx.home].map((d) => path.resolve(d)))];
  const r = emptyResult("aider", "Aider");
  const models = new Map<string, ModelUsage>();
  const tokenDays = new Set<string>();
  let found = false;

  for (const dir of candidates) {
    const input = path.join(dir, ".aider.input.history");
    const chat = path.join(dir, ".aider.chat.history.md");
    const hasInput = exists(input);
    const hasChat = exists(chat);
    if (!hasInput && !hasChat) continue;
    found = true;
    const cwd = dir === path.resolve(ctx.home) ? undefined : dir;
    if (cwd) r.cwds.add(cwd);

    if (hasInput) {
      let ts = NaN;
      let buf: string[] | null = null;
      const flush = () => {
        if (buf && inYear(ts, ctx.year)) {
          const text = buf.join("\n");
          r.prompts.push({ ts, agent: "aider", text, session: `aider:${dir}`, cwd, slash: slashName(text) });
          r.days.add(localDate(ts));
        }
        buf = null;
      };
      for await (const line of lines(input)) {
        if (line.startsWith("# ")) {
          flush();
          ts = localStamp(line);
          buf = [];
        } else if (line.startsWith("+") && buf) buf.push(line.slice(1));
      }
      flush();
    }

    if (hasChat) {
      let model = "unknown";
      let sessionTs = NaN;
      for await (const line of lines(chat)) {
        if (line.startsWith("# aider chat started at")) {
          sessionTs = localStamp(line);
          if (inYear(sessionTs, ctx.year)) {
            r.sessions++;
            r.days.add(localDate(sessionTs));
          }
          continue;
        }
        if (!line.startsWith(">")) continue;
        const mm = /^>\s*(?:Main model|Model):\s*(\S+)/.exec(line);
        if (mm) {
          model = mm[1];
          continue;
        }
        if (!inYear(sessionTs, ctx.year)) continue;
        const t = parseTokenLine(line);
        if (!t) continue;
        // "sent" counts every prompt token, including cache hits and writes.
        const fresh = addUsage(models, t.cost > 0 ? model + REPORTED : model, {
          input: Math.max(0, t.sent - t.cacheHit - t.cacheWrite),
          output: t.received,
          cacheRead: t.cacheHit,
          cacheWrite: t.cacheWrite,
          messages: 1,
          reportedCost: t.cost,
        });
        tokenDays.add(localDate(sessionTs));
        inc(r.dayTokens, localDate(sessionTs), fresh);
      }
    }
  }
  if (!found) return null;
  if (!r.sessions) r.sessions = new Set(r.prompts.map((p) => localDate(p.ts) + p.session)).size;
  r.tokenWindow = windowOf(tokenDays);
  r.usage = r.tokenWindow ? models : null;
  if (!r.usage) r.note = "Aider kept no token counts for this year.";
  return r;
}
