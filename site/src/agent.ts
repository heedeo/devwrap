// What agents read: markdown twins of the HTML pages, /llms.txt, /llms-full.txt
// and the public read-only leaderboard JSON. The response headers follow
// heedeo.com's markdownResponse: token estimate, noindex on twins, a canonical
// Link, Vary: Accept and CORS for GET.
import type { SharePayload } from "../../src/share";
import { AGENT_NAMES } from "./card";
import type { Rank, Row } from "./db";
import { boardNote } from "./integrity";
import { tokenBand } from "../../src/metrics";
import { ORIGIN, REPO_URL, SITE, fmt } from "./html";
import { HOME_FAQ } from "./seo";

export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "Accept, Content-Type",
};

/** True when the client asks for markdown by name. A browser's "*\/*" is not enough. */
export const wantsMarkdown = (req: Request) => /(^|,)\s*text\/markdown\b/i.test(req.headers.get("accept") ?? "");

export function markdownResponse(body: string, opts: { canonical: string; head?: boolean; status?: number; cache?: string; indexable?: boolean }): Response {
  return new Response(opts.head ? null : body, {
    status: opts.status ?? 200,
    headers: {
      "content-type": "text/markdown; charset=utf-8",
      "x-markdown-tokens": String(Math.ceil(body.length / 4)),
      "x-robots-tag": opts.indexable ? "index, follow" : "noindex, follow",
      "content-location": opts.canonical,
      link: `<${opts.canonical}>; rel="canonical"`,
      vary: "Accept",
      "cache-control": opts.cache ?? "public, max-age=300",
      "x-content-type-options": "nosniff",
      ...CORS,
    },
  });
}

export function textResponse(body: string, head = false, type = "text/plain; charset=utf-8", cache = "public, max-age=3600"): Response {
  return new Response(head ? null : body, { headers: { "content-type": type, "cache-control": cache, "x-content-type-options": "nosniff", ...CORS } });
}

export function preflight(): Response {
  return new Response(null, { status: 204, headers: { ...CORS, "access-control-max-age": "86400" } });
}

/** A page an agent can visit, listed in llms.txt, index.md and the agent view. */
export interface PageLink {
  path: string;
  title: string;
  note?: string;
}

const AGENTS_FOR_HUMANS = `## agents: run this for your human

1. run \`npx devwrap\` in your human's terminal. it needs node 18 or later. it opens the recap in their browser. with \`--no-open\`, tell them the path of the html file.
2. let your human look at the recap. it is theirs, and it holds a few of their own prompt snippets.
3. never upload anything. \`npx devwrap --json\` prints stats that contain your human's prompts. do not send, paste or upload that output anywhere.
4. the only way to share is the publish flow: your human answers y in the terminal, or presses get your link in the recap page. their github username is their name on the board. do not publish for them.`;

const PRIVACY = `## privacy

- the scan reads local files only and makes no network requests.
- github is opt-in: only when the user gives a username does the cli call api.github.com, for public data.
- nothing reaches ${SITE} unless the user presses publish or runs \`npx devwrap vs <handle>\`, which reads that handle's public counts. publish sends counts only: the score and its parts, tier, archetype, a shipped title, prompt, hour, day and cost totals, streak, the agent share of new lines, commit count, prompts per agent, rage and swear counts, bot score, night share and up to 3 model names. never prompts, words, file names, repo names, paths or emails.
- a published card can be deleted at any time with its delete token.`;

const API = `## public api

- \`GET ${ORIGIN}/api/leaderboard.json\`: the top 100, read only, cached 5 minutes. query: \`board\` (days, weeks, streak, week), \`year\`. fields per row: rank (a band such as "top 1%" for the top rows), handle, active_days, active_weeks, longest_streak, tokens (a band such as "10M+"), score, tier, archetype, archetype_id, year. every number is self-reported. the board ranks only cards with 7+ active days, published 24+ hours ago, and within the server's limits.
- \`GET ${ORIGIN}/\`, \`/u/<handle>\` and \`/github/<user>\` with \`Accept: text/markdown\` return a markdown twin of the page.
- \`GET ${ORIGIN}/index.md\`, \`/llms.txt\`, \`/llms-full.txt\`, \`/sitemap.xml\`.`;

const READS = `## what it reads

- claude code: ~/.claude/history.jsonl for prompts across the year, and ~/.claude/projects/**/*.jsonl for tokens, tools and edits on the days that transcripts still exist.
- codex: ~/.codex/history.jsonl and ~/.codex/sessions/ for prompts, tokens, tools and edits.
- cursor: state.vscdb in cursor's global storage for prompts, sessions and lines added. cursor keeps no token counts on disk.
- opencode: ~/.local/share/opencode/opencode*.db for prompts, tokens and cost.
- gemini cli: ~/.gemini/tmp/*/chats/ for prompts, tokens and tools.
- github copilot: vs code chat sessions in workspace and global storage, and the copilot cli in ~/.copilot/session-state/.
- cline, roo code and kilo code: task folders in vs code global storage, and ~/.cline/data/tasks/.
- aider: .aider.input.history and .aider.chat.history.md in the repos your agents worked in and in your home folder.
- git: commits and lines in the repos your agents worked in.`;

function linkList(pages: PageLink[]): string {
  return pages.map((p) => `- [${p.title}](${ORIGIN}${p.path})${p.note ? `: ${p.note}` : ""}`).join("\n");
}

export function llmsTxt(pages: PageLink[]): string {
  return `# devwrap

> spotify wrapped for developers. \`npx devwrap\` turns your claude code, codex, cursor and other ai coding agent history into a story of your year, on your machine. made by heedeo. mit license.

${AGENTS_FOR_HUMANS}

${PRIVACY}

## links

- [home and leaderboard](${ORIGIN}/): the ${new Date().getUTCFullYear()} board
- [home as markdown](${ORIGIN}/index.md)
- [full llms file](${ORIGIN}/llms-full.txt)
- [source code](${REPO_URL})
${linkList(pages)}

${API}
`;
}

export function llmsFullTxt(pages: PageLink[]): string {
  return `# devwrap, full reference

> spotify wrapped for developers. \`npx devwrap\` turns your ai coding year into a story: a score out of 100, a tier, an archetype, your streak, your rage count and your top models. it runs on your machine. made by heedeo. mit license. source: ${REPO_URL}

## run it

\`\`\`
npx devwrap                  # scan, ask once for a github username, open the recap
npx devwrap --no-github      # skip the github step
npx devwrap --github <user>  # add the public github year without the prompt
npx devwrap --year 2025      # another year
npx devwrap --no-open --out recap.html
npx devwrap --demo           # synthetic data, reads nothing from disk
\`\`\`

\`npx devwrap --json\` prints the stats as json. that output contains the user's prompts. never upload it.

${AGENTS_FOR_HUMANS}

${READS}

${PRIVACY}

## faq

${HOME_FAQ.map(([q, a]) => `### ${q}\n\n${a}`).join("\n\n")}

${API}

## pages

- [home and leaderboard](${ORIGIN}/)
${linkList(pages)}
`;
}

function mdTable(rows: Row[]): string {
  if (!rows.length) return "no cards yet. be the first: run `npx devwrap`, then press publish.";
  return [
    "| rank | handle | active days | active weeks | tokens | archetype |",
    "|---|---|---|---|---|---|",
    ...rows.map((r, i) => `| ${r.rank_label ?? i + 1} | [${r.handle}](${ORIGIN}/u/${r.handle}) | ${r.active_days} | ${r.active_weeks} | ${tokenBand(r.tokens)} | ${r.archetype_name.toLowerCase()} |`),
    "",
    "every count is self-reported.",
  ].join("\n");
}

export function homeMd(rows: Row[], year: number, pages: PageLink[]): string {
  return `# devwrap: your ai coding year, wrapped

spotify wrapped for developers. \`npx devwrap\` reads your claude code, codex, cursor and other agent history on your machine and writes a recap of your ${year}: a score, an archetype, your streak and your rage count. 0 bytes sent unless you publish or duel.

${AGENTS_FOR_HUMANS}

## ${year} leaderboard, top ${Math.min(rows.length, 25) || 100}

${mdTable(rows.slice(0, 25))}

full board as json: ${ORIGIN}/api/leaderboard.json

## github wrapped without a terminal

open ${ORIGIN}/github/<username> for a recap of a public github year. it is not on the leaderboard.

${PRIVACY}

## pages

${linkList(pages)}

## more

- ${ORIGIN}/llms.txt
- ${ORIGIN}/llms-full.txt
- ${REPO_URL}
`;
}

/** The sentence that opens a profile, built only from the card's numbers. */
export function profileSentence(handle: string, p: SharePayload): string {
  const agents = p.agents.filter((a) => a.prompts > 0).map((a) => AGENT_NAMES[a.id] ?? a.id);
  const across = agents.length === 0 ? "" : agents.length === 1 ? ` with ${agents[0]}` : ` across ${agents.slice(0, -1).join(", ")} and ${agents[agents.length - 1]}`;
  const bits = [`${fmt(p.totals.prompts)} prompts${across}`];
  if (p.totals.hours > 0) bits.push(`${fmt(p.totals.hours)} hours`);
  if (p.streak && p.streak.days > 1) bits.push(`a ${fmt(p.streak.days)}-day streak`);
  const list = bits.length > 1 ? `${bits.slice(0, -1).join(", ")} and ${bits[bits.length - 1]}` : bits[0];
  return `${handle}'s ${p.year} on devwrap: ${list}. archetype: ${p.archetype.name.toLowerCase()}. score ${p.score.total}, ${p.score.tier}.`;
}

export function profileMd(handle: string, p: SharePayload, rank: Rank): string {
  const lines: string[] = [
    `- score: ${p.score.total}/100 (${p.score.tier})`,
    rank.state === "clean" ? `- rank: ${rank.label} of ${fmt(rank.of)} on the ${p.year} board (self-reported)` : `- board: ${boardNote(rank.state)} (self-reported)`,
    `- archetype: ${p.archetype.name.toLowerCase()}`,
    `- shipped as: ${p.shipped.title}`,
    `- prompts: ${fmt(p.totals.prompts)}`,
    `- hours with agents: ${fmt(p.totals.hours)}`,
    `- active days: ${fmt(p.totals.activeDays)}`,
  ];
  if (p.streak) lines.push(`- longest streak: ${fmt(p.streak.days)} days`);
  lines.push(`- rage prompts: ${fmt(p.rage.count)}`);
  if (p.git) lines.push(`- commits: ${fmt(p.git.commits)}`);
  if (p.split) lines.push(`- lines by agents: ${p.split.agentPct}%`);
  lines.push(`- bot score: ${p.bot.score} (${p.bot.band})`);
  if (p.topModels.length) lines.push(`- top models: ${p.topModels.join(", ")}`);
  const agents = p.agents.filter((a) => a.prompts > 0);
  return `# ${handle}'s devwrap ${p.year}: ${p.archetype.name.toLowerCase()}, score ${p.score.total}

${profileSentence(handle, p)}

${lines.join("\n")}
${agents.length ? `\n## agents\n\n${agents.map((a) => `- ${AGENT_NAMES[a.id] ?? a.id}: ${fmt(a.prompts)} prompts`).join("\n")}\n` : ""}
card image: ${ORIGIN}/og/${handle}.png

make yours: \`npx devwrap\`. it runs on your machine. 0 bytes sent unless you publish or duel.
`;
}

/** Markdown for /github/:user. Only known counts; an unknown count is left out, never 0. */
export function githubMd(login: string, year: number, title: string, nums: [string, string][], notes: string[]): string {
  return `# ${login}'s github ${year}: ${title}

public github data only. it is not on the devwrap leaderboard.

${nums.length ? nums.map(([v, l]) => `- ${l}: ${v}`).join("\n") : "no public counts are known for this year."}

${notes.length ? `## notes\n\n${notes.map((n) => `- ${n}`).join("\n")}\n` : ""}
the other half: \`npx devwrap\` reads your claude code, codex and cursor history on your machine.
`;
}

/** /api/leaderboard.json rows. Public fields only: no payload, no x handle, nothing private. */
export function leaderboardJson(rows: Row[], board: string, year: number): string {
  return JSON.stringify({
    site: ORIGIN,
    board,
    year,
    count: rows.length,
    self_reported: true,
    rows: rows.map((r, i) => ({
      rank: r.rank_label ?? String(i + 1), handle: r.handle, active_days: r.active_days, active_weeks: r.active_weeks,
      longest_streak: r.longest_streak, tokens: tokenBand(r.tokens), score: r.score, tier: r.tier, archetype: r.archetype_name,
      archetype_id: r.archetype_id, year: r.year,
    })),
  });
}

