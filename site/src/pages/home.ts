import { artSvg } from "../art";
import { BOARDS, DEFAULT_BOARD, type Board, type Row } from "../db";
import { tokenBand } from "../../../src/metrics";
import { esc, fmt, page } from "../html";
import { HOME_FAQ, SOFTWARE_LD, faqLd } from "../seo";

const CSS = `
.hero{display:grid;grid-template-columns:1.15fr .85fr;gap:0;margin-top:48px;border:1px solid var(--line);background:var(--paper)}
.hero .l{padding:56px 48px 48px}
.hero .h1{margin-top:14px}
.hero .lede{margin-top:20px;max-width:520px}
.cmd{margin-top:36px;display:flex;align-items:stretch;border:1px solid var(--ink);max-width:520px}
.cmd code{flex:1;font-family:"Geist",sans-serif;font-size:30px;font-weight:600;letter-spacing:-.03em;padding:16px 20px;white-space:nowrap;overflow:hidden}
.cmd code i{font-style:normal;color:var(--blue)}
.cmd button{border-left:1px solid var(--ink);padding:0 22px;font-size:15px;font-weight:560;min-width:92px}
.cmd button:hover{background:var(--ink);color:#fff}
.agents{margin-top:16px;font-size:14px;color:var(--mute);max-width:520px}
.hero .r{display:flex;flex-direction:column;justify-content:space-between;padding:40px 40px 36px;min-height:460px}
.zero{display:flex;align-items:flex-end;gap:14px}
.zero .px{font-size:188px;line-height:.8}
.zero span{font-size:22px;font-weight:600;letter-spacing:-.02em;padding-bottom:6px}
.promise{font-size:26px;font-weight:600;letter-spacing:-.03em;line-height:1.15;max-width:360px}
.promise small{display:block;font-size:15px;font-weight:480;letter-spacing:-.005em;color:var(--b4);margin-top:12px;line-height:1.4}
.r .art{width:100%;max-width:300px;align-self:flex-end;opacity:.95}
.r .art svg{width:100%;height:auto;display:block}

.gh{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:center;border:1px solid var(--line);border-top:0;background:var(--paper)}
.gh > div{padding:28px 48px}
.gh > div + div{border-left:1px solid var(--line)}
.gh .t{font-size:17px;font-weight:600;letter-spacing:-.02em}
.faq{margin-top:96px}
.every{margin-top:96px}
.every .h2{margin-top:6px;max-width:760px}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:22px}
.chips a{display:inline-flex;align-items:center;gap:8px;border:1px solid #c9cad6;background:var(--paper);padding:9px 14px;font-size:15px;font-weight:540;text-decoration:none}
.chips a:hover{border-color:var(--ink)}
.chips a small{color:var(--mute);font-weight:500}
.faq .h2{margin-top:6px}
.faq .qa{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));margin-top:28px;border-top:1px solid var(--line);border-left:1px solid var(--line);background:var(--paper)}
.faq .qa > div{padding:24px 28px 26px;border-right:1px solid var(--line);border-bottom:1px solid var(--line)}
.faq h3{font-size:17px;font-weight:600;letter-spacing:-.02em}
.faq p{font-size:15px;color:var(--mute);margin-top:8px}
.gh .s{font-size:14px;color:var(--mute);margin-top:4px;max-width:400px}
.gh form{max-width:440px}

.how{margin-top:96px}
.how .h2{margin-top:6px}
.how ol{list-style:none;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));margin-top:28px;border:1px solid var(--line);background:var(--paper)}
.how li{padding:28px 32px 32px}
.how li + li{border-left:1px solid var(--line)}
.how .ic{display:flex;justify-content:space-between;align-items:flex-start}
.how svg{width:44px;height:44px;color:var(--blue);display:block}
.how .n{font-size:15px;color:var(--b3)}
.how h3{font-size:20px;font-weight:600;letter-spacing:-.025em;margin-top:28px}
.how p{font-size:15px;color:var(--mute);margin-top:6px}
.how li{transition:opacity .7s ease,transform .7s cubic-bezier(.22,.61,.36,1)}
.js .how li.wait{opacity:0;transform:translateY(12px)}
@media (prefers-reduced-motion:reduce){.how li{transition:none}.js .how li.wait{opacity:1;transform:none}}

.board{margin-top:96px}
.bh{display:flex;align-items:flex-end;justify-content:space-between;gap:24px;flex-wrap:wrap}
.tabs{display:flex;border:1px solid #c9cad6;background:var(--paper)}
.tabs a{padding:10px 16px;font-size:14px;font-weight:540;text-decoration:none;white-space:nowrap}
.tabs a + a{border-left:1px solid #c9cad6}
.tabs a[aria-current="page"]{background:var(--blue);color:#fff}
.tabs a:not([aria-current]):hover{background:var(--soft)}
table{width:100%;border-collapse:collapse;margin-top:24px;background:var(--paper);border:1px solid var(--line)}
th{text-align:left;font-size:13px;font-weight:540;color:var(--mute);padding:12px 20px;border-bottom:1px solid var(--line)}
td{padding:14px 20px;border-bottom:1px solid var(--line);font-size:16px;vertical-align:middle}
tr:last-child td{border-bottom:0}
td.rk{width:96px;color:var(--mute);font-variant-numeric:tabular-nums;font-weight:520;white-space:nowrap}
td.rk.band{color:var(--blue);font-weight:650}
td.tk{color:#2a2d44;font-variant-numeric:tabular-nums;white-space:nowrap}
.bnote{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-top:12px;font-size:13.5px;color:var(--mute)}
.bnote b{color:var(--ink);font-weight:600}
.bnote a{color:inherit;text-underline-offset:.2em}
.sr-tag{display:inline-block;border:1px solid #c9cad6;padding:1px 7px;font-size:12px;font-weight:540;color:var(--mute);margin-left:8px;vertical-align:2px;white-space:nowrap}
td.hd a{font-weight:600;letter-spacing:-.01em;text-decoration:none}
td.hd a:hover{text-decoration:underline;text-underline-offset:.2em}
td.ar{color:#2a2d44}
td.tr span{display:inline-block;border:1px solid var(--b3);color:var(--blue);padding:2px 9px;font-size:13px;font-weight:560;white-space:nowrap}
td.tr span.legend,td.tr span.cracked{background:var(--blue);border-color:var(--blue);color:#fff}
td.sc{text-align:right;width:120px}
td.sc .px{font-size:30px;line-height:1}
td.sc small{display:block;font-size:12px;color:var(--mute);margin-top:2px}
th.sc{text-align:right}
.empty{border:1px solid var(--line);border-top:0;background:var(--paper);padding:48px 20px;text-align:center;color:var(--mute)}
.empty b{display:block;color:var(--ink);font-size:18px;font-weight:600;letter-spacing:-.02em;margin-bottom:6px}

@media (max-width:900px){
  .hero{grid-template-columns:minmax(0,1fr);margin-top:24px}
  .hero .l{padding:32px 20px}
  .hero .r{padding:28px 20px;min-height:0;gap:28px}
  .zero .px{font-size:120px}
  .promise{font-size:22px}
  .r .art{max-width:220px}
  .cmd code{font-size:24px;padding:14px 16px}
  .cmd button{min-width:76px;padding:0 14px}
  .gh{grid-template-columns:minmax(0,1fr)}
  .gh > div{padding:24px 20px}
  .gh > div + div{border-left:0;border-top:0;padding-top:0}
  .how{margin-top:64px}
  .faq{margin-top:64px}
  .every{margin-top:64px}
  .faq .qa{grid-template-columns:minmax(0,1fr)}
  .faq .qa > div{padding:20px}
  .how ol{grid-template-columns:minmax(0,1fr)}
  .how li{padding:22px 20px 24px;display:grid;grid-template-columns:44px minmax(0,1fr);column-gap:18px}
  .how li + li{border-left:0;border-top:1px solid var(--line)}
  .how .ic{grid-row:span 2;flex-direction:column;gap:10px}
  .how svg{width:40px;height:40px}
  .how h3{margin-top:0;font-size:18px}
  .board{margin-top:64px}
  .tabs{width:100%;overflow-x:auto}
  .tabs a{flex:1;text-align:center;padding:10px 10px;font-size:13px}
  th,td{padding:12px 12px}
  td.rk{width:64px;font-size:13px}
  .ar-col,.tk-col{display:none}
  td.hd small{display:block;font-size:13px;color:var(--mute);font-weight:450;margin-top:2px}
  td.sc{width:auto}
  td.sc .px{font-size:26px}
}
@media (min-width:901px){td.hd small{display:none}}
`;

const ICON = (d: string) =>
  `<svg viewBox="0 0 44 44" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="miter" stroke-linecap="square">${d}</g></svg>`;

// Custom icons: a terminal, a machine that keeps its data, a card going up.
const STEPS: [string, string, string][] = [
  [ICON('<path d="M5 8h34v28H5z"/><path d="M5 14h34"/><path d="M12 21l5 4.5-5 4.5"/><path d="M21 30h10"/>'), "run it", "npx devwrap in any terminal."],
  [ICON('<path d="M9 9h26v19H9z"/><path d="M4 34h36"/><path d="M16 18.5l4 4 8-8"/>'), "it reads locally", "agent history and git log. nothing leaves your machine."],
  [ICON('<path d="M10 18h24v20H10z"/><path d="M16 31h12"/><path d="M22 5v18"/><path d="M16 11l6-6 6 6"/>'), "publish if you want", "counts only, never prompts. delete it any time."],
];

function metric(which: Board, r: Row): [string, string] {
  if (which === "weeks") return [fmt(r.active_weeks), "active weeks"];
  if (which === "streak") return [fmt(r.longest_streak), "day streak"];
  if (which === "week") return [fmt(r.week_days), "days this week"];
  return [fmt(r.active_days), "active days"];
}

export function homePage(o: { rows: Row[]; total: number; withheld: number; which: Board; year: number; nonce: string; topArt: string; chips: string }): string {
  const rows = o.rows
    .map((r, i) => {
      const [v] = metric(o.which, r);
      const label = r.rank_label ?? String(i + 1);
      return `<tr><td class="rk${/top/.test(label) ? " band" : ""}">${esc(label)}</td>
<td class="hd"><a href="/u/${esc(r.handle)}">${esc(r.display || r.handle)}</a><small>${esc(r.archetype_name.toLowerCase())}</small></td>
<td class="ar ar-col">${esc(r.archetype_name.toLowerCase())}</td>
<td class="tk tk-col">${esc(tokenBand(r.tokens))}</td>
<td class="sc"><span class="px">${esc(v)}</span>${o.which === "days" ? "" : `<small>${fmt(r.active_days)} active days</small>`}</td></tr>`;
    })
    .join("");
  const [, colLabel] = metric(o.which, { active_days: 0, active_weeks: 0, longest_streak: 0, week_days: 0 } as Row);
  const head = `<thead><tr><th>rank</th><th>handle</th><th class="ar-col">archetype</th><th class="tk-col">tokens</th><th class="sc">${esc(colLabel)}</th></tr></thead>`;
  const note = `<div class="bnote"><span><b>self-reported.</b> counts come from each person's own machine. we cap days over our limits and hold new cards for 24 hours.</span>${
    o.withheld ? `<span>${fmt(o.withheld)} ${o.withheld === 1 ? "card is" : "cards are"} withheld for review.</span>` : ""
  }</div>`;
  const tabs = BOARDS.map(
    (b) => `<a href="/?board=${b.id}#board"${b.id === o.which ? ' aria-current="page"' : ""}>${b.label}</a>`,
  ).join("");

  const body = `<main class="wrap">
<section class="hero">
  <div class="l">
    <div class="k">devwrap ${o.year} · claude code, codex and cursor wrapped</div>
    <h1 class="h1">your ai coding year, wrapped.</h1>
    <p class="lede">spotify wrapped for developers. one command reads your agent history and your git log, then writes the story of your year: your score, your archetype and your rage count.</p>
    <div class="cmd"><code><i>npx</i> devwrap</code><button type="button" id="cp" data-copy="npx devwrap">copy</button></div>
    <p class="agents">reads claude code, codex, cursor, opencode, gemini cli, copilot, cline, roo, kilo and aider. node 18 or later.</p>
  </div>
  <div class="r blue">
    <div class="zero"><span class="px">0</span><span>bytes sent</span></div>
    <div class="art" aria-hidden="true">${o.topArt}</div>
    <p class="promise">runs on your machine. 0 bytes sent unless you publish or duel.<small>the recap page makes no network requests. publish sends a short list of counts, never your prompts, files or repo names.</small></p>
  </div>
</section>
<section class="gh" id="github">
  <div>
    <h2 class="t">github wrapped ${o.year}, no terminal</h2>
    <div class="s">no terminal? enter a github username. you get a recap of that public github year in a few seconds.</div>
  </div>
  <div>
    <form action="/github" method="get"><div class="field"><span>github.com/</span><input name="u" required maxlength="39" pattern="[A-Za-z0-9\\-]{1,39}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="username" aria-label="github username"><button type="submit">wrap it</button></div></form>
  </div>
</section>
<section class="how" id="how">
  <div class="k">how it works</div>
  <h2 class="h2">one command. three steps.</h2>
  <ol>${STEPS.map(([icon, title, line], i) => `<li><div class="ic">${icon}<span class="n px">0${i + 1}</span></div><h3>${title}</h3><p>${line}</p></li>`).join("")}</ol>
</section>
<section class="every" id="agents">
  <div class="k">wrapped for every agent</div>
  <h2 class="h2">claude code wrapped, cursor wrapped, codex wrapped and more.</h2>
  ${o.chips}
</section>
<section class="board" id="board">
  <div class="bh">
    <div><div class="k">${o.year} leaderboard<span class="sr-tag">self-reported</span></div><h2 class="h2" style="margin-top:6px">top 100</h2></div>
    <nav class="tabs" aria-label="leaderboard">${tabs}</nav>
  </div>
  ${
    o.rows.length
      ? `<table>${head}<tbody>${rows}</tbody></table>`
      : `<table aria-hidden="true" style="border-bottom:0">${head}</table><div class="empty"><b>${o.which === "week" ? "no active cards this week yet." : "no cards on the board yet."}</b>run npx devwrap, then publish. a card shows after 24 hours and 7 active days.</div>`
  }
  ${note}
</section>
<section class="faq" id="faq">
  <div class="k">faq</div>
  <h2 class="h2">questions, answered.</h2>
  <div class="qa">${HOME_FAQ.map(([q, a]) => `<div><h3>${esc(q)}</h3><p>${esc(a)}</p></div>`).join("")}</div>
</section>
</main>
<script nonce="${o.nonce}">
(function(){var ol=document.querySelector(".how ol");if(!ol||!("IntersectionObserver" in window)||ol.getBoundingClientRect().top<innerHeight)return;
var li=ol.querySelectorAll("li");document.documentElement.classList.add("js");li.forEach(function(el,i){el.style.transitionDelay=i*120+"ms";el.classList.add("wait")});
var io=new IntersectionObserver(function(es){if(es.some(function(e){return e.isIntersecting})){li.forEach(function(el){el.classList.remove("wait")});io.disconnect()}});io.observe(ol)})();
document.getElementById("cp").addEventListener("click",function(e){var b=e.currentTarget;function ok(){b.textContent="copied";setTimeout(function(){b.textContent="copy"},1400)}
if(navigator.clipboard){navigator.clipboard.writeText(b.getAttribute("data-copy")).then(ok,function(){})}});
</script>`;
  return page(
    {
      title: `devwrap: claude code, cursor and codex wrapped ${o.year}`,
      description: "spotify wrapped for developers. npx devwrap turns your claude code, codex and cursor history into a story of your ai coding year. runs on your machine. 0 bytes sent unless you publish or duel.",
      path: o.which === DEFAULT_BOARD ? "/" : `/?board=${o.which}`,
      canonical: "/",
      ld: [SOFTWARE_LD, faqLd(HOME_FAQ)],
      md: true,
    },
    body,
    { css: CSS, nonce: o.nonce },
  );
}

export const homeArt = (id: string) => artSvg(id);
