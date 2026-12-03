// heedeo-codewrapped: your year with AI coding agents.
// Reads local history, writes one self-contained HTML recap, and opens it.
// Nothing is sent anywhere. Source: https://github.com/arjanchaudharyy/heedeo-codewrapped
import { existsSync, writeFileSync, chmodSync } from "node:fs";
import { homedir, platform } from "node:os";
import { join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { parseArgs } from "node:util";
import template from "./page/template.html";
import { collect } from "./collect.js";
import { demoStats } from "./demo.js";
import type { Stats } from "./types.js";

const VERSION = __VERSION__;

const HELP = `heedeo-codewrapped ${VERSION}

your year with ai coding agents. claude code, codex, cursor, opencode,
gemini cli and your git history. computed on your machine. 0 bytes sent.

usage
  npx heedeo-codewrapped [options]

options
  --year <yyyy>   year to recap (default: this year, or last year in january)
  --out <file>    where to write the html recap
  --no-open       write the recap but do not open the browser
  --json          print the stats as json to stdout (contains your prompts)
  --demo          use synthetic demo data, read nothing from disk
  -v, --version   print the version
  -h, --help      print this help

privacy
  this tool makes no network requests. it reads local files only.
  the html recap holds a few of your own prompt snippets, so it is
  written with owner-only permissions. share cards never include them.

made by heedeo. https://heedeo.com
`;

// ---------- terminal output ----------
const useColor = process.stdout.isTTY && !process.env.NO_COLOR && process.env.TERM !== "dumb";
const paint = (code: string) => (s: string) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);
const blue = paint("38;2;42;63;255");
const bold = paint("1");
const dim = paint("2");
const fmt = new Intl.NumberFormat("en-US");
const n = (x: number) => fmt.format(Math.round(x));
const usd = (x: number) => "$" + fmt.format(Math.round(x));

function compact(x: number): string {
  if (x >= 1e9) return (x / 1e9).toFixed(1).replace(/\.0$/, "") + "b";
  if (x >= 1e6) return (x / 1e6).toFixed(1).replace(/\.0$/, "") + "m";
  if (x >= 1e3) return (x / 1e3).toFixed(1).replace(/\.0$/, "") + "k";
  return String(Math.round(x));
}

function spinner() {
  const tty = process.stderr.isTTY;
  const frames = ["▖", "▘", "▝", "▗"];
  let i = 0;
  let text = "";
  const timer = tty
    ? setInterval(() => process.stderr.write(`\r  ${blue(frames[i++ % 4])} ${dim(text)}\x1b[K`), 90)
    : null;
  return {
    set(msg: string) {
      text = msg;
      if (!tty) process.stderr.write(`  ${msg}\n`);
    },
    stop() {
      if (timer) clearInterval(timer);
      if (tty) process.stderr.write("\r\x1b[K");
    },
  };
}

function teaser(s: Stats, outPath: string, willOpen: boolean): string {
  const lines: string[] = [];
  const pad = "  ";
  lines.push("");
  lines.push(pad + blue("■") + " " + bold(`heedeo code recap ${s.year}`) + (s.demo ? dim("  demo data") : ""));
  lines.push("");
  if (!s.agents.length) {
    lines.push(pad + "no agent history found on this machine for " + s.year + ".");
    lines.push(pad + dim("we look for claude code, codex, cursor, opencode and gemini cli."));
    lines.push("");
    return lines.join("\n");
  }
  const row = (label: string, value: string) => lines.push(pad + dim(label.padEnd(16)) + value);
  row("prompts", bold(n(s.totals.prompts)) + dim(`  across ${s.agents.length} agent${s.agents.length > 1 ? "s" : ""}`));
  row("active hours", bold(n(s.totals.hours)) + dim(`  on ${n(s.totals.activeDays)} days`));
  for (const a of s.agents) {
    const tok = a.tokens ? `${compact(a.tokens.input + a.tokens.output)} tokens` : "tokens not kept locally";
    row("  " + a.name.toLowerCase(), `${n(a.prompts)} prompts${dim("  " + tok)}`);
  }
  if (s.totals.costUSD > 0) row("api value", bold(usd(s.totals.costUSD)) + dim("  api-equivalent, not a bill"));
  if (s.split) row("agent-written", bold(`${s.split.agentPct}%`) + dim("  of new lines, estimated"));
  if (s.streak) row("longest streak", bold(`${s.streak.days} days`));
  row("bot or human", bold(`${s.bot.score}/100`) + "  " + s.bot.band + dim(`  verdict: ${s.bot.verdict}`));
  lines.push("");
  lines.push(pad + "you are " + blue(bold(s.archetype.name.toLowerCase())) + ".");
  lines.push(pad + dim(s.archetype.line));
  lines.push("");
  for (const g of s.gaps.slice(0, 2)) lines.push(pad + dim(`note: ${g.note}`));
  for (const t of s.tips.slice(0, 1)) lines.push(pad + dim(`tip: ${t}`));
  if (s.gaps.length || s.tips.length) lines.push("");
  lines.push(pad + "computed on your machine. 0 bytes sent.");
  lines.push(pad + (willOpen ? "opening " : "wrote ") + blue(outPath.replace(homedir(), "~")));
  lines.push("");
  return lines.join("\n");
}

// ---------- html ----------
function renderHtml(stats: Stats): string {
  const json = JSON.stringify(stats)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
  // split/join, not replace, so "$" in user text is never treated as a pattern.
  return template.split("__STATS_JSON__").join(json);
}

function defaultOut(year: number): string {
  const dl = join(homedir(), "Downloads");
  return join(existsSync(dl) ? dl : homedir(), `heedeo-recap-${year}.html`);
}

function openFile(file: string) {
  const p = platform();
  const [cmd, args] =
    p === "darwin" ? ["open", [file]] : p === "win32" ? ["cmd", ["/c", "start", "", file]] : ["xdg-open", [file]];
  try {
    const child = spawn(cmd, args as string[], { stdio: "ignore", detached: true });
    child.on("error", () => {});
    child.unref();
  } catch {
    // no browser available. the path is printed, so the user can open it.
  }
}

// ---------- main ----------
async function main() {
  const { values } = parseArgs({
    options: {
      year: { type: "string" },
      out: { type: "string" },
      "no-open": { type: "boolean", default: false },
      json: { type: "boolean", default: false },
      demo: { type: "boolean", default: false },
      version: { type: "boolean", short: "v", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
    strict: true,
  });

  if (values.help) return void process.stdout.write(HELP);
  if (values.version) return void process.stdout.write(VERSION + "\n");

  const now = new Date();
  const year = values.year ? Number(values.year) : now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    process.stderr.write(`invalid --year: ${values.year}\n`);
    process.exit(2);
  }

  let stats: Stats;
  if (values.demo) {
    stats = demoStats(year);
  } else {
    const spin = spinner();
    spin.set("looking for agent history");
    try {
      stats = await collect({ year, onProgress: (m) => spin.set(m) });
    } finally {
      spin.stop();
    }
  }

  if (values.json) {
    process.stdout.write(JSON.stringify(stats, null, 2) + "\n");
    return;
  }

  const out = resolve(values.out ?? defaultOut(year));
  writeFileSync(out, renderHtml(stats), { mode: 0o600 });
  try {
    chmodSync(out, 0o600);
  } catch {}

  const willOpen = !values["no-open"] && stats.agents.length > 0;
  process.stdout.write(teaser(stats, out, willOpen) + "\n");
  if (willOpen) openFile(out);
}

main().catch((err) => {
  process.stderr.write(`\nheedeo-codewrapped failed: ${err?.message ?? err}\n`);
  process.stderr.write("please open an issue: https://github.com/arjanchaudharyy/heedeo-codewrapped/issues\n");
  process.exit(1);
});
