// Word and rage stats over prompt text. Runs in memory only. Text leaves this
// module only through LOCAL-ONLY fields (topPhrases, topWords, typos, pushback.top, rage.angriest).
// No regex here may backtrack on long input: trailing trims use plain loops,
// and analysis runs on text capped at ANALYSIS_CHARS.
import type { AgentId, Stats } from "./types.js";
import {
  ANALYSIS_CHARS,
  checkDeadline,
  cleanPromptText,
  localDate,
  median,
  round,
  top,
  trimEndChars,
  trimStartChars,
} from "./util.js";
import { TypoCounter } from "./typos.js";

type Words = Stats["words"];
type Rage = Stats["rage"];

export function normalize(s: string): string {
  return s.toLowerCase().replace(/\s+/g, " ").trim();
}

/** Normalised form used for repeat counting: case, space and end punctuation. */
export function phraseKey(s: string): string {
  return trimEndChars(normalize(s), ".!?,;:").trim();
}

const CONTINUE = new Set(["continue", "go on", "keep going", "proceed", "go ahead", "next"]);
const YES = new Set(["yes", "y", "yep", "ok", "okay", "sure", "do it", "yes do it"]);
export const SWEARS = [
  "fuck", "fucking", "fucked", "fucker", "fuckin", "wtf", "shit", "shitty", "bullshit", "damn", "dammit", "goddamn",
  "crap", "crappy", "ass", "asshole", "bitch", "bastard", "hell", "piss", "pissed", "bloody", "stfu", "ffs",
];
const SWEAR_RE = new RegExp(`\\b(?:${SWEARS.join("|")})\\b`, "i");
const SWEAR_G = new RegExp(`\\b(?:${SWEARS.join("|")})\\b`, "gi");
const BROKEN_RE = /\b(?:still broken|doesn'?t work|does not work|not working|same error|still not)\b/i;
const PLEASE_RE = /\b(?:please|pls|plz)\b/i;
const THANKS_RE = /\b(?:thanks|thank you|thank u|thx|ty|cheers)\b/i;
const SORRY_RE = /\b(?:sorry|my bad|apologies)\b/i;
const FIX_RE = /\bfix/i;
const WTF_RE = /^(?:wtf|what the|why is|why does|why are you)\b/i;
// Pushback. Tested on lowercase text. "no" must not match "now", "node" or "not".
const NO_RE = /^(?:no|nope|don['’]?t)\b/;
const MEANT_RE = /\bi meant?\b|\bthat['’]?s not what\b/;
const ADD_RE = /\badd\b/;
const REMOVE_RE = /\b(?:remove|delete)\b/;

const STOP = new Set(
  `about above after again against all also am an and any are aren't as at be because been before being below between both
  but by can can't cannot could couldn't did didn't do does doesn't doing don't down during each few for from further had
  hadn't has hasn't have haven't having he her here hers herself him himself his how i if in into is isn't it it's its
  itself just let's me more most mustn't my myself no nor not now of off on once only or other ought our ours ourselves out
  over own same shan't she should shouldn't so some such than that that's the their theirs them themselves then there
  there's these they this those through to too under until up very was wasn't we were weren't what when where which while
  who whom why will with won't would wouldn't you your yours yourself yourselves
  make sure want need like it's that's there's here's then them they're we're you're i'm i've i'll you'll we'll
  also into from with this that what when where which there their these those have will would could should
  just only even still really very much more most some any every each other another such same than then
  okay yeah sure thing things stuff something anything everything nothing
  please thanks thank use using used file files code line lines text pasted image
  does doesn't done make made making want wants wanted need needs needed look looks looking`.split(/\s+/),
);

/** True when a short phrase is safe to show: no secret, email, URL or path. */
export function safePhrase(s: string, max = 40): boolean {
  if (!s || s.length > max) return false;
  if (/[@\\/~`<>{}$=]/.test(s)) return false; // email, path, code
  if (/:\/\/|www\.|\.(?:com|io|dev|net|org|app|ai|co|sh)\b/i.test(s)) return false; // url
  if (/[A-Za-z0-9_-]{20,}/.test(s)) return false; // long token
  if (/\b(?:sk|pk|rk|ghp|gho|ghs|xox[abp]|akia|eyj)[-_]?[a-z0-9]/i.test(s)) return false; // key prefixes
  if (/\d{6,}/.test(s)) return false; // long numbers, codes
  if (/\b(?=[a-z0-9]{0,40}\d)(?=[a-z0-9]{0,40}[a-z])[a-z0-9]{12,40}\b/i.test(s)) return false; // mixed letters and digits
  return true;
}

const PUNCT_START = `("'\`*_[`;
const PUNCT_END = `)"'\`*_].,!?:;`;

export interface WordInput {
  text: string;
}

export interface WordOptions {
  /** Names from the user's files, repos and tools. Never counted as typos. */
  known?: Iterable<string>;
}

export function computeWords(prompts: WordInput[], opts: WordOptions = {}): Words {
  const w: Words = {
    avgChars: 0,
    medianChars: 0,
    longestChars: 0,
    oneWordPrompts: 0,
    continueCount: 0,
    yesCount: 0,
    pleaseCount: 0,
    thanksCount: 0,
    sorryCount: 0,
    swearCount: 0,
    fixCount: 0,
    brokenCount: 0,
    capsCount: 0,
    questionCount: 0,
    topPhrases: [],
    topWords: [],
    typos: [],
    pushback: { no: 0, meant: 0, stop: 0, top: null },
    netProgress: { add: 0, remove: 0 },
    images: 0, // set by collect from the agents' own records
  };
  const typos = new TypoCounter();
  const lens: number[] = [];
  const phrases = new Map<string, number>();
  const words = new Map<string, number>();
  const pushQuotes = new Map<string, number>();
  let i = 0;
  for (const p of prompts) {
    if ((++i & 255) === 0) checkDeadline();
    const full = cleanPromptText(p.text);
    if (!full) continue;
    lens.push(full.length);
    const t = full.length > ANALYSIS_CHARS ? full.slice(0, ANALYSIS_CHARS) : full;
    const key = t.length <= 200 ? phraseKey(t) : "";
    const n = key ? key.split(" ").length : t.split(" ", 2).length;
    if (n === 1) w.oneWordPrompts++;
    if (CONTINUE.has(key)) w.continueCount++;
    if (YES.has(key)) w.yesCount++;
    if (PLEASE_RE.test(t)) w.pleaseCount++;
    if (THANKS_RE.test(t)) w.thanksCount++;
    if (SORRY_RE.test(t)) w.sorryCount++;
    if (SWEAR_RE.test(t)) w.swearCount++;
    if (FIX_RE.test(t)) w.fixCount++;
    if (BROKEN_RE.test(t)) w.brokenCount++;
    if (t.endsWith("?") || t.endsWith("? ")) w.questionCount++;
    if (isCaps(t)) w.capsCount++;
    const lower = t.toLowerCase();
    const isNo = NO_RE.test(lower), isMeant = MEANT_RE.test(lower), isStop = key === "stop" || lower.startsWith("stop ");
    if (isNo) w.pushback.no++;
    if (isMeant) w.pushback.meant++;
    if (isStop) w.pushback.stop++;
    if ((isNo || isMeant || isStop) && t.length <= 80) {
      const q = t.trim().replace(/\s+/g, " ");
      if (q && safeQuote(q)) pushQuotes.set(q, (pushQuotes.get(q) ?? 0) + 1);
    }
    if (ADD_RE.test(lower)) w.netProgress.add++;
    if (REMOVE_RE.test(lower)) w.netProgress.remove++;
    typos.add(t);
    if (key && n <= 4 && key.length <= 40) phrases.set(key, (phrases.get(key) ?? 0) + 1);
    // Words: only plain alphabetic tokens. URLs, paths and keys never match.
    if (t.length <= 4000)
      for (const raw of t.toLowerCase().split(" ")) {
        if (raw.length > 40) continue;
        const tok = trimEndChars(trimStartChars(raw, PUNCT_START), PUNCT_END);
        if (!/^[a-z]{4,20}$/.test(tok) || STOP.has(tok)) continue;
        words.set(tok, (words.get(tok) ?? 0) + 1);
      }
  }
  w.avgChars = lens.length ? Math.round(lens.reduce((a, b) => a + b, 0) / lens.length) : 0;
  w.medianChars = Math.round(median(lens));
  w.longestChars = lens.reduce((a, b) => Math.max(a, b), 0);
  w.topPhrases = top(phrases, 50)
    .filter(([text, count]) => count >= 3 && safePhrase(text))
    .slice(0, 10)
    .map(([text, count]) => ({ text, count }));
  w.topWords = top(words, 30)
    .filter(([, count]) => count >= 3)
    .slice(0, 10)
    .map(([text, count]) => ({ text, count }));
  w.typos = typos.result(opts.known);
  w.pushback.top = topPushback(pushQuotes);
  return w;
}

/** The pushback prompt the user sent most. Prompts of 2+ words win over one word; ties go to the longer one. */
export function topPushback(m: Map<string, number>): string | null {
  let best: { q: string; multi: number; n: number } | null = null;
  for (const [q, n] of m) {
    const multi = q.includes(" ") ? 1 : 0;
    if (!best || multi > best.multi || (multi === best.multi && (n > best.n || (n === best.n && q.length > best.q.length)))) best = { q, multi, n };
  }
  return best ? best.q : null;
}

function isCaps(t: string): boolean {
  let letters = 0;
  let upper = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    if (c >= 65 && c <= 90) {
      letters++;
      upper++;
    } else if (c >= 97 && c <= 122) letters++;
  }
  return letters >= 8 && upper / letters > 0.7;
}

/** True when a prompt is safe to show as the angriest prompt. */
export function safeQuote(s: string): boolean {
  if (/:\/\/|www\.|@[a-z0-9-]+\./i.test(s)) return false; // url, email
  if (/(?:^|[\s"'(])(?:~|\.{1,2})?\/[\w.-]+\/[\w./-]*/.test(s) || /[A-Za-z]:\\/.test(s)) return false; // path
  if (/[A-Za-z0-9_+/=-]{24,}/.test(s)) return false; // key or hash
  if (/\b(?:sk|pk|rk|ghp|gho|ghs|xox[abp]|akia|eyj)[-_]?[a-z0-9]{6}/i.test(s)) return false;
  if (/\b\d{6,}\b/.test(s)) return false;
  return true;
}

export interface RageInput {
  ts: number;
  text: string;
  agent: AgentId;
}

export function computeRage(prompts: RageInput[]): Rage {
  const swearWords = new Map<string, number>();
  const days = new Map<string, number>();
  const months = new Array(12).fill(0);
  const hours = new Array(24).fill(0);
  let count = 0;
  let typed = 0;
  let swears = 0;
  let exclaims = 0;
  let wtf = 0;
  let angriest: { text: string; date: string; agent: AgentId; score: number } | null = null;
  let i = 0;
  for (const p of prompts) {
    if ((++i & 255) === 0) checkDeadline();
    const full = cleanPromptText(p.text);
    if (!full) continue;
    typed++;
    const t = full.length > ANALYSIS_CHARS ? full.slice(0, ANALYSIS_CHARS) : full;
    let s = 0;
    for (const m of t.matchAll(SWEAR_G)) {
      s++;
      const word = m[0].toLowerCase();
      swearWords.set(word, (swearWords.get(word) ?? 0) + 1);
    }
    const caps = isCaps(t);
    const bang = t.includes("!!");
    const broken = BROKEN_RE.test(t);
    const isWtf = WTF_RE.test(t);
    swears += s;
    if (bang) exclaims++;
    if (isWtf) wtf++;
    if (!(s > 0 || caps || bang || broken || isWtf)) continue;
    count++;
    const d = new Date(p.ts);
    const day = localDate(p.ts);
    days.set(day, (days.get(day) ?? 0) + 1);
    months[d.getMonth()]++;
    hours[d.getHours()]++;
    const score = s * 3 + (caps ? 1 : 0) + (bang ? 1 : 0) + (broken ? 1 : 0);
    if (score > 0 && (!angriest || score > angriest.score)) {
      const quote = t.slice(0, 140).trim();
      if (safeQuote(quote)) angriest = { text: quote, date: day, agent: p.agent, score };
    }
  }
  const peakDay = top(days, 1)[0];
  const peakMonth = months.reduce((bi, v, i) => (v > months[bi] ? i : bi), 0);
  const peakHour = hours.reduce((bi, v, i) => (v > hours[bi] ? i : bi), 0);
  return {
    count,
    pct: typed ? round((count / typed) * 100, 1) : 0,
    swears,
    exclaims,
    wtf,
    peakDay: peakDay ? { date: peakDay[0], count: peakDay[1] } : null,
    peakMonth: count ? { month: peakMonth + 1, count: months[peakMonth] } : null,
    peakHour: count ? peakHour : null,
    topSwears: top(swearWords, 5).map(([word, count]) => ({ word, count })),
    angriest: angriest ? { text: angriest.text, date: angriest.date, agent: angriest.agent } : null,
  };
}
