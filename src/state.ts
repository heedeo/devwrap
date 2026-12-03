// ~/.devwrap/state.json: the handle and delete token from a terminal publish,
// and when the CLI last asked "how many people dueled you". Owner-only (600).
// Nothing else is kept. Any read or write problem is silent.
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { HANDLE_RE } from "./net.js";

export interface State {
  v: 1;
  handle: string;
  token: string;
  /** ms. The last time the CLI checked for duels. */
  seenAt: number;
}

const TOKEN_RE = /^[A-Za-z0-9_-]{16,128}$/;

export function statePath(home = homedir()): string {
  return join(home, ".devwrap", "state.json");
}

export function readState(home = homedir()): State | null {
  try {
    const o = JSON.parse(readFileSync(statePath(home), "utf8"));
    if (!o || o.v !== 1 || !HANDLE_RE.test(o.handle) || !TOKEN_RE.test(o.token)) return null;
    return { v: 1, handle: o.handle, token: o.token, seenAt: Number.isFinite(o.seenAt) && o.seenAt > 0 ? o.seenAt : 0 };
  } catch {
    return null;
  }
}

export function writeState(s: State, home = homedir()): boolean {
  try {
    const dir = join(home, ".devwrap");
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = statePath(home);
    writeFileSync(file, JSON.stringify(s) + "\n", { mode: 0o600 });
    // writeFileSync keeps the mode of a file that already exists, so set it again.
    chmodSync(file, 0o600);
    return true;
  } catch {
    return false;
  }
}

/** The come-back line, or null when there is nothing to say. Counts only from the server. */
export function comeBackLine(n: number | null): string | null {
  if (n == null || n <= 0) return null;
  return `${n} ${n === 1 ? "person" : "people"} dueled you since last time.`;
}
