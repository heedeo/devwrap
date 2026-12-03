// /github/:user. First pass: a "coming soon" page. The story page lands in
// the next commit.
import type { Env } from "../env";
import { esc, page } from "../html";

type Html = (body: string, n: string, status?: number) => Response;
type CachedPng = (req: Request, ctx: ExecutionContext, maxAge: number, make: () => Promise<Uint8Array | null>, version?: string) => Promise<Response>;

export async function githubRoute(_req: Request, _env: Env, user: string, n: string, html: Html): Promise<Response> {
  const body = `<main class="wrap" style="padding:96px 0 0"><div class="k">github.com/${esc(user)}</div>
<h1 class="h1" style="margin-top:10px">github wrapped is coming soon.</h1>
<p class="lede" style="margin-top:16px">for now, run <b>npx devwrapped</b>. it reads your agent history and your git log on your machine.</p>
<p style="margin-top:28px"><a class="btn" href="/">back to the leaderboard</a></p></main>`;
  return html(page({ title: "github wrapped · devwrapped", description: "github wrapped is coming soon.", path: `/github/${user}`, noindex: true }, body, { nonce: n }), n);
}

export async function githubOgRoute(req: Request, _env: Env, ctx: ExecutionContext, _user: string, cachedPng: CachedPng): Promise<Response> {
  return cachedPng(req, ctx, 300, async () => null);
}
