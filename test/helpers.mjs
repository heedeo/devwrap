// Test helper: bundle src/collect.ts with esbuild into a temp folder and import it.
// src/cli.ts is not needed for this, and the bundle never lands in dist/.
import { build } from "esbuild";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cache = new Map();

export function loadCollect() {
  return loadSrc("src/collect.ts");
}

/** Bundle one source module (for example "src/words.ts") and import it. */
export async function loadSrc(rel) {
  if (cache.has(rel)) return cache.get(rel);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codewrapped-test-"));
  const out = path.join(dir, path.basename(rel).replace(/\.ts$/, ".mjs"));
  await build({
    entryPoints: [path.join(root, rel)],
    outfile: out,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    logLevel: "error",
    // site pages import the story template as text, as wrangler does
    loader: { ".html": "text" },
  });
  const mod = await import(pathToFileURL(out).href);
  cache.set(rel, mod);
  process.on("exit", () => fs.rmSync(dir, { recursive: true, force: true }));
  return mod;
}

/** Copy a fixture home into a temp folder so tests can add files to it. */
export function tempHome(fixture) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codewrapped-home-"));
  if (fixture) fs.cpSync(path.join(root, "test/fixtures", fixture), dir, { recursive: true });
  process.on("exit", () => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Folder that holds VS Code style app data for a test home, per platform. */
export function appBase(home) {
  if (process.platform === "darwin") return path.join(home, "Library/Application Support");
  if (process.platform === "win32") return path.join(home, "AppData/Roaming");
  return path.join(home, ".config");
}
