// Build a preview of the story page without the CLI.
//   node scripts/dev-page.mjs              uses demoStats()
//   node scripts/dev-page.mjs stats.json   uses that file
// Writes dev/preview.html (gitignored).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { demoStats } from "../src/demo.ts";

const root = new URL("..", import.meta.url).pathname;
const b64 = (p) => readFileSync(root + p).toString("base64");

const arg = process.argv[2];
const stats = arg ? JSON.parse(readFileSync(resolve(arg), "utf8")) : demoStats();

// "<" becomes < so the JSON can never close the <script> tag.
const json = JSON.stringify(stats).replace(/</g, "\\u003c");

// Function replacements, so "$&" or "$1" in user text is never expanded.
const html = readFileSync(root + "src/page/template.html", "utf8")
  .replaceAll("__GEIST_WOFF2__", () => b64("assets/Geist-Variable.woff2"))
  .replaceAll("__GEIST_PIXEL_WOFF2__", () => b64("assets/GeistPixel-Square.woff2"))
  .replace("__STATS_JSON__", () => json);

mkdirSync(root + "dev", { recursive: true });
const out = root + "dev/preview.html";
writeFileSync(out, html);
console.log(pathToFileURL(out).href);
