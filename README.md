# devwrap

your year with ai coding agents. made by [heedeo](https://devwrap.heedeo.com/?utm_source=devwrap&utm_medium=readme).

```sh
npx devwrap
```

it reads your claude code, codex, cursor, opencode, gemini cli, copilot, cline, roo code, kilo code and aider history, plus the git history of the repos they touched. then it opens a story of your year in your browser. it runs on your machine. it sends 0 bytes, unless you opt in to the github year.

- how many prompts you sent, and how many hours you spent with agents
- which agent won each month
- how much of your new code the agents wrote (estimated, with the method shown)
- your toolbelt, your top files, your time map, your longest streak
- a receipt of your api-equivalent value, and what caching saved you
- **are you the human or the bot?** a bot-likeness score, the way heedeo scores sign-ups
- your archetype, and share cards for x, instagram and linkedin

at the end it asks if you want a link to your card. your github username is your name on devwrap: `devwrap.heedeo.com/u/<your github username>`. it asks for an x username too. press enter to skip it. only counts are sent, never prompts.

## privacy

this is a security company's tool, so the rules are strict.

- **no network by default.** the local scan makes no network requests. the exceptions are opt-in: the github year below, `npx devwrap vs <handle>` (it reads that handle's public counts), and publish. after a publish from the terminal, a later run asks devwrap.heedeo.com how many people dueled you, with the token saved in `~/.devwrap/state.json`. the recap page loads nothing from the internet. fonts are inlined.
- **local only.** it reads files on your disk and writes one html file, `~/Downloads/devwrap-<year>.html`, with owner-only permissions.
- **your words stay on your screen.** the page shows a few of your own prompt snippets (your first prompt of the year, your most repeated phrases). share cards never include them. repo names are hidden on share cards unless you turn them on.
- **zero runtime dependencies.** the published package is one bundled file. read it: `dist/cli.mjs`.
- **no install scripts.**

## github wrapped (opt-in)

add your public github year to the recap: contributions, pull requests, reviews, your streak, top repos, top languages, new repos and a title like "the pr machine".

run `npx devwrap`. before the scan, it asks once for your github username. type it, or press esc to skip.

- it calls `api.github.com` only when you give a username. press esc, or enter on an empty box, to skip.
- it can suggest a name, from local facts only, with no network. first `git config github.user`. then a `github.com` remote owner of the repos your agents worked in that matches your `git config user.name` (spaces removed, any case). then the owner of a fork you push to. names that look like an organization are left out. if nothing fits, there is no suggestion. it prints only the owner name, never a remote url. it reads no gh config and no credential file.
- the prompt shows only in an interactive terminal. with no tty, or with `CI` set, it skips the prompt and prints plain lines.
- it prints `fetching public github data for <user> from api.github.com` before the first request. the fetch runs next to the local scan.
- it sends github only your username, plus your token if one is set. nothing from your local scan leaves your machine.
- it reads `$GITHUB_TOKEN` or `$GH_TOKEN` if set, and then uses the graphql api. it reads no other credential and does not run `gh`. the token is never printed, stored or written into the html.
- without a token it uses the public rest api. github does not give the contribution calendar, reviews or private counts there, so those show as unknown, never as zero. commits are unknown too: github's public commit search matches an author email, so it also counts commits that other repos copy, mirror or attribute to you. the tokenless api allows 60 requests an hour and 10 searches a minute.
- with a token, private repo names are left out. only counts are kept.
- if github fails (no such user, rate limit, no network), the recap still runs without it.
- `--demo` reads nothing from disk. it calls github only when you give a name. if you skip, it shows made-up github data and makes no request.

## what it reads

| agent | where | what you get |
|---|---|---|
| claude code | `~/.claude/history.jsonl`, `~/.claude/projects/**/*.jsonl` | prompts for the full year. tokens, tools and edits for the days that transcripts still exist |
| codex | `~/.codex/history.jsonl`, `~/.codex/sessions/` | prompts, tokens, tools, edits |
| cursor | `state.vscdb` in cursor's global storage | prompts, sessions, lines added. cursor keeps no token counts on disk |
| opencode | `~/.local/share/opencode/opencode*.db` | prompts, tokens, cost |
| gemini cli | `~/.gemini/tmp/*/chats/` | prompts, tokens, tools |
| git | repos that your agents worked in | your commits, lines, agent co-authored commits |

`$CLAUDE_CONFIG_DIR`, `$CODEX_HOME` and `$OPENCODE_DATA_DIR` are respected.

## honest numbers

- **claude code deletes transcripts after 30 days by default.** your prompts are kept for longer in `history.jsonl`, so prompt counts cover the year. tokens and cost cover only the days with transcripts. the recap shows the gap as "no data", never as zero. to get a full year next time, add this to `~/.claude/settings.json`:

  ```json
  { "cleanupPeriodDays": 0 }
  ```

- **tokens are deduplicated.** claude code writes the same response to a transcript more than once. we count each `message.id + requestId` once.
- **cache is split out.** the headline token count is input + output. cache reads are shown on their own, because they are often 100x larger.
- **money is "api-equivalent value", not what you paid.** it prices tokens with a pinned snapshot of [litellm's price table](https://github.com/BerriAI/litellm). if you are on a subscription, you paid less. models with no known price are counted as "unpriced", never guessed.
- **"agent-written" is an estimate.** it divides the lines your agents wrote with edit tools by the lines added in your own git commits, over the same window. the recap shows the method next to the number.
- **the bot score is for fun.** it looks at prompt length, one-word prompts, repeats, late-night prompts and very fast follow-ups.

## options

```
--year <yyyy>   year to recap (default: this year, or last year in january)
--out <file>    where to write the html recap
--no-open       write the recap but do not open the browser
--json          print the stats as json (contains your prompts, keep it private)
--demo          synthetic demo data, reads nothing from disk
```

advanced, for scripts:

```
--github <user> add the public github year for <user>, without the prompt
--no-github     do not ask for a github username
```

`NO_COLOR`, `NO_MOTION` and `CI` are respected. any key skips the current animation.

needs node 18 or later. cursor and opencode history need node 22.5 or later, and older node skips them.

## development

```sh
npm install
npm test            # typecheck, build, run tests against synthetic fixtures
npm run demo        # build and open the recap with demo data
npm run dev:page    # write dev/preview.html from demo data
npm run prices      # refresh src/prices.json from litellm
```

- `src/providers/` one parser per agent
- `src/collect.ts` turns everything into one `Stats` object (`src/types.ts`)
- `src/github.ts` the opt-in github year. fetch only, no node apis
- `src/term.ts` the terminal flow: colors, keys, the github prompt, live steps
- `src/page/template.html` the story page, plain html, css and js
- `scripts/build.mjs` bundles everything into `dist/cli.mjs`

new agent parsers are welcome. add a provider, a synthetic fixture and a test. never commit real history.

## credits

- [ccusage](https://github.com/ryoppippi/ccusage) for the claude code dedupe rule and pricing approach
- [codeburn](https://github.com/getagentseal/codeburn) for its notes on each agent's storage format
- [litellm](https://github.com/BerriAI/litellm) for model prices
- [geist](https://vercel.com/font) by vercel and basement.studio, under the sil open font license (`assets/GEIST-OFL.txt`)

## made by heedeo

[heedeo](https://heedeo.com/?utm_source=devwrap&utm_medium=readme) tells humans, good agents and bots apart at sign-up. free for 1,000 checks a month.

mit license.
