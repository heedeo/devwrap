// devwrapped: your year with AI coding agents. Made by Heedeo.
// Reads local history, writes one self-contained HTML recap, and opens it.
// The local scan sends nothing anywhere. The only network call is the opt-in
// GitHub year: public data from api.github.com, and only when the user gives
// a username. Source: https://github.com/heedeo/devwrapped
import { existsSync, writeFileSync, chmodSync } from "node:fs";
import { homedir, platform } from "node:os";
import { join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { parseArgs } from "node:util";
import template from "./page/template.html";
import { createInterface } from "node:readline/promises";
import { collect } from "./collect.js";
import { demoStats } from "./demo.js";
import { fetchGitHub, isValidGitHubUser } from "./github.js";
import type { GitHubStats, Stats } from "./types.js";

const VERSION = __VERSION__;

const HELP = `devwrapped ${VERSION}

your year with ai coding agents. claude code, codex, cursor, opencode,
gemini cli, copilot, cline, roo code, kilo code, aider and your git history.
computed on your machine. github is opt-in.

usage
  npx devwrapped [options]

options
  --year <yyyy>   year to recap (default: this year, or last year in january)
  --out <file>    where to write the html recap
  --no-open       write the recap but do not open the browser
  --json          print the stats as json to stdout (contains your prompts)
  --demo          use synthetic demo data, read nothing from disk
  --github <user> add your public github year from api.github.com
  --no-github     do not ask for a github username
  -v, --version   print the version
  -h, --help      print this help

privacy
  the local scan makes no network requests. it reads local files only.
  github is opt-in: only when you give a username does it call
  api.github.com, for public data. it reads $GITHUB_TOKEN or $GH_TOKEN
  if set, and never prints or stores the token.
  the html recap holds a few of your own prompt snippets, so it is
  written with owner-only permissions. share cards never include them.

made by heedeo. https://wrapped.heedeo.com
`;

// ---------- terminal output ----------
const isTTY = !!process.stdout.isTTY;
const useColor = isTTY && !process.env.NO_COLOR && process.env.TERM !== "dumb";
const animate = isTTY && !process.env.CI && !process.env.NO_MOTION;
const paint = (code: string) => (s: string) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);
const blue = paint("38;2;92;116;255"); // a lighter brand blue, readable on dark terminals
const brand = paint("38;2;42;63;255");
const bold = paint("1");
const dim = paint("2");
const fmt = new Intl.NumberFormat("en-US");
const n = (x: number) => fmt.format(Math.round(x));
const usd = (x: number) => "$" + fmt.format(Math.round(x));
const strip = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, animate ? ms : 0));
const out = (s = "") => process.stdout.write(s + "\n");

// The Heedeo mark, two interlocking lanes, rasterised to half blocks.
const MARK = [
  " ██████████▄",
  " █████████████▄",
  "▄           ████",
  "███▄        ▀███",
  "████           ▀",
  " ▀█████████████",
  "    ▀██████████",
];

function compact(x: number): string {
  if (x >= 1e9) return (x / 1e9).toFixed(1).replace(/\.0$/, "") + "b";
  if (x >= 1e6) return (x / 1e6).toFixed(1).replace(/\.0$/, "") + "m";
  if (x >= 1e3) return (x / 1e3).toFixed(1).replace(/\.0$/, "") + "k";
  return String(Math.round(x));
}

async function intro(year: number, status: string) {
  out();
  const side = [
    "",
    bold("devwrapped") + dim(` ${year}`),
    dim("your year with ai coding agents"),
    "",
    dim("by ") + "heedeo" + dim("  ·  wrapped.heedeo.com"),
    dim(status),
    "",
  ];
  for (let i = 0; i < MARK.length; i++) {
    out("  " + brand(MARK[i].padEnd(17)) + "  " + side[i]);
    await sleep(35);
  }
  out();
}

/** Live step list: each progress message becomes a line that turns into a check. */
function steps() {
  const tty = !!process.stderr.isTTY;
  const err = (s: string) => process.stderr.write(s);
  const SCAN = "░▒▓█▓▒░";
  let current = "";
  let started = Date.now();
  let tick = 0;
  const label = (m: string) => m.replace(/^reading /, "").replace(/^looking for /, "finding ");
  const draw = () => {
    if (!current) return;
    const w = 12;
    let bar = "";
    for (let i = 0; i < w; i++) {
      const k = (tick - i + 1000) % (w + SCAN.length);
      bar += k < SCAN.length ? SCAN[k] : " ";
    }
    const secs = ((Date.now() - started) / 1000).toFixed(1);
    err(`\r  ${brand(bar)}  ${label(current)}  ${dim(secs + "s")}\x1b[K`);
    tick++;
  };
  const timer = tty ? setInterval(draw, 70) : null;
  const finish = () => {
    if (!current) return;
    const secs = ((Date.now() - started) / 1000).toFixed(1);
    const line = `  ${blue("✓")}  ${dim(label(current).padEnd(34))}${dim(secs + "s")}`;
    err(tty ? `\r${line}\x1b[K\n` : `${strip(line)}\n`);
  };
  return {
    set(msg: string) {
      finish();
      current = msg;
      started = Date.now();
      draw();
    },
    stop() {
      finish();
      current = "";
      if (timer) clearInterval(timer);
      if (tty) err("\r\x1b[K");
    },
  };
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
function shortDate(d: string): string {
  const [, m, day] = d.split("-").map(Number);
  return m ? `${MONTHS[m - 1]} ${day}` : d;
}
function clock(t: string): string {
  const [h, m] = t.split(":").map(Number);
  if (Number.isNaN(h)) return t;
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

function box(lines: string[]): string[] {
  const cols = process.stdout.columns || 80;
  const inner = Math.min(64, cols - 8);
  if (inner < 40) return lines.map((l) => "  " + l);
  const top = "  " + dim("┌" + "─".repeat(inner + 2) + "┐");
  const bot = "  " + dim("└" + "─".repeat(inner + 2) + "┘");
  // Wrap long plain lines so the right border stays straight.
  const wrapped: string[] = [];
  for (const l of lines) {
    if (strip(l).length <= inner) {
      wrapped.push(l);
      continue;
    }
    const plain = strip(l);
    const style = l.startsWith("\x1b[2m") ? dim : (x: string) => x;
    let cur = "";
    for (const word of plain.split(" ")) {
      if ((cur + " " + word).trim().length > inner) {
        wrapped.push(style(cur));
        cur = word;
      } else cur = (cur + " " + word).trim();
    }
    if (cur) wrapped.push(style(cur));
  }
  const mid = wrapped.map((l) => {
    const pad = Math.max(0, inner - strip(l).length);
    return "  " + dim("│") + " " + l + " ".repeat(pad) + " " + dim("│");
  });
  return [top, ...mid, bot];
}

/** A short GitHub block for the reveal box. Shows only numbers GitHub gave. */
function githubRows(g: GitHubStats): string[] {
  const rows: string[] = [];
  const kv = (k: string, v: string) => rows.push(dim(k.padEnd(15)) + v);
  rows.push(bold("github") + dim(`  @${g.user.login}`));
  if (g.contributions != null) kv("contributions", bold(n(g.contributions)));
  else if (g.commits != null) kv("commits", bold(n(g.commits)) + dim("  public"));
  if (g.prs != null) kv("pull requests", bold(n(g.prs)) + (g.reviews != null ? dim(`  ${n(g.reviews)} reviews`) : ""));
  if (g.streak) kv("streak", bold(`${g.streak.days} days`) + dim("  in a row"));
  if (g.languages.length) kv("top language", bold(g.languages[0].name) + dim(`  ${g.languages[0].pct}%`));
  rows.push(dim("on github you are ") + blue(bold(g.title)));
  return rows;
}

async function reveal(s: Stats, outPath: string, willOpen: boolean) {
  if (!s.agents.length) {
    out("  " + bold("no agent history found for " + s.year + "."));
    out("  " + dim("we look for claude code, codex, cursor, opencode, gemini cli,"));
    out("  " + dim("copilot, cline, roo code, kilo code and aider."));
    out();
    if (s.github) {
      for (const line of box(githubRows(s.github))) out(line);
      out();
    }
    return;
  }
  const rows: string[] = [];
  const kv = (k: string, v: string) => rows.push(dim(k.padEnd(15)) + v);
  rows.push(bold(`your ${s.year} in code`));
  rows.push("");
  kv("prompts", bold(n(s.totals.prompts)) + dim(`  to ${s.agents.length} agent${s.agents.length > 1 ? "s" : ""}`));
  kv("hours", bold(n(s.totals.hours)) + dim(`  over ${n(s.totals.activeDays)} days`));
  if (s.streak) kv("streak", bold(`${s.streak.days} days`) + dim("  in a row"));
  if (s.split) kv("agent-written", bold(`${s.split.agentPct}%`) + dim("  of your new lines"));
  if (s.totals.costUSD > 0) kv("api value", bold(usd(s.totals.costUSD)) + dim("  api-equivalent"));
  const rage = s.rage;
  if (rage && (rage.swears || rage.count)) kv("rage", bold(`${n(rage.swears)} swears`) + dim(`  ${n(rage.count)} rage prompts`));
  if (s.latestPrompt) kv("latest prompt", bold(clock(s.latestPrompt.time)) + dim(`  on ${shortDate(s.latestPrompt.date)}`));
  rows.push("");
  const maxP = Math.max(...s.agents.map((a) => a.prompts), 1);
  for (const a of s.agents.slice(0, 6)) {
    const w = Math.max(1, Math.round((a.prompts / maxP) * 20));
    rows.push(dim(a.name.toLowerCase().padEnd(15)) + blue("█".repeat(w)) + " " + dim(n(a.prompts)));
  }
  rows.push("");
  rows.push(dim("you are ") + blue(bold(s.archetype.name.toLowerCase())));
  rows.push(dim(s.archetype.line));
  if (s.shipped && s.shipped.kinds.length) {
    rows.push("");
    rows.push(dim("you shipped like ") + bold(s.shipped.title));
    rows.push(dim(s.shipped.line));
  }
  rows.push("");
  const verdict = s.bot.verdict === "allow" ? blue(s.bot.verdict) : bold(s.bot.verdict);
  rows.push(dim("human or bot   ") + bold(`${s.bot.score}/100`) + "  " + s.bot.band + dim("  verdict ") + verdict);
  if (s.github) {
    rows.push("");
    rows.push(...githubRows(s.github));
  }

  for (const line of box(rows)) {
    out(line);
    await sleep(28);
  }
  out();
  for (const t of s.tips.slice(0, 1)) out("  " + dim("tip: " + t));
  if (s.tips.length) out();
  out("  " + (willOpen ? "opening your recap " : "wrote your recap ") + blue(outPath.replace(homedir(), "~")));
  out("  " + dim("share your card and tag it: ") + "wrapped.heedeo.com");
  out();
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
  return join(existsSync(dl) ? dl : homedir(), `devwrapped-${year}.html`);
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

// ---------- github (opt-in) ----------
const warn = (msg: string) => process.stderr.write("  " + dim("! " + msg) + "\n");

/** Ask once for a github username. Enter or ctrl-d skips. ctrl-c quits. */
async function askGitHub(): Promise<string | null> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const ac = new AbortController();
  rl.once("close", () => ac.abort());
  rl.once("SIGINT", () => {
    rl.close();
    process.stdout.write("\n");
    process.exit(130);
  });
  try {
    const a = await rl.question("  add your github year? github username (enter to skip): ", { signal: ac.signal });
    return a.trim().replace(/^@/, "") || null;
  } catch {
    return null;
  } finally {
    rl.close();
  }
}

/** Fetch the github year. Never throws: on any failure, warn and return null. */
async function githubYear(user: string, year: number): Promise<GitHubStats | null> {
  const login = user.trim().replace(/^@/, "");
  if (!isValidGitHubUser(login)) {
    warn(`github skipped: "${login.slice(0, 40)}" is not a valid github username.`);
    return null;
  }
  // Env only. Never run `gh auth token` or read credential files.
  const token = (process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "").trim() || null;
  const via = token ? (process.env.GITHUB_TOKEN?.trim() ? "$GITHUB_TOKEN" : "$GH_TOKEN") : null;
  process.stderr.write(
    `  fetching public github data for ${login} from api.github.com` + (via ? dim(` (token from ${via})`) : "") + "\n",
  );
  const started = Date.now();
  try {
    const g = await fetchGitHub(login, { year, token });
    const secs = ((Date.now() - started) / 1000).toFixed(1);
    process.stderr.write(`  ${blue("✓")}  ${dim(`github year for ${g.user.login}`.padEnd(34))}${dim(secs + "s")}\n`);
    return g;
  } catch (e: any) {
    warn(`github skipped: ${String(e?.message ?? e)}`);
    return null;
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
      github: { type: "string" },
      "no-github": { type: "boolean", default: false },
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

  // GitHub is opt-in. The prompt runs only in an interactive terminal, and
  // only when no github flag was given.
  const ghFlag = values["no-github"] ? null : (values.github ?? null);
  const askGh =
    !values.demo && !values.json && !values["no-github"] && values.github === undefined &&
    !!process.stdin.isTTY && !!process.stdout.isTTY;

  const quiet = values.json;
  if (!quiet) {
    const status = values.demo
      ? "demo data"
      : ghFlag
        ? "computed on your machine. github: public api, opted in."
        : askGh
          ? "computed on your machine. github is opt-in."
          : "computed on your machine. 0 bytes sent.";
    await intro(year, status);
  }

  let stats: Stats;
  if (values.demo) {
    stats = demoStats(year);
  } else {
    const st = steps();
    st.set("looking for agent history");
    try {
      stats = await collect({ year, onProgress: (m) => st.set(m) });
    } finally {
      st.stop();
    }
    out();
  }

  if (values.demo) {
    // --demo never touches the network. It keeps its synthetic github year.
    if (values["no-github"]) stats.github = null;
  } else {
    const user = ghFlag ?? (askGh ? await askGitHub() : null);
    stats.github = user ? await githubYear(user, year) : null;
    if (user && !quiet) out();
  }

  if (values.json) {
    process.stdout.write(JSON.stringify(stats, null, 2) + "\n");
    return;
  }

  const outFile = resolve(values.out ?? defaultOut(year));
  writeFileSync(outFile, renderHtml(stats), { mode: 0o600 });
  try {
    chmodSync(outFile, 0o600);
  } catch {}

  const willOpen = !values["no-open"] && stats.agents.length > 0;
  await reveal(stats, outFile, willOpen);
  if (willOpen) openFile(outFile);
}

main().catch((err) => {
  process.stderr.write(`\ndevwrapped failed: ${err?.message ?? err}\n`);
  process.stderr.write("please open an issue: https://github.com/heedeo/devwrapped/issues\n");
  process.exit(1);
});
