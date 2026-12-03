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

/* navbar */
html{scroll-padding-top:84px}
@media (prefers-reduced-motion:no-preference){html{scroll-behavior:smooth}}
.hd{position:sticky;top:0;z-index:50;background:rgba(251,251,248,.74);-webkit-backdrop-filter:saturate(1.5) blur(14px);backdrop-filter:saturate(1.5) blur(14px);
  border-bottom:1px solid transparent;transition:transform .6s cubic-bezier(.22,.61,.36,1),border-color .3s ease,background-color .3s ease}
.hd.sc{border-bottom-color:rgba(6,8,26,.09)}
.hd.off{transform:translateY(-101%)}
.top{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:center;gap:20px;height:64px}
.brand{display:inline-flex;align-items:center;gap:9px;text-decoration:none;font-size:17px;justify-self:start}
.brand .mk{color:var(--blue);height:16px}
.brand b{font-weight:560;letter-spacing:-.04em;font-size:18px}
.seg{display:flex;border:1px solid #c9cad6;background:rgba(255,255,255,.55)}
.seg a{position:relative;padding:7px 15px;font-size:13.5px;font-weight:520;color:var(--mute);text-decoration:none;white-space:nowrap;transition:color .2s,background-color .2s}
.seg a + a{border-left:1px solid #c9cad6}
.seg a:hover{color:var(--ink);background:rgba(255,255,255,.9)}
.seg a[aria-current]{color:var(--ink);background:var(--paper)}
.seg a[aria-current]::after{content:"";position:absolute;left:-1px;right:-1px;bottom:-1px;height:2px;background:var(--blue)}
.act{display:flex;align-items:center;gap:8px;justify-self:end}
.stars{display:inline-flex;align-items:center;gap:7px;height:34px;padding:0 11px;border:1px solid #c9cad6;background:rgba(255,255,255,.55);font-size:13.5px;font-weight:540;text-decoration:none;white-space:nowrap;transition:border-color .2s,background-color .2s}
.stars:hover{border-color:var(--ink);background:var(--paper)}
.stars svg{width:14px;height:14px;color:var(--blue);flex:none}
.stars b{font-weight:620;padding-left:9px;margin-left:2px;border-left:1px solid #c9cad6;align-self:stretch;display:flex;align-items:center;font-variant-numeric:tabular-nums}
.ncta{display:inline-flex;align-items:center;gap:10px;height:34px;padding:0 12px 0 14px;border:1px solid var(--ink);background:var(--ink);color:#fff;font-size:13.5px;font-weight:560;white-space:nowrap;transition:background-color .2s,border-color .2s}
.ncta:hover{background:var(--blue);border-color:var(--blue)}
.ncta .lbl{display:grid}
.ncta .lbl > span{grid-area:1/1;transition:opacity .2s}
.ncta .lbl .y,.ncta.ok .lbl .n{opacity:0}
.ncta.ok .lbl .y{opacity:1}
.ncta svg{width:14px;height:14px;flex:none}
.ncta .ck,.ncta.ok .cp{display:none}
.ncta.ok .ck{display:block}
.mb{display:none;width:34px;height:34px;border:1px solid #c9cad6;background:rgba(255,255,255,.55);align-items:center;justify-content:center}
.mb svg{width:18px;height:18px}
.mb path{transition:transform .35s cubic-bezier(.22,.61,.36,1);transform-origin:10px 10px}
.hd.menu .mb .l1{transform:rotate(45deg) translateY(3px)}
.hd.menu .mb .l2{transform:rotate(-45deg) translateY(-3px)}
.mnav{display:none;border-top:1px solid var(--line);padding:8px 0 16px}
.mnav a{display:flex;justify-content:space-between;align-items:center;padding:14px 0;border-bottom:1px solid var(--line);font-size:20px;font-weight:560;letter-spacing:-.025em;text-decoration:none}
.mnav a[aria-current]{color:var(--blue)}
.mnav a small{font-size:14px;font-weight:500;color:var(--mute);letter-spacing:0;display:inline-flex;align-items:center;gap:6px}
.mnav a small svg{width:13px;height:13px;color:var(--blue)}
.hd.menu .mnav{display:block;animation:drop .35s cubic-bezier(.22,.61,.36,1)}
@keyframes drop{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:none}}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
@media (min-width:861px){.hd.menu .mnav{display:none}}
@media (prefers-reduced-motion:reduce){.hd,.mb path,.ncta .lbl > span{transition:none}.hd.menu .mnav{animation:none}}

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

@media (max-width:1040px){
  .top{grid-template-columns:auto minmax(0,1fr) auto}
  .seg{justify-self:center}
  .stars .w{display:none}
}
@media (max-width:860px){
  .top{grid-template-columns:minmax(0,1fr) auto}
  .seg,.stars{display:none}
  .mb{display:inline-flex}
}
@media (max-width:760px){
  .wrap{padding:0 16px}
  .top{height:58px;gap:12px}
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
${header(meta.path)}
${body}
${footer()}
<script nonce="${opts.nonce}">${NAV_JS}</script>
</body>
</html>`;
}

// The star count is site-wide, so one module value serves every request.
// src/stars.ts sets it before a page renders.
let STARS: number | null = null;
export function setStars(n: number | null): void {
  STARS = n;
}

const STAR_SVG =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 1.4 9.8 6.1 14.7 6.4 10.9 9.5 12.1 14.3 8 11.6 3.9 14.3 5.1 9.5 1.3 6.4 6.2 6.1Z"/></svg>';
const COPY_SVG =
  '<svg class="cp" viewBox="0 0 16 16" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="miter"><path d="M5.5 5.5h8v8h-8z"/><path d="M10.5 3V2.5h-8v8H3"/></g></svg>';
const CHECK_SVG =
  '<svg class="ck" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 8.5 6 12l7.5-8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"/></svg>';
const MENU_SVG =
  '<svg viewBox="0 0 20 20" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"><path class="l1" d="M3.5 7h13"/><path class="l2" d="M3.5 13h13"/></g></svg>';

type NavKey = "board" | "github" | "";
function navKey(path: string): NavKey {
  if (path === "/" || path.startsWith("/?") || path.startsWith("/u/")) return "board";
  if (path.startsWith("/github")) return "github";
  return "";
}

const LINKS: [NavKey | "how", string, string][] = [
  ["board", "/#board", "leaderboard"],
  ["github", "/#github", "github wrapped"],
  ["how", "/#how", "how it works"],
];

function header(path: string): string {
  const on = navKey(path);
  const cur = (k: string) => (k === on ? ' aria-current="page"' : "");
  // Hide a small count: "star 0" reads worse than "star".
  const count = STARS == null || STARS < 25 ? "" : compact(STARS);
  const starLabel = `star heedeo/devwrapped on github${count ? `, ${count} stars` : ""}`;
  return `<header class="hd" id="hd"><div class="wrap">
<div class="top">
  <a class="brand" href="/" aria-label="devwrapped, home">${MARK}<b>devwrapped</b></a>
  <nav class="seg" aria-label="site">${LINKS.map(([k, h, t]) => `<a href="${h}"${cur(k)}>${t}</a>`).join("")}</nav>
  <div class="act">
    <a class="stars" href="${REPO_URL}" aria-label="${esc(starLabel)}">${STAR_SVG}<span class="w">star</span>${count ? `<b>${esc(count)}</b>` : ""}</a>
    <button class="ncta" type="button" data-copy="npx devwrap" aria-label="copy the command npx devwrap"><span class="lbl"><span class="n">npx devwrap</span><span class="y" aria-hidden="true">copied</span></span>${COPY_SVG}${CHECK_SVG}</button>
    <button class="mb" type="button" aria-expanded="false" aria-controls="mnav" aria-label="menu">${MENU_SVG}</button>
  </div>
</div>
<nav class="mnav" id="mnav" aria-label="site menu">${LINKS.map(([k, h, t]) => `<a href="${h}"${cur(k)}>${t}</a>`).join("")}<a href="${REPO_URL}">source<small>${STAR_SVG}${count ? esc(count) + " stars" : "github"}</small></a></nav>
</div><span class="sr" id="nlive" aria-live="polite"></span></header>`;
}

// Navbar behaviour: hide on scroll down, show on scroll up, copy, mobile menu.
const NAV_JS = `(function(){var h=document.getElementById("hd");if(!h)return;var mb=h.querySelector(".mb"),live=document.getElementById("nlive");
var y0=Math.max(0,scrollY),acc=0,busy=false;
function menu(o){h.classList.toggle("menu",o);mb.setAttribute("aria-expanded",o?"true":"false");if(o)h.classList.remove("off")}
function step(){busy=false;var y=Math.max(0,scrollY),d=y-y0;y0=y;h.classList.toggle("sc",y>4);
if(h.classList.contains("menu")||h.querySelector(":focus-visible")||y<96){h.classList.remove("off");acc=0;return}
if(d===0)return;if((d>0)!==(acc>0))acc=0;acc+=d;
if(acc>28)h.classList.add("off");else if(acc<-14)h.classList.remove("off")}
addEventListener("scroll",function(){if(!busy){busy=true;requestAnimationFrame(step)}},{passive:true});step();
mb.addEventListener("click",function(){menu(!h.classList.contains("menu"))});
h.querySelectorAll(".mnav a").forEach(function(a){a.addEventListener("click",function(){menu(false)})});
addEventListener("keydown",function(e){if(e.key==="Escape"&&h.classList.contains("menu")){menu(false);mb.focus()}});
h.addEventListener("focusin",function(){h.classList.remove("off")});
var b=h.querySelector(".ncta"),t;
function ok(){b.classList.add("ok");live.textContent="copied";clearTimeout(t);t=setTimeout(function(){b.classList.remove("ok");live.textContent=""},1500)}
function fb(){var a=document.createElement("textarea");a.value=b.getAttribute("data-copy");a.setAttribute("readonly","");a.style.cssText="position:fixed;top:0;opacity:0";document.body.appendChild(a);a.select();try{if(document.execCommand("copy"))ok()}catch(_){}a.remove()}
b.addEventListener("click",function(){var v=b.getAttribute("data-copy");if(navigator.clipboard&&window.isSecureContext){navigator.clipboard.writeText(v).then(ok,fb)}else fb()});
})();`;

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

/** The 500 page. It needs no database, so it works when D1 fails. */
export function serverErrorPage(nonce: string): string {
  return page(
    { title: "something broke · devwrapped", description: "something broke. try again.", path: "/500", noindex: true },
    `<main class="wrap" style="padding-top:96px"><div class="k">500</div><h1 class="h1" style="margin-top:10px">something broke. try again.</h1><p class="lede" style="margin-top:16px">if it keeps breaking, run <b>npx devwrap</b>. it works without this site.</p><p style="margin-top:28px"><a class="btn" href="/">back to the leaderboard</a></p></main>`,
    { nonce },
  );
}

export const FAVICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-14 -14 532 478"><g fill="#2a3fff" stroke="#2a3fff" stroke-width="22" stroke-linejoin="round"><path d="M33 11H344L492 141V282L367 212V124H33Z"/><path d="M33 11H344L492 141V282L367 212V124H33Z" transform="rotate(180 252 225)"/></g></svg>`;
