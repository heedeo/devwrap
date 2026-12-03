// Cline, Roo Code and Kilo Code. All three use the same task layout:
// <editor>/User/globalStorage/<extension id>/tasks/<taskId>/ui_messages.json.
// Cline also has ~/.cline/data/tasks/. Best effort, fail safe.
import fs from "node:fs";
import path from "node:path";
import type { AgentId } from "../types.js";
import {
  addUsage,
  checkDeadline,
  editorUserDirs,
  emptyResult,
  inc,
  inYear,
  isDir,
  listDir,
  localDate,
  num,
  readJsonFile,
  slashName,
  toMs,
  windowOf,
  REPORTED,
  type Ctx,
  type ModelUsage,
  type ProviderResult,
} from "../util.js";

const EDITORS = ["Code", "Code - Insiders", "VSCodium", "Cursor", "Windsurf"];
const EDIT_TOOLS = new Set(["editedExistingFile", "newFileCreated", "fileEdited", "appliedDiff", "insertContent", "searchAndReplace"]);
const MAX_FILE = 64 * 1024 * 1024;

export interface ClineFlavor {
  id: AgentId;
  name: string;
  extIds: string[];
  /** Extra task folders outside the editor (Cline CLI). */
  extra?: (ctx: Ctx) => string[];
}

export const CLINE: ClineFlavor = {
  id: "cline",
  name: "Cline",
  extIds: ["saoudrizwan.claude-dev"],
  extra: (ctx) => [path.join(ctx.home, ".cline", "data", "tasks")],
};
export const ROO: ClineFlavor = { id: "roo", name: "Roo Code", extIds: ["rooveterinaryinc.roo-cline"] };
export const KILO: ClineFlavor = { id: "kilo", name: "Kilo Code", extIds: ["kilocode.kilo-code"] };

export function clineTaskDirs(ctx: Ctx, flavor: ClineFlavor): string[] {
  const dirs: string[] = [];
  for (const user of editorUserDirs(ctx, EDITORS))
    for (const ext of flavor.extIds) dirs.push(path.join(user, "globalStorage", ext, "tasks"));
  if (flavor.extra) dirs.push(...flavor.extra(ctx));
  return [...new Set(dirs)].filter(isDir);
}

function parseJson(s: unknown): any {
  if (typeof s !== "string" || s.length > 1_000_000) return null;
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

export async function readClineFamily(ctx: Ctx, flavor: ClineFlavor): Promise<ProviderResult | null> {
  const roots = clineTaskDirs(ctx, flavor);
  if (!roots.length) return null;
  const r = emptyResult(flavor.id, flavor.name);
  const models = new Map<string, ModelUsage>();
  const tokenDays = new Set<string>();
  const seenTasks = new Set<string>();

  for (const root of roots) {
    for (const task of listDir(root)) {
      if (!task.isDirectory() || seenTasks.has(task.name)) continue;
      checkDeadline();
      const dir = path.join(root, task.name);
      const file = path.join(dir, "ui_messages.json");
      try {
        if (fs.statSync(file).size > MAX_FILE) continue;
      } catch {
        continue;
      }
      const msgs = readJsonFile(file);
      if (!Array.isArray(msgs)) continue;
      seenTasks.add(task.name);
      const meta = readJsonFile(path.join(dir, "task_metadata.json"));
      const usageList = Array.isArray(meta?.model_usage) ? meta.model_usage : [];
      const lastModel = usageList.length ? usageList[usageList.length - 1]?.model_id : null;
      const model = typeof lastModel === "string" && lastModel ? lastModel : "unknown";
      let active = false;
      for (const m of msgs) {
        if (!m || typeof m !== "object") continue;
        const ts = toMs(m.ts);
        if (!inYear(ts, ctx.year)) continue;
        const day = localDate(ts);
        active = true;
        r.days.add(day);
        if (m.type === "say" && (m.say === "task" || m.say === "user_feedback")) {
          const text = typeof m.text === "string" ? m.text : "";
          r.prompts.push({ ts, agent: flavor.id, text, session: task.name, slash: slashName(text) });
          // Cline keeps pasted images as data URLs on the user's message.
          if (Array.isArray(m.images)) r.images += m.images.length;
          continue;
        }
        if (m.type === "say" && m.say === "api_req_started") {
          const info = parseJson(m.text);
          if (!info) continue;
          const u = {
            input: num(info.tokensIn),
            output: num(info.tokensOut),
            cacheRead: num(info.cacheReads),
            cacheWrite: num(info.cacheWrites),
          };
          if (!u.input && !u.output && !u.cacheRead && !u.cacheWrite) continue;
          const cost = num(info.cost);
          inc(r.dayTokens, day, addUsage(models, cost > 0 ? model + REPORTED : model, { ...u, messages: 1, reportedCost: cost }));
          tokenDays.add(day);
          continue;
        }
        if ((m.say === "tool" || m.ask === "tool") && typeof m.text === "string") {
          const t = parseJson(m.text);
          if (!t || typeof t.tool !== "string") continue;
          inc(r.tools, t.tool);
          if (EDIT_TOOLS.has(t.tool) && typeof t.path === "string") r.edits.push({ ts, path: t.path });
        } else if (m.ask === "command" || m.say === "command") inc(r.tools, "execute_command");
      }
      if (active) r.sessions++;
    }
  }
  r.tokenWindow = windowOf(tokenDays);
  r.usage = r.tokenWindow ? models : null;
  if (!r.usage) r.note = `${flavor.name} kept no token counts for this year.`;
  return r;
}
