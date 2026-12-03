// Cursor IDE. Reads the global state.vscdb with node:sqlite, including the WAL.
// Cursor does not keep token counts on disk, so tokens and cost stay null.
import path from "node:path";
import {
  checkDeadline,
  emptyResult,
  exists,
  inc,
  inYear,
  localDate,
  openSqlite,
  parse,
  slashName,
  toMs,
  type Ctx,
  type ProviderResult,
} from "../util.js";

export function cursorDbPath(ctx: Ctx): string {
  const rel = path.join("Cursor", "User", "globalStorage", "state.vscdb");
  if (process.platform === "darwin") return path.join(ctx.home, "Library", "Application Support", rel);
  if (process.platform === "win32") {
    const appData = !ctx.isolated && process.env.APPDATA ? process.env.APPDATA : path.join(ctx.home, "AppData", "Roaming");
    return path.join(appData, rel);
  }
  const cfg = !ctx.isolated && process.env.XDG_CONFIG_HOME ? process.env.XDG_CONFIG_HOME : path.join(ctx.home, ".config");
  return path.join(cfg, rel);
}

const EDIT_TOOL = /^(edit_file|search_replace|write|create_file|apply_patch)/i;

export async function readCursor(ctx: Ctx, dbPath = cursorDbPath(ctx)): Promise<ProviderResult | null> {
  if (!exists(dbPath)) return null;
  const h = await openSqlite(dbPath, "SELECT 1 FROM cursorDiskKV LIMIT 1");
  if (!h) return null;
  const r = emptyResult("cursor", "Cursor");
  try {
    const db = h.db;
    const V = "CAST(value AS TEXT)";

    // Sessions: composerData rows. Select only the fields needed.
    const composers = new Map<string, { model: string | null; cwd: string | null; inYear: boolean }>();
    const cq = db.prepare(
      `SELECT key,
        json_extract(${V}, '$.createdAt') AS created,
        json_extract(${V}, '$.totalLinesAdded') AS added,
        json_extract(${V}, '$.modelConfig.modelName') AS model,
        json_extract(${V}, '$.workspaceIdentifier.uri.fsPath') AS cwd
       FROM cursorDiskKV WHERE key LIKE 'composerData:%' AND json_valid(${V})`,
    );
    for (const row of cq.iterate() as Iterable<any>) {
      const id = String(row.key).slice("composerData:".length);
      const ts = toMs(row.created);
      const yes = inYear(ts, ctx.year);
      const model = typeof row.model === "string" && row.model && row.model !== "default" ? row.model : null;
      const cwd = typeof row.cwd === "string" && row.cwd ? row.cwd : null;
      composers.set(id, { model, cwd, inYear: yes });
      if (!yes) continue;
      r.sessions++;
      r.days.add(localDate(ts));
      const added = typeof row.added === "number" && row.added > 0 ? row.added : 0;
      if (added) r.lines.push({ ts, lines: added });
      if (cwd) r.cwds.add(cwd);
    }

    // Bubbles: one row at a time. Text only for user bubbles (type 1),
    // params only for edit tools, so large tool results never load.
    const bq = db.prepare(
      `SELECT key,
        json_extract(${V}, '$.type') AS type,
        json_extract(${V}, '$.createdAt') AS created,
        CASE WHEN json_extract(${V}, '$.type') = 1 THEN json_extract(${V}, '$.text') END AS text,
        json_extract(${V}, '$.toolFormerData.name') AS tool,
        CASE WHEN json_extract(${V}, '$.toolFormerData.name') LIKE 'edit%'
               OR json_extract(${V}, '$.toolFormerData.name') LIKE 'write%'
               OR json_extract(${V}, '$.toolFormerData.name') LIKE 'search_replace%'
               OR json_extract(${V}, '$.toolFormerData.name') LIKE 'create_file%'
          THEN json_extract(${V}, '$.toolFormerData.params') END AS params
       FROM cursorDiskKV WHERE key LIKE 'bubbleId:%' AND json_valid(${V})`,
    );
    const modelMessages = new Map<string, number>();
    let n = 0;
    for (const row of bq.iterate() as Iterable<any>) {
      if ((++n & 1023) === 0) checkDeadline();
      const ts = toMs(row.created);
      if (!inYear(ts, ctx.year)) continue;
      const composerId = String(row.key).split(":")[1] ?? "";
      const comp = composers.get(composerId);
      if (row.type === 1) {
        const text = typeof row.text === "string" ? row.text : "";
        r.prompts.push({ ts, agent: "cursor", text, session: composerId, cwd: comp?.cwd ?? undefined, slash: slashName(text) });
        r.days.add(localDate(ts));
        if (comp?.model) inc(modelMessages, comp.model);
      }
      if (typeof row.tool === "string" && row.tool) {
        inc(r.tools, row.tool);
        if (EDIT_TOOL.test(row.tool) && row.params != null) {
          const p = typeof row.params === "string" ? parse(row.params) : row.params;
          const rel = p && typeof p === "object" ? p.relativeWorkspacePath ?? p.targetFile ?? p.target_file ?? p.path : null;
          if (typeof rel === "string" && rel) {
            const full = comp?.cwd && !path.isAbsolute(rel) ? path.join(comp.cwd, rel) : rel;
            r.edits.push({ ts, path: full });
          }
        }
      }
    }
    // Models: count prompts per composer model. Fall back to sessions per model.
    if (!modelMessages.size) for (const c of composers.values()) if (c.inYear && c.model) inc(modelMessages, c.model);
    r.modelMessages = modelMessages;
  } finally {
    h.close();
  }
  r.usage = null;
  r.note = "Cursor does not keep token counts on disk.";
  return r;
}
