// OpenAI Codex CLI. Prompts from history.jsonl (ts in epoch seconds).
// Tokens from rollout files: the cumulative token_count totals, split per
// model by deltas, so a file is never counted twice.
import fs from "node:fs";
import path from "node:path";
import {
  addUsage,
  emptyResult,
  exists,
  inc,
  inYear,
  isDir,
  lines,
  localDate,
  num,
  parse,
  slashName,
  toMs,
  walk,
  windowOf,
  type Ctx,
  type ModelUsage,
  type ProviderResult,
} from "../util.js";

export function codexRoot(ctx: Ctx): string {
  const env = process.env.CODEX_HOME;
  return !ctx.isolated && env ? path.resolve(env) : path.join(ctx.home, ".codex");
}

const PATCH_FILE = /^\*\*\* (?:Update|Add) File: (.+)$/gm;

export async function readCodex(ctx: Ctx): Promise<ProviderResult | null> {
  const root = codexRoot(ctx);
  if (!isDir(root)) return null;
  const r = emptyResult("codex", "Codex");
  const sessions = new Set<string>();

  // 1. Prompts.
  const hist = path.join(root, "history.jsonl");
  if (exists(hist)) {
    for await (const line of lines(hist)) {
      const o = parse(line);
      if (!o || typeof o !== "object") continue;
      const ts = toMs(o.ts);
      if (!inYear(ts, ctx.year)) continue;
      const text = typeof o.text === "string" ? o.text : "";
      const session = typeof o.session_id === "string" ? o.session_id : "";
      r.prompts.push({ ts, agent: "codex", text, session: session || "codex", slash: slashName(text) });
      if (session) sessions.add(session);
      r.days.add(localDate(ts));
    }
  }

  // 2. Rollouts.
  const files: string[] = [];
  const isRollout = (n: string) => n.startsWith("rollout-") && n.endsWith(".jsonl");
  walk(path.join(root, "sessions"), isRollout, files);
  walk(path.join(root, "archived_sessions"), isRollout, files);
  const models = new Map<string, ModelUsage>();
  const tokenDays = new Set<string>();
  const callIds = new Set<string>();
  const sessionCwds = new Map<string, string>();
  const rolloutSessions = new Set<string>();
  const imageKeys = new Set<string>();

  for (const file of files) {
    try {
      if (fs.statSync(file).mtime.getFullYear() < ctx.year) continue;
    } catch {
      continue;
    }
    let model = "unknown";
    let prev = { input: 0, cached: 0, cacheWrite: 0, output: 0, total: 0 };
    let metaSeen = false;
    let sub = false;
    for await (const line of lines(file)) {
      // Cheap prefilter before JSON.parse. Most lines are large tool outputs.
      const isMeta = !metaSeen && line.includes('"session_meta"');
      if (
        !isMeta &&
        !line.includes('"token_count"') &&
        !line.includes('"turn_context"') &&
        !line.includes('"function_call"') &&
        !line.includes('"custom_tool_call"') &&
        !(line.includes('"input_image"') && line.includes('"role":"user"'))
      )
        continue;
      const o = parse(line);
      if (!o || typeof o !== "object") continue;
      const p = o.payload ?? {};
      const ts = toMs(o.timestamp);

      if (o.type === "session_meta") {
        // Subagent files repeat the parent's meta after their own. Keep the first.
        if (metaSeen) continue;
        metaSeen = true;
        if (typeof p.cwd === "string") {
          r.cwds.add(p.cwd);
          if (typeof p.id === "string") sessionCwds.set(p.id, p.cwd);
        }
        const isSub = p.source && typeof p.source === "object" && "subagent" in p.source;
        sub = !!isSub;
        if (!isSub && typeof p.id === "string" && inYear(toMs(p.timestamp ?? o.timestamp), ctx.year)) rolloutSessions.add(p.id);
        continue;
      }
      if (o.type === "turn_context") {
        if (typeof p.model === "string" && p.model) model = p.model;
        if (typeof p.cwd === "string") r.cwds.add(p.cwd);
        continue;
      }
      if (o.type === "event_msg" && p.type === "token_count") {
        const t = p.info?.total_token_usage;
        if (!t) continue;
        const cur = {
          input: num(t.input_tokens),
          cached: num(t.cached_input_tokens),
          cacheWrite: num(t.cache_write_input_tokens),
          output: num(t.output_tokens),
          total: num(t.total_tokens) || num(t.input_tokens) + num(t.output_tokens),
        };
        if (cur.total <= prev.total) continue;
        const d = {
          input: Math.max(0, cur.input - prev.input),
          cached: Math.max(0, cur.cached - prev.cached),
          cacheWrite: Math.max(0, cur.cacheWrite - prev.cacheWrite),
          output: Math.max(0, cur.output - prev.output),
        };
        prev = cur;
        if (!inYear(ts, ctx.year)) continue;
        // OpenAI input_tokens includes cached and cache-write tokens.
        // output_tokens already includes reasoning_output_tokens.
        const fresh = addUsage(models, model, {
          input: Math.max(0, d.input - d.cached - d.cacheWrite),
          output: d.output,
          cacheRead: d.cached,
          cacheWrite: d.cacheWrite,
          messages: 1,
        });
        tokenDays.add(localDate(ts));
        inc(r.dayTokens, localDate(ts), fresh);
        continue;
      }
      // Pasted images: input_image blocks in a user message. Subagent files get
      // their input from the parent agent, not from the user.
      if (o.type === "response_item" && p.type === "message" && p.role === "user" && Array.isArray(p.content)) {
        if (sub || !inYear(ts, ctx.year)) continue;
        for (let i = 0; i < p.content.length; i++) {
          const c = p.content[i];
          if (!c || c.type !== "input_image") continue;
          // A resumed or forked session repeats earlier lines.
          const key = `${o.timestamp}:${i}:${typeof c.image_url === "string" ? c.image_url.length : 0}`;
          if (imageKeys.has(key)) continue;
          imageKeys.add(key);
          r.images++;
        }
        continue;
      }
      if (o.type === "response_item" && (p.type === "function_call" || p.type === "custom_tool_call")) {
        if (!inYear(ts, ctx.year) || typeof p.name !== "string") continue;
        const id = typeof p.call_id === "string" ? p.call_id : null;
        if (id) {
          if (callIds.has(id)) continue;
          callIds.add(id);
        }
        inc(r.tools, p.name);
        const input = typeof p.input === "string" ? p.input : typeof p.arguments === "string" ? p.arguments : "";
        if (input.includes("*** Begin Patch")) {
          const patch = input.includes("\\n") && !input.includes("\n") ? input.replace(/\\n/g, "\n") : input;
          for (const m of patch.matchAll(PATCH_FILE)) r.edits.push({ ts, path: m[1].trim().replace(/["\\]+$/, "") });
          let plus = 0;
          let minus = 0;
          for (const l of patch.split("\n")) {
            if (l.startsWith("+") && !l.startsWith("+++")) plus++;
            else if (l.startsWith("-") && !l.startsWith("---")) minus++;
          }
          const added = Math.max(0, plus - minus);
          if (added) r.lines.push({ ts, lines: added });
        }
      }
    }
  }

  r.sessions = sessions.size || rolloutSessions.size;
  for (const d of tokenDays) r.days.add(d);
  r.tokenWindow = windowOf(tokenDays);
  r.usage = r.tokenWindow ? models : null;
  // Give history prompts a cwd when the rollout for that session is known.
  for (const p of r.prompts) {
    const cwd = sessionCwds.get(p.session);
    if (cwd) p.cwd = cwd;
  }
  return r;
}
