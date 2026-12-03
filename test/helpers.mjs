// Test helper: bundle src/collect.ts with esbuild into a temp folder and import it.
// src/cli.ts is not needed for this, and the bundle never lands in dist/.
import { build } from "esbuild";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let cached;

export async function loadCollect() {
  if (cached) return cached;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codewrapped-test-"));
  const out = path.join(dir, "collect.mjs");
  await build({
    entryPoints: [path.join(root, "src/collect.ts")],
    outfile: out,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    logLevel: "error",
  });
  cached = await import(pathToFileURL(out).href);
  process.on("exit", () => fs.rmSync(dir, { recursive: true, force: true }));
  return cached;
}

/** Copy a fixture home into a temp folder so tests can add files to it. */
export function tempHome(fixture) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codewrapped-home-"));
  if (fixture) fs.cpSync(path.join(root, "test/fixtures", fixture), dir, { recursive: true });
  process.on("exit", () => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
