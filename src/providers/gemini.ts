// Gemini CLI. Best effort: ~/.gemini/tmp/<project>/chats/session-*.json or .jsonl.
// Old versions write one JSON file per session. New versions write JSONL.
import fs from "node:fs";
import path from "node:path";
import {
  addUsage,
  countLines,
  emptyResult,
  inc,
  inYear,
  isDir,
  lines,
  localDate,
  num,
  parse,
  slashName,
  toMs,
  windowOf,
  type Ctx,
  type ModelUsage,
  type ProviderResult,
} from "../util.js";

const EDIT_TOOLS = new Set(["write_file", "replace", "edit", "edit_file"]);

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content))
    return content
      .map((c) => (typeof c === "string" ? c : typeof c?.text === "string" ? c.text : ""))
      .filter(Boolean)
      .join("\n");
  if (content && typeof content === "object" && typeof (content as any).text === "string") return (content as any).text;
  return "";
}

export async function readGemini(ctx: Ctx): Promise<ProviderResult | null> {
  const tmp = path.join(ctx.home, ".gemini", "tmp");
  if (!isDir(tmp)) return null;
  const files: string[] = [];
  for (const proj of safeList(tmp)) {
    const chats = path.join(tmp, proj, "chats");
    for (const f of safeList(chats)) if (/^session-.*\.jsonl?$/.test(f)) files.push(path.join(chats, f));
  }
  if (!files.length) return null;

  const r = emptyResult("gemini", "Gemini CLI");
  const models = new Map<string, ModelUsage>();
  const tokenDays = new Set<string>();
  const sessions = new Set<string>();
  const seen = new Set<string>();

  const handle = (session: string, m: any) => {
    if (!m || typeof m !== "object") return;
    const ts = toMs(m.timestamp);
    if (!inYear(ts, ctx.year)) return;
    const id = typeof m.id === "string" ? `${session}:${m.id}` : null;
    if (id) {
      if (seen.has(id)) return;
      seen.add(id);
    }
    const day = localDate(ts);
    if (m.type === "user") {
      const text = textOf(m.content);
      r.prompts.push({ ts, agent: "gemini", text, session, slash: slashName(text) });
      sessions.add(session);
      r.days.add(day);
      return;
    }
    if (m.type !== "gemini" && m.type !== "model") return;
    const t = m.tokens;
    if (t && typeof t === "object") {
      const cached = num(t.cached);
      // Gemini input includes cached tokens. Thoughts bill at the output rate.
      const fresh = addUsage(models, typeof m.model === "string" && m.model ? m.model : "unknown", {
        input: Math.max(0, num(t.input) - cached),
        output: num(t.output) + num(t.thoughts),
        cacheRead: cached,
        messages: 1,
      });
      tokenDays.add(day);
      inc(r.dayTokens, day, fresh);
      r.days.add(day);
    }
    if (Array.isArray(m.toolCalls))
      for (const c of m.toolCalls) {
        if (typeof c?.name !== "string") continue;
        inc(r.tools, c.name);
        const a = c.args ?? {};
        const fp = a.file_path ?? a.absolute_path ?? a.path;
        if (EDIT_TOOLS.has(c.name) && typeof fp === "string") {
          r.edits.push({ ts, path: fp });
          const added =
            c.name === "write_file" ? countLines(a.content) : Math.max(0, countLines(a.new_string) - countLines(a.old_string));
          if (added) r.lines.push({ ts, lines: added });
        }
      }
  };

  for (const file of files) {
    try {
      const fallback = path.basename(file).replace(/\.jsonl?$/, "");
      if (file.endsWith(".json")) {
        const o = parse(fs.readFileSync(file, "utf8"));
        if (!o || !Array.isArray(o.messages)) continue;
        const session = typeof o.sessionId === "string" ? o.sessionId : fallback;
        for (const m of o.messages) handle(session, m);
        continue;
      }
      let session = fallback;
      for await (const line of lines(file)) {
        const o = parse(line);
        if (!o || typeof o !== "object") continue;
        if (typeof o.sessionId === "string" && !o.type) session = o.sessionId;
        if (Array.isArray(o.messages)) for (const m of o.messages) handle(session, m);
        else if (o.type) handle(typeof o.sessionId === "string" ? o.sessionId : session, o);
      }
    } catch {
      // Skip a broken file.
    }
  }
  r.sessions = sessions.size;
  r.tokenWindow = windowOf(tokenDays);
  r.usage = r.tokenWindow ? models : null;
  r.note = "Gemini CLI keeps sessions for 30 days by default.";
  return r;
}

function safeList(dir: string): string[] {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
}
