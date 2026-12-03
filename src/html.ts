// Fill the story page template. No side effects, so tests can import it.
import { buildSharePayload, shareUrl } from "./share.js";
import type { Stats } from "./types.js";

/** Make text safe inside an inline <script>: no "</script>", no JS line breaks. */
function scriptSafe(s: string): string {
  return s.replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

/** The submit URL for the leaderboard, or "" for demo data or when it cannot be built. */
export function shareUrlFor(stats: Stats): string {
  if (stats.demo) return "";
  try {
    // After a duel, the opponent is the "invited by" handle on /submit.
    // The github username from the scan prefills the name there.
    return shareUrl(buildSharePayload(stats), undefined, stats.duel?.handle ?? null, stats.github?.user.login ?? null);
  } catch {
    return "";
  }
}

export function renderHtml(template: string, stats: Stats): string {
  const json = scriptSafe(JSON.stringify(stats));
  // The URL goes inside a JS string literal: JSON string escapes, no quotes.
  const url = scriptSafe(JSON.stringify(shareUrlFor(stats)).slice(1, -1));
  // split/join, not replace, so "$" in user text is never treated as a pattern.
  return template.split("__STATS_JSON__").join(json).split("__SHARE_URL__").join(url);
}
