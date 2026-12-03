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
/** Pasted image markers in history.jsonl text, e.g. "[Image #2]". */
const IMAGE_MARK = /\[(?:pasted )?image #\d+/gi;

export async function readClaude(ctx: Ctx): Promise<ProviderResult | null> {
  const roots = claudeRoots(ctx);
  if (!roots.length) return null;
  const r = emptyResult("claude", "Claude Code");
  const sessions = new Set<string>();
  const promptDays = new Set<string>();
  const seenPrompts = new Set<string>();
  // Pasted images per local day, from two sources. One image can show in both,
  // so the total takes the larger count for each day.
  const histImages = new Map<string, number>();
  const transcriptImages = new Map<string, number>();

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
      if (text.includes("mage #")) {
        const marks = text.match(IMAGE_MARK)?.length ?? 0;
        if (marks) inc(histImages, localDate(ts), marks);
      }
    }
  }
  r.sessions = sessions.size;

  // 2. Transcripts. Usage is deduped by message.id + requestId across all files.
  // Duplicate lines carry different content blocks, so tools and edits are
  // deduped by tool_use id instead of by line.
  type U = { model: string; day: string; input: number; output: number; cacheRead: number; cacheWrite: number };
  const usage = new Map<string, U>();
  const toolIds = new Set<string>();
  const imageMsgs = new Set<string>();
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
    const sub = file.includes(`${path.sep}subagents${path.sep}`);
    for await (const line of lines(file)) {
      // Pasted images are top-level image blocks in a user message. Lines with
      // a tool result are skipped: their images are tool screenshots, and the
      // lines are large.
      if (!sub && line.includes('"type":"image"') && line.includes('"type":"user"') && !line.includes('"tool_use_id"')) {
        countImages(line, ctx.year, imageMsgs, transcriptImages);
        continue;
      }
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
    inc(r.dayTokens, u.day, addUsage(models, u.model, { ...u, messages: 1, reportedCost: 0 }));
    tokenDays.add(u.day);
  }
  for (const d of promptDays) r.days.add(d);
  for (const d of tokenDays) r.days.add(d);
  for (const d of new Set([...histImages.keys(), ...transcriptImages.keys()]))
    r.images += Math.max(histImages.get(d) ?? 0, transcriptImages.get(d) ?? 0);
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

function countImages(line: string, year: number, seen: Set<string>, byDay: Map<string, number>) {
  const o = parse(line);
  if (!o || o.type !== "user" || o.isSidechain === true || !Array.isArray(o.message?.content)) return;
  const ts = Date.parse(o.timestamp);
  if (!inYear(ts, year)) return;
  // The same message can repeat in a resumed session file.
  const id = typeof o.uuid === "string" ? o.uuid : `${o.timestamp}:${line.length}`;
  if (seen.has(id)) return;
  seen.add(id);
  let n = 0;
  for (const c of o.message.content) if (c && c.type === "image") n++;
  if (n) inc(byDay, localDate(ts), n);
}

function readSafe(p: string): string | null {
  try {
    return fs.readFileSync(p, "utf8");
  } catch {
    return null;
  }
}
