// Shared page shell: fonts, tokens, header, footer, escaping and formatting.
// Pages are server-rendered strings. Scripts are inline, tiny and carry a
// per-response nonce, so the CSP blocks every other script.

import { AGENT_HUBS } from "./hubs";

export const SITE = "devwrap.heedeo.com";
export const ORIGIN = "https://devwrap.heedeo.com";
export const HEEDEO_URL = "https://heedeo.com/?utm_source=devwrapped";
export const REPO_URL = "https://github.com/heedeo/devwrap";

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
header.hd{position:sticky;top:0;z-index:50;background:rgba(251,251,248,.74);-webkit-backdrop-filter:saturate(1.5) blur(14px);backdrop-filter:saturate(1.5) blur(14px);
  border-bottom:1px solid transparent;transition:transform .6s cubic-bezier(.22,.61,.36,1),border-color .3s ease,background-color .3s ease}
.hd.sc{border-bottom-color:rgba(6,8,26,.09)}
.hd.off{transform:translateY(-101%)}
.top{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:20px;height:64px}
.top .seg{justify-self:center}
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
@media (min-width:1001px){.hd.menu .mnav{display:none}}
@media (prefers-reduced-motion:reduce){.hd,.mb path,.ncta .lbl > span{transition:none}.hd.menu .mnav{animation:none}}

/* for humans / for agents */
.who{display:flex;border:1px solid #c9cad6;background:rgba(255,255,255,.55);height:34px}
.who button{padding:0 10px;font-size:13px;font-weight:540;color:var(--mute);white-space:nowrap;transition:color .2s,background-color .2s}
.who button + button{border-left:1px solid #c9cad6}
.who button:hover{color:var(--ink)}
.who button[aria-pressed="true"]{background:var(--ink);color:#fff}
.mnav .who{margin-top:16px;height:44px}
.mnav .who button{flex:1;font-size:15px}
.av{position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;border:0;padding:0;background:#070a1f;color:#e6e8ff;overflow:hidden}
.av[open]{display:flex}
.av::backdrop{background:rgba(7,10,31,.5)}
.av-in{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:5}
.av-out{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:90}
.av-box{display:flex;flex-direction:column;width:100%;height:100%;min-width:0}
.av-top{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding:14px 24px;border-bottom:1px solid rgba(255,255,255,.1)}
.av-top h2{display:flex;align-items:center;gap:9px;font-size:14px;font-weight:560;letter-spacing:-.01em}
.av-top h2 .mk{height:13px;color:#8f9bff}
.av-top h2 span{color:rgba(230,232,255,.55);font-weight:460}
.av-tabs{display:flex;border:1px solid rgba(255,255,255,.18)}
.av-tabs button{height:32px;padding:0 14px;font-size:13px;font-weight:520;color:rgba(230,232,255,.62);font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
.av-tabs button + button{border-left:1px solid rgba(255,255,255,.18)}
.av-tabs button:hover{color:#fff}
.av-tabs button[aria-selected="true"]{background:#fff;color:var(--ink)}
.av-acts{display:flex;gap:8px}
.av-acts button{height:32px;padding:0 12px;font-size:13px;font-weight:560;border:1px solid rgba(255,255,255,.3);white-space:nowrap}
.av-acts button:hover{border-color:#fff}
.av-acts .av-close{background:#fff;color:var(--ink);border-color:#fff}
.av-acts .av-close small{color:var(--mute);font-weight:500;margin-left:4px}
.av-req{display:grid;grid-template-columns:minmax(0,1fr) auto;border-bottom:1px solid rgba(255,255,255,.1);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12.5px}
.av-req p{padding:11px 24px;min-width:0}
.av-curl{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border-right:1px solid rgba(255,255,255,.1);user-select:all}
.av-curl b{color:#9fb0ff;font-weight:500;user-select:none}
.av-meta{color:rgba(230,232,255,.55);display:flex;gap:14px;white-space:nowrap}
.av-meta .ok{color:#b9f5c8}
.av-meta .bad{color:#ffb4a6}
.av-body{flex:1;overflow:auto;padding:22px 24px 40px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;line-height:1.62;white-space:pre-wrap;word-break:break-word;color:#e6e8ff;outline:0}
.av-body:focus-visible{box-shadow:inset 0 0 0 2px #8f9bff}
@media (max-width:760px){
  .av-top{padding:12px 16px}
  .av-tabs{order:3;width:100%}
  .av-tabs button{flex:1;padding:0 6px;font-size:12px}
  .av-req{grid-template-columns:minmax(0,1fr)}
  .av-req p{padding:10px 16px}
  .av-curl{border-right:0;border-bottom:1px solid rgba(255,255,255,.1)}
  .av-body{padding:16px 16px 32px;font-size:12.5px}
}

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
.foot .hubs{display:grid;grid-template-columns:repeat(2,auto);gap:8px 28px;font-size:14px;font-weight:500;align-content:start}
.foot .hubs a{text-decoration:none;color:var(--mute)}
.foot .hubs a:hover{color:var(--ink)}
.foot .links a:hover{text-decoration:underline;text-underline-offset:.2em}

@media (max-width:1180px){
  .stars .w{display:none}
  .seg a{padding:7px 11px}
}
@media (max-width:1000px){
  .top{grid-template-columns:minmax(0,1fr) auto}
  .seg,.stars,.act .who{display:none}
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
  /** Canonical path when it differs from path (for example /?board=rage -> /). */
  canonical?: string;
  /** JSON-LD objects for this page. */
  ld?: unknown[];
  /** True when GET path with Accept: text/markdown returns a twin. The agent view then shows it. */
  md?: boolean;
}

export function page(meta: Meta, body: string, opts: { css?: string; head?: string; nonce: string }): string {
  const canon = ORIGIN + (meta.canonical ?? meta.path);
  const img = meta.image ?? ORIGIN + "/og/home.png";
  const alt = meta.imageAlt ?? "devwrap by heedeo";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(meta.title)}</title>
<meta name="description" content="${esc(meta.description)}">
<link rel="canonical" href="${esc(canon)}">
${meta.noindex ? '<meta name="robots" content="noindex">' : ""}
<meta property="og:type" content="website">
<meta property="og:site_name" content="devwrap by heedeo">
<meta property="og:url" content="${esc(canon)}">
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
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preload" href="/fonts/geist.woff2" as="font" type="font/woff2" crossorigin>
${(meta.ld ?? []).map((d) => `<script type="application/ld+json" nonce="${opts.nonce}">${JSON.stringify(d).replace(/</g, "\\u003c")}</script>`).join("\n")}
${opts.head ?? ""}
<style>${CSS}${opts.css ?? ""}</style>
</head>
<body>
${header(meta.path)}
${body}
${footer()}
${agentView(meta)}
<script nonce="${opts.nonce}">${NAV_JS}${AGENT_JS}</script>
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

const WHO = `<div class="who" role="group" aria-label="view"><button type="button" data-who="h" aria-pressed="true">for humans</button><button type="button" data-who="a" aria-pressed="false">for agents</button></div>`;

function header(path: string): string {
  const on = navKey(path);
  const cur = (k: string) => (k === on ? ' aria-current="page"' : "");
  // Hide a small count: "star 0" reads worse than "star".
  const count = STARS == null || STARS < 25 ? "" : compact(STARS);
  const starLabel = `star heedeo/devwrap on github${count ? `, ${count} stars` : ""}`;
  return `<header class="hd" id="hd"><div class="wrap">
<div class="top">
  <a class="brand" href="/" aria-label="devwrap, home">${MARK}<b>devwrap</b></a>
  <nav class="seg" aria-label="site">${LINKS.map(([k, h, t]) => `<a href="${h}"${cur(k)}>${t}</a>`).join("")}</nav>
  <div class="act">
    ${WHO}
    <a class="stars" href="${REPO_URL}" aria-label="${esc(starLabel)}">${STAR_SVG}<span class="w">star</span>${count ? `<b>${esc(count)}</b>` : ""}</a>
    <button class="ncta" type="button" data-copy="npx devwrap" aria-label="copy the command npx devwrap"><span class="lbl"><span class="n">npx devwrap</span><span class="y" aria-hidden="true">copied</span></span>${COPY_SVG}${CHECK_SVG}</button>
    <button class="mb" type="button" aria-expanded="false" aria-controls="mnav" aria-label="menu">${MENU_SVG}</button>
  </div>
</div>
<nav class="mnav" id="mnav" aria-label="site menu">${LINKS.map(([k, h, t]) => `<a href="${h}"${cur(k)}>${t}</a>`).join("")}<a href="${REPO_URL}">source<small>${STAR_SVG}${count ? esc(count) + " stars" : "github"}</small></a>${WHO}</nav>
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

// The agent view: the page as an agent reads it. #as-agent opens it. On
// /submit the hash holds the share payload, so there the toggle uses no hash.
function agentView(meta: Meta): string {
  const md = meta.md ? meta.path.split("?")[0] : "";
  return `<dialog class="av" id="av" aria-labelledby="av-t" data-md="${esc(md)}">
<canvas class="av-in" hidden aria-hidden="true"></canvas>
<div class="av-box">
  <div class="av-top">
    <h2 id="av-t">${MARK}${SITE} <span>· as an agent reads it</span></h2>
    <div class="av-tabs" role="tablist" aria-label="agent files">
      <button type="button" role="tab" id="av-tab-md" aria-controls="av-body" aria-selected="true" data-tab="md">index.md</button><button type="button" role="tab" id="av-tab-llms" aria-controls="av-body" aria-selected="false" tabindex="-1" data-tab="llms">llms.txt</button><button type="button" role="tab" id="av-tab-json" aria-controls="av-body" aria-selected="false" tabindex="-1" data-tab="json">leaderboard.json</button>
    </div>
    <div class="av-acts"><button type="button" class="av-copy">copy</button><button type="button" class="av-close">human view<small>esc</small></button></div>
  </div>
  <div class="av-req"><p class="av-curl"><b>$ </b><span></span></p><p class="av-meta" aria-live="polite"></p></div>
  <pre class="av-body" id="av-body" role="tabpanel" aria-labelledby="av-tab-md" tabindex="0"></pre>
</div>
</dialog>
<canvas class="av-out" id="av-out" hidden aria-hidden="true"></canvas>`;
}

// One dithered sweep between the views, rebuilt small from heedeo.com's
// dither-wipe: a circle grows from the click, and a ragged front of blue
// pixels rides its edge. Two canvases: one in the dialog, one over the page.
const AGENT_JS = `(function(){var d=document.getElementById("av");if(!d||!d.showModal)return;
var O=${JSON.stringify(ORIGIN)},sub=location.pathname==="/submit",H="#as-agent",want=false,busy=false,tab="md",docs={},lp=null,
bi=d.querySelector(".av-in"),bo=document.getElementById("av-out"),body=d.querySelector(".av-body"),meta=d.querySelector(".av-meta"),curl=d.querySelector(".av-curl span"),cp=d.querySelector(".av-copy"),
mdp=d.getAttribute("data-md"),T={md:{u:mdp||"/index.md",a:"text/markdown",c:mdp?"curl "+O+mdp+' -H "Accept: text/markdown"':"curl "+O+"/index.md"},
llms:{u:"/llms.txt",a:"text/plain",c:"curl "+O+"/llms.txt"},json:{u:"/api/leaderboard.json",a:"application/json",c:"curl "+O+"/api/leaderboard.json"}};
addEventListener("pointerdown",function(e){lp={x:e.clientX,y:e.clientY}},{capture:true,passive:true});
function rm(){return matchMedia("(prefers-reduced-motion: reduce)").matches}
function pressed(on){document.querySelectorAll(".who button").forEach(function(b){b.setAttribute("aria-pressed",String((b.getAttribute("data-who")==="a")===on))})}
function show(){var t=T[tab],x=docs[tab];curl.textContent=t.c;
d.querySelectorAll(".av-tabs button").forEach(function(b){var on=b.getAttribute("data-tab")===tab;b.setAttribute("aria-selected",String(on));b.tabIndex=on?0:-1;if(on)body.setAttribute("aria-labelledby",b.id)});
if(!x){body.textContent="fetching"+String.fromCharCode(8230);meta.textContent="";return load()}
body.textContent=x.t;body.scrollTop=0;meta.innerHTML="";[[x.s+(x.s===200?" ok":""),x.s===200?"ok":"bad"],[x.ty],[(x.b/1024).toFixed(1)+" kb"],[x.ms+" ms"]].concat(tab==="md"?[["vary: accept"]]:[]).forEach(function(p){var s=document.createElement("span");s.textContent=p[0];if(p[1])s.className=p[1];meta.appendChild(s)})}
function load(){var k=tab,t=T[k],t0=performance.now();fetch(t.u,{headers:{Accept:t.a}}).then(function(r){return r.text().then(function(x){
if(k==="json"){try{x=JSON.stringify(JSON.parse(x),null,2)}catch(_){}}docs[k]={t:x,s:r.status,ty:(r.headers.get("content-type")||"").split(";")[0],b:new Blob([x]).size,ms:Math.round(performance.now()-t0)}})},
function(){docs[k]={t:"could not load "+t.u+".",s:0,ty:"",b:0,ms:0}}).then(function(){if(k===tab)show()})}
function fit(c,w,h){var r=Math.min(devicePixelRatio||1,2);c.width=Math.round(w*r);c.height=Math.round(h*r);var x=c.getContext("2d");if(x)x.setTransform(r,0,0,r,0,0);return x}
var BY=[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5].map(function(n){return(n+.5)/16}),PX=10,BAND=7;
function sweep(dir){return new Promise(function(res){var w=innerWidth,h=innerHeight,ic=fit(bi,w,h),oc=fit(bo,w,h);if(!ic||!oc)return res();
var o=lp||{x:w/2,y:h/2},cols=Math.ceil(w/PX),rows=Math.ceil(h/PX),ox=o.x/PX,oy=o.y/PX,far=Math.max(Math.hypot(ox,oy),Math.hypot(cols-ox,oy),Math.hypot(ox,rows-oy),Math.hypot(cols-ox,rows-oy))+BAND,
dist=new Float32Array(cols*rows),t0=performance.now(),dur=560;for(var y=0;y<rows;y++)for(var x=0;x<cols;x++)dist[y*cols+x]=Math.hypot(x+.5-ox,y+.5-oy);
bi.hidden=false;bo.hidden=false;
function fr(now){var k=Math.min(1,(now-t0)/dur),e=k<.5?2*k*k:1-Math.pow(-2*k+2,2)/2,r=(dir==="open"?e:1-e)*far;
d.style.clipPath="circle("+(r*PX).toFixed(1)+"px at "+o.x+"px "+o.y+"px)";ic.clearRect(0,0,w,h);oc.clearRect(0,0,w,h);
if(r>0)for(var y=0;y<rows;y++)for(var x=0;x<cols;x++){var g=r-dist[y*cols+x];if(g<-BAND||g>BAND)continue;var b=BY[(y&3)*4+(x&3)];
if(g>=0){if(g/BAND>b)continue;ic.fillStyle=g<BAND*.3&&b>.35?"#8f9bff":"#2a3fff";ic.fillRect(x*PX,y*PX,PX,PX)}else{if(-g/BAND>b*.55)continue;oc.fillStyle="#2a3fff";oc.fillRect(x*PX,y*PX,PX,PX)}}
if(k<1)return void requestAnimationFrame(fr);ic.clearRect(0,0,w,h);oc.clearRect(0,0,w,h);bi.hidden=true;bo.hidden=true;d.style.clipPath="";res()}
requestAnimationFrame(fr)})}
function apply(){if(busy)return;pressed(want);
if(want&&!d.open){d.showModal();document.body.style.overflow="hidden";show();if(rm())return;busy=true;sweep("open").then(function(){busy=false;apply()})}
else if(!want&&d.open){if(rm()){d.close();return}busy=true;sweep("close").then(function(){d.close();busy=false;apply()})}}
function sync(){if(!sub)want=location.hash===H;apply()}
function set(on){if(sub){want=on;return apply()}if(on){if(location.hash!==H)location.hash=H.slice(1);else sync()}else{history.replaceState(null,"",location.pathname+location.search);sync()}}
document.addEventListener("click",function(e){var b=e.target.closest&&e.target.closest(".who button");if(!b)return;var hd=document.getElementById("hd"),mb=hd&&hd.querySelector(".mb");if(hd&&hd.classList.contains("menu")){hd.classList.remove("menu");if(mb)mb.setAttribute("aria-expanded","false")}set(b.getAttribute("data-who")==="a")});
d.querySelector(".av-close").addEventListener("click",function(){set(false)});
d.addEventListener("cancel",function(e){e.preventDefault();set(false)});
d.addEventListener("close",function(){document.body.style.overflow="";pressed(false)});
d.querySelector(".av-tabs").addEventListener("click",function(e){var b=e.target.closest("button");if(b){tab=b.getAttribute("data-tab");show()}});
d.querySelector(".av-tabs").addEventListener("keydown",function(e){var k=["md","llms","json"],i=k.indexOf(tab);if(e.key==="ArrowRight"||e.key==="ArrowLeft"){i=(i+(e.key==="ArrowRight"?1:2))%3;tab=k[i];show();d.querySelector('[data-tab="'+tab+'"]').focus();e.preventDefault()}});
cp.addEventListener("click",function(){var x=docs[tab];if(!x||!navigator.clipboard)return;navigator.clipboard.writeText(x.t).then(function(){cp.textContent="copied";setTimeout(function(){cp.textContent="copy"},1500)},function(){})});
addEventListener("hashchange",sync);sync();
})();`;

function footer(): string {
  return `<footer class="ft"><div class="wrap foot">
  <div class="row">
    <div>
      <a class="brand" href="${HEEDEO_URL}">${MARK}<b>heedeo</b></a>
      <p>devwrap is open source and made by heedeo. heedeo finds bots, fake accounts and bad agents at sign-up.</p>
    </div>
    <nav class="hubs" aria-label="wrapped for every agent">${AGENT_HUBS.map((h) => `<a href="/${h.slug}">${h.name} wrapped</a>`).join("")}<a href="/archetypes">archetypes</a></nav>
    <div class="links">
      <a href="${HEEDEO_URL}">heedeo.com</a>
      <a href="${REPO_URL}">github.com/heedeo/devwrap</a>
      <span class="mute">mit license</span>
    </div>
  </div>
</div></footer>`;
}

/** The 500 page. It needs no database, so it works when D1 fails. */
export function serverErrorPage(nonce: string): string {
  return page(
    { title: "something broke · devwrap", description: "something broke. try again.", path: "/500", noindex: true },
    `<main class="wrap" style="padding-top:96px"><div class="k">500</div><h1 class="h1" style="margin-top:10px">something broke. try again.</h1><p class="lede" style="margin-top:16px">if it keeps breaking, run <b>npx devwrap</b>. it works without this site.</p><p style="margin-top:28px"><a class="btn" href="/">back to the leaderboard</a></p></main>`,
    { nonce },
  );
}

export const FAVICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-14 -14 532 478"><g fill="#2a3fff" stroke="#2a3fff" stroke-width="22" stroke-linejoin="round"><path d="M33 11H344L492 141V282L367 212V124H33Z"/><path d="M33 11H344L492 141V282L367 212V124H33Z" transform="rotate(180 252 225)"/></g></svg>`;
