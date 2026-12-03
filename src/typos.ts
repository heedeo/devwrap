// Typo detection over prompt text. Runs in memory only. The result is
// LOCAL-ONLY: it holds the user's own words and never goes on a card.
//
// A typo is a lowercase alphabetic token, 4 to 15 letters, that:
// - is not in the word list, and is not a name or identifier the user uses,
// - is one edit (insert, delete, substitute, or swap two neighbours) from
//   exactly one list word,
// - is not a plain inflection of that word ("tokens" for "token"),
// - and that word was typed correctly at least 3 times, and much more often.
// When any rule is unsure, the token is dropped.
import type { Stats } from "./types.js";
import { checkDeadline, trimEndChars, trimStartChars } from "./util.js";
import { wordList } from "./wordlist.js";

export type Typo = Stats["words"]["typos"][number];

const PUNCT_START = `("'\`*_[`;
const PUNCT_END = `)"'\`*_].,!?:;`;
const SENTENCE_END = ".!?:";
const MIN_FIX = 3;
/** The fix must be typed this many times more often than the typo. */
const RATIO = 3;
const SUFFIXES = ["s", "d", "r", "y", "n", "ed", "es", "er", "ly", "ing"];

/** True when one word is the other plus a common suffix. */
export function isInflection(a: string, b: string): boolean {
  const [long, short] = a.length >= b.length ? [a, b] : [b, a];
  for (const s of SUFFIXES) if (long.length === short.length + s.length && long.endsWith(s) && long.startsWith(short)) return true;
  return false;
}

/** True when a and b are exactly one edit apart, counting a swap of two neighbours as one. */
export function oneEdit(a: string, b: string): boolean {
  if (a === b) return false;
  const la = a.length;
  const lb = b.length;
  if (la - lb > 1 || lb - la > 1) return false;
  let i = 0;
  while (i < la && i < lb && a[i] === b[i]) i++;
  if (la === lb) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true; // substitution
    return i + 1 < la && a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  }
  return la > lb ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

let index: Map<string, string[]> | null = null;

/** Deletion index: each list word under itself and under each one-letter deletion. */
function deletionIndex(): Map<string, string[]> {
  if (index) return index;
  const m = new Map<string, string[]>();
  const add = (k: string, w: string) => {
    const a = m.get(k);
    if (a) a.push(w);
    else m.set(k, [w]);
  };
  for (const w of wordList()) {
    if (w.length < 3) continue;
    add(w, w);
    for (let i = 0; i < w.length; i++) add(w.slice(0, i) + w.slice(i + 1), w);
  }
  index = m;
  return m;
}

/** All list words one edit from `t`. */
export function neighbours(t: string): string[] {
  const idx = deletionIndex();
  const out = new Set<string>();
  const look = (k: string) => {
    const ws = idx.get(k);
    if (ws) for (const w of ws) if (oneEdit(t, w)) out.add(w);
  };
  look(t);
  for (let i = 0; i < t.length; i++) look(t.slice(0, i) + t.slice(i + 1));
  return [...out];
}

/** Lowercase letter runs inside an identifier-like token: "useState" gives "use", "state". */
function identifierParts(raw: string, into: Set<string>) {
  for (const part of raw.replace(/([a-z])([A-Z])/g, "$1 $2").split(/[^A-Za-z]+/))
    if (part.length >= 4) into.add(part.toLowerCase());
}

/** Collects tokens prompt by prompt, then picks the typos. */
export class TypoCounter {
  private counts = new Map<string, number>();
  private names = new Set<string>();

  /** Add one cleaned prompt. Long prompts are pastes, not typing, and are skipped. */
  add(text: string) {
    if (text.length > 4000) return;
    let fence = false;
    let start = true; // the next token starts a sentence
    for (const raw of text.split(" ")) {
      if (!raw) continue;
      const atStart = start;
      start = SENTENCE_END.includes(raw[raw.length - 1]);
      if (raw.includes("```")) {
        fence = !fence;
        continue;
      }
      if (fence || raw.length > 40 || raw.includes("`")) continue;
      const tok = trimEndChars(trimStartChars(raw, PUNCT_START), PUNCT_END);
      if (/^[a-z]{4,15}$/.test(tok)) {
        this.counts.set(tok, (this.counts.get(tok) ?? 0) + 1);
        continue;
      }
      // A capitalised word mid-sentence is a name ("Vercel"). Mixed case,
      // dots, slashes, digits and dashes mark identifiers and file names.
      if (/^[A-Z][a-z]{3,14}$/.test(tok)) {
        if (!atStart) this.names.add(tok.toLowerCase());
      } else if (/[a-z][A-Z]|[./\\_\-:@=#0-9]/.test(tok)) identifierParts(tok, this.names);
    }
  }

  /** Top typos. `known` holds names from the user's files, repos and tools. */
  result(known: Iterable<string> = [], limit = 6): Typo[] {
    const list = wordList();
    const skip = new Set<string>();
    for (const k of known) identifierParts(k, skip);
    const out: (Typo & { fixCount: number })[] = [];
    let i = 0;
    for (const [typo, count] of this.counts) {
      if ((++i & 255) === 0) checkDeadline();
      if (list.has(typo) || this.names.has(typo) || skip.has(typo)) continue;
      const near = neighbours(typo);
      if (near.length !== 1) continue;
      const fix = near[0];
      const fixCount = this.counts.get(fix) ?? 0;
      if (fixCount < MIN_FIX || count * RATIO > fixCount) continue;
      if (isInflection(typo, fix)) continue;
      out.push({ typo, fix, count, fixCount });
    }
    return out
      .sort((a, b) => b.count - a.count || b.fixCount - a.fixCount || a.typo.localeCompare(b.typo))
      .slice(0, limit)
      .map(({ typo, fix, count }) => ({ typo, fix, count }));
  }
}

/** Typos in a list of prompt texts. */
export function computeTypos(texts: Iterable<string>, known: Iterable<string> = []): Typo[] {
  const c = new TypoCounter();
  for (const t of texts) c.add(t);
  return c.result(known);
}
