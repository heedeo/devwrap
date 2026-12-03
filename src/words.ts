// Word stats over prompt text. Runs in memory only. The only text that leaves
// this module is topPhrases and topWords, which are LOCAL-ONLY fields.
import type { Stats } from "./types.js";
import { cleanPromptText, median, round, top } from "./util.js";

type Words = Stats["words"];

export function normalize(s: string): string {
  return s.toLowerCase().replace(/\s+/g, " ").trim();
}

/** Normalised form used for repeat counting: case, space and end punctuation. */
export function phraseKey(s: string): string {
  return normalize(s).replace(/[.!?,;:]+$/, "").trim();
}

const CONTINUE = new Set(["continue", "go on", "keep going", "proceed", "go ahead", "next"]);
const YES = new Set(["yes", "y", "yep", "ok", "okay", "sure", "do it", "yes do it"]);
const SWEARS = [
  "fuck", "fucking", "fucked", "fucker", "fuckin", "wtf", "shit", "shitty", "bullshit", "damn", "dammit", "goddamn",
  "crap", "crappy", "ass", "asshole", "bitch", "bastard", "hell", "piss", "pissed", "bloody", "stfu", "ffs",
];
const SWEAR_RE = new RegExp(`\\b(${SWEARS.join("|")})\\b`, "i");
const BROKEN_RE = /\b(still broken|doesn'?t work|does not work|not working|same error|still not)\b/i;
const PLEASE_RE = /\b(please|pls|plz)\b/i;
const THANKS_RE = /\b(thanks|thank you|thank u|thx|ty|cheers)\b/i;
const SORRY_RE = /\b(sorry|my bad|apologies)\b/i;
const FIX_RE = /\bfix/i;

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
export function safePhrase(s: string): boolean {
  if (!s || s.length > 40) return false;
  if (/[@\\/~`<>{}$=]/.test(s)) return false; // email, path, code
  if (/:\/\/|www\.|\.(com|io|dev|net|org|app|ai|co|sh)\b/i.test(s)) return false; // url
  if (/\b[A-Za-z0-9_\-]{20,}\b/.test(s)) return false; // long token
  if (/\b(sk|pk|rk|ghp|gho|ghs|xox[abp]|akia|eyj)[-_]?[a-z0-9]/i.test(s)) return false; // key prefixes
  if (/\d{6,}/.test(s)) return false; // long numbers, codes
  if (/\b(?=[a-z0-9]*\d)(?=[a-z0-9]*[a-z])[a-z0-9]{12,}\b/i.test(s)) return false; // mixed letters and digits
  return true;
}

export interface WordInput {
  text: string;
}

export function computeWords(prompts: WordInput[]): Words {
  const texts = prompts.map((p) => cleanPromptText(p.text)).filter((t) => t.length > 0);
  const lens = texts.map((t) => t.length);
  const w: Words = {
    avgChars: lens.length ? Math.round(lens.reduce((a, b) => a + b, 0) / lens.length) : 0,
    medianChars: Math.round(median(lens)),
    longestChars: lens.length ? Math.max(...lens) : 0,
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
  };
  const phrases = new Map<string, number>();
  const words = new Map<string, number>();
  for (const t of texts) {
    const key = phraseKey(t);
    const n = key ? key.split(" ").length : 0;
    if (n === 1) w.oneWordPrompts++;
    if (CONTINUE.has(key)) w.continueCount++;
    if (YES.has(key)) w.yesCount++;
    if (PLEASE_RE.test(t)) w.pleaseCount++;
    if (THANKS_RE.test(t)) w.thanksCount++;
    if (SORRY_RE.test(t)) w.sorryCount++;
    if (SWEAR_RE.test(t)) w.swearCount++;
    if (FIX_RE.test(t)) w.fixCount++;
    if (BROKEN_RE.test(t)) w.brokenCount++;
    if (/\?\s*$/.test(t)) w.questionCount++;
    const letters = t.replace(/[^A-Za-z]/g, "");
    if (letters.length >= 8 && letters.replace(/[^A-Z]/g, "").length / letters.length > 0.7) w.capsCount++;
    if (n >= 1 && n <= 4 && key.length <= 40) phrases.set(key, (phrases.get(key) ?? 0) + 1);
    // Words: only plain alphabetic tokens. URLs, paths and keys never match.
    if (t.length <= 4000)
      for (const raw of t.toLowerCase().split(/\s+/)) {
        const tok = raw.replace(/^[("'`*_\[]+|[)"'`*_\].,!?:;]+$/g, "");
        if (!/^[a-z]{4,20}$/.test(tok) || STOP.has(tok)) continue;
        words.set(tok, (words.get(tok) ?? 0) + 1);
      }
  }
  w.topPhrases = top(phrases, 50)
    .filter(([text, count]) => count >= 3 && safePhrase(text))
    .slice(0, 10)
    .map(([text, count]) => ({ text, count }));
  w.topWords = top(words, 10).map(([text, count]) => ({ text, count }));
  w.avgChars = round(w.avgChars);
  return w;
}
