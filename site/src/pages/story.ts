// The CLI recap template (src/page/template.html) served by the Worker:
// /github/:user in github-only mode, {mode: "github", year, github}, and
// /u/:handle in published mode, {mode: "published", ...} (see ../published.ts).
// The Worker changes the template in these ways:
// 1. Its meta CSP goes. It allows only data: fonts and blocks every request, and
//    a header CSP can only add limits. The response gets the site's nonce CSP.
// 2. Fonts load from /fonts/... (same origin) instead of inline base64.
// 3. Every executable <script> gets the per-response nonce.
// 4. A slim navbar sits above the 9:16 frame, and the frame fits below it.
// 5. A page can add its own CSS and HTML after the frame (the profile below the story).
// All hooks are replaced in one pass, so text in the data can never act as a hook.
// test/share.test.mjs checks that the template keeps the hooks used here.
import TEMPLATE from "../../../src/page/template.html";
import type { GitHubStats } from "../../../src/types";
import { MARK, ORIGIN, esc } from "../html";

/** Same escaping as src/html.ts: no "</script>", no JS line breaks. */
function scriptSafe(s: string): string {
  return s.replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

const BAR_CSS = `
:root{--dwn:52px}
body{padding-top:var(--dwn)}
#stage{height:calc(90vh - var(--dwn));height:calc(90dvh - var(--dwn))}
@media (max-width:640px) and (min-aspect-ratio:9/22) and (max-aspect-ratio:3/4){
  #stage{height:calc(100vh - var(--dwn));height:calc(100dvh - var(--dwn))}
}
.dwn{position:fixed;top:0;left:0;right:0;height:var(--dwn);z-index:50;display:flex;align-items:center;justify-content:space-between;gap:16px;padding:0 20px;
  background:rgba(233,231,226,.85);-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);border-bottom:1px solid rgba(21,23,43,.08);
  font-family:"Geist",system-ui,sans-serif;color:#15172b}
.dwn a{text-decoration:none;color:inherit}
.dwn-b{display:flex;align-items:center;gap:8px;font-size:17px}
.dwn-b svg{display:block;height:15px;width:auto;color:#2a3fff}
.dwn-b b{font-weight:560;letter-spacing:-.04em}
.dwn-l{display:flex;border:1px solid rgba(21,23,43,.18)}
.dwn-l a{padding:6px 13px;font-size:13px;font-weight:520;color:#6b6c80;white-space:nowrap}
.dwn-l a + a{border-left:1px solid rgba(21,23,43,.18)}
.dwn-l a:hover{color:#15172b;background:rgba(255,255,255,.6)}
.dwn-c{height:32px;padding:0 13px;background:#15172b;color:#fff;font-size:13px;font-weight:560;white-space:nowrap;min-width:118px}
.dwn-c:hover{background:#2a3fff}
@media (max-width:720px){:root{--dwn:48px}.dwn{padding:0 14px}.dwn-l{display:none}}
`;

const BAR_JS = `(function(){var b=document.querySelector(".dwn-c");if(!b)return;b.addEventListener("click",function(e){e.stopPropagation();var v=b.getAttribute("data-copy");
if(!navigator.clipboard)return;navigator.clipboard.writeText(v).then(function(){b.textContent="copied";setTimeout(function(){b.textContent=v},1500)},function(){})})})();`;

const BAR = `<nav class="dwn" aria-label="devwrap">
<a class="dwn-b" href="/" aria-label="devwrap, home">${MARK}<b>devwrap</b></a>
<div class="dwn-l"><a href="/#board">leaderboard</a><a href="/github-wrapped">github wrapped</a><a href="/#how">how it works</a></div>
<button class="dwn-c" type="button" data-copy="npx devwrap" aria-label="copy the command npx devwrap">npx devwrap</button>
</nav>`;

const HOOKS = ["<title>devwrap</title>", "</head>", "<body>", "__STATS_JSON__", "__SHARE_URL__", "<script>", '<div class="dlg" id="dlg"'];

/** The template with the fixed changes applied, or null when its hooks moved. */
function prepare(t: string): string | null {
  if (!HOOKS.every((h) => t.includes(h))) return null;
  const out = t
    .replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\n?/, "")
    .replace("url(data:font/woff2;base64,__GEIST_WOFF2__)", "url(/fonts/geist.woff2)")
    .replace("url(data:font/woff2;base64,__GEIST_PIXEL_WOFF2__)", "url(/fonts/geist-pixel.woff2)")
    .replace('<link rel="icon" href="data:,">', '<link rel="icon" href="/favicon.svg" type="image/svg+xml">\n<link rel="apple-touch-icon" href="/apple-touch-icon.png">')
    .replace("</head>", `<style>${BAR_CSS}</style>\n__DW_CSS__\n</head>`)
    .replace("<body>", "<body>\n__DW_BAR__")
    .replace('<div class="dlg" id="dlg"', '__DW_AFTER__\n<div class="dlg" id="dlg"');
  if (/http-equiv="Content-Security-Policy"|__GEIST/.test(out)) return null;
  return out;
}

const BASE = prepare(TEMPLATE);
const HOOK_RE = /<title>devwrap<\/title>|<script>|__DW_CSS__|__DW_BAR__|__DW_AFTER__|__SHARE_URL__|__STATS_JSON__/g;

/**
 * Fill the template. `head` replaces the bare <title>, `css` goes after the
 * template's own styles, `after` goes below the story frame. One pass with a
 * function replacer: no replacement is scanned again, and "$" is never a pattern.
 */
export function storyHtml(o: { stats: unknown; nonce: string; head: string; css?: string; after?: string }): string | null {
  if (!BASE) return null;
  const map: Record<string, string> = {
    "<title>devwrap</title>": o.head,
    "<script>": `<script nonce="${o.nonce}">`,
    __DW_CSS__: o.css ? `<style>${o.css}</style>` : "",
    __DW_BAR__: `${BAR}\n<script nonce="${o.nonce}">${BAR_JS}</script>`,
    __DW_AFTER__: o.after ?? "",
    __SHARE_URL__: "",
    __STATS_JSON__: scriptSafe(JSON.stringify(o.stats)),
  };
  return BASE.replace(HOOK_RE, (m) => map[m]);
}

export interface StoryMeta {
  title: string;
  description: string;
  url: string;
  image: string;
  imageAlt: string;
  noindex: boolean;
}

/** The <head> tags for a story page: title, description, canonical, robots, og and twitter. */
export function storyHead(m: StoryMeta, extra = ""): string {
  return `<title>${esc(m.title)}</title>
<meta name="description" content="${esc(m.description)}">
${m.noindex ? '<meta name="robots" content="noindex">\n' : ""}<link rel="canonical" href="${esc(m.url)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="devwrap by heedeo">
<meta property="og:url" content="${esc(m.url)}">
<meta property="og:title" content="${esc(m.title)}">
<meta property="og:description" content="${esc(m.description)}">
<meta property="og:image" content="${esc(m.image)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(m.imageAlt)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(m.title)}">
<meta name="twitter:description" content="${esc(m.description)}">
<meta name="twitter:image" content="${esc(m.image)}">
<meta name="twitter:image:alt" content="${esc(m.imageAlt)}">
<link rel="preload" href="/fonts/geist.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/geist-pixel.woff2" as="font" type="font/woff2" crossorigin>${extra ? "\n" + extra : ""}`;
}

export function githubStoryHtml(g: GitHubStats, nonce: string, meta: { title: string; description: string; image: string; imageAlt: string }): string | null {
  const url = `${ORIGIN}/github/${encodeURIComponent(g.user.login)}`;
  return storyHtml({
    stats: { mode: "github", year: g.year, github: g },
    nonce,
    head: storyHead({ ...meta, url, noindex: true }),
  });
}
