// Publish from the terminal. Your github username is your devwrap name.
//
// The name comes from, in order:
//   1. ~/.devwrap/state.json: a card you published before. It republishes with its token.
//   2. The github username you gave before the scan (or --github).
//   3. One question: "your github username", prefilled with the local suggestion.
// Then one optional question: "x username (enter to skip)". A republish keeps the stored x.
//
// No terminal I/O here: the caller passes the questions and the sender, so tests need no pty.
import { isGitHubLogin } from "./handle.js";
import type { PublishResult } from "./net.js";

export interface SavedCard {
  handle: string;
  token: string;
}

export type NameSource = "state" | "github" | "prompt";

/** The name to publish under without asking, or null when the CLI must ask. */
export function autoName(state: SavedCard | null, github: string | null | undefined): { handle: string; source: NameSource } | null {
  if (state) return { handle: state.handle, source: "state" };
  const g = String(github ?? "").trim().replace(/^@/, "");
  if (isGitHubLogin(g)) return { handle: g, source: "github" };
  return null;
}

export interface PublishDeps {
  /** "your github username". Resolves the name, or null on esc. */
  askName(suggestion: string): Promise<string | null>;
  /** "x username (enter to skip)". Resolves the name, or null when skipped. */
  askX(): Promise<string | null>;
  send(o: { handle: string; token: string | null; ref: string | null; x: string | null }): Promise<PublishResult>;
  /** One quiet line of output. */
  note(text: string): void;
}

export type PublishOutcome =
  | { ok: true; handle: string; url: string; token: string; source: NameSource }
  /** cancel: the user stopped, or the name was not valid twice. browser: open /submit (also after "taken"). */
  | { ok: false; next: "cancel" | "browser" };

export async function runPublish(
  o: { state: SavedCard | null; github: string | null | undefined; suggestion: string | null; ref: string | null },
  d: PublishDeps,
): Promise<PublishOutcome> {
  const auto = autoName(o.state, o.github);
  let handle = auto?.handle ?? null;
  let source: NameSource = auto?.source ?? "prompt";
  let suggestion = o.suggestion ?? "";
  let x: string | null | undefined;
  for (let tries = 0; tries < 2; tries++) {
    if (!handle) {
      handle = await d.askName(suggestion);
      if (!handle) return { ok: false, next: "cancel" };
      source = "prompt";
    }
    const own = !!o.state && o.state.handle === handle;
    // A republish keeps the stored x. A first publish asks once.
    if (!own && x === undefined) x = await d.askX();
    d.note("publishing counts only to devwrap.heedeo.com");
    const r = await d.send({ handle, token: own ? o.state!.token : null, ref: o.ref, x: own ? null : x ?? null });
    if (r.ok) return { ok: true, handle: r.handle, url: r.url, token: r.token, source };
    if (r.error === "taken" && !own) {
      // Maybe this person published from the browser first: the browser holds the token.
      d.note(r.message);
      if (r.report) d.note("report it: " + r.report);
      d.note("opening devwrap.heedeo.com/submit. a browser that published it can update it there.");
      return { ok: false, next: "browser" };
    }
    if (r.error === "invalid" && !own) {
      d.note(r.message);
      // Ask for the name once more: it may have a typo.
      suggestion = "";
      handle = null;
      continue;
    }
    d.note(r.message + " opening devwrap.heedeo.com/submit instead. nothing is sent until you press publish there.");
    return { ok: false, next: "browser" };
  }
  return { ok: false, next: "cancel" };
}
