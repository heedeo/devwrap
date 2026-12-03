// Search and crawler files: JSON-LD, the home FAQ, robots.txt and sitemap.xml.
// Every answer here must stay true for the current CLI (see src/cli.ts HELP).
import { ORIGIN, REPO_URL } from "./html";

/** A JSON-LD block. "<" is escaped, so data can never close the script tag. */
export function ldScript(data: unknown, nonce: string): string {
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return `<script type="application/ld+json" nonce="${nonce}">${json}</script>`;
}

export const SOFTWARE_LD = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "devwrap",
  alternateName: ["npx devwrap", "devwrap by heedeo"],
  description:
    "spotify wrapped for developers: a story of your year with ai coding agents (claude code, codex, cursor and more), built on your machine from local history.",
  url: ORIGIN + "/",
  applicationCategory: "DeveloperApplication",
  operatingSystem: "macOS, Linux, Windows",
  softwareRequirements: "Node.js 22 or later",
  license: "https://opensource.org/licenses/MIT",
  isAccessibleForFree: true,
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  codeRepository: REPO_URL,
  sameAs: [REPO_URL],
  author: { "@type": "Organization", name: "heedeo", url: "https://heedeo.com" },
};

export type QA = [string, string];

export function faqLd(items: QA[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
  };
}

export const HOME_FAQ: QA[] = [
  [
    "what is devwrap?",
    "spotify wrapped for developers. npx devwrap reads your claude code, codex, cursor and other agent history on your machine and turns your ai coding year into a story: a score, an archetype, your streak and your rage count.",
  ],
  [
    "is devwrap safe to run?",
    "the scan reads local files only and makes no network requests. github is opt-in: only when you give a username does it call api.github.com for public data. nothing reaches devwrap.heedeo.com unless you press publish or run npx devwrap vs <handle>, which reads that handle's public counts. publish sends counts only, never prompts, file names or repo names. the code is mit licensed and public.",
  ],
  [
    "what does it read?",
    "claude code, codex, cursor, opencode, gemini cli, github copilot, cline, roo code, kilo code and aider history, plus the git log of the repos your agents worked in. it reads only what is already on your disk.",
  ],
  [
    "is there a claude code wrapped?",
    "yes. devwrap reads ~/.claude/history.jsonl for prompts across the year and your transcripts for tokens, tools and edits. claude code deletes transcripts after 30 days by default, so token counts cover only the days that still have them.",
  ],
  [
    "is there a cursor wrapped?",
    "yes. devwrap reads cursor's state.vscdb for prompts, sessions and lines added. cursor keeps no token counts on disk, so the recap shows none instead of guessing.",
  ],
  [
    "can i get github wrapped without a terminal?",
    "yes. enter a github username on devwrap.heedeo.com for a recap of that public github year. it uses public data only and is not on the leaderboard.",
  ],
];

// Crawlers named here get the same rules as everyone. Naming them makes the
// "allow" explicit for AI crawlers that look for their own group.
const AI_BOTS = ["GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "Claude-User", "Claude-SearchBot", "PerplexityBot", "Google-Extended", "Applebot-Extended", "CCBot"];

export function robotsTxt(): string {
  const rules = ["Allow: /", "Allow: /api/leaderboard.json", "Disallow: /api/", "Disallow: /submit"].join("\n");
  return [...["*", ...AI_BOTS].map((ua) => `User-agent: ${ua}\n${rules}`), `Sitemap: ${ORIGIN}/sitemap.xml`, ""].join("\n\n");
}

export interface SitemapUrl {
  path: string;
  lastmod?: number; // ms
  priority?: string;
}

const xmlEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function sitemapXml(urls: SitemapUrl[]): string {
  const body = urls
    .map(
      (u) =>
        `<url><loc>${xmlEsc(ORIGIN + u.path)}</loc>${u.lastmod ? `<lastmod>${new Date(u.lastmod).toISOString().slice(0, 10)}</lastmod>` : ""}${u.priority ? `<priority>${u.priority}</priority>` : ""}</url>`,
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}
