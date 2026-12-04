// devwrap: your year with AI coding agents. Made by Heedeo.
// Reads local history, writes one self-contained HTML recap, and opens it.
// The local scan sends nothing anywhere. Network calls are opt-in only:
// the GitHub year (public data from api.github.com, when the user gives a
// username), `vs <handle>` (reads that handle's public card), publishing
// (counts only, after a "y"), and, after a publish, one count of duels.
// Source: https://github.com/heedeo/devwrap
import { existsSync, writeFileSync, chmodSync } from "node:fs";
import { homedir, platform } from "node:os";
import { join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { parseArgs } from "node:util";
import template from "./page/template.html";
import { collect } from "./collect.js";
import { demoStats } from "./demo.js";
import { renderHtml, shareUrlFor } from "./html.js";
import { buildSharePayload } from "./share.js";
import { localSide, makeDuel, type Duel } from "./duel.js";
import { cleanHandle, fetchDuelCard, fetchSince, publishCard } from "./net.js";
import { SHARE_URL_RE, comeBackLine, readState, writeState, type State } from "./state.js";
import { fetchGitHub, isValidGitHubUser } from "./github.js";
import { suggestGitHubUser } from "./remote.js";
import {
  BLUE, LIME, PINK, LiveSteps, Term, bigDigits, clip, colorLevel, easeOut, gradientAt, makePaint, promptGitHub, strip,
  GITHUB_FIELD, PUBLISH_HINT, X_FIELD, promptLine, promptPublish, shouldAskPublish,
} from "./term.js";
import { autoName, runPublish } from "./publish.js";
import type { GitHubStats, Stats } from "./types.js";

const VERSION = __VERSION__;

const HELP = `devwrap ${VERSION}

your year with ai coding agents. claude code, codex, cursor, opencode,
gemini cli, copilot, cline, roo code, kilo code, aider and your git history.
computed on your machine. github is opt-in.

usage
  npx devwrap
  npx devwrap vs <handle>

  it scans your machine, asks once for your github username (enter to
  continue, esc to skip), then opens your wrapped in the browser.
  last, it asks if you want to publish your card (default no). your
  github username is your name there. it asks for it only if you
  skipped it, then for an x username (enter to skip). it publishes
  counts only, never prompts.

  vs <handle> puts your year next to <handle>'s published card: five
  rows, each side wins something. it reads their public counts only.

options
  --year <yyyy>   year to recap (default: this year, or last year in january)
  --out <file>    where to write the html recap
  --no-open       write the recap but do not open the browser
  --json          print the stats as json to stdout (contains your prompts)
  --demo          use synthetic demo data, read nothing from disk
  -v, --version   print the version
  -h, --help      print this help

advanced
  --github <user> add the public github year for <user>, without the prompt
  --no-github     do not ask for a github username

privacy
  the local scan makes no network requests. it reads local files only.
  github is opt-in: only when you give a username does it call
  api.github.com, for public data. it reads $GITHUB_TOKEN or $GH_TOKEN
  if set, and never prints or stores the token. the username suggestion
  is local only: git config github.user, or a github.com remote owner of
  the repos your agents worked in that matches your git user.name or a
  fork you push to. otherwise there is no suggestion.
  vs <handle> reads that handle's public card from devwrap.heedeo.com.
  it sends nothing about you. publish sends counts only: totals, per-day
  counts per agent and closed-set names. after a publish, the handle and
  its delete token stay in ~/.devwrap/state.json (owner-only), and later
  runs ask devwrap.heedeo.com how many people dueled you.
  the html recap holds a few of your own prompt snippets, so it is
  written with owner-only permissions. share cards never include them.

made by heedeo. https://devwrap.heedeo.com
`;

// ---------- terminal output ----------
const P = makePaint(colorLevel(process.env, !!process.stdout.isTTY)); // stdout
const E = makePaint(colorLevel(process.env, !!process.stderr.isTTY)); // stderr
const blue = P.fg("#5C74FF"); // a lighter brand blue, readable on dark terminals
const brand = P.fg(BLUE);
const bold = P.bold;
const dim = P.dim;
const fmt = new Intl.NumberFormat("en-US");
const n = (x: number) => fmt.format(Math.round(x));
const usd = (x: number) => "$" + fmt.format(Math.round(x));
const out = (s = "") => process.stdout.write(s + "\n");

/** Owns raw mode and the cursor. Restored on every exit path. */
let term: Term;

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

/** The title as a band of light sweeps across it, leaving the palette behind. */
function sweepTitle(title: string, x: number): string {
  const chars = [...title];
  const last = Math.max(1, chars.length - 1);
  const band = x * (chars.length + 6) - 3;
  return chars
    .map((ch, i) => {
      if (ch === " ") return ch;
      if (x >= 1 || i < band - 1.5) return bold(P.fg(gradientAt(i / last))(ch));
      if (Math.abs(i - band) <= 1.5) return bold(P.fg("#FFFFFF")(ch));
      return dim(ch);
    })
    .join("");
}

async function intro(year: number, status: string) {
  const t = term;
  const title = `devwrap ${year}`;
  const sweep = t.motion && P.level >= 2;
  const side = (tt: string) => [
    "",
    tt,
    dim("your year with ai coding agents"),
    "",
    dim("by ") + "heedeo" + dim("  ·  devwrap.heedeo.com"),
    dim(status),
    "",
  ];
  const lines = side(sweep ? dim(title) : bold(P.grad(title)));
  t.hideCursor();
  t.startKeys(); // any key skips the intro, and never reaches the prompt
  out();
  const cols = process.stdout.columns || 80;
  for (let i = 0; i < MARK.length; i++) {
    // Clipped: the sweep redraws in place, so no intro line may wrap.
    out(clip("  " + brand(MARK[i].padEnd(17)) + "  " + lines[i], cols - 1));
    await t.sleep(30);
  }
  if (sweep) {
    const draw = (x: number) =>
      t.write(`\x1b[6A\r\x1b[2K${clip(`  ${brand(MARK[1].padEnd(17))}  ${sweepTitle(title, x)}`, cols - 1)}\x1b[6B\r`);
    if (t.skip) draw(1);
    else await t.anim(900, draw);
  }
  await t.sleep(250);
  t.stopKeys();
  t.showCursor();
  out();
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

/** A short GitHub block for the reveal. Shows only numbers GitHub gave. */
function githubRows(g: GitHubStats): string[] {
  const rows: string[] = [];
  const kv = (k: string, v: string) => rows.push(dim(k.padEnd(15)) + v);
  rows.push(bold("github") + dim(`  @${g.user.login}`));
  if (g.contributions != null) kv("contributions", bold(n(g.contributions)));
  else if (g.commits != null) kv("commits", bold(n(g.commits)) + dim("  public"));
  if (g.prs != null) kv("pull requests", bold(n(g.prs)) + (g.reviews != null ? dim(`  ${n(g.reviews)} reviews`) : ""));
  if (g.streak) kv("streak", bold(`${g.streak.days} days`) + dim("  in a row"));
  if (g.languages.length) kv("top language", bold(g.languages[0].name) + dim(`  ${g.languages[0].pct}%`));
  rows.push(dim("on github you are ") + P.bold(P.grad(g.title)));
  return rows;
}

/** The summary box. Numbers are shown at `t` (0..1) of their final value, for the odometer roll. */
function statRows(s: Stats, t: number): string[] {
  const e = t >= 1 ? 1 : easeOut(t);
  const r = (v: number) => n(v * e);
  const rows: string[] = [];
  const kv = (k: string, v: string) => rows.push(dim(k.padEnd(15)) + v);
  rows.push(bold(`your ${s.year} in code`));
  rows.push("");
  kv("prompts", bold(r(s.totals.prompts)) + dim(`  to ${s.agents.length} agent${s.agents.length > 1 ? "s" : ""}`));
  kv("hours", bold(r(s.totals.hours)) + dim(`  over ${r(s.totals.activeDays)} days`));
  if (s.streak) kv("streak", bold(`${Math.round(s.streak.days * e)} days`) + dim("  in a row"));
  if (s.split) kv("agent-written", bold(`${t >= 1 ? s.split.agentPct : (s.split.agentPct * e).toFixed(1)}%`) + dim("  of your new lines"));
  if (s.totals.costUSD > 0) kv("api value", bold(usd(s.totals.costUSD * e)) + dim("  full api price"));
  const rage = s.rage;
  if (rage && (rage.swears || rage.count)) kv("rage", bold(`${r(rage.swears)} swears`) + dim(`  ${r(rage.count)} rage prompts`));
  if (s.latestPrompt) kv("latest prompt", bold(clock(s.latestPrompt.time)) + dim(`  on ${shortDate(s.latestPrompt.date)}`));
  rows.push("");
  const maxP = Math.max(...s.agents.map((a) => a.prompts), 1);
  for (const a of s.agents.slice(0, 6)) {
    const w = Math.max(t > 0 ? 1 : 0, Math.round((a.prompts / maxP) * 20 * e));
    rows.push(dim(a.name.toLowerCase().padEnd(15)) + blue("█".repeat(w)) + " " + dim(r(a.prompts)));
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
  rows.push(dim("human or bot   ") + bold(`${Math.round(s.bot.score * e)}/100`) + "  " + s.bot.band + dim("  verdict ") + verdict);
  return rows;
}

/** Rewrite the last `h` printed lines in place. */
function rewrite(h: number, lines: string[]) {
  term.write(`\x1b[${h}A` + lines.slice(0, h).map((l) => "\r\x1b[2K" + l).join("\n") + "\n");
}

/** Print the summary box, then roll its numbers up like an odometer. */
async function rollBox(s: Stats) {
  const final = box(statRows(s, 1));
  const h = final.length;
  const rows = process.stdout.rows || 24;
  const cols = process.stdout.columns || 80;
  const width = Math.max(...final.map((l) => strip(l).length));
  if (!term.motion || h >= rows - 1 || width > cols) {
    for (const l of final) out(l);
    return;
  }
  for (const l of box(statRows(s, 0))) out(l);
  await term.anim(1000, (t) => rewrite(h, t >= 1 ? final : box(statRows(s, t))));
}

/** The score as big block digits that spin like slot reels and land left to right. */
async function slotScore(score: Stats["score"]) {
  const final = String(Math.max(0, Math.min(100, Math.round(score.total))));
  const render = (digits: string, landed: boolean) =>
    bigDigits(digits).map((row, i) => "  " + (landed ? bold(P.grad(row)) : bold(row)) + (i === 2 ? "  " + dim("/ 100") : ""));
  out();
  out("  " + dim("devwrap score"));
  // Each reel spins 37 steps and stops in turn, left to right, easing out.
  const reels = (t: number) =>
    [...final]
      .map((d, i) => {
        const stop = 0.45 + (0.55 * (i + 1)) / final.length;
        if (t >= stop) return d;
        return String((Number(d) + Math.floor(37 * (1 - easeOut(t / stop)))) % 10);
      })
      .join("");
  if (!term.motion) {
    for (const l of render(final, true)) out(l);
  } else {
    for (const l of render(reels(0), false)) out(l);
    await term.anim(1300, (t) => rewrite(3, render(reels(t), t >= 1)));
  }
  // Then the tier name types itself out.
  const name = score.tier;
  const last = Math.max(1, name.length - 1);
  const tier = (k: number) => "  " + dim("tier  ") + bold(P.grad(name.slice(0, k), 0, (k - 1) / last));
  if (!term.motion) return out(tier(name.length));
  await term.sleep(120);
  await term.anim(350, (t) => term.write("\r\x1b[2K" + tier(Math.round(t * name.length))));
  term.write("\n");
}

/** "opening your wrapped" with a short arrow that runs out to the right. */
async function arrow(label: string) {
  const line = (k: number) => "  " + bold(label) + "  " + dim("─".repeat(k)) + P.fg(PINK)("▶");
  if (!term.motion) return out(line(4));
  await term.anim(450, (t) => term.write("\r\x1b[2K" + line(Math.round(t * 12))));
  term.write("\n");
}

async function reveal(s: Stats, outPath: string, willOpen: boolean) {
  const shown = outPath.replace(homedir(), "~");
  if (!s.agents.length) {
    out("  " + bold("no agent history found for " + s.year + "."));
    out("  " + dim("we look for claude code, codex, cursor, opencode, gemini cli,"));
    out("  " + dim("copilot, cline, roo code, kilo code and aider."));
    out();
    if (s.github) {
      for (const line of box(githubRows(s.github))) out(line);
      out();
    }
    out("  " + "wrote your wrapped " + blue(shown));
    out();
    return;
  }
  await rollBox(s);
  await term.sleep(150);
  await slotScore(s.score);
  if (s.github) {
    out();
    for (const line of box(githubRows(s.github))) {
      out(line);
      await term.sleep(18);
    }
  }
  out();
  for (const t of s.tips.slice(0, 1)) out("  " + dim("tip: " + t));
  // node:sqlite arrived in Node 22.5. Older Node runs everything else, so say what was skipped.
  const [maj, min] = process.versions.node.split(".").map(Number);
  if (!s.demo && (maj < 22 || (maj === 22 && min < 5)))
    out("  " + dim(`node ${process.versions.node}: cursor and opencode need node 22.5 or newer, so they were skipped.`));
  if (s.tips.length) out();
  await arrow(willOpen ? "opening your wrapped" : "wrote your wrapped");
  out("  " + blue(shown));
  out("  " + dim("share your card and tag it: ") + "devwrap.heedeo.com");
  out();
}

// ---------- html ----------
function defaultOut(year: number): string {
  const dl = join(homedir(), "Downloads");
  return join(existsSync(dl) ? dl : homedir(), `devwrap-${year}.html`);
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

/** Fetch the github year as one lane of the step list. Never throws. */
async function githubYear(user: string, year: number, steps: LiveSteps): Promise<GitHubStats | null> {
  const login = user.trim().replace(/^@/, "");
  if (!isValidGitHubUser(login)) {
    steps.github("warn", `github skipped: "${login.slice(0, 40)}" is not a valid github username.`);
    return null;
  }
  // Env only. Never run `gh auth token` or read credential files.
  const token = (process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "").trim() || null;
  const via = token ? (process.env.GITHUB_TOKEN?.trim() ? "$GITHUB_TOKEN" : "$GH_TOKEN") : null;
  process.stderr.write(
    "  " + E.dim(`fetching public github data for ${login} from api.github.com` + (via ? ` (token from ${via})` : "")) + "\n",
  );
  steps.github("run", `github  @${login}  ${E.dim("api.github.com")}`);
  try {
    const g = await fetchGitHub(login, { year, token });
    steps.github("ok", `github year for @${g.user.login}`);
    return g;
  } catch (e: any) {
    steps.github("warn", `github skipped: ${String(e?.message ?? e)}`);
    return null;
  }
}

// ---------- main ----------
async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      year: { type: "string" },
      out: { type: "string" },
      "no-open": { type: "boolean", default: false },
      json: { type: "boolean", default: false },
      demo: { type: "boolean", default: false },
      github: { type: "string" },
      "no-github": { type: "boolean", default: false },
      // hidden: never ask "publish your card?"
      "no-publish": { type: "boolean", default: false },
      version: { type: "boolean", short: "v", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
    strict: true,
  });

  if (values.help) return void process.stdout.write(HELP);
  if (values.version) return void process.stdout.write(VERSION + "\n");

  // `vs <handle>` is the only subcommand.
  let vsHandle: string | null = null;
  if (positionals.length) {
    if (positionals[0] !== "vs" || positionals.length !== 2) {
      process.stderr.write(`unknown command: ${positionals.join(" ").slice(0, 60)}\nusage: npx devwrap, or npx devwrap vs <handle>\n`);
      process.exit(2);
    }
    vsHandle = cleanHandle(positionals[1]);
    if (!vsHandle) {
      process.stderr.write(`devwrap vs: "${positionals[1].slice(0, 40)}" is not a devwrap name. use their github username.\n`);
      process.exit(2);
    }
  }

  const now = new Date();
  const year = values.year ? Number(values.year) : now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    process.stderr.write(`invalid --year: ${values.year}\n`);
    process.exit(2);
  }

  const env = process.env;
  const outTTY = !!process.stdout.isTTY;
  const errTTY = !!process.stderr.isTTY;
  const still = !!env.CI || !!env.NO_MOTION || env.TERM === "dumb";
  const interactive = outTTY && !!process.stdin.isTTY && !env.CI && !values.json && env.TERM !== "dumb";
  term = new Term(process.stdout, process.stdin, { paint: P, motion: outTTY && !still && !values.json, interactive });

  // GitHub is opt-in: a typed name at the prompt, or --github.
  const noGh = values["no-github"];
  const flagUser = noGh ? undefined : values.github;
  const ask = interactive && !noGh && flagUser === undefined;
  // Local only. Also prefills the name at publish when the github question was skipped.
  let suggestion: Promise<{ user: string; source: string } | null> = ask ? suggestGitHubUser() : Promise.resolve(null);

  const state = values.demo ? null : readState();
  if (state && vsHandle === state.handle) vsHandle = null; // no duel against yourself

  if (!values.json) {
    const head = values.demo ? "demo data." : "computed on your machine.";
    const net = vsHandle ? `vs: reads @${vsHandle}'s public card.` : state ? `checks duels for @${state.handle}.` : "";
    const tail = flagUser !== undefined ? "github: public api, opted in." : ask ? "github is opt-in." : values.demo || net ? "" : "0 bytes sent.";
    await intro(year, `${head} ${net} ${tail}`.replace(/\s+/g, " ").trim());
  }

  let user: string | null = flagUser ?? null;
  if (ask) {
    user = (await promptGitHub(term, await suggestion)).user;
    out();
  }

  // The opponent's card and the duel count load while the scan runs. Both fail silently.
  const cardP = vsHandle ? fetchDuelCard(vsHandle) : Promise.resolve(null);
  const sinceP = state && !values.json ? fetchSince(state.handle, state.token, state.seenAt) : Promise.resolve(null);

  // Scan and github run side by side, as lanes of one step list.
  const steps = new LiveSteps(process.stderr, E, errTTY, errTTY && !still);
  let ghP: Promise<GitHubStats | null | undefined> = Promise.resolve(undefined);
  if (user !== null) ghP = githubYear(user, year, steps);
  else if (!values.json) {
    if (values.demo && !noGh) steps.github("demo", "github".padEnd(10) + "demo data");
    else steps.github("skip", "github".padEnd(10) + (noGh ? "off" : "skipped"));
  }

  let stats: Stats;
  let gh: GitHubStats | null | undefined;
  try {
    let localP: Promise<Stats>;
    if (values.demo) localP = Promise.resolve(demoStats(year));
    else {
      steps.setLocal("looking for agent history");
      localP = collect({ year, onProgress: (m) => steps.setLocal(m) });
    }
    [stats, gh] = await Promise.all([localP, ghP]);
  } finally {
    steps.stop();
  }
  // undefined: no name was given. --demo then keeps its synthetic github year.
  if (gh !== undefined) stats.github = gh;
  else if (!values.demo || noGh) stats.github = null;
  const card = await cardP;
  if (card && vsHandle) stats.duel = makeDuel(vsHandle, localSide(stats.year, stats.perDay, stats.longestSession?.minutes ?? null), card);
  if (state) stats.me = { handle: state.handle, ...(state.url ? { url: state.url } : {}) };
  if (!values.json) out();

  if (values.json) {
    process.stdout.write(JSON.stringify(stats, null, 2) + "\n");
    return;
  }

  const outFile = resolve(values.out ?? defaultOut(year));
  writeFileSync(outFile, renderHtml(template, stats), { mode: 0o600 });
  try {
    chmodSync(outFile, 0o600);
  } catch {}

  const willOpen = !values["no-open"] && stats.agents.length > 0;
  term.hideCursor();
  term.startKeys(); // any key skips the current animation
  try {
    await reveal(stats, outFile, willOpen);
  } finally {
    term.stopKeys();
    term.showCursor();
  }
  if (stats.duel) {
    for (const l of duelRows(stats.duel)) out(l);
    out();
  }
  // The come-back line: real counts from the server, or nothing.
  const back = comeBackLine(await sinceP);
  if (state) {
    if (back) {
      out("  " + bold(back) + dim("  " + (state.url ?? "devwrap.heedeo.com/u/" + state.handle).replace(/^https?:\/\//, "")));
      out();
    }
    writeState({ ...state, seenAt: Date.now() });
  }

  // Publish is opt-in and happens on the site. The CLI only opens the submit
  // page, whose data rides in the URL fragment. It sends nothing itself.
  const submitUrl = shareUrlFor(stats);
  const askPub = shouldAskPublish({
    stdinTTY: !!process.stdin.isTTY,
    stdoutTTY: outTTY,
    ci: !!env.CI,
    json: values.json,
    dumb: env.TERM === "dumb",
    demo: values.demo || stats.demo,
    noPublish: values["no-publish"] || values["no-open"],
    hasUrl: !!submitUrl && stats.agents.length > 0,
  });
  let publish = false;
  let openSubmit = false;
  if (askPub) {
    // Say where the card goes when the name is already known.
    const known = autoName(state, user);
    try {
      publish = await promptPublish(term, undefined, known ? `it goes to devwrap.heedeo.com/u/${known.handle.toLowerCase()}. only counts are sent, never prompts.` : PUBLISH_HINT);
    } finally {
      term.stopKeys();
    }
    if (publish) {
      if (!ask) suggestion = suggestGitHubUser();
      const r = await publishFromTerminal(stats, state, user, (await suggestion.catch(() => null))?.user ?? null);
      if (r === "cancel") out("  " + dim("not published. the get your link button in your wrapped does it later."));
      else if (r) {
        // The recap shows the real link on its share image from now on.
        stats.me = { handle: r.handle, url: r.url };
        writeFileSync(outFile, renderHtml(template, stats), { mode: 0o600 });
      } else openSubmit = true;
    } else out("  " + dim("not published. the get your link button in your wrapped does it later."));
    out();
  }
  if (willOpen) openFile(outFile);
  if (openSubmit) openFile(submitUrl);
}

/** The duel in the terminal: a short table, then the line. */
function duelRows(d: Duel): string[] {
  const rows = [bold(`you vs @${d.handle}`) + dim(`  ${d.you} : ${d.them}`), ""];
  const w = Math.max(...d.rows.map((r) => r.you.length), 3);
  for (const r of d.rows) {
    const y = r.win === "you" ? blue(bold(r.you.padEnd(w))) : dim(r.you.padEnd(w));
    const t = r.win === "them" ? blue(bold(r.them)) : dim(r.them);
    rows.push(y + "  " + dim(r.label.padEnd(16)) + t);
  }
  rows.push("");
  rows.push(d.line + dim("  self-reported."));
  return box(rows);
}

/**
 * Publish from the terminal: counts only, the same payload /submit shows.
 * The name is the saved card's handle, then the github username from the
 * scan, then one question. See publish.ts. Returns null when the browser
 * should take over, and "cancel" when nothing was published.
 */
async function publishFromTerminal(
  stats: Stats,
  state: State | null,
  github: string | null,
  suggestion: string | null,
): Promise<{ handle: string; url: string } | "cancel" | null> {
  const payload = buildSharePayload(stats);
  const r = await runPublish(
    { state, github, suggestion, ref: stats.duel?.handle ?? null },
    {
      askName: (s) => promptLine(term, GITHUB_FIELD, s),
      askX: () => promptLine(term, X_FIELD),
      send: (o) => publishCard({ payload, ...o }),
      note: (t) => out("  " + dim(t)),
    },
  );
  if (!r.ok) return r.next === "browser" ? null : "cancel";
  writeState({ v: 1, handle: r.handle, token: r.token, seenAt: state?.seenAt || Date.now(), ...(SHARE_URL_RE.test(r.url) ? { url: r.url } : {}) });
  out("  " + P.fg(LIME)("✓") + "  " + bold("your devwrap is live: ") + blue(r.url.replace(/^https?:\/\//, "")));
  out("  " + dim("send this link to friends: it opens your full wrapped. the board shows your stats only."));
  out("  " + dim("friends can duel you: ") + bold(`npx devwrap vs ${r.handle}`));
  out("  " + dim("your delete token is in ~/.devwrap/state.json."));
  return { handle: r.handle, url: r.url };
}

// Put the terminal back on every exit path.
process.on("exit", () => term?.restore());
for (const [sig, code] of [["SIGINT", 130], ["SIGTERM", 143]] as const) {
  process.on(sig, () => {
    term?.restore();
    process.stdout.write("\n");
    process.exit(code);
  });
}

main().catch((err) => {
  term?.restore();
  process.stderr.write(`\ndevwrap failed: ${err?.message ?? err}\n`);
  process.stderr.write("please open an issue: https://github.com/heedeo/devwrap/issues\n");
  process.exit(1);
});
