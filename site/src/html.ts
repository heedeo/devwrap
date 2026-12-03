// Shared page shell: fonts, tokens, header, footer, escaping and formatting.
// Pages are server-rendered strings. Scripts are inline, tiny and carry a
// per-response nonce, so the CSP blocks every other script.

export const SITE = "wrapped.heedeo.com";
export const ORIGIN = "https://wrapped.heedeo.com";
export const HEEDEO_URL = "https://heedeo.com/?utm_source=devwrapped";
export const REPO_URL = "https://github.com/heedeo/devwrapped";

export const MARK =
  '<svg class="mk" viewBox="-14 -14 532 478" aria-hidden="true"><g fill="currentColor" stroke="currentColor" stroke-width="22" stroke-linejoin="round"><path d="M33 11H344L492 141V282L367 212V124H33Z"/><path d="M33 11H344L492 141V282L367 212V124H33Z" transform="rotate(180 252 225)"/></g></svg>';

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ESC[c]);

export const fmt = (n: number) => Math.round(n).toLocaleString("en-US");
export function compact(n: number): string {
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, "") + "m";
  if (n >= 1e4) return Math.round(n / 1e3) + "k";
  return fmt(n);
}
export const plural = (n: number, one: string, many = one + "s") => (n === 1 ? one : many);

const GRAIN =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 .55 -.24'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")";
export const GRAIN_URL = GRAIN;

const CSS = `
@font-face{font-family:"Geist";src:url(/fonts/geist.woff2) format("woff2");font-weight:100 900;font-style:normal;font-display:swap}
@font-face{font-family:"Geist Pixel";src:url(/fonts/geist-pixel.woff2) format("woff2");font-weight:400;font-style:normal;font-display:swap}
:root{--blue:#2a3fff;--b2:#5c74ff;--b3:#aab6ff;--b4:#d8dcff;--ink:#06081a;--mute:#585c76;--line:#e2e2de;--soft:#eef0ff;
  --page:#fbfbf8;--paper:#ffffff;--accent:#ff5a1f;--grain:${GRAIN}}
*{box-sizing:border-box;margin:0;padding:0}
html{-webkit-text-size-adjust:100%}
body{background:var(--page);color:var(--ink);font-family:"Geist",system-ui,sans-serif;font-weight:450;font-size:16px;line-height:1.45;
  -webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
a{color:inherit}
button,input{font:inherit;color:inherit}
button{cursor:pointer;background:none;border:0}
.wrap{max-width:1120px;margin:0 auto;padding:0 32px}
.px{font-family:"Geist Pixel","Geist",sans-serif;font-weight:400;letter-spacing:-.02em}
.tn{font-variant-numeric:tabular-nums}
.mute{color:var(--mute)}
.blue{background-color:var(--blue);background-image:var(--grain);background-size:180px 180px;color:#fff}
.mk{display:block;height:1em;width:auto}

/* header */
.hd{border-bottom:1px solid var(--line)}
.top{display:flex;align-items:center;justify-content:space-between;height:72px}
.brand{display:flex;align-items:center;gap:10px;text-decoration:none;font-size:17px}
.brand .mk{color:var(--blue);height:17px}
.brand b{font-weight:500;letter-spacing:-.045em;font-size:19px}
.brand span{color:var(--mute);font-weight:500}
.nav{display:flex;gap:24px;font-size:14px;font-weight:520}
.nav a{text-decoration:none;color:var(--mute)}
.nav a:hover{color:var(--ink)}

/* type */
.k{font-size:15px;font-weight:520;color:var(--mute)}
.h1{font-size:64px;font-weight:620;letter-spacing:-.045em;line-height:1}
.h2{font-size:36px;font-weight:620;letter-spacing:-.035em;line-height:1.05}
.lede{font-size:19px;font-weight:470;line-height:1.4;letter-spacing:-.01em;color:#2a2d44}

/* controls */
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;border:1px solid var(--ink);padding:12px 18px;font-size:15px;font-weight:560;text-decoration:none;background:var(--paper)}
.btn:hover{background:var(--ink);color:#fff}
.btn.solid{background:var(--blue);border-color:var(--blue);color:#fff}
.btn.solid:hover{background:#1d2fe0;border-color:#1d2fe0}
.btn[disabled]{opacity:.45;cursor:default}
.field{display:flex;border:1px solid #c9cad6;background:var(--paper)}
.field:focus-within{border-color:var(--blue)}
.field span{padding:12px 0 12px 14px;color:var(--mute);font-weight:500}
.field input{flex:1;min-width:0;border:0;outline:0;background:none;padding:12px 14px 12px 2px;font-size:16px;font-weight:500}
.field button{border-left:1px solid #c9cad6;padding:0 18px;font-weight:560;background:var(--paper)}
.field button:hover{background:var(--ink);color:#fff}
label.lb{display:block;font-size:14px;font-weight:560;margin-bottom:8px}

/* footer */
.ft{border-top:1px solid var(--line);margin-top:96px}
.foot{padding-top:36px;padding-bottom:48px}
.foot .row{display:flex;justify-content:space-between;align-items:flex-start;gap:32px}
.foot .brand{font-size:17px}
.foot p{max-width:440px;margin-top:14px;font-size:14px;color:var(--mute)}
.foot .links{display:flex;flex-direction:column;gap:8px;font-size:14px;font-weight:520;text-align:right}
.foot .links a{text-decoration:none}
.foot .links a:hover{text-decoration:underline;text-underline-offset:.2em}

@media (max-width:760px){
  .wrap{padding:0 16px}
  .top{height:60px}
  .nav{gap:16px}
  .nav .wide{display:none}
  .h1{font-size:42px}
  .h2{font-size:28px}
  .lede{font-size:17px}
  .ft{margin-top:64px}
  .foot .row{flex-direction:column}
  .foot .links{text-align:left}
}
`;

export interface Meta {
  title: string;
  description: string;
  path: string;
  image?: string; // absolute URL
  imageAlt?: string;
  noindex?: boolean;
}

export function page(meta: Meta, body: string, opts: { css?: string; head?: string; nonce: string }): string {
  const url = ORIGIN + meta.path;
  const img = meta.image ?? ORIGIN + "/og/home.png";
  const alt = meta.imageAlt ?? "devwrapped by heedeo";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(meta.title)}</title>
<meta name="description" content="${esc(meta.description)}">
<link rel="canonical" href="${esc(url)}">
${meta.noindex ? '<meta name="robots" content="noindex">' : ""}
<meta property="og:type" content="website">
<meta property="og:site_name" content="devwrapped by heedeo">
<meta property="og:url" content="${esc(url)}">
<meta property="og:title" content="${esc(meta.title)}">
<meta property="og:description" content="${esc(meta.description)}">
<meta property="og:image" content="${esc(img)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(alt)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(meta.title)}">
<meta name="twitter:description" content="${esc(meta.description)}">
<meta name="twitter:image" content="${esc(img)}">
<meta name="twitter:image:alt" content="${esc(alt)}">
<meta name="theme-color" content="#fbfbf8">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preload" href="/fonts/geist.woff2" as="font" type="font/woff2" crossorigin>
${opts.head ?? ""}
<style>${CSS}${opts.css ?? ""}</style>
</head>
<body>
${header()}
${body}
${footer()}
</body>
</html>`;
}

function header(): string {
  return `<header class="hd"><div class="wrap top">
  <a class="brand" href="/" aria-label="devwrapped by heedeo, home">${MARK}<b>heedeo</b><span>devwrapped</span></a>
  <nav class="nav"><a href="/#board">leaderboard</a><a class="wide" href="/#github">github</a><a href="${REPO_URL}">source</a></nav>
</div></header>`;
}

function footer(): string {
  return `<footer class="ft"><div class="wrap foot">
  <div class="row">
    <div>
      <a class="brand" href="${HEEDEO_URL}">${MARK}<b>heedeo</b></a>
      <p>devwrapped is open source and made by heedeo. heedeo finds bots, fake accounts and bad agents at sign-up.</p>
    </div>
    <div class="links">
      <a href="${HEEDEO_URL}">heedeo.com</a>
      <a href="${REPO_URL}">github.com/heedeo/devwrapped</a>
      <span class="mute">mit license</span>
    </div>
  </div>
</div></footer>`;
}

export const FAVICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-14 -14 532 478"><g fill="#2a3fff" stroke="#2a3fff" stroke-width="22" stroke-linejoin="round"><path d="M33 11H344L492 141V282L367 212V124H33Z"/><path d="M33 11H344L492 141V282L367 212V124H33Z" transform="rotate(180 252 225)"/></g></svg>`;
