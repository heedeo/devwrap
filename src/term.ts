// Terminal UI for devwrap: colors, key input, the github prompt, the live
// step list and small animations. Nothing here runs on import, so tests can
// load the pure helpers.
import { isValidGitHubUser } from "./github.js";

// ---------- color ----------

export const CORAL = "#FF4D2E";
export const PINK = "#FF3D9A";
export const VIOLET = "#8B5CFF";
export const BLUE = "#2A3FFF";
export const LIME = "#C6FF3D";
export const PALETTE = [CORAL, PINK, VIOLET, BLUE, LIME];

type RGB = [number, number, number];
const hexRgb = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

/** 0 no escapes at all, 1 styles and basic colors, 2 256 colors, 3 truecolor. */
export type ColorLevel = 0 | 1 | 2 | 3;

export function colorLevel(env: Record<string, string | undefined>, tty: boolean): ColorLevel {
  if (!tty || env.NO_COLOR || env.TERM === "dumb") return 0;
  const ct = (env.COLORTERM ?? "").toLowerCase();
  if (ct === "truecolor" || ct === "24bit") return 3;
  const tp = env.TERM_PROGRAM ?? "";
  if (["iTerm.app", "WezTerm", "vscode", "ghostty", "Hyper", "Tabby", "rio"].includes(tp)) return 3;
  const term = env.TERM ?? "";
  if (/direct|truecolor|24bit/.test(term)) return 3;
  if (/256/.test(term) || tp === "Apple_Terminal") return 2;
  return 1;
}

export function to256([r, g, b]: RGB): number {
  if (r === g && g === b) {
    if (r < 8) return 16;
    if (r > 248) return 231;
    return Math.round(((r - 8) / 247) * 24) + 232;
  }
  const q = (v: number) => Math.round((v / 255) * 5);
  return 16 + 36 * q(r) + 6 * q(g) + q(b);
}

/** A color on the palette gradient, x from 0 (coral) to 1 (lime). */
export function gradientAt(x: number, stops: string[] = PALETTE): RGB {
  const c = Math.min(1, Math.max(0, x)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(c));
  const f = c - i;
  const a = hexRgb(stops[i]);
  const b = hexRgb(stops[i + 1]);
  return [0, 1, 2].map((k) => Math.round(a[k] + (b[k] - a[k]) * f)) as RGB;
}

export type Style = (s: string) => string;
export interface Paint {
  level: ColorLevel;
  fg(c: string | RGB): Style;
  bold: Style;
  dim: Style;
  inverse: Style;
  red: Style;
  yellow: Style;
  /** Text colored along the palette, from `from` to `to` (0..1). Plain below 256 colors. */
  grad(text: string, from?: number, to?: number): string;
}

export function makePaint(level: ColorLevel): Paint {
  const id: Style = (s) => s;
  const sgr = (open: string, close: string): Style => (level ? (s) => `\x1b[${open}m${s}\x1b[${close}m` : id);
  const fg = (c: string | RGB): Style => {
    const rgb = typeof c === "string" ? hexRgb(c) : c;
    if (level === 3) return sgr(`38;2;${rgb.join(";")}`, "39");
    if (level === 2) return sgr(`38;5;${to256(rgb)}`, "39");
    return id;
  };
  return {
    level,
    fg,
    bold: sgr("1", "22"),
    dim: sgr("2", "22"),
    inverse: sgr("7", "27"),
    red: level >= 2 ? fg(CORAL) : sgr("31", "39"),
    yellow: level >= 2 ? fg("#FFC53D") : sgr("33", "39"),
    grad(text, from = 0, to = 1) {
      if (level < 2) return text;
      const chars = [...text];
      return chars
        .map((ch, i) => (ch === " " ? ch : fg(gradientAt(from + (to - from) * (chars.length > 1 ? i / (chars.length - 1) : 0)))(ch)))
        .join("");
    },
  };
}

export const strip = (s: string) => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");
export const visibleLength = (s: string) => [...strip(s)].length;

/**
 * Cut a styled line to `max` visible characters, keeping escape codes intact.
 * Lines that are redrawn in place must never wrap, or the redraw leaves stale rows.
 */
export function clip(s: string, max: number): string {
  if (visibleLength(s) <= max) return s;
  let out = "";
  let seen = 0;
  const re = /\x1b\[[0-9;?]*[A-Za-z]/y;
  for (let i = 0; i < s.length; ) {
    re.lastIndex = i;
    const m = re.exec(s);
    if (m) {
      out += m[0];
      i += m[0].length;
      continue;
    }
    const ch = String.fromCodePoint(s.codePointAt(i)!);
    if (seen >= max - 1) break;
    out += ch;
    seen++;
    i += ch.length;
  }
  return out + (s.includes("\x1b[") ? "\x1b[0m" : "") + "…";
}

// ---------- keys ----------

export type KeyName =
  | "char" | "paste" | "enter" | "esc" | "backspace" | "delete" | "left" | "right" | "up" | "down"
  | "home" | "end" | "kill" | "word" | "ctrl-c" | "ctrl-d" | "tab" | "unknown";
export interface Key {
  name: KeyName;
  text?: string;
}

const PASTE_START = "\x1b[200~";
const PASTE_END = "\x1b[201~";

function csiKey(seq: string): Key {
  const final = seq[seq.length - 1];
  const param = seq.slice(0, -1).split(";")[0];
  if (final === "A") return { name: "up" };
  if (final === "B") return { name: "down" };
  if (final === "C") return { name: "right" };
  if (final === "D") return { name: "left" };
  if (final === "H") return { name: "home" };
  if (final === "F") return { name: "end" };
  if (final === "~") {
    if (param === "1" || param === "7") return { name: "home" };
    if (param === "4" || param === "8") return { name: "end" };
    if (param === "3") return { name: "delete" };
  }
  return { name: "unknown" };
}

/**
 * Parse raw-mode terminal input into keys. `rest` is an unfinished tail: a
 * lone ESC, a sequence split across reads, or a paste still coming in.
 */
export function parseKeys(input: string): { keys: Key[]; rest: string } {
  const keys: Key[] = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (ch === "\x1b") {
      if (input.startsWith(PASTE_START, i)) {
        const end = input.indexOf(PASTE_END, i + PASTE_START.length);
        if (end < 0) return { keys, rest: input.slice(i) };
        keys.push({ name: "paste", text: input.slice(i + PASTE_START.length, end) });
        i = end + PASTE_END.length;
        continue;
      }
      if (i + 1 >= input.length) return { keys, rest: input.slice(i) };
      const nx = input[i + 1];
      if (nx === "[" || nx === "O") {
        const m = /^[\d;]*[\x40-\x7e]/.exec(input.slice(i + 2));
        if (!m) {
          // A split sequence, or a paste marker still arriving.
          if (/^[\d;]*$/.test(input.slice(i + 2))) return { keys, rest: input.slice(i) };
          keys.push({ name: "unknown" });
          i += 2;
          continue;
        }
        keys.push(csiKey(m[0]));
        i += 2 + m[0].length;
        continue;
      }
      if (nx === "\x7f" || nx === "\b") {
        keys.push({ name: "word" }); // alt+backspace
        i += 2;
        continue;
      }
      keys.push({ name: "esc" });
      i += 1;
      continue;
    }
    const code = ch.charCodeAt(0);
    if (ch === "\r" || ch === "\n") keys.push({ name: "enter" });
    else if (ch === "\x7f" || ch === "\b") keys.push({ name: "backspace" });
    else if (ch === "\x03") keys.push({ name: "ctrl-c" });
    else if (ch === "\x04") keys.push({ name: "ctrl-d" });
    else if (ch === "\x15") keys.push({ name: "kill" });
    else if (ch === "\x17") keys.push({ name: "word" });
    else if (ch === "\x01") keys.push({ name: "home" });
    else if (ch === "\x05") keys.push({ name: "end" });
    else if (ch === "\x02") keys.push({ name: "left" });
    else if (ch === "\x06") keys.push({ name: "right" });
    else if (ch === "\t") keys.push({ name: "tab" });
    else if (code < 32) keys.push({ name: "unknown" });
    else keys.push({ name: "char", text: ch });
    i++;
  }
  return { keys, rest: "" };
}

// ---------- username input ----------

export interface Typing {
  /** empty, partial (could still become valid), valid, or invalid. */
  state: "empty" | "partial" | "valid" | "invalid";
  user: string;
  message: string | null;
}

/** Live check of a username while it is typed. A leading "@" is allowed. */
export function typingState(raw: string): Typing {
  const user = raw.startsWith("@") ? raw.slice(1) : raw;
  const bad = (message: string): Typing => ({ state: "invalid", user, message });
  if (!user) return { state: "empty", user, message: null };
  if (/[^A-Za-z0-9-]/.test(user)) return bad("letters, numbers and hyphens only");
  if (user.length > 39) return bad("39 characters at most");
  if (user.startsWith("-")) return bad("cannot start with a hyphen");
  if (user.includes("--")) return bad("no double hyphens");
  if (user.endsWith("-")) return { state: "partial", user, message: "cannot end with a hyphen" };
  return isValidGitHubUser(user) ? { state: "valid", user, message: null } : bad("not a valid github username");
}

/** Clean pasted text: a github.com URL gives its owner, anything else loses spaces and control chars. */
export function pasteText(text: string): string {
  const m = /github\.com[/:]+([A-Za-z0-9-]+)/i.exec(text);
  if (m) return m[1];
  return text.replace(/[\s\x00-\x1f\x7f]+/g, "");
}

export interface PromptState {
  value: string;
  cursor: number;
  /** The value is the untouched suggestion. */
  suggested: boolean;
  /** Where the suggestion came from: "github.user", "user.name" or "fork". */
  source?: string | null;
  /** Set when Enter was pressed on a value that is not valid yet. */
  error: string | null;
}

const PLACEHOLDER = "github username";
/** The status line under a suggestion. Each fits in 60 columns. */
const SOURCE_TEXT: Record<string, string> = {
  "github.user": "suggested from git config github.user",
  "user.name": "suggested from your git name and repo remotes",
  fork: "suggested from the forks you push to",
};
const PREFIX = "github.com/";
export const MAX_INPUT = 60;

/** The six lines of the github prompt. `on` is the blink phase of the cursor. */
export function renderPrompt(st: PromptState, p: Paint, width: number, on: boolean): string[] {
  const ty = typingState(st.value);
  const bad = ty.state === "invalid" || !!st.error;
  const border = bad ? p.red : ty.state === "valid" ? p.fg(VIOLET) : p.dim;
  const text: Style = bad ? p.red : p.bold;
  const block = p.fg(PINK)("█");
  const room = width - PREFIX.length - 1;
  const start = Math.max(0, st.cursor - room);
  const shown = st.value.slice(start, start + room);
  const c = st.cursor - start;
  let body: string;
  let used: number;
  if (!st.value) {
    body = (on ? block : " ") + p.dim(PLACEHOLDER);
    used = 1 + PLACEHOLDER.length;
  } else {
    const at = shown[c];
    const cur = at === undefined ? (on ? block : " ") : on ? p.inverse(at) : text(at);
    body = text(shown.slice(0, c)) + cur + text(shown.slice(c + 1));
    used = shown.length + (at === undefined ? 1 : 0);
  }
  const pad = " ".repeat(Math.max(0, width - PREFIX.length - used));
  const msg = st.error ?? ty.message;
  const status = bad
    ? p.red(`× ${msg}`)
    : st.suggested
      ? p.dim(SOURCE_TEXT[st.source ?? ""] ?? "suggested from your git config")
      : ty.state === "partial"
        ? p.dim(msg ?? "")
        : "";
  return [
    "  " + p.bold("add your github year") + p.dim("  public data from api.github.com"),
    "  " + border("╭" + "─".repeat(width + 2) + "╮"),
    "  " + border("│") + " " + p.dim(PREFIX) + body + pad + " " + border("│"),
    "  " + border("╰" + "─".repeat(width + 2) + "╯"),
    "  " + p.dim("enter to continue · esc to skip"),
    status ? "  " + status : "",
  ];
}

/** Apply one key to the prompt. Returns "submit", "skip" or null to keep going. */
export function applyKey(st: PromptState, k: Key): "submit" | "skip" | null {
  const insert = (s: string) => {
    const room = MAX_INPUT - st.value.length;
    if (room <= 0 || !s) return;
    s = s.slice(0, room);
    st.value = st.value.slice(0, st.cursor) + s + st.value.slice(st.cursor);
    st.cursor += s.length;
    st.suggested = false;
    st.error = null;
  };
  const edit = () => {
    st.suggested = false;
    st.error = null;
  };
  switch (k.name) {
    case "enter": {
      const ty = typingState(st.value);
      if (ty.state === "empty") return "skip";
      if (ty.state === "valid") return "submit";
      st.error = ty.message;
      return null;
    }
    case "esc":
      return "skip";
    case "ctrl-d":
      return st.value ? null : "skip";
    case "char":
      insert(k.text ?? "");
      return null;
    case "paste":
      insert(pasteText(k.text ?? ""));
      return null;
    case "backspace":
      if (st.cursor > 0) {
        st.value = st.value.slice(0, st.cursor - 1) + st.value.slice(st.cursor);
        st.cursor--;
        edit();
      }
      return null;
    case "delete":
      if (st.cursor < st.value.length) {
        st.value = st.value.slice(0, st.cursor) + st.value.slice(st.cursor + 1);
        edit();
      }
      return null;
    case "kill":
      st.value = st.value.slice(st.cursor);
      st.cursor = 0;
      edit();
      return null;
    case "word": {
      const before = st.value.slice(0, st.cursor).replace(/[A-Za-z0-9]*[^A-Za-z0-9]*$/, "");
      st.value = before + st.value.slice(st.cursor);
      st.cursor = before.length;
      edit();
      return null;
    }
    case "left":
      st.cursor = Math.max(0, st.cursor - 1);
      return null;
    case "right":
      st.cursor = Math.min(st.value.length, st.cursor + 1);
      return null;
    case "home":
      st.cursor = 0;
      return null;
    case "end":
      st.cursor = st.value.length;
      return null;
    default:
      return null;
  }
}

// ---------- block digits ----------

const DIGITS: Record<string, [string, string, string]> = {
  "0": ["█▀█", "█ █", "▀▀▀"],
  "1": ["▀█ ", " █ ", "▀▀▀"],
  "2": ["▀▀█", "█▀▀", "▀▀▀"],
  "3": ["▀▀█", " ▀█", "▀▀▀"],
  "4": ["█ █", "▀▀█", "  ▀"],
  "5": ["█▀▀", "▀▀█", "▀▀▀"],
  "6": ["█▀▀", "█▀█", "▀▀▀"],
  "7": ["▀▀█", "  █", "  ▀"],
  "8": ["█▀█", "█▀█", "▀▀▀"],
  "9": ["█▀█", "▀▀█", "▀▀▀"],
  " ": ["   ", "   ", "   "],
};

/** Three rows of big block digits, each glyph doubled in width. */
export function bigDigits(text: string): [string, string, string] {
  const rows: [string, string, string] = ["", "", ""];
  [...text].forEach((ch, i) => {
    const g = DIGITS[ch] ?? DIGITS[" "];
    for (let r = 0; r < 3; r++) rows[r] += (i ? " " : "") + [...g[r]].map((c) => c + c).join("");
  });
  return rows;
}

export const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

// ---------- terminal controller ----------

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Owns the terminal: raw mode, cursor, paste mode and key handling.
 * `restore()` is safe to call many times and on every exit path.
 */
export class Term {
  readonly out: NodeJS.WriteStream;
  readonly inp: NodeJS.ReadStream;
  readonly paint: Paint;
  /** Animations run. False for NO_MOTION, CI or no TTY. */
  readonly motion: boolean;
  /** Raw key input is possible: stdin and stdout are TTYs. */
  readonly interactive: boolean;
  /** Set by any key press while no handler is active. Ends the current animation. */
  skip = false;
  private raw = false;
  private cursorHidden = false;
  private pasteMode = false;
  private buf = "";
  private escTimer: ReturnType<typeof setTimeout> | null = null;
  private handler: ((k: Key) => void) | null = null;

  constructor(out: NodeJS.WriteStream, inp: NodeJS.ReadStream, opts: { paint: Paint; motion: boolean; interactive: boolean }) {
    this.out = out;
    this.inp = inp;
    this.paint = opts.paint;
    this.motion = opts.motion;
    this.interactive = opts.interactive;
  }

  write(s: string) {
    this.out.write(s);
  }
  hideCursor() {
    if (!this.interactive || this.cursorHidden) return;
    this.cursorHidden = true;
    this.write("\x1b[?25l");
  }
  showCursor() {
    if (!this.cursorHidden) return;
    this.cursorHidden = false;
    this.write("\x1b[?25h");
  }
  bracketedPaste(on: boolean) {
    if (!this.interactive || on === this.pasteMode) return;
    this.pasteMode = on;
    this.write(on ? "\x1b[?2004h" : "\x1b[?2004l");
  }
  setHandler(h: ((k: Key) => void) | null) {
    this.handler = h;
  }

  /** Start raw key input. Keys go to the handler, or set `skip`. */
  startKeys() {
    if (!this.interactive || this.raw) return;
    try {
      this.inp.setRawMode(true);
    } catch {
      return;
    }
    this.raw = true;
    this.inp.setEncoding("utf8");
    this.inp.on("data", this.onData);
    this.inp.resume();
  }

  stopKeys() {
    if (this.escTimer) clearTimeout(this.escTimer);
    this.escTimer = null;
    this.buf = "";
    if (!this.raw) return;
    this.raw = false;
    this.inp.off("data", this.onData);
    try {
      this.inp.setRawMode(false);
    } catch {}
    this.inp.pause();
  }

  /** Put the terminal back: raw mode off, paste mode off, cursor shown. */
  restore() {
    try {
      this.stopKeys();
    } catch {}
    try {
      this.bracketedPaste(false);
      this.showCursor();
    } catch {}
  }

  /** ctrl+c: restore the terminal and quit. */
  interrupt(): never {
    this.restore();
    this.write("\n");
    process.exit(130);
  }

  private dispatch(k: Key) {
    if (k.name === "ctrl-c") this.interrupt();
    if (this.handler) this.handler(k);
    else this.skip = true;
  }

  private onData = (chunk: string | Buffer) => {
    if (this.escTimer) clearTimeout(this.escTimer);
    this.escTimer = null;
    const { keys, rest } = parseKeys(this.buf + String(chunk));
    this.buf = rest;
    for (const k of keys) this.dispatch(k);
    // A lone ESC is "skip", but it may also be the start of an arrow key.
    // Wait a moment for the rest before deciding.
    if (rest && !rest.startsWith(PASTE_START)) {
      this.escTimer = setTimeout(() => {
        const r = this.buf;
        this.buf = "";
        this.escTimer = null;
        if (!r) return;
        this.dispatch({ name: "esc" });
        for (const k of parseKeys(r.slice(1)).keys) this.dispatch(k);
      }, 40);
    }
  };

  /** Wait, unless motion is off or a key was pressed. */
  async sleep(ms: number) {
    if (!this.motion) return;
    const end = Date.now() + ms;
    while (!this.skip && Date.now() < end) await wait(Math.min(16, end - Date.now()));
  }

  /**
   * Run an animation for `ms`. `frame(t)` gets t from 0 to 1. The last call
   * is always frame(1). A key press jumps to the end.
   */
  async anim(ms: number, frame: (t: number) => void) {
    this.skip = false;
    if (!this.motion) {
      frame(1);
      return;
    }
    const start = Date.now();
    for (;;) {
      const t = this.skip ? 1 : Math.min(1, (Date.now() - start) / ms);
      frame(t);
      if (t >= 1) return;
      await wait(33);
    }
  }
}

// ---------- the github prompt ----------

export type PromptResult = { user: string | null; how: "typed" | "suggested" | "skipped" };

/** The styled github input box. Needs an interactive Term. */
export function promptGitHub(term: Term, suggestion: { user: string; source: string } | null): Promise<PromptResult> {
  const p = term.paint;
  const value = suggestion?.user ?? "";
  const st: PromptState = { value, cursor: value.length, suggested: !!suggestion, source: suggestion?.source ?? null, error: null };
  const width = Math.max(28, Math.min(50, (term.out.columns || 80) - 8));
  let on = true;
  let drawn = 0;
  const draw = () => {
    const cols = term.out.columns || 80;
    const lines = renderPrompt(st, p, width, on).map((l) => clip(l, cols - 1));
    term.write((drawn ? `\x1b[${drawn}A` : "") + lines.map((l) => "\r\x1b[2K" + l).join("\n") + "\n");
    drawn = lines.length;
  };
  term.hideCursor();
  term.bracketedPaste(true);
  draw();
  const blink = term.motion
    ? setInterval(() => {
        on = !on;
        draw();
      }, 530)
    : null;
  return new Promise((resolve) => {
    const done = (r: PromptResult) => {
      if (blink) clearInterval(blink);
      term.setHandler(null);
      term.bracketedPaste(false);
      term.write(`\x1b[${drawn}A\r\x1b[J`);
      term.write(
        "  " +
          (r.user
            ? `${p.fg(LIME)("✓")}  ${p.dim("github".padEnd(10))}${p.bold("@" + r.user)}`
            : `${p.dim("-")}  ${p.dim("github".padEnd(10) + "skipped")}`) +
          "\n",
      );
      term.showCursor();
      resolve(r);
    };
    term.setHandler((k) => {
      on = true;
      const r = applyKey(st, k);
      if (r === "skip") return done({ user: null, how: "skipped" });
      if (r === "submit") return done({ user: typingState(st.value).user, how: st.suggested ? "suggested" : "typed" });
      draw();
    });
    term.startKeys();
  });
}

// ---------- the publish question ----------

/** What decides the publish question. Every field must allow it. */
export interface PublishGate {
  stdinTTY: boolean;
  stdoutTTY: boolean;
  ci: boolean;
  json: boolean;
  dumb: boolean;
  demo: boolean;
  /** --no-publish or --no-open: the user wants no browser opened. */
  noPublish: boolean;
  /** A submit URL exists: real data that fits the share payload. */
  hasUrl: boolean;
}

/** Ask "publish your card?" only to a person at a real terminal, for real data. */
export function shouldAskPublish(g: PublishGate): boolean {
  return g.stdinTTY && g.stdoutTTY && !g.ci && !g.json && !g.dumb && !g.demo && !g.noPublish && g.hasUrl;
}

/** y means yes. n, enter, esc and ctrl+d mean no. Other keys do nothing. */
export function publishKey(k: Key): boolean | null {
  if (k.name === "char" && k.text) {
    const c = k.text.toLowerCase();
    return c === "y" ? true : c === "n" ? false : null;
  }
  if (k.name === "enter" || k.name === "esc" || k.name === "ctrl-d") return false;
  return null;
}

export const PUBLISH_QUESTION = "publish your card to devwrap.heedeo.com?";
export const PUBLISH_HINT = "your github username is your name there. only counts are sent, never prompts.";

/** One field of a one-line question. */
export interface LineField {
  label: string;
  /** Shown before the value, dim. */
  prefix: string;
  /** Characters a key may add. Others are dropped. */
  allow: RegExp;
  max: number;
  /** True when enter may take the value. */
  valid(v: string): boolean;
  /** Enter on an empty value skips (resolves null) instead of waiting. */
  optional: boolean;
  /** The hint line under the question. */
  hint: string;
  /** The hint while the value is not valid yet. */
  bad: string;
  /** The word on the summary line. */
  done: string;
  /** Clean pasted text, for example a profile link. */
  paste(text: string): string;
}

export const GITHUB_FIELD: LineField = {
  label: "your github username",
  prefix: "github.com/",
  allow: /[A-Za-z0-9-]/,
  max: 39,
  valid: (v) => /^[A-Za-z\d](?:[A-Za-z\d]|-(?=[A-Za-z\d])){0,38}$/.test(v),
  optional: false,
  hint: "enter to publish. esc to skip.",
  bad: "a to z, 0 to 9 and single hyphens.",
  done: "github",
  paste: pasteText,
};

export const X_FIELD: LineField = {
  label: "x username (enter to skip)",
  prefix: "@",
  allow: /[A-Za-z0-9_]/,
  max: 15,
  valid: (v) => /^[A-Za-z0-9_]{1,15}$/.test(v),
  optional: true,
  hint: "shown on your card. enter to skip.",
  bad: "a to z, 0 to 9 and _, 15 at most.",
  done: "x",
  paste: (t) => /(?:x|twitter)\.com\/@?([A-Za-z0-9_]{1,15})/i.exec(t)?.[1] ?? t,
};

/** One key for a one-line question. "submit" takes the value. "skip" resolves null. */
export function lineKey(f: LineField, value: string, k: Key): { value: string; done?: "submit" | "skip" } {
  if (k.name === "enter") {
    if (f.valid(value)) return { value, done: "submit" };
    return { value, done: f.optional && !value ? "skip" : undefined };
  }
  // ctrl+c never gets here: Term quits the whole run on it, so nothing is published.
  if (k.name === "esc" || k.name === "ctrl-d") return { value, done: "skip" };
  if (k.name === "backspace") return { value: value.slice(0, -1) };
  if (k.name === "kill" || k.name === "word") return { value: "" };
  if ((k.name === "char" || k.name === "paste") && k.text) {
    // A pasted profile link keeps only the name.
    const text = k.name === "paste" ? f.paste(k.text) : k.text;
    const add = [...text.replace(/^@/, "")].filter((c) => f.allow.test(c)).join("");
    return { value: (value + add).slice(0, f.max) };
  }
  return { value };
}

/** Ask one line. Resolves the value, or null on esc, on a skip or after `timeoutMs`. */
export function promptLine(term: Term, f: LineField, initial = "", timeoutMs = 120_000): Promise<string | null> {
  const p = term.paint;
  let value = [...initial].filter((c) => f.allow.test(c)).join("").slice(0, f.max);
  let drawn = false;
  const draw = () => {
    const line1 = "  " + p.bold(f.label) + "  " + p.dim(f.prefix) + p.bold(value) + p.fg(PINK)("█");
    const line2 = "  " + p.dim(value && !f.valid(value) ? f.bad : f.hint);
    term.write((drawn ? "\x1b[2A" : "") + "\r\x1b[2K" + line1 + "\n\r\x1b[2K" + line2 + "\n");
    drawn = true;
  };
  term.hideCursor();
  term.bracketedPaste(true);
  draw();
  return new Promise((resolve) => {
    const done = (v: string | null) => {
      clearTimeout(timer);
      term.setHandler(null);
      term.bracketedPaste(false);
      term.stopKeys();
      term.write("\x1b[2A\r\x1b[J");
      term.write(
        "  " +
          (v ? `${p.fg(LIME)("✓")}  ${p.dim(f.done.padEnd(10))}${p.bold(f.prefix === "@" ? "@" + v : v)}` : `${p.dim("-")}  ${p.dim(f.done.padEnd(10) + "skipped")}`) +
          "\n",
      );
      term.showCursor();
      resolve(v);
    };
    const timer = setTimeout(() => done(null), timeoutMs);
    term.setHandler((k) => {
      const r = lineKey(f, value, k);
      value = r.value;
      if (r.done === "submit") return done(value);
      if (r.done === "skip") return done(null);
      draw();
    });
    term.startKeys();
  });
}

/**
 * Ask once, default no. Nothing is sent on no. No answer in `timeoutMs`
 * counts as no. `hint` replaces the default line under the question.
 */
export function promptPublish(term: Term, timeoutMs = 60_000, hint = PUBLISH_HINT): Promise<boolean> {
  const p = term.paint;
  term.write("  " + p.bold(PUBLISH_QUESTION) + "\n");
  term.write("  " + p.dim(hint) + " " + p.bold("(y/N)") + " ");
  term.showCursor();
  return new Promise((resolve) => {
    const done = (yes: boolean) => {
      clearTimeout(timer);
      term.setHandler(null);
      term.stopKeys();
      term.write((yes ? p.fg(LIME)("y") : p.dim("n")) + "\n");
      resolve(yes);
    };
    const timer = setTimeout(() => done(false), timeoutMs);
    term.setHandler((k) => {
      const r = publishKey(k);
      if (r !== null) done(r);
    });
    term.startKeys();
  });
}

// ---------- live steps ----------

const SCAN = "░▒▓█▓▒░";
const DOTS = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏";

type GhState = { state: "run" | "ok" | "skip" | "warn" | "demo"; text: string; started: number; secs?: string };

/**
 * The scan's step list on stderr. Finished local steps print as ✓ lines.
 * The live area below them holds the current local step and the github lane.
 * Without a TTY, it prints plain finished lines only.
 */
export class LiveSteps {
  private local: { label: string; started: number } | null = null;
  private gh: GhState | null = null;
  private drawn = 0;
  private tick = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly err: NodeJS.WriteStream;
  private readonly p: Paint;
  private readonly tty: boolean;
  private readonly motion: boolean;

  constructor(err: NodeJS.WriteStream, p: Paint, tty: boolean, motion: boolean) {
    this.err = err;
    this.p = p;
    this.tty = tty;
    this.motion = motion;
  }

  private label(m: string) {
    return m.replace(/^reading /, "").replace(/^looking for /, "finding ");
  }

  private secs(started: number) {
    return ((Date.now() - started) / 1000).toFixed(1);
  }

  private ensureTimer() {
    if (this.timer || !this.tty || !this.motion) return;
    this.timer = setInterval(() => {
      this.tick++;
      this.redraw();
    }, 70);
  }

  private clearArea() {
    if (!this.tty) return;
    this.err.write(this.drawn ? `\x1b[${this.drawn}A\r\x1b[J` : "\r\x1b[J");
    this.drawn = 0;
  }

  private area(): string[] {
    const p = this.p;
    const lines: string[] = [];
    if (this.local) {
      let bar = "";
      const w = 12;
      for (let i = 0; i < w; i++) {
        const k = (this.tick - i + 1000) % (w + SCAN.length);
        bar += k < SCAN.length ? SCAN[k] : " ";
      }
      lines.push(`  ${p.fg(VIOLET)(bar)}  ${this.label(this.local.label)}  ${p.dim(this.secs(this.local.started) + "s")}`);
    }
    if (this.gh) lines.push(this.ghLine(this.gh));
    return lines;
  }

  private ghLine(g: GhState): string {
    const p = this.p;
    const secs = g.secs ?? this.secs(g.started);
    if (g.state === "run") return `  ${p.fg(PINK)(DOTS[this.tick % DOTS.length])}  ${g.text}  ${p.dim(secs + "s")}`;
    if (g.state === "ok") return `  ${p.fg(LIME)("✓")}  ${p.dim(g.text.padEnd(34))}${p.dim(secs + "s")}`;
    if (g.state === "warn") return `  ${p.yellow("!")}  ${p.yellow(g.text)}`;
    return `  ${p.dim("-")}  ${p.dim(g.text)}`;
  }

  private redraw() {
    if (!this.tty) return;
    this.clearArea();
    const cols = this.err.columns || 80;
    const lines = this.area().map((l) => clip(l, cols - 1));
    if (lines.length) this.err.write(lines.join("\n") + "\n");
    this.drawn = lines.length;
  }

  /** A line that stays, above the live area. */
  private emit(line: string) {
    if (this.tty) this.clearArea();
    this.err.write(line + "\n");
    this.redraw();
  }

  private finishLocal() {
    if (!this.local) return;
    const p = this.p;
    const l = this.local;
    this.local = null;
    this.emit(`  ${p.fg(LIME)("✓")}  ${p.dim(this.label(l.label).padEnd(34))}${p.dim(this.secs(l.started) + "s")}`);
  }

  /** Start a local scan step. The previous one gets its ✓. */
  setLocal(msg: string) {
    this.finishLocal();
    this.local = { label: msg, started: Date.now() };
    this.ensureTimer();
    this.redraw();
  }

  /** Set the github lane. */
  github(state: GhState["state"], text: string) {
    const started = this.gh?.started ?? Date.now();
    this.gh = { state, text, started, secs: state === "run" ? undefined : this.secs(started) };
    if (state === "run") this.ensureTimer();
    this.redraw();
  }

  /** Finish: the last local step gets its ✓, the github lane stays as a plain line. */
  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.finishLocal();
    const g = this.gh;
    this.gh = null;
    this.clearArea();
    if (g) this.err.write(this.ghLine(g) + "\n");
  }
}
