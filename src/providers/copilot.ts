// GitHub Copilot. Two sources, both best effort and fail safe:
// 1. VS Code chat sessions: workspaceStorage/<hash>/chatSessions/*.json(l) and
//    globalStorage/emptyWindowChatSessions/*.json(l). New files are a delta
//    journal: kind 0 holds a snapshot `v`, kind 1 sets the value at key path `k`,
//    kind 2 appends `v` to the array at `k` (after cutting it at index `i`).
// 2. Copilot CLI: ~/.copilot/session-state/<id>/events.jsonl. Token counts
//    appear only in the session.shutdown event.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  addUsage,
  checkDeadline,
  editorUserDirs,
  emptyResult,
  inc,
  inYear,
  isDir,
  lines,
  listDir,
  localDate,
  num,
  parse,
  readJsonFile,
  slashName,
  toMs,
  walk,
  windowOf,
  type Ctx,
  type ModelUsage,
  type ProviderResult,
} from "../util.js";

const EDITORS = ["Code", "Code - Insiders", "VSCodium"];
const MAX_FILE = 128 * 1024 * 1024;

/** Replay a chat session journal into its final object. */
export function replayJournal(text: string): any {
  let state: any = null;
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const o = parse(line);
    if (!o || typeof o !== "object") continue;
    if (o.kind === 0) {
      state = o.v;
      continue;
    }
    if (!state || !Array.isArray(o.k)) continue;
    let target = state;
    for (let i = 0; i < o.k.length - 1; i++) {
      if (target == null || typeof target !== "object") break;
      target = target[o.k[i]];
    }
    if (target == null || typeof target !== "object") continue;
    const last = o.k[o.k.length - 1];
    if (o.kind === 1) target[last] = o.v;
    else if (o.kind === 2) {
      let arr = target[last];
      if (!Array.isArray(arr)) arr = target[last] = [];
      if (typeof o.i === "number" && o.i >= 0) arr.length = Math.min(arr.length, o.i);
      if (Array.isArray(o.v)) arr.push(...o.v);
      else if (o.v !== undefined) arr.push(o.v);
    } else if (o.kind === 3) delete target[last];
  }
  return state;
}

function workspaceFolder(wsDir: string): string | undefined {
  const w = readJsonFile(path.join(wsDir, "workspace.json"));
  const uri = typeof w?.folder === "string" ? w.folder : null;
  if (!uri || !uri.startsWith("file:")) return undefined;
  try {
    return fileURLToPath(uri);
  } catch {
    return undefined;
  }
}

function requestText(req: any): string {
  const m = req?.message;
  if (typeof m === "string") return m;
  if (typeof m?.text === "string") return m.text;
  if (Array.isArray(m?.parts)) return m.parts.map((p: any) => (typeof p?.text === "string" ? p.text : "")).join("");
  return "";
}

export async function readCopilot(ctx: Ctx): Promise<ProviderResult | null> {
  const files: { file: string; cwd?: string }[] = [];
  for (const user of editorUserDirs(ctx, EDITORS)) {
    const ws = path.join(user, "workspaceStorage");
    for (const e of listDir(ws)) {
      if (!e.isDirectory()) continue;
      const chat = path.join(ws, e.name, "chatSessions");
      if (!isDir(chat)) continue;
      const cwd = workspaceFolder(path.join(ws, e.name));
      for (const f of listDir(chat)) if (f.isFile() && /\.jsonl?$/.test(f.name)) files.push({ file: path.join(chat, f.name), cwd });
    }
    const empty = path.join(user, "globalStorage", "emptyWindowChatSessions");
    for (const f of listDir(empty)) if (f.isFile() && /\.jsonl?$/.test(f.name)) files.push({ file: path.join(empty, f.name) });
  }
  const cliRoot = path.join(ctx.home, ".copilot", "session-state");
  const cliFiles = isDir(cliRoot) ? walk(cliRoot, (n) => n.endsWith(".jsonl")) : [];
  if (!files.length && !cliFiles.length) return null;

  const r = emptyResult("copilot", "GitHub Copilot");
  const sessions = new Set<string>();
  const modelMessages = new Map<string, number>();
  const models = new Map<string, ModelUsage>();
  const tokenDays = new Set<string>();

  // 1. VS Code chat sessions.
  for (const { file, cwd } of files) {
    checkDeadline();
    try {
      if (fs.statSync(file).size > MAX_FILE) continue;
      const text = fs.readFileSync(file, "utf8");
      const s = file.endsWith(".jsonl") ? replayJournal(text) : parse(text);
      if (!s || !Array.isArray(s.requests)) continue;
      const sid = typeof s.sessionId === "string" ? s.sessionId : path.basename(file);
      if (cwd) r.cwds.add(cwd);
      for (const req of s.requests) {
        const ts = toMs(req?.timestamp ?? s.creationDate);
        if (!inYear(ts, ctx.year)) continue;
        const prompt = requestText(req);
        r.prompts.push({ ts, agent: "copilot", text: prompt, session: sid, cwd, slash: slashName(prompt) });
        r.days.add(localDate(ts));
        sessions.add(sid);
        const model = typeof req.modelId === "string" ? req.modelId.replace(/^copilot\//, "") : null;
        if (model) inc(modelMessages, model);
        if (Array.isArray(req.response))
          for (const part of req.response) {
            if (part?.kind === "toolInvocationSerialized") {
              const name = part.toolId ?? part.toolName;
              if (typeof name === "string") inc(r.tools, name);
            } else if (part?.kind === "textEditGroup") {
              const p = part.uri?.fsPath ?? part.uri?.path;
              if (typeof p === "string") r.edits.push({ ts, path: p });
            }
          }
      }
    } catch {
      // Skip a broken file.
    }
  }

  // 2. Copilot CLI events.
  for (const file of cliFiles) {
    const sid = path.basename(path.dirname(file));
    let cwd: string | undefined;
    let model = "unknown";
    try {
      for await (const line of lines(file)) {
        const o = parse(line);
        if (!o || typeof o !== "object" || typeof o.type !== "string") continue;
        const d = o.data ?? {};
        const ts = toMs(o.timestamp);
        if (o.type === "session.start") {
          const c = d.context?.cwd ?? d.cwd ?? d.workingDirectory;
          if (typeof c === "string") {
            cwd = c;
            r.cwds.add(c);
          }
          if (typeof d.selectedModel === "string") model = d.selectedModel;
          continue;
        }
        if (o.type === "session.model_change" && typeof d.newModel === "string") model = d.newModel;
        if (!inYear(ts, ctx.year)) continue;
        if (o.type === "user.message") {
          const text = typeof d.content === "string" ? d.content : "";
          r.prompts.push({ ts, agent: "copilot", text, session: sid, cwd, slash: slashName(text) });
          r.days.add(localDate(ts));
          sessions.add(sid);
          if (model !== "unknown") inc(modelMessages, model);
        } else if (o.type === "tool.execution_start" && typeof d.toolName === "string") {
          inc(r.tools, d.toolName);
          const fp = d.arguments?.path ?? d.arguments?.file_path;
          if (/edit|create|write/i.test(d.toolName) && typeof fp === "string") r.edits.push({ ts, path: fp });
        } else if (o.type === "session.shutdown" && d.modelMetrics && typeof d.modelMetrics === "object") {
          for (const [name, mm] of Object.entries<any>(d.modelMetrics)) {
            const u = mm?.usage ?? {};
            const cacheRead = num(u.cacheReadTokens);
            const input = num(u.inputTokens);
            const fresh = addUsage(models, name, {
              // Assumed to include cache reads, like the OpenAI usage format.
              input: Math.max(0, input - cacheRead),
              output: num(u.outputTokens),
              cacheRead,
              cacheWrite: num(u.cacheWriteTokens),
              messages: num(mm?.requests?.count) || 1,
            });
            tokenDays.add(localDate(ts));
            inc(r.dayTokens, localDate(ts), fresh);
            r.days.add(localDate(ts));
          }
        }
      }
    } catch {
      // Skip a broken file.
    }
  }

  r.sessions = sessions.size;
  r.tokenWindow = windowOf(tokenDays);
  if (r.tokenWindow) {
    r.usage = models;
    r.note = files.length ? "Token counts cover Copilot CLI only. VS Code chat does not keep full counts on disk." : null;
  } else {
    r.usage = null;
    r.modelMessages = modelMessages;
    r.note = "GitHub Copilot does not keep full token counts on disk.";
  }
  if (r.usage) r.modelMessages = new Map([...modelMessages].filter(([k]) => !models.has(k)));
  return r;
}
