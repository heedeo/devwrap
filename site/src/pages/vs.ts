// /u/:handle/vs: the duel landing page. The inviter's side, a blank "you"
// side, and the one command. A friend sees the duel before they run anything.
// The page sets dw:ref, so /submit can prefill "invited by".
import type { DuelCard } from "../../../src/duel";
import { minutesLabel } from "../../../src/duel";
import { TOKEN_BANDS } from "../../../src/metrics";
import { ORIGIN, esc, page } from "../html";

const CSS = `
.vs{margin-top:48px}
.vs .h1{margin-top:10px;max-width:820px}
.vs .lede{margin-top:14px;max-width:620px}
.duel{margin-top:36px;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);border:1px solid var(--ink);background:var(--paper)}
.duel .side{padding:24px 26px 10px;min-width:0}
.duel .side + .side{border-left:1px solid var(--ink)}
.duel .nm{font-size:28px;font-weight:640;letter-spacing:-.035em;line-height:1.1;overflow-wrap:anywhere}
.duel .nm small{display:block;font-size:14px;font-weight:500;letter-spacing:0;color:var(--mute);margin-top:4px}
.duel .them{background:var(--blue);color:#fff}
.duel .them .nm small,.duel .them dt{color:rgba(255,255,255,.72)}
.duel dl{margin-top:18px;border-top:1px solid currentColor}
.duel .them dl{border-top-color:rgba(255,255,255,.35)}
.duel dl > div{display:flex;justify-content:space-between;align-items:baseline;gap:16px;padding:12px 0;border-bottom:1px solid var(--line)}
.duel .them dl > div{border-bottom-color:rgba(255,255,255,.22)}
.duel dl > div:last-child{border-bottom:0}
.duel dt{font-size:14px;font-weight:520;color:var(--mute)}
.duel dd{font-size:26px;line-height:1;white-space:nowrap}
.duel .you dd{color:#b9bbc8}
.duel .you .nm{color:var(--mute)}
.cmdv{margin-top:28px;display:flex;align-items:stretch;border:1px solid var(--ink);max-width:640px;background:var(--paper)}
.cmdv code{flex:1;min-width:0;font-family:"Geist",sans-serif;font-size:26px;font-weight:600;letter-spacing:-.03em;padding:16px 20px;overflow-wrap:anywhere}
.cmdv code i{font-style:normal;color:var(--blue)}
.cmdv button{border-left:1px solid var(--ink);padding:0 22px;font-size:15px;font-weight:560;min-width:92px;flex:none}
.cmdv button:hover{background:var(--ink);color:#fff}
.vsn{margin-top:14px;font-size:14px;color:var(--mute);max-width:620px}
.vsn b{color:var(--ink);font-weight:600}
.acts{display:flex;gap:10px;flex-wrap:wrap;margin-top:22px}
@media (max-width:720px){
  .vs{margin-top:20px}
  .duel .side{padding:18px 14px 6px}
  .duel .nm{font-size:20px}
  .duel dt{font-size:12.5px}
  .duel dd{font-size:19px}
  .duel dl > div{flex-direction:column;align-items:flex-start;gap:4px;padding:10px 0}
  .cmdv code{font-size:19px;padding:14px}
  .cmdv button{min-width:72px;padding:0 12px}
}
`;

function rows(c: DuelCard | null): string {
  const v = (n: number | null | undefined, f: (n: number) => string = String) => (c ? (n == null ? "-" : f(n)) : "?");
  const list: [string, string][] = [
    ["active days", v(c?.activeDays)],
    ["longest streak", v(c?.longestStreak, (n) => `${n} ${n === 1 ? "day" : "days"}`)],
    ["active weeks", v(c?.activeWeeks)],
    ["agents used", v(c?.agentsUsed)],
    ["longest session", v(c?.longestSession, minutesLabel)],
    ["tokens", v(c?.tokenBand, (i) => TOKEN_BANDS[TOKEN_BANDS.length - 1 - i]?.label ?? "-")],
  ];
  return `<dl>${list.map(([k, x]) => `<div><dt>${esc(k)}</dt><dd class="px">${esc(x)}</dd></div>`).join("")}</dl>`;
}

export function vsPage(o: { card: DuelCard; archetype: string; nonce: string; name?: string }): string {
  const h = o.card.handle;
  // The name as typed, for text. URLs and the command use the lowercase handle.
  const nm = o.name && o.name.toLowerCase() === h ? o.name : h;
  const cmd = `npx devwrap vs ${h}`;
  const body = `<main class="wrap">
<section class="vs">
  <div class="k">a duel from @${esc(nm)}</div>
  <h1 class="h1">@${esc(nm)} wants a duel.</h1>
  <p class="lede">one command reads your agent history on your machine and puts your year next to theirs. each side wins something.</p>
  <div class="duel">
    <div class="side them"><div class="nm">@${esc(nm)}<small>${esc(o.archetype.toLowerCase())}, ${o.card.year}. self-reported.</small></div>${rows(o.card)}</div>
    <div class="side you"><div class="nm">you<small>run the command to fill this side.</small></div>${rows(null)}</div>
  </div>
  <div class="cmdv"><code><i>npx</i> devwrap vs ${esc(h)}</code><button type="button" id="cpv" data-copy="${esc(cmd)}">copy</button></div>
  <p class="vsn"><b>your prompts never leave your machine.</b> the duel needs only @${esc(nm)}'s public counts. nothing is sent about you unless you publish.</p>
  <div class="acts"><a class="btn" href="/u/${esc(h)}">watch @${esc(nm)}'s year</a></div>
</section>
</main>
<script nonce="${o.nonce}">
(function(){try{localStorage.setItem("dw:ref",${JSON.stringify(h)})}catch(e){}
var b=document.getElementById("cpv");b.addEventListener("click",function(){var v=b.getAttribute("data-copy");function ok(){b.textContent="copied";setTimeout(function(){b.textContent="copy"},1400)}
if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(v).then(ok,function(){});});})();
</script>`;
  return page(
    {
      title: `duel @${h} · devwrap`,
      description: `@${h} wants a duel. run ${cmd} to put your ai coding year next to theirs. counts only, computed on your machine.`,
      path: `/u/${h}/vs`,
      image: `${ORIGIN}/og/${h}.png`,
      imageAlt: `@${h}'s devwrap card`,
      noindex: true,
    },
    body,
    { css: CSS, nonce: o.nonce },
  );
}
