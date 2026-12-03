// OpenCode. Reads every opencode*.db (session, message and part tables).
import fs from "node:fs";
import path from "node:path";
import {
  addUsage,
  checkDeadline,
  emptyResult,
  inc,
  inYear,
  isDir,
  localDate,
  num,
  openSqlite,
  slashName,
  toMs,
  windowOf,
  REPORTED,
  type Ctx,
  type ModelUsage,
  type ProviderResult,
} from "../util.js";

export function opencodeDirs(ctx: Ctx): string[] {
  const dirs: string[] = [];
  if (!ctx.isolated) {
    if (process.env.OPENCODE_DATA_DIR) dirs.push(process.env.OPENCODE_DATA_DIR);
    if (process.env.XDG_DATA_HOME) dirs.push(path.join(process.env.XDG_DATA_HOME, "opencode"));
  }
  dirs.push(path.join(ctx.home, ".local", "share", "opencode"));
  return [...new Set(dirs.map((d) => path.resolve(d)))].filter(isDir);
}

const EDIT_TOOLS = new Set(["edit", "write", "patch", "multiedit", "apply_patch"]);
export { REPORTED };

export async function readOpencode(ctx: Ctx): Promise<ProviderResult | null> {
  const dbs: string[] = [];
  for (const d of opencodeDirs(ctx)) {
    try {
      for (const f of fs.readdirSync(d)) if (/^opencode.*\.db$/.test(f)) dbs.push(path.join(d, f));
    } catch {
      // unreadable folder
    }
  }
  if (!dbs.length) return null;
  const r = emptyResult("opencode", "OpenCode");
  const models = new Map<string, ModelUsage>();
  const tokenDays = new Set<string>();
  const seenSessions = new Set<string>();
  const seenMessages = new Set<string>();
  let opened = 0;

  for (const file of dbs) {
    const h = await openSqlite(file, "SELECT 1 FROM message LIMIT 1");
    if (!h) continue;
    opened++;
    try {
      const db = h.db;
      // Sessions. Subagent sessions (parent_id set) are not human sessions.
      const sub = new Set<string>();
      const cwdOf = new Map<string, string>();
      for (const s of db
        .prepare("SELECT id, parent_id, directory, time_created, summary_additions FROM session")
        .iterate() as Iterable<any>) {
        const id = String(s.id);
        if (typeof s.directory === "string" && s.directory) cwdOf.set(id, s.directory);
        if (s.parent_id) sub.add(id);
        if (seenSessions.has(id)) continue;
        seenSessions.add(id);
        const ts = toMs(s.time_created);
        if (!inYear(ts, ctx.year)) continue;
        if (!s.parent_id) r.sessions++;
        if (typeof s.directory === "string" && s.directory) r.cwds.add(s.directory);
        const added = num(s.summary_additions);
        if (added) r.lines.push({ ts, lines: added });
      }

      // User prompt text lives in text parts. Skip synthetic parts.
      const textOf = new Map<string, string>();
      for (const p of db
        .prepare(
          `SELECT p.message_id AS mid, json_extract(p.data, '$.text') AS text
           FROM part p JOIN message m ON m.id = p.message_id
           WHERE json_valid(p.data) AND json_valid(m.data)
             AND json_extract(m.data, '$.role') = 'user'
             AND json_extract(p.data, '$.type') = 'text'
             AND coalesce(json_extract(p.data, '$.synthetic'), 0) = 0`,
        )
        .iterate() as Iterable<any>) {
        if (typeof p.text !== "string") continue;
        const k = String(p.mid);
        textOf.set(k, textOf.has(k) ? textOf.get(k) + "\n" + p.text : p.text);
      }

      for (const m of db
        .prepare(
          `SELECT id, session_id, time_created,
             json_extract(data, '$.role') AS role,
             json_extract(data, '$.modelID') AS model,
             json_extract(data, '$.cost') AS cost,
             json_extract(data, '$.tokens.input') AS tin,
             json_extract(data, '$.tokens.output') AS tout,
             json_extract(data, '$.tokens.reasoning') AS treason,
             json_extract(data, '$.tokens.cache.read') AS tcr,
             json_extract(data, '$.tokens.cache.write') AS tcw,
             json_extract(data, '$.time.created') AS created
           FROM message WHERE json_valid(data)`,
        )
        .iterate() as Iterable<any>) {
        if ((seenMessages.size & 1023) === 0) checkDeadline();
        const id = String(m.id);
        if (seenMessages.has(id)) continue;
        seenMessages.add(id);
        const ts = toMs(m.created ?? m.time_created);
        if (!inYear(ts, ctx.year)) continue;
        const sid = String(m.session_id);
        if (m.role === "user") {
          if (sub.has(sid)) continue;
          const text = textOf.get(id) ?? "";
          r.prompts.push({ ts, agent: "opencode", text, session: sid, cwd: cwdOf.get(sid), slash: slashName(text) });
          r.days.add(localDate(ts));
        } else if (m.role === "assistant") {
          const u = {
            input: num(m.tin),
            output: num(m.tout) + num(m.treason),
            cacheRead: num(m.tcr),
            cacheWrite: num(m.tcw),
          };
          if (!u.input && !u.output && !u.cacheRead && !u.cacheWrite) continue;
          const model = typeof m.model === "string" && m.model ? m.model : "unknown";
          const cost = num(m.cost);
          const fresh = addUsage(models, cost > 0 ? model + REPORTED : model, { ...u, messages: 1, reportedCost: cost });
          const day = localDate(ts);
          tokenDays.add(day);
          inc(r.dayTokens, day, fresh);
          r.days.add(day);
        }
      }

      // Tools and edited files from tool parts.
      for (const p of db
        .prepare(
          `SELECT time_created,
             json_extract(data, '$.tool') AS tool,
             json_extract(data, '$.state.input.filePath') AS fp
           FROM part WHERE json_valid(data) AND json_extract(data, '$.type') = 'tool'`,
        )
        .iterate() as Iterable<any>) {
        const ts = toMs(p.time_created);
        if (!inYear(ts, ctx.year) || typeof p.tool !== "string") continue;
        inc(r.tools, p.tool);
        if (EDIT_TOOLS.has(p.tool) && typeof p.fp === "string" && p.fp) r.edits.push({ ts, path: p.fp });
      }
    } catch {
      // A schema we do not know. Keep what we have.
    } finally {
      h.close();
    }
  }
  if (!opened) return null;
  r.tokenWindow = windowOf(tokenDays);
  r.usage = r.tokenWindow ? models : null;
  return r;
}
