// Content for the pSEO pages. Every "reads" line comes from the README table or
// the provider source (src/providers/*.ts). Every "how" line restates the rule
// in src/archetype.ts. test/share.test.mjs checks the archetype lines for drift.
import type { QA } from "./seo";

export interface AgentHub {
  slug: string; // "/<slug>"
  name: string;
  /** Agent ids in the share payload. Empty for github (no payload data). */
  ids: string[];
  reads: string[]; // where, what you get
  faq: QA[];
}

const NO_UPLOAD: QA = [
  "does devwrap upload my prompts?",
  "no. the scan reads local files and makes no network requests. nothing leaves your machine unless you press publish or run npx devwrap vs <handle>, which reads that handle's public counts. publish sends counts only, never prompts, file names or repo names.",
];

export const AGENT_HUBS: AgentHub[] = [
  {
    slug: "claude-code-wrapped",
    name: "claude code",
    ids: ["claude"],
    reads: [
      "~/.claude/history.jsonl: your prompts for the full year",
      "~/.claude/projects/**/*.jsonl: tokens, tools and edits, for the days that transcripts still exist",
      "$CLAUDE_CONFIG_DIR is respected",
    ],
    faq: [
      ["how do i get my claude code wrapped?", "run npx devwrap in a terminal. it finds your claude code history, builds the recap on your machine and opens it in your browser."],
      [
        "why do my claude code tokens look low?",
        "claude code deletes transcripts after 30 days by default. prompt counts come from history.jsonl and cover the year, but tokens cover only the days with transcripts. add { \"cleanupPeriodDays\": 0 } to ~/.claude/settings.json to keep the full year next time.",
      ],
      NO_UPLOAD,
    ],
  },
  {
    slug: "codex-wrapped",
    name: "codex",
    ids: ["codex"],
    reads: ["~/.codex/history.jsonl and ~/.codex/sessions/: prompts, tokens, tools and edits", "$CODEX_HOME is respected"],
    faq: [
      ["how do i get my codex wrapped?", "run npx devwrap in a terminal. it reads your codex history and sessions on your machine and opens the recap in your browser."],
      ["what does it show for codex?", "your prompts, tokens, tools and file edits, next to your other agents and your git log."],
      NO_UPLOAD,
    ],
  },
  {
    slug: "cursor-wrapped",
    name: "cursor",
    ids: ["cursor"],
    reads: ["state.vscdb in cursor's global storage: prompts, sessions and lines added"],
    faq: [
      ["how do i get my cursor wrapped?", "run npx devwrap in a terminal. it reads cursor's local database and opens the recap in your browser."],
      ["why are there no cursor tokens?", "cursor keeps no token counts on disk. devwrap shows none instead of guessing."],
      NO_UPLOAD,
    ],
  },
  {
    slug: "opencode-wrapped",
    name: "opencode",
    ids: ["opencode"],
    reads: ["~/.local/share/opencode/opencode*.db: prompts, tokens and cost", "$OPENCODE_DATA_DIR is respected"],
    faq: [
      ["how do i get my opencode wrapped?", "run npx devwrap in a terminal. it reads the opencode database on your machine and opens the recap in your browser."],
      ["is the cost what i paid?", "not always. devwrap shows money as an api-equivalent value. if you are on a subscription, you paid less."],
      NO_UPLOAD,
    ],
  },
  {
    slug: "gemini-cli-wrapped",
    name: "gemini cli",
    ids: ["gemini"],
    reads: ["~/.gemini/tmp/*/chats/: prompts, tokens and tools"],
    faq: [
      ["how do i get my gemini cli wrapped?", "run npx devwrap in a terminal. it reads your gemini cli chats on your machine and opens the recap in your browser."],
      ["what does it show for gemini cli?", "your prompts, tokens and tool calls, next to your other agents and your git log."],
      NO_UPLOAD,
    ],
  },
  {
    slug: "copilot-wrapped",
    name: "github copilot",
    ids: ["copilot"],
    reads: [
      "vs code chat sessions in workspace storage and global storage: prompts and sessions",
      "the copilot cli in ~/.copilot/session-state/: prompts, and tokens from the end of each session",
    ],
    faq: [
      ["how do i get my copilot wrapped?", "run npx devwrap in a terminal. it reads copilot chat sessions from vs code and the copilot cli on your machine."],
      ["does it need my github login?", "no. it reads local files only. it signs in to nothing."],
      NO_UPLOAD,
    ],
  },
  {
    slug: "cline-wrapped",
    name: "cline",
    ids: ["cline", "roo", "kilo"],
    reads: ["task folders of cline, roo code and kilo code in vs code global storage", "~/.cline/data/tasks/ for the cline cli"],
    faq: [
      ["how do i get my cline wrapped?", "run npx devwrap in a terminal. it reads cline task history on your machine and opens the recap in your browser."],
      ["does it read roo code and kilo code too?", "yes. all three keep the same task layout, so devwrap reads each of them and counts them as separate agents."],
      NO_UPLOAD,
    ],
  },
  {
    slug: "aider-wrapped",
    name: "aider",
    ids: ["aider"],
    reads: [".aider.input.history and .aider.chat.history.md, in the repos your agents worked in and in your home folder: prompts, sessions, models, tokens and cost"],
    faq: [
      ["how do i get my aider wrapped?", "run npx devwrap in a terminal. it finds aider history files in your repos and your home folder."],
      ["why is some aider history missing?", "devwrap looks in the repos your agents worked in and in your home folder. aider history in other folders is not found."],
      NO_UPLOAD,
    ],
  },
  {
    slug: "github-wrapped",
    name: "github",
    ids: [],
    reads: [
      "on this site: public github data for any username, from the github api",
      "in the cli: npx devwrap asks once for your username. with $GITHUB_TOKEN or $GH_TOKEN set it adds the contribution calendar and private counts, never private repo names",
    ],
    faq: [
      ["can i get github wrapped without a terminal?", "yes. enter a github username on this page. you get that public github year in a few seconds."],
      ["is github wrapped on the leaderboard?", "no. the leaderboard has only cards that people publish from npx devwrap."],
      ["why are some github numbers missing?", "without a token, github gives no contribution calendar, reviews or private counts. devwrap leaves an unknown number out. it never shows it as 0."],
    ],
  },
];

export const hubBySlug = (slug: string) => AGENT_HUBS.find((h) => h.slug === slug) ?? null;
export const hubForAgent = (id: string) => AGENT_HUBS.find((h) => h.ids.includes(id)) ?? null;

export interface ArchetypeInfo {
  id: string;
  name: string;
  line: string;
  how: string;
}

export const ARCHETYPE_INFO: ArchetypeInfo[] = [
  { id: "multi-agent-juggler", name: "The Multi-Agent Juggler", line: "one agent was never going to be enough.", how: "use 3 or more agents in the year, and give the second one at least 10% of your prompts." },
  { id: "night-shift", name: "The Night Shift", line: "you ship when the city sleeps. your agents never got a night off.", how: "send at least 12% of your prompts between 00:00 and 05:00." },
  { id: "marathoner", name: "The Marathoner", line: "you showed up every day. the streak is the proof.", how: "keep a streak of 21 days or more in a row." },
  { id: "delegator", name: "The Delegator", line: "you set the direction and let the agents drive.", how: "send \"continue\" or similar in at least 5% of your prompts, or let agents write 70% or more of your new lines." },
  { id: "polite-one", name: "The Polite One", line: "you said please to a language model. a lot.", how: "say please or thanks in at least 10% of your prompts." },
  { id: "novelist", name: "The Novelist", line: "your prompts have chapters. the agents read every word.", how: "write a median prompt of 250 characters or more." },
  { id: "bulldozer", name: "The Bulldozer", line: "you do not refactor. you rebuild.", how: "let agents write 1,500 or more lines per active day, or land one commit that adds 10,000 lines or more." },
  { id: "weekend-warrior", name: "The Weekend Warrior", line: "weekdays are for meetings. saturdays are for shipping.", how: "send 35% or more of your prompts on saturday or sunday." },
  { id: "surgeon", name: "The Surgeon", line: "short prompts, small cuts, no wasted words.", how: "keep your median prompt at 60 characters or less, with at most one file edit for every two prompts." },
  { id: "pair-programmer", name: "The Pair Programmer", line: "a steady back and forth. you and the agent, one prompt at a time.", how: "the default. you get it when no other trait is strong enough. when several traits match, the strongest one wins." },
];

export const archetypeInfo = (id: string) => ARCHETYPE_INFO.find((a) => a.id === id) ?? null;
