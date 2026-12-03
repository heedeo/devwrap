// Small shared helpers. No dependencies beyond Node built-ins.
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import os from "node:os";
import type { AgentId, DateWindow, Gap, TokenCounts } from "./types.js";

export interface Ctx {
  year: number;
  home: string;
  /** true when the caller passed `home`. Env overrides are then ignored. */
  isolated: boolean;
}

/** One prompt the human typed. Text stays in memory only. */
export interface Prompt {
  ts: number; // epoch ms
  agent: AgentId;
  text: string;
  session: string;
  cwd?: string;
  /** Slash command name, e.g. "/review". Set when the prompt is a command. */
  slash?: string;
}

export interface ModelUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  messages: number;
  /** Cost reported by the tool itself (OpenCode). Used when > 0. */
  reportedCost: number;
}

/** An edit the agent made. `path` stays in memory only. */
export interface FileEdit {
  ts: number;
  path: string;
}

/** Lines an agent wrote at a point in time. Used for the split window. */
export interface LineEvent {
  ts: number;
  lines: number;
}

/** What every provider returns. Raw data for one agent, year-filtered. */
export interface ProviderResult {
  id: AgentId;
  name: string;
  prompts: Prompt[];
  /** Session count. */
  sessions: number;
  /** Local days with any data (prompts or token usage). */
  days: Set<string>;
  /** Per-model usage. null when the tool keeps no token counts on disk. */
  usage: Map<string, ModelUsage> | null;
  /** Model message counts for tools without tokens (Cursor). */
  modelMessages?: Map<string, number>;
  tokenWindow: DateWindow | null;
  tools: Map<string, number>;
  edits: FileEdit[];
  lines: LineEvent[];
  cwds: Set<string>;
  note: string | null;
  gaps: Gap[];
  tips: string[];
  /** Images the user pasted into prompts, where the format shows them. */
  images: number;
  /** Fresh tokens (input + output, no cache) per local day. For the per-day share counts. */
  dayTokens: Map<string, number>;
}

export function emptyResult(id: AgentId, name: string): ProviderResult {
  return {
    id,
    name,
    prompts: [],
    sessions: 0,
    days: new Set(),
    usage: null,
    tokenWindow: null,
    tools: new Map(),
    edits: [],
    lines: [],
    cwds: new Set(),
    note: null,
    gaps: [],
    tips: [],
    images: 0,
    dayTokens: new Map(),
  };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Local-time YYYY-MM-DD. */
export function localDate(ts: number | Date): string {
  const d = typeof ts === "number" ? new Date(ts) : ts;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local-time HH:MM. */
export function localTime(ts: number): string {
  const d = new Date(ts);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function inYear(ts: number, year: number): boolean {
  return Number.isFinite(ts) && new Date(ts).getFullYear() === year;
}

/** Parse a timestamp that may be ISO, epoch seconds or epoch ms. */
export function toMs(v: unknown): number {
  if (typeof v === "number") return v < 1e12 ? v * 1000 : v;
  if (typeof v === "string") {
    if (/^\d+(\.\d+)?$/.test(v)) return toMs(Number(v));
    return Date.parse(v);
  }
  return NaN;
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return localDate(new Date(y, m - 1, d + n));
}

export function windowOf(days: Iterable<string>): DateWindow | null {
  let from: string | null = null;
  let to: string | null = null;
  for (const d of days) {
    if (from === null || d < from) from = d;
    if (to === null || d > to) to = d;
  }
  return from && to ? { from, to } : null;
}

export function exists(p: string): boolean {
  try {
    fs.accessSync(p);
    return true;
  } catch {
    return false;
  }
}

export function isDir(p: string): boolean {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** Recursive file walk. Skips symlinks and unreadable folders. */
export function walk(dir: string, match: (name: string) => boolean, out: string[] = []): string[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, match, out);
    else if (e.isFile() && match(e.name)) out.push(p);
  }
  return out;
}

/** Thrown when collect() runs past its time limit. `code` is "COLLECT_TIMEOUT". */
export class CollectTimeoutError extends Error {
  readonly code = "COLLECT_TIMEOUT";
  constructor(readonly step: string, readonly ms: number) {
    super(`Reading local history took longer than ${Math.round(ms / 1000)} s (step: ${step}).`);
    this.name = "CollectTimeoutError";
  }
}

// One deadline for the running collect() call. Long loops call checkDeadline()
// so a slow file or a slow pass cannot spin forever.
let deadline = Infinity;
let deadlineMs = 0;
let step = "start";
export function setDeadline(ms: number) {
  deadlineMs = ms;
  deadline = Number.isFinite(ms) && ms > 0 ? Date.now() + ms : Infinity;
  step = "start";
}
export function setStep(s: string) {
  step = s;
}
export function currentStep() {
  return step;
}
export function checkDeadline() {
  if (Date.now() > deadline) throw new CollectTimeoutError(step, deadlineMs);
}
export function isTimeout(e: unknown): e is CollectTimeoutError {
  return e instanceof CollectTimeoutError;
}

/** Stream the lines of a text file. Reads only the bytes present at open time. */
export async function* lines(file: string): AsyncGenerator<string> {
  // A file that grows while we read it (a live session) must not keep us
  // reading forever, so stop at the size it had when we opened it.
  let size = 0;
  try {
    size = fs.statSync(file).size;
  } catch {
    return;
  }
  if (size === 0) return;
  const stream = fs.createReadStream(file, { encoding: "utf8", start: 0, end: size - 1 });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  let n = 0;
  try {
    for await (const line of rl) {
      if ((++n & 1023) === 0) checkDeadline();
      yield line;
    }
  } finally {
    rl.close();
    stream.destroy();
  }
}

export function parse(line: string): any {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

export function inc<K>(m: Map<K, number>, k: K, n = 1) {
  m.set(k, (m.get(k) ?? 0) + n);
}

export function top<K>(m: Map<K, number>, n: number): [K, number][] {
  return [...m.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).slice(0, n);
}

export function round(n: number, digits = 0): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

export function median(nums: number[]): number {
  if (!nums.length) return 0;
  const s = [...nums].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Count lines in a string the way an editor shows them. "" is 0 lines. */
export function countLines(s: unknown): number {
  if (typeof s !== "string" || s.length === 0) return 0;
  let n = 1;
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) === 10) n++;
  if (s.endsWith("\n")) n--;
  return n;
}

/** Model key suffix for usage whose cost the tool reported itself. */
export const REPORTED = "\u0000reported";

export function emptyUsage(): ModelUsage {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, messages: 0, reportedCost: 0 };
}

/** Adds usage to a model. Returns the fresh tokens added (input + output). */
export function addUsage(m: Map<string, ModelUsage>, model: string, u: Partial<ModelUsage>): number {
  let cur = m.get(model);
  if (!cur) m.set(model, (cur = emptyUsage()));
  cur.input += u.input ?? 0;
  cur.output += u.output ?? 0;
  cur.cacheRead += u.cacheRead ?? 0;
  cur.cacheWrite += u.cacheWrite ?? 0;
  cur.messages += u.messages ?? 0;
  cur.reportedCost += u.reportedCost ?? 0;
  return (u.input ?? 0) + (u.output ?? 0);
}

export function sumTokens(m: Map<string, ModelUsage>): TokenCounts {
  const t = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  for (const u of m.values()) {
    t.input += u.input;
    t.output += u.output;
    t.cacheRead += u.cacheRead;
    t.cacheWrite += u.cacheWrite;
  }
  return t;
}

export const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

/** Prompt slash command name, or undefined. "/Users/x" (a path) is not a command. */
export function slashName(text: string): string | undefined {
  const m = /^\/([A-Za-z][\w:.-]*)(?=\s|$)/.exec(text.trimStart());
  return m ? "/" + m[1] : undefined;
}

/**
 * Open a SQLite file read-only with node:sqlite. If the open or a probe query
 * fails (for example a lock), copy the db, -wal and -shm to a temp folder and
 * open the copy. The caller must call `close()`.
 */
export async function openSqlite(file: string, probe: string): Promise<{ db: any; close: () => void } | null> {
  const sqlite = await loadSqlite();
  if (!sqlite) return null;
  try {
    const db = new sqlite.DatabaseSync(file, { readOnly: true });
    try {
      db.prepare(probe).get();
      return { db, close: () => db.close() };
    } catch {
      db.close();
    }
  } catch {
    // fall through to copy
  }
  let tmp: string | null = null;
  try {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "codewrapped-"));
    const base = path.join(tmp, "copy.db");
    fs.copyFileSync(file, base);
    for (const ext of ["-wal", "-shm"]) if (exists(file + ext)) fs.copyFileSync(file + ext, base + ext);
    const db = new sqlite.DatabaseSync(base);
    db.prepare(probe).get();
    const dir = tmp;
    return {
      db,
      close: () => {
        try {
          db.close();
        } finally {
          fs.rmSync(dir, { recursive: true, force: true });
        }
      },
    };
  } catch {
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
    return null;
  }
}

let sqliteMod: any = undefined;
async function loadSqlite(): Promise<any> {
  if (sqliteMod !== undefined) return sqliteMod;
  // node:sqlite prints an ExperimentalWarning on some Node versions. Hide only that one.
  const orig = process.emitWarning;
  process.emitWarning = function (this: unknown, warning: any, ...rest: any[]) {
    const msg = typeof warning === "string" ? warning : warning?.message;
    const type = typeof rest[0] === "string" ? rest[0] : rest[0]?.type ?? warning?.name;
    if (type === "ExperimentalWarning" && /sqlite/i.test(String(msg))) return;
    return (orig as any).call(process, warning, ...rest);
  } as typeof process.emitWarning;
  try {
    sqliteMod = await import("node:sqlite");
  } catch {
    sqliteMod = null;
  } finally {
    process.emitWarning = orig;
  }
  return sqliteMod;
}

/** Run async tasks with a fixed concurrency. */
export async function pool<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
  return out;
}

/** Strip placeholders that tools insert for pasted content and images. */
export function cleanPromptText(s: string): string {
  return s
    .replace(/\[(?:Pasted text|Image|Pasted image) #\d+[^\]\n]{0,80}\]/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Text used for word and rage analysis: cleaned and capped, so one huge paste stays cheap. */
export const ANALYSIS_CHARS = 20_000;
export function analysisText(s: string): string {
  return cleanPromptText(s.length > ANALYSIS_CHARS * 2 ? s.slice(0, ANALYSIS_CHARS * 2) : s).slice(0, ANALYSIS_CHARS);
}

/** Remove trailing characters in `set` with a plain loop (no regex backtracking). */
export function trimEndChars(s: string, set: string): string {
  let i = s.length;
  while (i > 0 && set.includes(s[i - 1])) i--;
  return s.slice(0, i);
}

/** Remove leading characters in `set`. */
export function trimStartChars(s: string, set: string): string {
  let i = 0;
  while (i < s.length && set.includes(s[i])) i++;
  return s.slice(i);
}

/** Base folder that holds VS Code style app data ("Code", "Cursor", ...). */
export function appDataBase(ctx: Ctx): string {
  if (process.platform === "darwin") return path.join(ctx.home, "Library", "Application Support");
  if (process.platform === "win32")
    return !ctx.isolated && process.env.APPDATA ? process.env.APPDATA : path.join(ctx.home, "AppData", "Roaming");
  return !ctx.isolated && process.env.XDG_CONFIG_HOME ? process.env.XDG_CONFIG_HOME : path.join(ctx.home, ".config");
}

/** `<base>/<variant>/User` folders that exist, for the given editor variants. */
export function editorUserDirs(ctx: Ctx, variants: string[]): string[] {
  const base = appDataBase(ctx);
  return variants.map((v) => path.join(base, v, "User")).filter(isDir);
}

export function readJsonFile(file: string): any {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

export function listDir(dir: string): fs.Dirent[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}
