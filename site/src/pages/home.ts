import { artSvg } from "../art";
import { BOARDS, type Board, type Row } from "../db";
import { esc, fmt, page } from "../html";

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

.gh{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);border:1px solid var(--line);border-top:0;background:var(--paper)}
.gh > div{padding:28px 48px}
.gh > div + div{border-left:1px solid var(--line)}
.gh .t{font-size:17px;font-weight:600;letter-spacing:-.02em}
.gh .s{font-size:14px;color:var(--mute);margin-top:4px}
.gh form{margin-top:14px;max-width:420px}
.steps{list-style:none;counter-reset:s;margin-top:12px;display:grid;gap:8px;font-size:15px}
.steps li{counter-increment:s;display:flex;gap:12px}
.steps li::before{content:counter(s);font-family:"Geist Pixel",sans-serif;color:var(--blue);width:14px;flex:none}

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
td.rk{width:72px;color:var(--mute);font-variant-numeric:tabular-nums;font-weight:520}
tr.top3 td.rk{color:var(--blue);font-weight:650}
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
  .gh > div + div{border-left:0;border-top:1px solid var(--line)}
  .board{margin-top:64px}
  .tabs{width:100%;overflow-x:auto}
  .tabs a{flex:1;text-align:center;padding:10px 10px;font-size:13px}
  th,td{padding:12px 12px}
  td.rk{width:40px}
  .ar-col{display:none}
  td.hd small{display:block;font-size:13px;color:var(--mute);font-weight:450;margin-top:2px}
  td.sc{width:auto}
  td.sc .px{font-size:26px}
}
@media (min-width:901px){td.hd small{display:none}}
`;

function metric(which: Board, r: Row): [string, string] {
  if (which === "rage") return [fmt(r.rage), "rage prompts"];
  if (which === "streak") return [fmt(r.streak), "day streak"];
  return [String(r.score), "score"];
}

export function homePage(o: { rows: Row[]; which: Board; year: number; nonce: string; topArt: string }): string {
  const rows = o.rows
    .map((r, i) => {
      const [v, l] = metric(o.which, r);
      return `<tr class="${i < 3 ? "top3" : ""}"><td class="rk">${i + 1}</td>
<td class="hd"><a href="/u/${esc(r.handle)}">${esc(r.handle)}</a><small>${esc(r.archetype_name.toLowerCase())}</small></td>
<td class="ar ar-col">${esc(r.archetype_name.toLowerCase())}</td>
<td class="tr"><span class="${esc(r.tier.replace(/\s/g, "-"))}">${esc(r.tier)}</span></td>
<td class="sc"><span class="px">${esc(v)}</span>${o.which === "rage" || o.which === "streak" ? `<small>score ${r.score}</small>` : ""}</td></tr>`;
    })
    .join("");
  const [, colLabel] = metric(o.which, { rage: 0, streak: 0, score: 0 } as Row);
  const tabs = BOARDS.map(
    (b) => `<a href="/?board=${b.id}#board"${b.id === o.which ? ' aria-current="page"' : ""}>${b.label}</a>`,
  ).join("");

  const body = `<main class="wrap">
<section class="hero">
  <div class="l">
    <div class="k">devwrapped ${o.year}</div>
    <h1 class="h1">your year with ai coding agents, as a story.</h1>
    <p class="lede">one command reads your local agent history and your git log, then writes a recap page with your score, your archetype and your rage count.</p>
    <div class="cmd"><code><i>npx</i> devwrapped</code><button type="button" id="cp" data-copy="npx devwrapped">copy</button></div>
    <p class="agents">reads claude code, codex, cursor, opencode, gemini cli, copilot, cline, roo, kilo and aider. node 22 or later.</p>
  </div>
  <div class="r blue">
    <div class="zero"><span class="px">0</span><span>bytes sent</span></div>
    <div class="art" aria-hidden="true">${o.topArt}</div>
    <p class="promise">runs on your machine. 0 bytes sent unless you publish.<small>the recap page makes no network requests. publish sends a short list of counts, never your prompts, files or repo names.</small></p>
  </div>
</section>
<section class="gh" id="github">
  <div>
    <div class="t">put your card on the board</div>
    <ol class="steps"><li>run npx devwrapped</li><li>press share, then publish</li><li>check what is sent, pick a handle</li></ol>
  </div>
  <div>
    <div class="t">no terminal?</div>
    <div class="s">enter your github username for a recap of your public github year.</div>
    <form action="/github" method="get"><div class="field"><span>github.com/</span><input name="u" required maxlength="39" pattern="[A-Za-z0-9\\-]{1,39}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="username" aria-label="github username"><button type="submit">go</button></div></form>
  </div>
</section>
<section class="board" id="board">
  <div class="bh">
    <div><div class="k">${o.year} leaderboard</div><h2 class="h2" style="margin-top:6px">top 100</h2></div>
    <nav class="tabs" aria-label="leaderboard">${tabs}</nav>
  </div>
  ${
    o.rows.length
      ? `<table><thead><tr><th>rank</th><th>handle</th><th class="ar-col">archetype</th><th>tier</th><th class="sc">${esc(colLabel)}</th></tr></thead><tbody>${rows}</tbody></table>`
      : `<table aria-hidden="true" style="border-bottom:0"><thead><tr><th>rank</th><th>handle</th><th class="ar-col">archetype</th><th>tier</th><th class="sc">${esc(colLabel)}</th></tr></thead></table><div class="empty"><b>${o.which === "week" ? "no new cards this week." : "no cards yet."}</b>be the first: run npx devwrapped, then press publish.</div>`
  }
</section>
</main>
<script nonce="${o.nonce}">
document.getElementById("cp").addEventListener("click",function(e){var b=e.currentTarget;function ok(){b.textContent="copied";setTimeout(function(){b.textContent="copy"},1400)}
if(navigator.clipboard){navigator.clipboard.writeText(b.getAttribute("data-copy")).then(ok,function(){})}});
</script>`;
  return page(
    {
      title: "devwrapped: your year with ai coding agents",
      description: "npx devwrapped turns your local claude code, codex and cursor history into a story of your year. runs on your machine. 0 bytes sent unless you publish.",
      path: o.which === "score" ? "/" : `/?board=${o.which}`,
    },
    body,
    { css: CSS, nonce: o.nonce },
  );
}

export const homeArt = (id: string) => artSvg(id);
