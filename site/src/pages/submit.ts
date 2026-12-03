// /submit: the user checks the exact payload and presses publish.
// The payload rides in the URL fragment. The first script reads it into
// memory and removes it from the address bar before any other script runs.
// All payload text goes into the page with textContent, never innerHTML.
import { esc, page } from "../html";

const CSS = `
.sub{display:grid;grid-template-columns:1fr 400px;gap:0;margin-top:48px;border:1px solid var(--line);background:var(--paper)}
.sub .l{padding:40px 44px 44px}
.sub .r{border-left:1px solid var(--line);padding:40px 36px}
.sub .h2{margin-top:10px}
.sub .lede{margin-top:12px;font-size:17px}
.facts{margin-top:28px;border-top:1px solid var(--line)}
.facts > div{display:flex;justify-content:space-between;gap:24px;padding:12px 0;border-bottom:1px solid var(--line);font-size:15px}
.facts dt{color:var(--mute);font-weight:500;flex:none}
.facts dd{font-weight:560;text-align:right;overflow-wrap:anywhere}
.not{margin-top:22px;border:1px solid var(--b3);background:var(--soft);padding:16px 18px;font-size:14px;line-height:1.5}
.not b{font-weight:620}
details{margin-top:18px;font-size:14px}
summary{cursor:pointer;font-weight:560}
pre{margin-top:10px;background:var(--page);border:1px solid var(--line);padding:14px;font-size:12.5px;line-height:1.5;overflow:auto;max-height:340px;white-space:pre-wrap;word-break:break-all;font-family:ui-monospace,Menlo,monospace}
.score{display:flex;align-items:center;justify-content:space-between;padding:18px 20px;margin-top:22px}
.score .px{font-size:72px;line-height:.85}
.score .px small{font-family:"Geist",sans-serif;font-size:18px;font-weight:600;opacity:.75;margin-left:4px;letter-spacing:-.02em}
.score .t{text-align:right}
.score .t b{display:block;font-size:24px;font-weight:650;letter-spacing:-.03em}
.score .t span{font-size:14px;color:var(--b4)}
form .grp + .grp{margin-top:18px}
.hint{font-size:13px;color:var(--mute);margin-top:6px}
.go{margin-top:24px;width:100%}
.msg{margin-top:14px;font-size:14px;font-weight:520;min-height:20px}
.msg.err{color:#c0261b}
.done .h2{font-size:30px}
.sub.ok{grid-template-columns:minmax(0,1fr)}
.sub.ok .l{display:none}
.sub.ok .r{border-left:0;padding:44px}
.live{margin-top:18px;display:block;border:1px solid var(--ink);background:var(--soft);padding:18px 20px;font-size:30px;font-weight:620;letter-spacing:-.03em;line-height:1.15;text-decoration:none;overflow-wrap:break-word}
.live:hover{background:#e3e7ff}
.acts{display:flex;gap:10px;flex-wrap:wrap;margin-top:18px}
.tokb{margin-top:36px;border-top:1px solid var(--line);padding-top:22px;max-width:640px}
.tokb .lb{margin-bottom:4px}
.tokr{display:flex;margin-top:12px;border:1px solid var(--ink)}
.tok{flex:1;min-width:0;padding:12px 14px;font-size:13px;word-break:break-all;font-family:ui-monospace,Menlo,monospace;user-select:all;-webkit-user-select:all}
.tokr button{border-left:1px solid var(--ink);padding:0 18px;font-weight:560;background:var(--paper)}
.tokr button:hover{background:var(--ink);color:#fff}
.none{padding:64px 44px}
.none .lede{max-width:560px}
[hidden]{display:none !important}
@media (max-width:900px){
  .sub{grid-template-columns:minmax(0,1fr);margin-top:20px}
  .sub .l{padding:28px 20px}
  .sub .r{border-left:0;border-top:1px solid var(--line);padding:28px 20px}
  .facts > div{flex-direction:column;gap:2px}
  .facts dd{text-align:left}
  .none{padding:40px 20px}
  .sub.ok .r{padding:28px 20px}
  .live{font-size:22px}
}
`;

export function submitPage(o: { nonce: string; heedeoScript: string | null }): string {
  const body = `<main class="wrap">
<section class="sub" id="view" hidden>
  <div class="l">
    <div class="k">publish your card</div>
    <h1 class="h2">this is everything that gets sent.</h1>
    <p class="lede">nothing has left your machine yet. it leaves when you press publish, and only this list.</p>
    <div class="score blue"><span class="px" id="s-total"></span><div class="t"><b id="s-tier"></b><span>devwrap score</span></div></div>
    <dl class="facts" id="facts"></dl>
    <div class="not"><b>never sent:</b> your prompts, words or phrases, file names, repo and project names, paths, emails and git remotes. the server rejects any field not on this list.</div>
    <details><summary>show the exact data</summary><pre id="raw"></pre></details>
  </div>
  <div class="r">
    <form id="f" novalidate>
      <div class="grp">
        <label class="lb" for="h">your handle</label>
        <div class="field"><span>devwrap.heedeo.com/u/</span><input id="h" name="handle" required minlength="2" maxlength="24" pattern="[a-z0-9_\\-]{2,24}" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
        <div class="hint">2 to 24 characters: a to z, 0 to 9, _ and -.</div>
      </div>
      <div class="grp">
        <label class="lb" for="x">x handle <span class="mute">(optional)</span></label>
        <div class="field"><span>@</span><input id="x" name="x" maxlength="16" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
      </div>
      <div class="grp">
        <label class="lb" for="ref">invited by <span class="mute">(optional)</span></label>
        <div class="field"><span>devwrap.heedeo.com/u/</span><input id="ref" name="ref" maxlength="24" pattern="[a-z0-9_\\-]{2,24}" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
        <div class="hint">the handle that sent you here. it joins your crew. leave it empty if nobody did.</div>
      </div>
      <button class="btn solid go" id="go" type="submit">publish</button>
      <div class="msg" id="msg" role="status" aria-live="polite"></div>
    </form>
    <div class="done" id="done" hidden>
      <div class="k">published</div>
      <h2 class="h2" style="margin-top:8px">your devwrap is live. send this link.</h2>
      <a class="live" id="live" href="/"></a>
      <div class="acts"><button class="btn solid" type="button" id="cpl">copy link</button><a class="btn" id="post" href="https://x.com/intent/post" target="_blank" rel="noopener">post on x</a><a class="btn" id="see" href="/">open my devwrap</a></div>
      <div class="msg" id="lmsg" role="status" aria-live="polite"></div>
      <div class="tokb">
        <div class="lb">your delete token</div>
        <p class="hint">keep it private. it is the only way to update or remove your card. this browser keeps a copy.</p>
        <div class="tokr"><code class="tok" id="tok"></code><button type="button" id="cpt">copy</button></div>
        <div class="acts"><button class="btn" type="button" id="del">remove my card</button></div>
        <div class="msg" id="dmsg" role="status" aria-live="polite"></div>
      </div>
    </div>
  </div>
</section>
<section class="sub none" id="empty" hidden style="display:block">
  <div class="k">publish your card</div>
  <h1 class="h2" style="margin-top:10px">nothing to publish here.</h1>
  <p class="lede" style="margin-top:14px">run <b>npx devwrap</b>, then press <b>get your link</b> on the last slide of your recap, or answer y when the terminal asks to publish. that opens this page with your card.</p>
  <div class="acts" style="margin-top:24px"><a class="btn" href="/">back to the leaderboard</a></div>
</section>
</main>`;

  // The first script runs in <head>, before any other script: it takes the
  // fragment, clears it from the URL and history, and only then may the
  // Heedeo agent load.
  const head = `<meta name="referrer" content="no-referrer">
<script nonce="${o.nonce}">
(function(){var h=location.hash.slice(1);if(h==="as-agent")h="";window.__dw=h||null;if(location.hash)history.replaceState(null,"",location.pathname);addEventListener("hashchange",function(){if(location.hash!=="#as-agent")location.reload()});})();
</script>`;

  const script = `<script nonce="${o.nonce}">
(function(){
var HS=${o.heedeoScript ? JSON.stringify(o.heedeoScript) : "null"};
function $(id){return document.getElementById(id)}
function dec(f){var b=f.replace(/-/g,"+").replace(/_/g,"/");b+="===".slice((b.length+3)%4);var s=atob(b),u=new Uint8Array(s.length);for(var i=0;i<s.length;i++)u[i]=s.charCodeAt(i);return JSON.parse(new TextDecoder().decode(u))}
function n(v){return Number(v).toLocaleString("en-US")}
function ls(k,v){try{if(v===undefined)return localStorage.getItem(k);if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,v)}catch(e){return null}}
var P=null;try{if(window.__dw)P=dec(window.__dw)}catch(e){P=null}
window.__dw=null;
if(!P||typeof P!=="object"||!P.score){$("empty").hidden=false;return}
$("view").hidden=false;
if(HS){var s=document.createElement("script");s.src=HS;s.async=true;document.head.appendChild(s)}
$("s-total").textContent=String(P.score.total);var sm=document.createElement("small");sm.textContent="/100";$("s-total").appendChild(sm);
$("s-tier").textContent=P.score.tier;
var F=$("facts");
function row(k,v){if(v===null||v===undefined||v==="")return;var d=document.createElement("div"),t=document.createElement("dt"),e=document.createElement("dd");t.textContent=k;e.textContent=v;d.appendChild(t);d.appendChild(e);F.appendChild(d)}
row("year",String(P.year));
row("score parts",(P.score.parts||[]).map(function(p){return p.id+" "+p.points+"/"+p.max}).join(", "));
row("archetype",P.archetype&&P.archetype.name);
row("shipped as",P.shipped&&P.shipped.title);
var t=P.totals||{};
row("activity",n(t.prompts)+" prompts, "+n(t.hours)+" hours, "+n(t.activeDays)+" active days");
row("api value","$"+n(t.costUSD));
row("longest streak",P.streak?n(P.streak.days)+" days":"none");
row("agent-written lines",P.split?P.split.agentPct+"%":"not measured");
row("commits",P.git?n(P.git.commits):"no git history");
row("agents",(P.agents||[]).map(function(a){return a.id+" "+n(a.prompts)}).join(", ")||"none");
row("rage",n(P.rage.count)+" rage prompts, "+n(P.rage.swears)+" swears");
row("bot score",P.bot.score+" of 100, "+P.bot.band);
row("after midnight",P.nightOwl.pct+"% of prompts");
row("top models",(P.topModels||[]).join(", ")||"none");
if(P.days){var dn={};P.days.forEach(function(a){(a.d||[]).forEach(function(r){dn[r[0]]=1})});row("per-day counts",n(Object.keys(dn).length)+" days: sessions, prompts, tokens and active minutes per agent. used to check and rank the board. never shown.")}
if(P.longestSession)row("longest session",n(P.longestSession.minutes)+" minutes");
if(P.demo)row("demo data","yes. demo cards stay off the board.");
$("raw").textContent=JSON.stringify(P,null,2);
var H=$("h"),X=$("x"),R=$("ref"),M=$("msg"),G=$("go"),CH=null;
H.value=ls("dw:handle")||"";
var qr="";try{qr=(new URLSearchParams(location.search).get("ref")||"").toLowerCase()}catch(e){}
R.value=/^[a-z0-9_-]{2,24}$/.test(qr)?qr:(ls("dw:ref")||"");
R.addEventListener("input",function(){var v=R.value.toLowerCase().replace(/[^a-z0-9_-]/g,"");if(v!==R.value)R.value=v});
H.addEventListener("input",function(){var v=H.value.toLowerCase().replace(/[^a-z0-9_-]/g,"");if(v!==H.value)H.value=v;CH=null;G.textContent="publish"});
function say(t,err){M.textContent=t;M.className="msg"+(err?" err":"")}
function ident(){if(!window.heedeo||!window.heedeo.identify)return Promise.resolve(null);return window.heedeo.identify().then(function(r){return r&&r.token||null},function(){return null})}
$("f").addEventListener("submit",function(e){e.preventDefault();
  var h=H.value;if(!/^[a-z0-9_-]{2,24}$/.test(h)){say("use 2 to 24 characters: a to z, 0 to 9, _ and -.",true);H.focus();return}
  var rf=R.value;if(rf&&!/^[a-z0-9_-]{2,24}$/.test(rf)){say("invited by: use 2 to 24 characters, or leave it empty.",true);R.focus();return}
  G.disabled=true;say(CH?"confirming":"publishing");
  ident().then(function(tok){
    var body={payload:P,handle:h};var x=X.value.replace(/^@/,"");if(x)body.x=x;
    var dt=ls("dw:token:"+h);if(dt)body.deleteToken=dt;if(tok)body.heedeoToken=tok;if(CH)body.challenge=CH;if(rf&&rf!==h)body.ref=rf;
    return fetch("/api/share",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}).then(function(r){return r.json().then(function(j){return{s:r.status,j:j}})});
  }).then(function(res){G.disabled=false;var j=res.j||{};
    if(res.s===200){ls("dw:handle",j.handle);ls("dw:token:"+j.handle,j.deleteToken);done(j);return}
    if(res.s===202&&j.error==="challenge"){CH=j.challenge;G.textContent="confirm and publish";say("one more step: press the button again to confirm.");return}
    say(j.message||"we could not publish this card.",true);
  }).catch(function(){G.disabled=false;say("network error. try again.",true)});
});
function copy(v,btn,msg,okText){var l=btn.textContent;function ok(){btn.textContent="copied";msg.textContent=okText;setTimeout(function(){btn.textContent=l},1600)}
  function fb(){var a=document.createElement("textarea");a.value=v;a.setAttribute("readonly","");a.style.cssText="position:fixed;top:0;opacity:0";document.body.appendChild(a);a.select();var k=false;try{k=document.execCommand("copy")}catch(_){}a.remove();if(k)ok();else msg.textContent="could not copy. select it by hand."}
  if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(v).then(ok,fb);else fb()}
function done(j){$("f").hidden=true;$("done").hidden=false;$("view").classList.add("ok");window.scrollTo(0,0);
  var path="/u/"+encodeURIComponent(j.handle);$("see").href=path;$("live").href=path;var lt=String(j.url).split("://").pop(),cut=lt.indexOf("/u/"),lv=$("live");lv.textContent="";if(cut>0){lv.appendChild(document.createTextNode(lt.slice(0,cut)));lv.appendChild(document.createElement("wbr"));lv.appendChild(document.createTextNode(lt.slice(cut)));}else lv.textContent=lt;$("tok").textContent=j.deleteToken;
  $("cpl").onclick=function(){copy(j.url,$("cpl"),$("lmsg"),"link copied. paste it anywhere.")};
  $("cpt").onclick=function(){copy(j.deleteToken,$("cpt"),$("dmsg"),"token copied. keep it somewhere safe.")};
  var txt="my "+P.year+" devwrap: score "+P.score.total+", "+P.score.tier+", "+P.archetype.name.toLowerCase()+". watch my year, then make yours: npx devwrap";
  $("post").href="https://x.com/intent/post?text="+encodeURIComponent(txt)+"&url="+encodeURIComponent(j.url);
  $("del").onclick=function(){if(!confirm("remove your card and free the handle?"))return;
    fetch("/api/share/"+encodeURIComponent(j.handle),{method:"DELETE",headers:{authorization:"Bearer "+j.deleteToken}}).then(function(r){
      if(r.status===200){ls("dw:token:"+j.handle,null);$("dmsg").textContent="removed.";$("del").disabled=true;$("see").hidden=true;$("live").removeAttribute("href");$("cpl").disabled=true}
      else $("dmsg").textContent="could not remove it. try again.";});};
}
})();
</script>`;

  return page(
    {
      title: "publish your card · devwrap",
      description: "check exactly what gets sent, pick a handle and publish your devwrap card.",
      path: "/submit",
      noindex: true,
    },
    body + script,
    { css: CSS, head, nonce: o.nonce },
  );
}

export const _esc = esc;
