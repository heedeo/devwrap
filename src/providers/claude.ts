// Claude Code. Prompts and sessions come only from history.jsonl.
// Tokens, models, tools and edits come from transcripts under projects/.
import fs from "node:fs";
import path from "node:path";
import {
  addDays,
  addUsage,
  countLines,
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
  walk,
  windowOf,
  type Ctx,
  type ModelUsage,
  type ProviderResult,
} from "../util.js";

export function claudeRoots(ctx: Ctx): string[] {
  const env = process.env.CLAUDE_CONFIG_DIR;
  const roots =
    !ctx.isolated && env
      ? env.split(",").map((s) => s.trim()).filter(Boolean)
      : [path.join(ctx.home, ".claude"), path.join(ctx.home, ".config", "claude")];
  return [...new Set(roots.map((r) => path.resolve(r)))].filter(isDir);
}

const EDIT_TOOLS = new Set(["Edit", "MultiEdit", "Write", "NotebookEdit"]);

export async function readClaude(ctx: Ctx): Promise<ProviderResult | null> {
  const roots = claudeRoots(ctx);
  if (!roots.length) return null;
  const r = emptyResult("claude", "Claude Code");
  const sessions = new Set<string>();
  const promptDays = new Set<string>();
  const seenPrompts = new Set<string>();

  // 1. Prompts from history.jsonl (timestamp in epoch ms).
  for (const root of roots) {
    const file = path.join(root, "history.jsonl");
    if (!exists(file)) continue;
    for await (const line of lines(file)) {
      const o = parse(line);
      if (!o || typeof o !== "object") continue;
      const ts = typeof o.timestamp === "number" ? o.timestamp : Date.parse(o.timestamp);
      if (!inYear(ts, ctx.year)) continue;
      const text = typeof o.display === "string" ? o.display : "";
      const session = typeof o.sessionId === "string" ? o.sessionId : "";
      const key = `${ts}\u0000${session}\u0000${text.length}`;
      if (seenPrompts.has(key)) continue;
      seenPrompts.add(key);
      const cwd = typeof o.project === "string" ? o.project : undefined;
      r.prompts.push({ ts, agent: "claude", text, session: session || `claude:${cwd ?? ""}`, cwd, slash: slashName(text) });
      if (session) sessions.add(session);
      if (cwd) r.cwds.add(cwd);
      promptDays.add(localDate(ts));
    }
  }
  r.sessions = sessions.size;

  // 2. Transcripts. Usage is deduped by message.id + requestId across all files.
  // Duplicate lines carry different content blocks, so tools and edits are
  // deduped by tool_use id instead of by line.
  type U = { model: string; day: string; input: number; output: number; cacheRead: number; cacheWrite: number };
  const usage = new Map<string, U>();
  const toolIds = new Set<string>();
  const tokenDays = new Set<string>();
  const files: string[] = [];
  for (const root of roots) walk(path.join(root, "projects"), (n) => n.endsWith(".jsonl"), files);

  for (const file of files) {
    // Skip files last written before the year started.
    try {
      if (fs.statSync(file).mtime.getFullYear() < ctx.year) continue;
    } catch {
      continue;
    }
    for await (const line of lines(file)) {
      if (!line.includes('"type":"assistant"')) continue;
      const o = parse(line);
      if (!o || o.type !== "assistant" || !o.message) continue;
      const ts = Date.parse(o.timestamp);
      if (!inYear(ts, ctx.year)) continue;
      const day = localDate(ts);
      const msg = o.message;
      if (typeof o.cwd === "string") r.cwds.add(o.cwd);

      const u = msg.usage;
      const model = typeof msg.model === "string" ? msg.model : "unknown";
      if (u && model !== "<synthetic>") {
        const key = msg.id && o.requestId ? `${msg.id}:${o.requestId}` : msg.id || o.uuid || line.slice(0, 200);
        const rec: U = {
          model,
          day,
          input: num(u.input_tokens),
          output: num(u.output_tokens),
          cacheRead: num(u.cache_read_input_tokens),
          cacheWrite: num(u.cache_creation_input_tokens),
        };
        const prev = usage.get(key);
        if (!prev || rec.output > prev.output) usage.set(key, rec);
      }

      if (!Array.isArray(msg.content)) continue;
      for (const c of msg.content) {
        if (!c || c.type !== "tool_use" || typeof c.name !== "string") continue;
        const id = typeof c.id === "string" ? c.id : null;
        if (id) {
          if (toolIds.has(id)) continue;
          toolIds.add(id);
        }
        inc(r.tools, c.name);
        if (!EDIT_TOOLS.has(c.name)) continue;
        const inp = c.input ?? {};
        const fp = typeof inp.file_path === "string" ? inp.file_path : typeof inp.notebook_path === "string" ? inp.notebook_path : null;
        if (fp) r.edits.push({ ts, path: fp });
        let added = 0;
        if (c.name === "Write") added = countLines(inp.content);
        else if (c.name === "Edit") added = Math.max(0, countLines(inp.new_string) - countLines(inp.old_string));
        else if (c.name === "MultiEdit" && Array.isArray(inp.edits))
          for (const e of inp.edits) added += Math.max(0, countLines(e?.new_string) - countLines(e?.old_string));
        else if (c.name === "NotebookEdit") added = countLines(inp.new_source);
        if (added) r.lines.push({ ts, lines: added });
      }
    }
  }

  const models = new Map<string, ModelUsage>();
  for (const u of usage.values()) {
    addUsage(models, u.model, { ...u, messages: 1, reportedCost: 0 });
    tokenDays.add(u.day);
  }
  for (const d of promptDays) r.days.add(d);
  for (const d of tokenDays) r.days.add(d);
  r.tokenWindow = windowOf(tokenDays);
  r.usage = r.tokenWindow ? models : null;

  // 3. Retention: transcripts older than cleanupPeriodDays are deleted.
  let cleanup: unknown = undefined;
  for (const root of roots) {
    const s = parse(readSafe(path.join(root, "settings.json")) ?? "");
    if (s && typeof s === "object" && "cleanupPeriodDays" in s) {
      cleanup = s.cleanupPeriodDays;
      break;
    }
  }
  const keepDays = typeof cleanup === "number" ? cleanup : 30;
  if (keepDays !== 0) {
    r.tips.push(`Add "cleanupPeriodDays": 0 to ~/.claude/settings.json so next year's recap covers the full year.`);
  }

  const promptWindow = windowOf(promptDays);
  if (promptWindow && (!r.tokenWindow || promptWindow.from < r.tokenWindow.from)) {
    const to = r.tokenWindow ? addDays(r.tokenWindow.from, -1) : promptWindow.to;
    const note =
      keepDays === 30
        ? "Claude Code deleted older transcripts. It keeps them 30 days by default."
        : keepDays === 0
          ? "Claude Code deleted older transcripts before cleanup was turned off."
          : `Claude Code deleted older transcripts. Your setting keeps them ${keepDays} days.`;
    r.gaps.push({ agent: "claude", what: "tokens", window: { from: promptWindow.from, to }, note });
    r.note = r.tokenWindow
      ? `Token counts cover ${r.tokenWindow.from} to ${r.tokenWindow.to} only, because Claude Code deletes old transcripts.`
      : "No transcripts are left for this year, because Claude Code deletes old transcripts.";
  }
  return r;
}

function readSafe(p: string): string | null {
  try {
    return fs.readFileSync(p, "utf8");
  } catch {
    return null;
  }
}
