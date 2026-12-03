// What the user built: a name, a kind and a short stack per project folder.
// Reads only small manifest files at the root and one level down. Never
// reads source code. Each project gets a 50 ms budget for file reads.
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { Stats } from "./types.js";

export interface ProjectInfo {
  name: string;
  kind: string | null;
  stack: string[];
}

const BUDGET_MS = 50;
const MANIFESTS = [
  "package.json",
  "Cargo.toml",
  "pyproject.toml",
  "requirements.txt",
  "manifest.json",
  "wrangler.toml",
  "wrangler.jsonc",
  "wrangler.json",
  "go.mod",
  "Package.swift",
];
const SKIP_DIRS = new Set(["node_modules", "dist", "build", "out", "target", "vendor", "venv", ".venv", "coverage", "__pycache__"]);
const GENERIC = new Set([
  "web", "app", "apps", "frontend", "backend", "client", "server", "my-app", "myapp", "my-project", "untitled", "project",
  "test", "tests", "demo", "site", "website", "api", "root", "monorepo", "workspace", "main", "src", "code", "repo",
  "starter", "template", "example", "hello-world", "next-app", "vite-project", "react-app",
]);
const TEMPLATE_HEADING =
  /welcome to|getting started|create[- ]react[- ]app|create[- ]next[- ]app|this is a|template|^readme$|^project$|^about$|^introduction$|^overview$/i;

/** Read at most `max` bytes of a file as UTF-8. */
function readSmall(file: string, max = 64 * 1024): string | null {
  let fd: number | null = null;
  try {
    const st = fs.statSync(file);
    if (!st.isFile()) return null;
    fd = fs.openSync(file, "r");
    const buf = Buffer.alloc(Math.min(max, st.size));
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    return buf.subarray(0, n).toString("utf8");
  } catch {
    return null;
  } finally {
    if (fd !== null) fs.closeSync(fd);
  }
}

function list(dir: string): fs.Dirent[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

function json(s: string | null): any {
  if (!s) return null;
  try {
    // Strip comments for jsonc. Simple and good enough for small config files.
    return JSON.parse(s.replace(/^\s*\/\/.*$/gm, ""));
  } catch {
    return null;
  }
}

/** [package] / [project] name from a TOML file, without a TOML parser. */
function tomlName(s: string | null, table: string): string | null {
  if (!s) return null;
  const i = s.indexOf(`[${table}]`);
  if (i < 0) return null;
  const rest = s.slice(i + table.length + 2);
  const end = rest.search(/^\[/m);
  const body = end >= 0 ? rest.slice(0, end) : rest;
  const m = /^\s*name\s*=\s*["']([^"'\n]{1,80})["']/m.exec(body);
  return m ? m[1] : null;
}

function readmeTitle(dir: string): string | null {
  const s = readSmall(path.join(dir, "README.md"), 4096) ?? readSmall(path.join(dir, "readme.md"), 4096);
  if (!s) return null;
  const m = /^# +(.{1,200})$/m.exec(s);
  if (!m) return null;
  const t = m[1]
    .replace(/!\[[^\]]{0,200}\]\([^)]{0,500}\)/g, "") // images, badges
    .replace(/\[([^\]]{0,200})\]\([^)]{0,500}\)/g, "$1") // links
    .replace(/<[^>]{0,200}>/g, "")
    .replace(/[`*_]/g, "")
    .replace(/[^\p{L}\p{N}\s.:&+'-]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!t || t.length > 40 || TEMPLATE_HEADING.test(t)) return null;
  return t;
}

function stripScope(name: string): string {
  return name.replace(/^@[^/]+\//, "");
}

const isGeneric = (n: string) => GENERIC.has(n.toLowerCase());

function remoteName(dir: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      "git",
      ["-C", dir, "config", "--get", "remote.origin.url"],
      { encoding: "utf8", timeout: 3000, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } },
      (err, out) => {
        if (err || !out) return resolve(null);
        const url = out.trim().replace(/\/+$/, "");
        const last = url.slice(Math.max(url.lastIndexOf("/"), url.lastIndexOf(":")) + 1).replace(/\.git$/, "");
        resolve(last && /^[\w.-]{1,80}$/.test(last) ? last : null);
      },
    );
  });
}

interface Facts {
  deps: Set<string>;
  pyText: string;
  names: string[];
  hasBin: boolean;
  cargo: boolean;
  goMod: boolean;
  swift: boolean;
  xcode: boolean;
  chromeExt: boolean;
  wrangler: boolean;
  python: boolean;
  tsconfig: boolean;
  supabaseDir: boolean;
  htmlOnly: boolean;
}

function gather(dir: string, started: number): { facts: Facts; rootName: string | null } {
  const f: Facts = {
    deps: new Set(),
    pyText: "",
    names: [],
    hasBin: false,
    cargo: false,
    goMod: false,
    swift: false,
    xcode: false,
    chromeExt: false,
    wrangler: false,
    python: false,
    tsconfig: false,
    supabaseDir: false,
    htmlOnly: false,
  };
  let rootName: string | null = null;
  const over = () => Date.now() - started > BUDGET_MS;

  const scan = (d: string, isRoot: boolean) => {
    const entries = list(d);
    const names = new Set(entries.map((e) => e.name));
    for (const e of entries) {
      if (e.isDirectory() && e.name.endsWith(".xcodeproj")) f.xcode = true;
      if (e.isDirectory() && e.name === "supabase") f.supabaseDir = true;
      if (e.name === "tsconfig.json") f.tsconfig = true;
    }
    for (const m of MANIFESTS) {
      if (!names.has(m) || over()) continue;
      const p = path.join(d, m);
      if (m === "package.json") {
        const pkg = json(readSmall(p));
        if (!pkg || typeof pkg !== "object") continue;
        for (const k of ["dependencies", "devDependencies", "peerDependencies"])
          if (pkg[k] && typeof pkg[k] === "object") for (const dep of Object.keys(pkg[k])) f.deps.add(dep);
        if (pkg.bin) f.hasBin = true;
        if (typeof pkg.name === "string") {
          f.names.push(pkg.name);
          if (isRoot && !rootName) rootName = stripScope(pkg.name);
        }
      } else if (m === "Cargo.toml") {
        f.cargo = true;
        const n = tomlName(readSmall(p), "package");
        if (n) {
          f.names.push(n);
          if (isRoot && !rootName) rootName = n;
        }
      } else if (m === "pyproject.toml") {
        f.python = true;
        const s = readSmall(p) ?? "";
        f.pyText += "\n" + s.toLowerCase();
        const n = tomlName(s, "project") ?? tomlName(s, "tool.poetry");
        if (n) {
          f.names.push(n);
          if (isRoot && !rootName) rootName = n;
        }
      } else if (m === "requirements.txt") {
        f.python = true;
        f.pyText += "\n" + (readSmall(p) ?? "").toLowerCase();
      } else if (m === "manifest.json") {
        const mf = json(readSmall(p));
        if (mf && typeof mf === "object" && "manifest_version" in mf) f.chromeExt = true;
      } else if (m.startsWith("wrangler")) f.wrangler = true;
      else if (m === "go.mod") f.goMod = true;
      else if (m === "Package.swift") f.swift = true;
    }
    return entries;
  };

  const rootEntries = scan(dir, true);
  let dirs = 0;
  for (const e of rootEntries) {
    if (over() || dirs >= 20) break;
    if (!e.isDirectory() || e.name.startsWith(".") || SKIP_DIRS.has(e.name)) continue;
    dirs++;
    scan(path.join(dir, e.name), false);
  }
  const files = rootEntries.filter((e) => e.isFile()).map((e) => e.name.toLowerCase());
  f.htmlOnly =
    files.some((n) => n.endsWith(".html")) &&
    !f.deps.size &&
    !f.python &&
    !f.cargo &&
    !f.goMod &&
    files.every((n) => /\.(html|css|js|svg|png|jpe?g|gif|ico|webp|md|txt|json)$/.test(n) || n.startsWith("."));
  return { facts: f, rootName };
}

const has = (f: Facts, ...deps: string[]) => deps.some((d) => f.deps.has(d));
const hasPrefix = (f: Facts, prefix: string) => [...f.deps].some((d) => d.startsWith(prefix));
const pyHas = (f: Facts, ...mods: string[]) => mods.some((m) => new RegExp(`(^|[\\s"',\\[])${m.replace(/[.]/g, "\\.")}([\\s"'<>=~!\\[,;]|$)`, "m").test(f.pyText));

export function detectKind(f: Facts, name: string): string | null {
  if (has(f, "@modelcontextprotocol/sdk", "fastmcp") || pyHas(f, "mcp", "fastmcp") || /mcp/i.test(name)) return "mcp server";
  if (f.chromeExt) return "chrome extension";
  if (has(f, "next")) return "next.js app";
  if (has(f, "remotion") || hasPrefix(f, "@remotion/")) return "video";
  if (has(f, "electron") || hasPrefix(f, "@tauri-apps/")) return "desktop app";
  if (has(f, "react-native", "expo") || f.xcode || f.swift) return "mobile app";
  if (has(f, "vite", "react", "vue", "svelte", "astro") || hasPrefix(f, "@sveltejs/")) return "web app";
  if (f.hasBin) return "cli";
  if (has(f, "hono", "express", "fastify") || f.wrangler) return "api";
  if (f.cargo) return "rust tool";
  if (f.python && pyHas(f, "torch", "transformers", "tensorflow", "jax")) return "ml project";
  if (f.python) return "python tool";
  if (f.htmlOnly) return "website";
  if (f.goMod) return "go service";
  return null;
}

export function detectStack(f: Facts): string[] {
  const out: string[] = [];
  const add = (cond: boolean, s: string) => {
    if (cond && !out.includes(s)) out.push(s);
  };
  add(has(f, "next"), "next.js");
  add(has(f, "remotion") || hasPrefix(f, "@remotion/"), "remotion");
  add(has(f, "electron"), "electron");
  add(hasPrefix(f, "@tauri-apps/"), "tauri");
  add(has(f, "expo"), "expo");
  add(has(f, "react-native"), "react native");
  add(has(f, "astro"), "astro");
  add(has(f, "svelte") || hasPrefix(f, "@sveltejs/"), "svelte");
  add(has(f, "vue"), "vue");
  add(has(f, "react") && !has(f, "next"), "react");
  add(has(f, "hono"), "hono");
  add(has(f, "express"), "express");
  add(has(f, "fastify"), "fastify");
  add(pyHas(f, "fastapi"), "fastapi");
  add(pyHas(f, "django"), "django");
  add(pyHas(f, "flask"), "flask");
  add(pyHas(f, "torch"), "pytorch");
  add(pyHas(f, "transformers"), "transformers");
  add(has(f, "@modelcontextprotocol/sdk", "fastmcp") || pyHas(f, "mcp", "fastmcp"), "mcp");
  add(f.wrangler || has(f, "wrangler") || hasPrefix(f, "@cloudflare/"), "cloudflare");
  add(f.supabaseDir || hasPrefix(f, "@supabase/") || pyHas(f, "supabase"), "supabase");
  add(has(f, "tailwindcss") || hasPrefix(f, "@tailwindcss/"), "tailwind");
  add(has(f, "prisma", "@prisma/client"), "prisma");
  add(has(f, "drizzle-orm"), "drizzle");
  add(has(f, "vite"), "vite");
  add(has(f, "typescript") || f.tsconfig, "typescript");
  add(f.python, "python");
  add(f.cargo, "rust");
  add(f.goMod, "go");
  add(f.swift || f.xcode, "swift");
  return out.slice(0, 4);
}

/** Inspect one project folder. Never throws. */
export async function inspectProject(dir: string, home: string): Promise<ProjectInfo> {
  const folder = path.basename(dir);
  try {
    const started = Date.now();
    const { facts, rootName } = gather(dir, started);
    let name = rootName ?? readmeTitle(dir);
    let remote: string | null | undefined;
    const getRemote = async () => (remote === undefined ? (remote = await remoteName(dir)) : remote);
    if (!name) name = (await getRemote()) ?? folder;
    if (isGeneric(name)) {
      const r = await getRemote();
      const parent = path.dirname(dir);
      const candidates = [r, folder, parent !== home && parent !== path.dirname(parent) ? path.basename(parent) : null];
      name = candidates.find((c): c is string => !!c && !isGeneric(c)) ?? name;
    }
    name = name.trim().slice(0, 40) || folder;
    return { name, kind: detectKind(facts, [name, folder, ...facts.names].join(" ")), stack: detectStack(facts) };
  } catch {
    return { name: folder, kind: null, stack: [] };
  }
}

const PLURAL: Record<string, string> = {
  "mcp server": "mcp servers",
  "chrome extension": "chrome extensions",
  "next.js app": "next.js apps",
  video: "videos",
  "desktop app": "desktop apps",
  "mobile app": "mobile apps",
  "web app": "web apps",
  cli: "clis",
  api: "apis",
  "rust tool": "rust tools",
  "ml project": "ml projects",
  "python tool": "python tools",
  website: "websites",
  "go service": "go services",
};
const TITLES: Record<string, string> = {
  "mcp server": "the mcp plumber",
  "chrome extension": "the extension smith",
  "next.js app": "the next.js machine",
  "web app": "the frontend factory",
  cli: "the terminal tinkerer",
  api: "the backend whisperer",
  "ml project": "the model whisperer",
  "python tool": "the python wrangler",
  "rust tool": "the rustacean",
  "mobile app": "the pocket builder",
  video: "the motion maker",
  "desktop app": "the desktop dealer",
  website: "the page painter",
  "go service": "the gopher",
};
const ORDER = Object.keys(TITLES);

export function shippedFrom(kinds: (string | null)[]): Stats["shipped"] {
  const counts = new Map<string, number>();
  for (const k of kinds) if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
  const sorted = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || ORDER.indexOf(a[0]) - ORDER.indexOf(b[0]))
    .map(([kind, count]) => ({ kind, count }));
  if (!sorted.length) return { title: "the explorer", line: "No finished project types found yet, just a lot of exploring.", kinds: [] };
  const title = sorted.length >= 4 ? "the full-stack octopus" : TITLES[sorted[0].kind] ?? "the explorer";
  const parts = sorted.slice(0, 5).map(({ kind, count }) => `${count} ${count === 1 ? kind : PLURAL[kind] ?? kind + "s"}`);
  const line = (parts.length > 1 ? parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1] : parts[0]) + ".";
  return { title, line: line.charAt(0).toUpperCase() + line.slice(1), kinds: sorted };
}
